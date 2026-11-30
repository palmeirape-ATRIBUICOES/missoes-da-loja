// ============================================================================
// Missões da Loja — Webhook Oficial WhatsApp Cloud API (Meta) + Gemini IA
// Suporta: Áudio de voz (.ogg/.opus/.mp4/.mpeg) e Texto em Português
// Lança automaticamente:
//   1) Gastos de Cartão de Crédito (à vista ou parcelado 2x..48x)
//   2) Receitas / Entradas do Caixa Diário (Pix, Dinheiro, Crédito, Débito, Voucher, Extra)
//   3) Saídas / Despesas do Caixa Diário (Fornecedores, Boletos, Passagem, Insumos, etc.)
// Isolamento total por loja: loja_principal (Maná de Deus), loja_bogados (Bogados), loja_bar (Bar)
// ============================================================================

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'missoes-drive'
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || 'AIzaSyDsWJ9VVMSIsQNtifkLVnRNnbzU7favF7s'
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`

const STORE_INFO = {
  loja_principal: { id: 'loja_principal', shortName: 'Maná de Deus', aliases: ['mana', 'mana de deus', 'principal', 'padaria', 'matriz'] },
  loja_bogados: { id: 'loja_bogados', shortName: 'Bogados', aliases: ['bogados', 'filial bogados', 'loja bogados'] },
  loja_bar: { id: 'loja_bar', shortName: 'Bar', aliases: ['bar', 'loja bar'] }
}

const VALID_CREDIT_CATEGORIES = ['mercadoria', 'fornecedores', 'insumos', 'equipamentos', 'impostos', 'marketing', 'manutencao', 'outros']
const VALID_INFLOW_CHANNELS = ['credito', 'debito', 'voucher', 'pix', 'dinheiro', 'extra']
const VALID_OUTFLOW_CATEGORIES = ['passagem', 'boletos', 'depositos', 'fornecedores', 'insumos', 'manutencao', 'impostos', 'outros']

// ---------- Utilidades de Data (Fuso Brasília America/Sao_Paulo) ----------
export function getBrazilNowParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  })
  const parts = Object.fromEntries(fmt.formatToParts(date).map(p => [p.type, p.value]))
  const dateISO = `${parts.year}-${parts.month}-${parts.day}`
  const monthISO = `${parts.year}-${parts.month}`
  const humanBR = `${parts.day}/${parts.month}/${parts.year}, ${parts.hour}:${parts.minute}:${parts.second}`
  return { dateISO, monthISO, humanBR }
}

export function shiftMonthISO(monthStr, deltaMonths) {
  const [y, m] = String(monthStr || '').split('-').map(Number)
  if (!y || !m) return getBrazilNowParts().monthISO
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
}

export function splitInstallmentAmounts(totalAmount, count) {
  const n = Math.max(1, Math.min(48, parseInt(count, 10) || 1))
  const total = Math.max(0, Math.round((Number(totalAmount) || 0) * 100) / 100)
  if (n === 1) return [total]
  const base = Math.floor((total / n) * 100) / 100
  const first = Math.round((total - base * (n - 1)) * 100) / 100
  return [first, ...Array(n - 1).fill(base)]
}

export function formatBRL(val) {
  return (Number(val) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

// ---------- Normalização de Telefone Brasileiro (com e sem 9º dígito) ----------
export function normalizeBrPhoneVariants(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '')
  if (!digits) return []
  const variants = new Set([digits])

  const withDdi = (digits.length === 10 || digits.length === 11) ? ('55' + digits) : digits
  variants.add(withDdi)

  // Se tiver 55 + DDD + 8 dígitos (12 dígitos), gera também com 9º dígito (13 dígitos) e sem DDI
  if (withDdi.startsWith('55') && withDdi.length === 12) {
    const with9 = withDdi.slice(0, 4) + '9' + withDdi.slice(4)
    variants.add(with9)
    variants.add(withDdi.slice(2))
    variants.add(with9.slice(2))
  }
  // Se tiver 55 + DDD + 9 + 8 dígitos (13 dígitos), gera também sem o 9º dígito (12 dígitos) e sem DDI
  if (withDdi.startsWith('55') && withDdi.length === 13 && withDdi[4] === '9') {
    const without9 = withDdi.slice(0, 4) + withDdi.slice(5)
    variants.add(without9)
    variants.add(withDdi.slice(2))
    variants.add(without9.slice(2))
  }
  return Array.from(variants)
}

export function resolveAuthorizedSender(senderPhone, authorizedEnv = '', defaultStoreEnv = 'loja_principal') {
  const trimmedEnv = String(authorizedEnv || '').trim()
  if (trimmedEnv === '*') {
    return { allowed: true, defaultStoreId: STORE_INFO[defaultStoreEnv] ? defaultStoreEnv : 'loja_principal' }
  }

  const rawEntries = trimmedEnv
    .split(/[,;\n]+/)
    .map(s => s.trim())
    .filter(Boolean)

  // Se o administrador configurou a lista de números autorizados, exige match exato (considerando variantes BR)
  if (rawEntries.length === 0) {
    return { allowed: false, reason: 'NO_AUTHORIZED_PHONES_CONFIGURED', defaultStoreId: defaultStoreEnv }
  }

  const senderVariants = new Set(normalizeBrPhoneVariants(senderPhone))
  for (const entry of rawEntries) {
    // Suporta formato simples "5521964422488" ou vinculado à loja "5521964422488:loja_bogados"
    const [phonePart, storePart] = entry.split(':').map(s => s.trim())
    const entryVariants = normalizeBrPhoneVariants(phonePart)
    if (entryVariants.some(v => senderVariants.has(v))) {
      const storeId = STORE_INFO[storePart] ? storePart : (STORE_INFO[defaultStoreEnv] ? defaultStoreEnv : 'loja_principal')
      return { allowed: true, defaultStoreId: storeId }
    }
  }

  return { allowed: false, reason: 'SENDER_NOT_IN_ALLOWLIST', defaultStoreId: defaultStoreEnv }
}

// ---------- Conversores Firestore REST JSON <-> Objeto JS ----------
export function jsToFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null }
  if (typeof val === 'boolean') return { booleanValue: val }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' }
    if (Number.isInteger(val)) return { integerValue: String(val) }
    return { doubleValue: val }
  }
  if (typeof val === 'string') return { stringValue: val }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(jsToFirestoreValue) } }
  }
  if (typeof val === 'object') {
    const fields = {}
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = jsToFirestoreValue(v)
    }
    return { mapValue: { fields } }
  }
  return { stringValue: String(val) }
}

export function jsToFirestoreFields(obj) {
  const fields = {}
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== undefined) fields[k] = jsToFirestoreValue(v)
  }
  return fields
}

export function firestoreValueToJs(fVal) {
  if (!fVal || typeof fVal !== 'object') return null
  if ('stringValue' in fVal) return fVal.stringValue
  if ('integerValue' in fVal) return Number(fVal.integerValue)
  if ('doubleValue' in fVal) return Number(fVal.doubleValue)
  if ('booleanValue' in fVal) return Boolean(fVal.booleanValue)
  if ('timestampValue' in fVal) return fVal.timestampValue
  if ('nullValue' in fVal) return null
  if ('arrayValue' in fVal) {
    return (fVal.arrayValue?.values || []).map(firestoreValueToJs)
  }
  if ('mapValue' in fVal) {
    return firestoreFieldsToJs(fVal.mapValue?.fields || {})
  }
  return null
}

export function firestoreFieldsToJs(fields) {
  const out = {}
  for (const [k, v] of Object.entries(fields || {})) {
    out[k] = firestoreValueToJs(v)
  }
  return out
}

// ---------- Cliente Firestore REST Autenticado ----------
async function getFirebaseAnonToken() {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE_API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true })
  })
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`Falha no Firebase Auth REST: ${res.status} ${txt}`)
  }
  const data = await res.json()
  return data.idToken
}

async function fsGetDoc(docPath, idToken) {
  const res = await fetch(`${FIRESTORE_BASE}/${docPath}`, {
    headers: idToken ? { Authorization: `Bearer ${idToken}` } : {}
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Erro ao ler Firestore (${docPath}): ${res.status}`)
  const doc = await res.json()
  const id = doc.name ? doc.name.split('/').pop() : ''
  return { id, ...firestoreFieldsToJs(doc.fields || {}) }
}

async function fsListCollection(colPath, idToken, pageSize = 300) {
  const res = await fetch(`${FIRESTORE_BASE}/${colPath}?pageSize=${pageSize}`, {
    headers: idToken ? { Authorization: `Bearer ${idToken}` } : {}
  })
  if (res.status === 404) return []
  if (!res.ok) return []
  const data = await res.json()
  return (data.documents || []).map(doc => ({
    id: doc.name ? doc.name.split('/').pop() : '',
    ...firestoreFieldsToJs(doc.fields || {})
  }))
}

async function fsSetDoc(docPath, obj, idToken) {
  const payload = {
    fields: {
      ...jsToFirestoreFields(obj),
      updatedAt: { timestampValue: new Date().toISOString() }
    }
  }
  const res = await fetch(`${FIRESTORE_BASE}/${docPath}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify(payload)
  })
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`Erro ao gravar Firestore (${docPath}): ${res.status} ${txt}`)
  }
  return res.json()
}

async function fsDeleteDoc(docPath, idToken) {
  const res = await fetch(`${FIRESTORE_BASE}/${docPath}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` }
  })
  return res.ok || res.status === 404
}

// ---------- Meta WhatsApp Cloud API Helpers ----------
async function downloadWhatsAppAudio(mediaId, whatsappToken) {
  const metaRes = await fetch(`https://graph.facebook.com/v21.0/${mediaId}`, {
    headers: { Authorization: `Bearer ${whatsappToken}` }
  })
  if (!metaRes.ok) {
    throw new Error(`Erro ao consultar mídia na Meta (${metaRes.status})`)
  }
  const metaJson = await metaRes.json()
  if (!metaJson?.url) throw new Error('URL de mídia não retornada pela Meta')

  const binRes = await fetch(metaJson.url, {
    headers: { Authorization: `Bearer ${whatsappToken}` }
  })
  if (!binRes.ok) {
    throw new Error(`Erro ao baixar áudio da Meta (${binRes.status})`)
  }
  const arrayBuf = await binRes.arrayBuffer()
  const base64 = Buffer.from(arrayBuf).toString('base64')
  const rawMime = String(metaJson.mime_type || 'audio/ogg').split(';')[0].trim()
  return { base64, mimeType: rawMime || 'audio/ogg' }
}

async function sendWhatsAppReply(toPhone, textBody, phoneNumberId, whatsappToken) {
  if (!phoneNumberId || !whatsappToken || !toPhone) return
  await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${whatsappToken}`
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: toPhone,
      type: 'text',
      text: { body: textBody }
    })
  }).catch(err => console.error('Falha ao enviar resposta WhatsApp:', err))
}

// ---------- Inteligência Artificial Gemini (Áudio e Texto -> JSON Estruturado) ----------
async function interpretWithGemini({ textInput, audioBase64, audioMimeType, defaultStoreId, configuredCardsByStore, geminiApiKey }) {
  const { dateISO, monthISO } = getBrazilNowParts()
  const defaultStoreName = STORE_INFO[defaultStoreId]?.shortName || 'Maná de Deus'

  const cardsContext = Object.entries(configuredCardsByStore || {})
    .map(([sid, cards]) => `${STORE_INFO[sid]?.shortName || sid}: ${(cards || []).map(c => `${c.name}${c.closingDay ? ` (fecha dia ${c.closingDay})` : ''}`).join(', ') || 'Cartão Principal, Nubank Empresarial, Itaú Empresas'}`)
    .join(' | ')

  const systemInstruction = `Você é o assistente financeiro inteligente do sistema "Missões da Loja".
Hoje no Brasil é ${dateISO} (mês atual ${monthISO}).
A loja padrão deste usuário (caso ele NÃO mencione outra loja) é "${defaultStoreId}" (${defaultStoreName}).

Lojas válidas para "storeId":
- "loja_principal" -> quando citar Maná, Maná de Deus, Padaria, Principal, Matriz (ou não citar loja e esta for a padrão)
- "loja_bogados" -> quando citar Bogados, Filial Bogados
- "loja_bar" -> quando citar Bar

Cartões cadastrados por loja: ${cardsContext}

Sua tarefa: ouvir o áudio ou ler a mensagem do dono e retornar APENAS um objeto JSON válido com a estrutura:
{
  "transcription": "transcrição fiel em português do que foi dito ou escrito",
  "intent": "launch" | "undo" | "summary" | "help" | "unknown",
  "targetStoreId": "loja_principal" | "loja_bogados" | "loja_bar",
  "actions": [
    // Para gasto no CARTÃO DE CRÉDITO da empresa/dono (compras no crédito, parceladas, fatura de cartão):
    {
      "kind": "credit_card",
      "storeId": "loja_principal" | "loja_bogados" | "loja_bar",
      "cardName": "nome do cartão (ex: Nubank Empresarial, Itaú Empresas, Cartão Principal)",
      "category": "mercadoria" | "fornecedores" | "insumos" | "equipamentos" | "impostos" | "marketing" | "manutencao" | "outros",
      "description": "descrição curta e limpa (ex: Compra de Farinha / Embalagens)",
      "totalAmount": 450.00,
      "installmentCount": 3,
      "purchaseDate": "YYYY-MM-DD",
      "invoiceMonth": "YYYY-MM",
      "notes": ""
    },
    // Para RECEITA / ENTRADA DE VENDAS no caixa diário da loja (ex: "entrou 1200 no pix", "vendi 800 no cartão de crédito da maquininha", "receita de 300 em dinheiro"):
    {
      "kind": "cash_inflow",
      "storeId": "loja_principal" | "loja_bogados" | "loja_bar",
      "channel": "pix" | "dinheiro" | "debito" | "credito" | "voucher" | "extra",
      "amount": 1200.00,
      "name": "nome da entrada (obrigatório se channel='extra', ex: Encomenda Festa)",
      "date": "YYYY-MM-DD",
      "mode": "add" | "set"
    },
    // Para SAÍDA / PAGAMENTO à vista do caixa diário (ex: "paguei 200 de fornecedor", "saída de 50 de passagem", "paguei boleto de 380"):
    {
      "kind": "cash_outflow",
      "storeId": "loja_principal" | "loja_bogados" | "loja_bar",
      "category": "passagem" | "boletos" | "depositos" | "fornecedores" | "insumos" | "manutencao" | "impostos" | "outros",
      "name": "descrição da saída (ex: Boleto Energia / Fornecedor Laticínios)",
      "amount": 200.00,
      "paymentMethod": "pix" | "dinheiro" | "debito" | "transferencia",
      "date": "YYYY-MM-DD"
    }
  ]
}

Regras cruciais de distinção:
1. Se a pessoa disser "gastei no cartão", "passei no crédito", "comprei em 3x no cartão", "no Nubank/Itaú/Santander/Bradesco/Inter/C6", use kind = "credit_card".
2. Se a pessoa disser "entrou no crédito", "vendas no crédito da maquininha", "receita de hoje: pix X, crédito Y, débito Z, dinheiro W", isso é RECEITA DE VENDAS DA LOJA -> use kind = "cash_inflow" (um item por canal!). Use mode = "add" por padrão, ou mode = "set" se ela disser "substituir caixa" / "fechamento total do dia".
3. Se disser "paguei boleto", "paguei fornecedor no pix/dinheiro", "saída de passagem", use kind = "cash_outflow".
4. Se pedir para cancelar/apagar o último lançamento ("desfazer", "apaga o último", "errei o último"), retorne intent = "undo" e actions = [].
5. Se pedir resumo, saldo do caixa ou valor da fatura ("qual o resumo", "quanto tá a fatura", "qual o saldo"), retorne intent = "summary" e actions = [].
6. Se pedir ajuda/como usar ("ajuda", "como funciona"), retorne intent = "help" e actions = [].`

  const userParts = []
  if (audioBase64) {
    userParts.push({
      inlineData: {
        mimeType: audioMimeType || 'audio/ogg',
        data: audioBase64
      }
    })
    userParts.push({ text: 'Transcreva este áudio em português e extraia os lançamentos financeiros conforme o esquema JSON.' })
  } else {
    userParts.push({ text: `Mensagem do usuário: "${textInput}"` })
  }

  const models = ['gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-flash-latest']
  let lastErr = null

  for (const model of models) {
    let res
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiApiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(7000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: 'user', parts: userParts }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json'
            }
          })
        }
      )
    } catch (timeoutOrNetErr) {
      lastErr = `Gemini (${model}) timeout/rede: ${timeoutOrNetErr.message}`
      continue
    }

    if (!res.ok) {
      lastErr = `Gemini (${model}) HTTP ${res.status}: ${await res.text()}`
      continue
    }

    const data = await res.json()
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || ''
    if (!rawText) {
      lastErr = `Gemini (${model}) retornou resposta vazia`
      continue
    }
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim()
    return JSON.parse(cleaned)
  }

  throw new Error(lastErr || 'Falha ao consultar API Gemini')
}

// ---------- Execução dos Lançamentos no Firestore ----------
async function executeFinancialActions(actions, defaultStoreId, senderLabel, transcription, idToken, configuredCardsByStore) {
  const { dateISO, monthISO, humanBR } = getBrazilNowParts()
  const receipts = []
  const undoRecords = []

  // Agrupa alterações de caixa por (storeId + date) para fazer 1 leitura + 1 gravação limpa por dia/loja
  const dayMutationsByKey = new Map()

  for (const act of (actions || [])) {
    const storeId = STORE_INFO[act.storeId] ? act.storeId : defaultStoreId
    const storeName = STORE_INFO[storeId].shortName

    if (act.kind === 'credit_card') {
      const totalVal = Math.max(0, Math.round((Number(act.totalAmount) || 0) * 100) / 100)
      if (totalVal <= 0) continue

      const count = Math.max(1, Math.min(48, parseInt(act.installmentCount, 10) || 1))
      const pDate = /^\d{4}-\d{2}-\d{2}$/.test(act.purchaseDate || '') ? act.purchaseDate : dateISO
      const cardName = String(act.cardName || 'Cartão Principal').trim()

      // Verifica dia de fechamento do cartão cadastrado, se houver
      let firstMonth = /^\d{4}-\d{2}$/.test(act.invoiceMonth || '') ? act.invoiceMonth : pDate.slice(0, 7)
      const storeCards = configuredCardsByStore[storeId] || []
      const matchedCard = storeCards.find(c => String(c.name || '').trim().toUpperCase() === cardName.toUpperCase())
      if (!act.invoiceMonth && matchedCard?.closingDay) {
        const purchaseDay = Number(pDate.split('-')[2])
        if (purchaseDay > Number(matchedCard.closingDay)) {
          firstMonth = shiftMonthISO(pDate.slice(0, 7), 1)
        }
      }

      const category = VALID_CREDIT_CATEGORIES.includes(act.category) ? act.category : 'outros'
      const description = String(act.description || 'Compra via WhatsApp').trim()
      const amounts = splitInstallmentAmounts(totalVal, count)
      const groupId = 'ccwa_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)
      const createdIds = []
      const nowMs = Date.now()

      for (let idx = 0; idx < amounts.length; idx++) {
        const itemId = `${groupId}_${String(idx + 1).padStart(2, '0')}`
        const targetMonth = shiftMonthISO(firstMonth, idx)
        await fsSetDoc(`stores/${storeId}/state/finance_credit_expenses/items/${itemId}`, {
          id: itemId,
          storeId,
          purchaseGroupId: groupId,
          purchaseDate: pDate,
          invoiceMonth: targetMonth,
          cardName,
          category,
          description,
          amount: amounts[idx],
          totalPurchaseAmount: totalVal,
          installmentIndex: idx + 1,
          installmentCount: count,
          status: 'open',
          paidAtDate: '',
          notes: String(act.notes || `Via WhatsApp (${senderLabel})`).trim(),
          updatedBy: `WhatsApp (${senderLabel})`,
          createdAtHuman: humanBR,
          updatedAtMs: nowMs + idx
        }, idToken)
        createdIds.push(itemId)
      }

      undoRecords.push({ type: 'credit_card', storeId, itemIds: createdIds })
      receipts.push(
        count > 1
          ? `💳 *[${storeName}] Cartão (${cardName})*: ${description} — *${formatBRL(totalVal)}* em *${count}x de ${formatBRL(amounts[0])}* (1ª fatura: ${firstMonth})`
          : `💳 *[${storeName}] Cartão (${cardName})*: ${description} — *${formatBRL(totalVal)}* à vista (fatura ${firstMonth})`
      )
    } else if (act.kind === 'cash_inflow' || act.kind === 'cash_outflow') {
      const amt = Math.max(0, Math.round((Number(act.amount) || 0) * 100) / 100)
      if (amt <= 0) continue
      const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(act.date || '') ? act.date : dateISO
      const mapKey = `${storeId}__${targetDate}`
      if (!dayMutationsByKey.has(mapKey)) {
        dayMutationsByKey.set(mapKey, { storeId, date: targetDate, items: [] })
      }
      dayMutationsByKey.get(mapKey).items.push({ ...act, amount: amt })
    }
  }

  // Processa entradas e saídas nos caixas diários
  for (const [, group] of dayMutationsByKey.entries()) {
    const { storeId, date, items } = group
    const storeName = STORE_INFO[storeId].shortName
    const docPath = `stores/${storeId}/state/finance_days/items/${date}`
    const existing = await fsGetDoc(docPath, idToken)

    const prevSnapshot = existing
      ? {
          existed: true,
          inflows: { ...(existing.inflows || { credito: 0, debito: 0, voucher: 0, pix: 0, dinheiro: 0 }) },
          extraInflows: [...(existing.extraInflows || [])],
          outflows: [...(existing.outflows || [])],
          notes: existing.notes || ''
        }
      : { existed: false }

    const inflows = {
      credito: Number(existing?.inflows?.credito) || 0,
      debito: Number(existing?.inflows?.debito) || 0,
      voucher: Number(existing?.inflows?.voucher) || 0,
      pix: Number(existing?.inflows?.pix) || 0,
      dinheiro: Number(existing?.inflows?.dinheiro) || 0
    }
    const extraInflows = Array.isArray(existing?.extraInflows) ? [...existing.extraInflows] : []
    const outflows = Array.isArray(existing?.outflows) ? [...existing.outflows] : []

    for (const item of items) {
      if (item.kind === 'cash_inflow') {
        const ch = VALID_INFLOW_CHANNELS.includes(item.channel) ? item.channel : 'extra'
        if (ch === 'extra') {
          const id = 'in_wa_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5)
          const name = String(item.name || 'Receita via WhatsApp').trim()
          extraInflows.push({ id, name, amount: item.amount, notes: `WhatsApp (${senderLabel})` })
          receipts.push(`🟢 *[${storeName}] Receita Extra (${date.split('-').reverse().join('/')})*: ${name} — *+${formatBRL(item.amount)}*`)
        } else {
          if (item.mode === 'set') inflows[ch] = item.amount
          else inflows[ch] = Math.round((inflows[ch] + item.amount) * 100) / 100
          const chLabel = { pix: 'Pix', dinheiro: 'Dinheiro', credito: 'Crédito', debito: 'Débito', voucher: 'Voucher' }[ch] || ch
          receipts.push(`🟢 *[${storeName}] Entrada ${chLabel} (${date.split('-').reverse().join('/')})*: *+${formatBRL(item.amount)}* (Acumulado dia: ${formatBRL(inflows[ch])})`)
        }
      } else if (item.kind === 'cash_outflow') {
        const cat = VALID_OUTFLOW_CATEGORIES.includes(item.category) ? item.category : 'outros'
        const id = 'out_wa_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5)
        const name = String(item.name || 'Saída via WhatsApp').trim()
        const pm = item.paymentMethod || 'pix'
        outflows.push({ id, category: cat, name, amount: item.amount, paymentMethod: pm, notes: `WhatsApp (${senderLabel})` })
        receipts.push(`🔴 *[${storeName}] Saída do Caixa (${date.split('-').reverse().join('/')})*: ${name} — *-${formatBRL(item.amount)}* (${pm.toUpperCase()})`)
      }
    }

    const baseInflowSum = inflows.credito + inflows.debito + inflows.voucher + inflows.pix + inflows.dinheiro
    const extraInflowSum = extraInflows.reduce((s, x) => s + (Number(x.amount) || 0), 0)
    const totalInflows = Math.round((baseInflowSum + extraInflowSum) * 100) / 100
    const totalOutflows = Math.round(outflows.reduce((s, x) => s + (Number(x.amount) || 0), 0) * 100) / 100
    const netDay = Math.round((totalInflows - totalOutflows) * 100) / 100

    await fsSetDoc(docPath, {
      id: date,
      storeId,
      date,
      monthKey: date.slice(0, 7),
      inflows,
      extraInflows,
      outflows,
      totalInflows,
      totalOutflows,
      netDay,
      notes: existing?.notes || '',
      updatedBy: `WhatsApp (${senderLabel})`,
      updatedAtHuman: humanBR,
      updatedAtMs: Date.now()
    }, idToken)

    undoRecords.push({ type: 'finance_day', storeId, date, prevSnapshot })
  }

  // Salva log na loja principal da ação para aparecer ao vivo no painel e permitir "desfazer"
  const primaryStore = actions?.[0]?.storeId && STORE_INFO[actions[0].storeId] ? actions[0].storeId : defaultStoreId
  const logId = 'walog_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)
  if (receipts.length > 0) {
    await fsSetDoc(`stores/${primaryStore}/state/whatsapp_logs/items/${logId}`, {
      id: logId,
      storeId: primaryStore,
      sender: senderLabel,
      transcription: String(transcription || ''),
      summaryLines: receipts,
      undoRecords,
      undone: false,
      createdAtHuman: humanBR,
      updatedAtMs: Date.now()
    }, idToken)
  }

  return { receipts, logId, monthISO }
}

// ---------- Desfazer Último Lançamento ----------
async function undoLastSenderLaunch(senderLabel, defaultStoreId, idToken) {
  const { humanBR } = getBrazilNowParts()
  const allLogs = []
  for (const sid of Object.keys(STORE_INFO)) {
    const docs = await fsListCollection(`stores/${sid}/state/whatsapp_logs/items`, idToken, 60)
    docs.forEach(d => allLogs.push({ ...d, _sid: sid }))
  }
  const candidates = allLogs
    .filter(l => l.sender === senderLabel && !l.undone && Array.isArray(l.undoRecords) && l.undoRecords.length > 0)
    .sort((a, b) => (Number(b.updatedAtMs) || 0) - (Number(a.updatedAtMs) || 0))

  const target = candidates[0]
  if (!target) return null

  for (const rec of target.undoRecords) {
    if (rec.type === 'credit_card' && Array.isArray(rec.itemIds)) {
      for (const id of rec.itemIds) {
        await fsDeleteDoc(`stores/${rec.storeId}/state/finance_credit_expenses/items/${id}`, idToken)
      }
    } else if (rec.type === 'finance_day' && rec.date) {
      const docPath = `stores/${rec.storeId}/state/finance_days/items/${rec.date}`
      if (!rec.prevSnapshot?.existed) {
        await fsDeleteDoc(docPath, idToken)
      } else {
        const inf = rec.prevSnapshot.inflows
        const ext = rec.prevSnapshot.extraInflows || []
        const out = rec.prevSnapshot.outflows || []
        const totalInflows = Math.round(((inf.credito || 0) + (inf.debito || 0) + (inf.voucher || 0) + (inf.pix || 0) + (inf.dinheiro || 0) + ext.reduce((s, x) => s + (Number(x.amount) || 0), 0)) * 100) / 100
        const totalOutflows = Math.round(out.reduce((s, x) => s + (Number(x.amount) || 0), 0) * 100) / 100
        await fsSetDoc(docPath, {
          id: rec.date,
          storeId: rec.storeId,
          date: rec.date,
          monthKey: rec.date.slice(0, 7),
          inflows: inf,
          extraInflows: ext,
          outflows: out,
          totalInflows,
          totalOutflows,
          netDay: Math.round((totalInflows - totalOutflows) * 100) / 100,
          notes: rec.prevSnapshot.notes || '',
          updatedBy: `Desfeito via WhatsApp (${senderLabel})`,
          updatedAtHuman: humanBR,
          updatedAtMs: Date.now()
        }, idToken)
      }
    }
  }

  await fsSetDoc(`stores/${target._sid}/state/whatsapp_logs/items/${target.id}`, {
    ...target,
    undone: true,
    undoneAtHuman: humanBR,
    updatedAtMs: Date.now()
  }, idToken)

  return target
}

// ---------- Resumo Rápido no WhatsApp ----------
async function buildStoreSummaryReply(storeId, idToken) {
  const { monthISO } = getBrazilNowParts()
  const storeName = STORE_INFO[storeId]?.shortName || 'Maná de Deus'

  const [monthDoc, days, payroll, creditItems] = await Promise.all([
    fsGetDoc(`stores/${storeId}/state/finance_months/items/${monthISO}`, idToken),
    fsListCollection(`stores/${storeId}/state/finance_days/items`, idToken, 200),
    fsListCollection(`stores/${storeId}/state/finance_payroll/items`, idToken, 200),
    fsListCollection(`stores/${storeId}/state/finance_credit_expenses/items`, idToken, 300)
  ])

  const opening = Number(monthDoc?.openingBalance) || 0
  const mDays = days.filter(d => (!d.storeId || d.storeId === storeId) && String(d.date || '').startsWith(monthISO))
  const mPay = payroll.filter(p => (!p.storeId || p.storeId === storeId) && String(p.date || '').startsWith(monthISO))
  const mCredit = creditItems.filter(c => (!c.storeId || c.storeId === storeId) && c.invoiceMonth === monthISO)

  const inflows = mDays.reduce((s, d) => s + (Number(d.totalInflows) || 0), 0)
  const outflows = mDays.reduce((s, d) => s + (Number(d.totalOutflows) || 0), 0)
  const paySum = mPay.reduce((s, p) => s + (Number(p.amount) || 0), 0)
  const balance = opening + inflows - outflows - paySum

  const openCredit = mCredit.filter(c => c.status !== 'paid').reduce((s, c) => s + (Number(c.amount) || 0), 0)
  const paidCredit = mCredit.filter(c => c.status === 'paid').reduce((s, c) => s + (Number(c.amount) || 0), 0)

  return [
    `📊 *Resumo ${storeName} (${monthISO})*`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `💼 *Saldo Atual em Caixa:* ${formatBRL(balance)}`,
    `🟢 Entradas no mês: ${formatBRL(inflows)}`,
    `🔴 Saídas + Folha: ${formatBRL(outflows + paySum)}`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `💳 *Fatura Cartão em Aberto:* ${formatBRL(openCredit)}`,
    paidCredit > 0 ? `✅ Fatura já paga no mês: ${formatBRL(paidCredit)}` : null,
    `📉 *Saldo Projetado Pós-Fatura:* ${formatBRL(balance - openCredit)}`
  ].filter(Boolean).join('\n')
}

// ---------- Handler Principal Vercel Serverless ----------
export default async function handler(req, res) {
  // CORS para permitir diagnóstico de saúde pelo painel Admin do App
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')

  if (req.method === 'OPTIONS') {
    return res.status(200).end()
  }

  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN || 'mana_whatsapp_2026'
  const webhookUrlSecret = process.env.WEBHOOK_URL_SECRET || ''
  const whatsappToken = process.env.WHATSAPP_TOKEN || ''
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || ''
  const geminiApiKey = process.env.GEMINI_API_KEY || ''
  const authorizedPhones = process.env.AUTHORIZED_PHONES || ''
  const defaultStoreEnv = process.env.DEFAULT_STORE_ID || 'loja_principal'

  // 1) Diagnóstico seguro de saúde da integração (?health=1) — não expõe nenhuma chave secreta!
  if (req.method === 'GET' && req.query?.health === '1') {
    const isWildcard = String(authorizedPhones).trim() === '*'
    const authCount = isWildcard ? 'meta_verified' : String(authorizedPhones).split(/[,;\n]+/).map(s => s.trim()).filter(Boolean).length
    return res.status(200).json({
      ok: true,
      service: 'missoes-whatsapp-cloud-webhook',
      checks: {
        hasGeminiKey: Boolean(geminiApiKey),
        hasWhatsappToken: Boolean(whatsappToken),
        hasPhoneNumberId: Boolean(phoneNumberId) || 'auto_from_webhook',
        hasVerifyToken: Boolean(verifyToken),
        hasWebhookSecret: Boolean(webhookUrlSecret),
        authorizedPhonesCount: authCount,
        defaultStoreId: defaultStoreEnv
      }
    })
  }

  // Se WEBHOOK_URL_SECRET estiver configurado:
  // No GET exige ?secret=...; no POST aceita ?secret=... OU payload vindo da WABA oficial configurada
  const expectedWabaId = process.env.WHATSAPP_WABA_ID || '1825456598502641'
  if (req.method === 'GET' && webhookUrlSecret && req.query?.secret !== webhookUrlSecret) {
    return res.status(403).json({ error: 'Assinatura de URL do webhook inválida.' })
  }

  // 2) Validação Oficial do Webhook da Meta (GET hub.mode=subscribe)
  if (req.method === 'GET') {
    const mode = req.query?.['hub.mode']
    const token = req.query?.['hub.verify_token']
    const challenge = req.query?.['hub.challenge']

    if (mode === 'subscribe' && token === verifyToken) {
      return res.status(200).send(challenge)
    }
    return res.status(403).json({ error: 'Verify token inválido ou requisição não reconhecida.' })
  }

  // 3) Recebimento de Mensagens e Áudios da Meta Cloud API (POST)
  if (req.method === 'POST') {
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {})
      const entry = body?.entry?.[0]
      if (webhookUrlSecret && req.query?.secret !== webhookUrlSecret && String(entry?.id || '') !== expectedWabaId) {
        return res.status(403).json({ error: 'Origem de webhook não autorizada.' })
      }
      const change = entry?.changes?.[0]?.value
      const msg = change?.messages?.[0]
      const metaPhoneId = change?.metadata?.phone_number_id || phoneNumberId

      // Eventos de status (entregue/lido) não possuem messages[] -> retorna 200 imediatamente
      if (!msg) {
        return res.status(200).json({ status: 'ignored_non_message_event' })
      }

      const senderPhone = String(msg.from || '').replace(/\D/g, '')
      const msgId = String(msg.id || '')

      // Verifica autorização do remetente
      const authCheck = resolveAuthorizedSender(senderPhone, authorizedPhones, defaultStoreEnv)
      if (!authCheck.allowed) {
        console.warn(`Número não autorizado ignorado: ${senderPhone} (${authCheck.reason})`)
        return res.status(200).json({ status: 'unauthorized_sender' })
      }

      if (!geminiApiKey || !whatsappToken) {
        await sendWhatsAppReply(
          senderPhone,
          '⚠️ Servidor conectado, mas faltam as variáveis GEMINI_API_KEY ou WHATSAPP_TOKEN na Vercel.',
          metaPhoneId,
          whatsappToken
        )
        return res.status(200).json({ status: 'missing_env_keys' })
      }

      const idToken = await getFirebaseAnonToken()

      // Proteção inteligente contra duplicidade (só bloqueia se já concluído ou em processamento recente < 25s)
      const safeMsgId = msgId ? msgId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 90) : ''
      const dedupPath = safeMsgId ? `stores/${authCheck.defaultStoreId}/meta/wa_dedup_${safeMsgId}` : ''
      if (dedupPath) {
        const already = await fsGetDoc(dedupPath, idToken)
        if (already && (already.status === 'done' || (already.status === 'processing' && (Date.now() - Number(already.processedAtMs || 0)) < 25000))) {
          return res.status(200).json({ status: 'duplicate_ignored' })
        }
        await fsSetDoc(dedupPath, { status: 'processing', processedAtMs: Date.now(), sender: senderPhone }, idToken)
      }

      // Extrai conteúdo (Texto ou Áudio de Voz) em paralelo com leitura dos cartões das lojas
      let textInput = ''
      let audioBase64 = ''
      let audioMimeType = ''
      const configuredCardsByStore = {}

      const cardsPromise = Promise.all(
        Object.keys(STORE_INFO).map(async (sid) => {
          configuredCardsByStore[sid] = await fsListCollection(`stores/${sid}/state/finance_credit_cards/items`, idToken, 50)
        })
      )

      if (msg.type === 'text') {
        textInput = String(msg.text?.body || '').trim()
        await cardsPromise
      } else if (msg.type === 'audio' || msg.type === 'voice') {
        const mediaId = msg.audio?.id || msg.voice?.id
        if (!mediaId) {
          await sendWhatsAppReply(senderPhone, '⚠️ Não consegui identificar o arquivo de áudio enviado.', metaPhoneId, whatsappToken)
          return res.status(200).json({ status: 'empty_audio' })
        }
        const [downloaded] = await Promise.all([
          downloadWhatsAppAudio(mediaId, whatsappToken),
          cardsPromise
        ])
        audioBase64 = downloaded.base64
        audioMimeType = downloaded.mimeType
      } else {
        await sendWhatsAppReply(
          senderPhone,
          '🎙️ Envie um *áudio de voz* ou *texto* dizendo o gasto no cartão ou a receita/saída do caixa!\n\nDigite *ajuda* para ver exemplos.',
          metaPhoneId,
          whatsappToken
        )
        return res.status(200).json({ status: 'unsupported_message_type' })
      }

      const parsed = await interpretWithGemini({
        textInput,
        audioBase64,
        audioMimeType,
        defaultStoreId: authCheck.defaultStoreId,
        configuredCardsByStore,
        geminiApiKey
      })

      const targetStore = STORE_INFO[parsed?.targetStoreId] ? parsed.targetStoreId : authCheck.defaultStoreId

      if (parsed?.intent === 'help') {
        await sendWhatsAppReply(
          senderPhone,
          [
            '🤖 *Assistente Financeiro — Missões da Loja*',
            '',
            'Você pode mandar *áudio* ou *texto* falando naturalmente:',
            '• *"Passei 600 reais em 3x no Nubank comprando embalagem pra Maná"*',
            '• *"Entrou hoje 1.400 no Pix, 850 no débito e 300 em dinheiro"*',
            '• *"Na Bogados paguei 220 de fornecedor no Pix"*',
            '',
            'Comandos rápidos:',
            '• *resumo* (ou *fatura* / *saldo*) → vê caixa e fatura atual',
            '• *desfazer* → cancela o último lançamento enviado'
          ].join('\n'),
          metaPhoneId,
          whatsappToken
        )
        return res.status(200).json({ status: 'help_sent' })
      }

      if (parsed?.intent === 'undo') {
        const undone = await undoLastSenderLaunch(senderPhone, authCheck.defaultStoreId, idToken)
        if (!undone) {
          await sendWhatsAppReply(senderPhone, 'ℹ️ Nenhum lançamento recente encontrado para desfazer.', metaPhoneId, whatsappToken)
        } else {
          await sendWhatsAppReply(
            senderPhone,
            `↩️ *Último lançamento desfeito com sucesso!*\n\nItens removidos:\n${(undone.summaryLines || []).join('\n')}`,
            metaPhoneId,
            whatsappToken
          )
        }
        return res.status(200).json({ status: 'undo_processed' })
      }

      if (parsed?.intent === 'summary') {
        const summaryMsg = await buildStoreSummaryReply(targetStore, idToken)
        await sendWhatsAppReply(senderPhone, summaryMsg, metaPhoneId, whatsappToken)
        return res.status(200).json({ status: 'summary_sent' })
      }

      if (!Array.isArray(parsed?.actions) || parsed.actions.length === 0) {
        await sendWhatsAppReply(
          senderPhone,
          `🤔 Ouvi: _"${parsed?.transcription || textInput}"_\n\nNão identifiquei valores para lançar. Diga por exemplo:\n• _"Passei 350 em 2x no Nubank com mercadoria"_\n• _"Entrou 900 no Pix hoje"_`,
          metaPhoneId,
          whatsappToken
        )
        return res.status(200).json({ status: 'no_actions_extracted' })
      }

      const { receipts } = await executeFinancialActions(
        parsed.actions,
        authCheck.defaultStoreId,
        senderPhone,
        parsed.transcription || textInput,
        idToken,
        configuredCardsByStore
      )

      if (dedupPath) {
        await fsSetDoc(dedupPath, { status: 'done', processedAtMs: Date.now(), sender: senderPhone }, idToken)
      }

      const replyLines = [
        '✅ *Lançamento Registrado no Sistema!*',
        audioBase64 && parsed.transcription ? `🎙️ _"${parsed.transcription}"_` : null,
        '',
        ...receipts,
        '',
        '💡 _Se precisar corrigir, responda *desfazer*._'
      ].filter(v => v !== null)

      await sendWhatsAppReply(senderPhone, replyLines.join('\n'), metaPhoneId, whatsappToken)
      return res.status(200).json({ status: 'launched', count: receipts.length })
    } catch (err) {
      console.error('Erro no webhook WhatsApp:', err)
      return res.status(200).json({ status: 'error_logged', message: err.message })
    }
  }

  return res.status(405).json({ error: 'Método não permitido' })
}
