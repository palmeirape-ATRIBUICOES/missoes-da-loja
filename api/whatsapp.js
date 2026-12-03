// ============================================================================
// Missões da Loja — Assessor Financeiro Inteligente (WhatsApp Cloud API + Gemini IA)
// Suporta: Áudio (.ogg/.opus), Texto e FOTO de Cupom Fiscal / Nota / Boleto
// Pacote Completo v5.1:
//   1) Gastos de Cartão de Crédito (Loja x Pessoal: Cerveja/Lazer, Shopping, Mercado, etc.)
//   2) Receitas e Saídas do Caixa Diário (isolado por loja)
//   3) Consultas Livres ("Quanto gastei de cerveja?", "Shopping x Mercado", "Comparar mês")
//   4) Leitura de Fotos de Cupons, Comprovantes e Boletos
//   5) Metas / Teto de Gastos por Categoria com Alerta Automático ("Assessor no Pé")
//   6) Boletos / Contas a Pagar Agendadas + Cron Matinal de Vencimentos (08h BRT)
// ============================================================================

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'missoes-drive'
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || 'AIzaSyDsWJ9VVMSIsQNtifkLVnRNnbzU7favF7s'
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`

const STORE_INFO = {
  loja_principal: { id: 'loja_principal', shortName: 'Maná de Deus', aliases: ['mana', 'mana de deus', 'principal', 'padaria', 'matriz'] },
  loja_bogados: { id: 'loja_bogados', shortName: 'Bogados', aliases: ['bogados', 'filial bogados', 'loja bogados'] },
  loja_bar: { id: 'loja_bar', shortName: 'Bar', aliases: ['bar', 'loja bar'] }
}

const CREDIT_CATEGORY_LABELS = {
  fornecedores: '🚚 Fornecedores / Mercadorias',
  insumos: '🥐 Atacado / Insumos Padaria',
  embalagens: '📦 Embalagens & Descartáveis',
  equipamentos: '🛠️ Equipamentos & Manutenção',
  servicos: '💻 Sistemas, Impostos & Assinaturas',
  mercado: '🛒 Mercado / Supermercado',
  shopping: '🛍️ Shopping, Roupas & Lojas',
  cerveja_lazer: '🍺 Cerveja, Bar & Lazer',
  restaurante: '🍽️ Restaurante, Lanche & iFood',
  combustivel: '⛽ Combustível, Uber & Transporte',
  saude: '💊 Farmácia & Saúde',
  casa: '🏠 Casa & Contas Pessoais',
  outros: '💳 Outros Gastos'
}

const VALID_CREDIT_CATEGORIES = Object.keys(CREDIT_CATEGORY_LABELS)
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
  return { dateISO, monthISO, humanBR, dayNum: Number(parts.day) }
}

export function shiftDateISO(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr || '').split('-').map(Number)
  if (!y || !m || !d) return getBrazilNowParts().dateISO
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
}

export function shiftMonthISO(monthStr, deltaMonths) {
  const [y, m] = String(monthStr || '').split('-').map(Number)
  if (!y || !m) return getBrazilNowParts().monthISO
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
}

export function formatDateBRShort(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || ''
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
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

// ---------- Vínculo Estrito Obrigatório de Números por Unidade ----------
export const HARD_LOCKED_PHONE_STORES = [
  { phone: '5521964396596', label: '(21) 96439-6596', storeId: 'loja_bogados' },
  { phone: '5521964422488', label: '(21) 96442-2488', storeId: 'loja_principal' }
]

// ---------- Normalização de Telefone Brasileiro (com e sem 9º dígito) ----------
export function normalizeBrPhoneVariants(rawPhone) {
  let digits = String(rawPhone || '').replace(/\D/g, '')
  if (!digits) return []
  const variants = new Set([digits])

  // Se vier apenas número local de 8 ou 9 dígitos sem DDD, assume DDD 21 (RJ)
  if (digits.length === 8 || digits.length === 9) {
    digits = '21' + digits
    variants.add(digits)
  }

  const withDdi = (digits.length === 10 || digits.length === 11) ? ('55' + digits) : digits
  variants.add(withDdi)

  if (withDdi.startsWith('55') && withDdi.length === 12) {
    const with9 = withDdi.slice(0, 4) + '9' + withDdi.slice(4)
    variants.add(with9)
    variants.add(withDdi.slice(2))
    variants.add(with9.slice(2))
  }
  if (withDdi.startsWith('55') && withDdi.length === 13 && withDdi[4] === '9') {
    const without9 = withDdi.slice(0, 4) + withDdi.slice(5)
    variants.add(without9)
    variants.add(withDdi.slice(2))
    variants.add(without9.slice(2))
  }
  return Array.from(variants)
}

export function findHardLockedStore(senderPhone) {
  const senderVariants = new Set(normalizeBrPhoneVariants(senderPhone))
  if (senderVariants.size === 0) return null
  for (const rule of HARD_LOCKED_PHONE_STORES) {
    const ruleVariants = normalizeBrPhoneVariants(rule.phone)
    if (ruleVariants.some(v => senderVariants.has(v))) {
      return rule.storeId
    }
  }
  return null
}

export function detectForbiddenCrossStoreMention(rawText, lockedStoreId) {
  if (!lockedStoreId || !rawText) return null
  const ascii = String(rawText).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (lockedStoreId === 'loja_bogados') {
    if (/\b(mana\s+de\s+deus|(?:na|da|no|do|pra|para|pela|loja|unidade|perfil)\s+mana)\b/i.test(ascii)) {
      return 'loja_principal'
    }
  } else if (lockedStoreId === 'loja_principal') {
    if (/\bbogados\b/i.test(ascii)) {
      return 'loja_bogados'
    }
  }
  return null
}

export function resolveAuthorizedSender(senderPhone, authorizedEnv = '', defaultStoreEnv = 'loja_principal') {
  const fallbackStore = STORE_INFO[defaultStoreEnv] ? defaultStoreEnv : 'loja_principal'
  const hardLock = findHardLockedStore(senderPhone)
  const trimmedEnv = String(authorizedEnv || '').trim()

  if (trimmedEnv === '*') {
    const chosen = hardLock || fallbackStore
    return { allowed: true, defaultStoreId: chosen, lockedStoreId: hardLock || null }
  }

  const rawEntries = trimmedEnv
    .split(/[,;\n]+/)
    .map(s => s.trim())
    .filter(Boolean)

  if (rawEntries.length === 0) {
    return { allowed: false, reason: 'NO_AUTHORIZED_PHONES_CONFIGURED', defaultStoreId: fallbackStore, lockedStoreId: null }
  }

  const senderVariants = new Set(normalizeBrPhoneVariants(senderPhone))
  for (const entry of rawEntries) {
    const [phonePart, storePart] = entry.split(':').map(s => s.trim())
    const entryVariants = normalizeBrPhoneVariants(phonePart)
    if (entryVariants.some(v => senderVariants.has(v))) {
      const explicitStore = STORE_INFO[storePart] ? storePart : null
      const finalStore = hardLock || explicitStore || fallbackStore
      const lockedStoreId = hardLock || explicitStore || null
      return { allowed: true, defaultStoreId: finalStore, lockedStoreId }
    }
  }

  return { allowed: false, reason: 'SENDER_NOT_IN_ALLOWLIST', defaultStoreId: fallbackStore, lockedStoreId: null }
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

// ---------- Meta WhatsApp Cloud API Media & Reply Helpers ----------
async function downloadWhatsAppMedia(mediaId, whatsappToken, defaultMime = 'audio/ogg') {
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
    throw new Error(`Erro ao baixar mídia da Meta (${binRes.status})`)
  }
  const arrayBuf = await binRes.arrayBuffer()
  const base64 = Buffer.from(arrayBuf).toString('base64')
  const rawMime = String(metaJson.mime_type || defaultMime).split(';')[0].trim()
  return { base64, mimeType: rawMime || defaultMime }
}

async function downloadTelegramFile(fileId, telegramToken, defaultMime = 'audio/ogg') {
  const metaRes = await fetch(`https://api.telegram.org/bot${telegramToken}/getFile?file_id=${encodeURIComponent(fileId)}`)
  if (!metaRes.ok) throw new Error(`Erro Telegram getFile (${metaRes.status})`)
  const metaJson = await metaRes.json()
  const filePath = metaJson?.result?.file_path
  if (!filePath) throw new Error('file_path ausente no Telegram')

  const binRes = await fetch(`https://api.telegram.org/file/bot${telegramToken}/${filePath}`, {
    signal: AbortSignal.timeout(8000)
  })
  if (!binRes.ok) throw new Error(`Erro download Telegram (${binRes.status})`)
  const arrayBuf = await binRes.arrayBuffer()
  const base64 = Buffer.from(arrayBuf).toString('base64')
  const ext = filePath.split('.').pop()?.toLowerCase()
  const inferredMime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : defaultMime
  return { base64, mimeType: inferredMime }
}

export function cleanForSiriSpeech(text) {
  return String(text || '')
    .replace(/━+/g, ' ')
    .replace(/[*_~`]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/💡\s*Responda desfazer.*/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

async function sendTelegramMessage(chatId, textBody, telegramToken) {
  if (!telegramToken || !chatId) return { ok: false, reason: 'missing_tg_params' }
  try {
    const cleanChatId = String(chatId).replace(/^tg:/, '').trim()
    const res = await fetch(`https://api.telegram.org/bot${telegramToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cleanChatId,
        text: String(textBody || '').slice(0, 4000)
      })
    })
    const txt = await res.text()
    return { ok: res.ok, provider: 'telegram', status: res.status, to: cleanChatId, response: txt.slice(0, 300) }
  } catch (err) {
    return { ok: false, provider: 'telegram', status: 0, error: err.message }
  }
}

async function downloadDirectMediaUrl(directUrl, defaultMime = 'audio/ogg') {
  const binRes = await fetch(directUrl, { signal: AbortSignal.timeout(8000) })
  if (!binRes.ok) {
    throw new Error(`Erro ao baixar mídia direta (${binRes.status})`)
  }
  const arrayBuf = await binRes.arrayBuffer()
  const base64 = Buffer.from(arrayBuf).toString('base64')
  const headerMime = String(binRes.headers.get('content-type') || defaultMime).split(';')[0].trim()
  return { base64, mimeType: headerMime || defaultMime }
}

async function sendWhatsAppReply(toPhoneOrChatId, textBody, phoneNumberId, whatsappToken) {
  const telegramToken = process.env.TELEGRAM_BOT_TOKEN || ''
  if (String(toPhoneOrChatId || '').startsWith('tg:')) {
    return sendTelegramMessage(toPhoneOrChatId, textBody, telegramToken)
  }
  if (String(toPhoneOrChatId || '') === 'siri:only') {
    return { ok: true, provider: 'siri_direct' }
  }

  const greenId = process.env.GREEN_ID_INSTANCE || ''
  const greenToken = process.env.GREEN_API_TOKEN || ''
  const greenApiUrl = (process.env.GREEN_API_URL || (greenId ? `https://${String(greenId).slice(0, 4)}.api.green-api.com` : 'https://api.green-api.com')).replace(/\/+$/, '')

  // 1) Envio prioritário via WhatsApp QR Code (Green-API) se configurado — zero bloqueio 130497!
  if (greenId && greenToken && toPhoneOrChatId) {
    const rawStr = String(toPhoneOrChatId).trim()
    const cleanDigits = rawStr.replace(/@.*$/, '').replace(/\D/g, '')
    const chatId = rawStr.includes('@') ? rawStr : `${cleanDigits.startsWith('55') ? cleanDigits : '55' + cleanDigits}@c.us`

    try {
      const gRes = await fetch(`${greenApiUrl}/waInstance${greenId}/sendMessage/${greenToken}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId,
          message: `\u200B${String(textBody || '').slice(0, 4000)}`
        })
      })
      const gTxt = await gRes.text()
      if (gRes.ok) {
        return { ok: true, provider: 'green_qr', status: gRes.status, to: chatId, response: gTxt.slice(0, 300) }
      }
      console.warn(`Green-API sendMessage (${chatId}) HTTP ${gRes.status}:`, gTxt)
      return { ok: false, provider: 'green_qr', status: gRes.status, error: gTxt.slice(0, 300) }
    } catch (err) {
      return { ok: false, provider: 'green_qr', status: 0, error: err.message }
    }
  }

  // 2) Envio via Z-API QR Code se configurado
  const zapiId = process.env.ZAPI_INSTANCE_ID || ''
  const zapiToken = process.env.ZAPI_TOKEN || ''
  const zapiClientToken = process.env.ZAPI_CLIENT_TOKEN || ''
  if (zapiId && zapiToken && toPhoneOrChatId) {
    const cleanDigits = String(toPhoneOrChatId).replace(/@.*$/, '').replace(/\D/g, '')
    try {
      const zRes = await fetch(`https://api.z-api.io/instances/${zapiId}/token/${zapiToken}/send-text`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(zapiClientToken ? { 'Client-Token': zapiClientToken } : {})
        },
        body: JSON.stringify({
          phone: cleanDigits,
          message: `\u200B${String(textBody || '').slice(0, 4000)}`
        })
      })
      const zTxt = await zRes.text()
      return { ok: zRes.ok, provider: 'zapi_qr', status: zRes.status, to: cleanDigits, response: zTxt.slice(0, 300) }
    } catch (err) {
      return { ok: false, provider: 'zapi_qr', status: 0, error: err.message }
    }
  }

  // 3) Fallback Meta Cloud API
  if (!phoneNumberId || !whatsappToken || !toPhoneOrChatId) {
    return { ok: false, reason: 'missing_params' }
  }
  const cleanDigits = String(toPhoneOrChatId).replace(/@.*$/, '').replace(/\D/g, '')
  const candidates = [cleanDigits]
  if (cleanDigits.startsWith('55') && cleanDigits.length === 12) {
    candidates.push(cleanDigits.slice(0, 4) + '9' + cleanDigits.slice(4))
  } else if (cleanDigits.startsWith('55') && cleanDigits.length === 13 && cleanDigits[4] === '9') {
    candidates.push(cleanDigits.slice(0, 4) + cleanDigits.slice(5))
  }

  let lastStatus = 0
  let lastText = ''
  for (const dest of candidates) {
    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${whatsappToken}`
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: dest,
          type: 'text',
          text: { body: String(textBody || '').slice(0, 4000) }
        })
      })
      lastStatus = res.status
      lastText = await res.text()
      if (res.ok) {
        return { ok: true, provider: 'meta', status: res.status, to: dest, response: lastText.slice(0, 300) }
      }
      console.warn(`Meta sendWhatsAppReply (${dest}) HTTP ${res.status}:`, lastText)
    } catch (err) {
      lastText = err.message
      console.error('Falha de rede sendWhatsAppReply:', err)
    }
  }
  return { ok: false, provider: 'meta', status: lastStatus, error: lastText.slice(0, 400) }
}

// ---------- Chamada Resiliente ao Gemini (imune a partes thought:true) ----------
async function callGeminiJson({ systemInstruction, userParts, geminiApiKey, temperature = 0.1 }) {
  const models = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-flash-latest']
  let lastErr = null

  for (const model of models) {
    let res
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiApiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(6500),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: 'user', parts: userParts }],
            generationConfig: {
              temperature,
              responseMimeType: 'application/json'
            }
          })
        }
      )
    } catch (err) {
      lastErr = `Gemini (${model}) rede/timeout: ${err.message}`
      continue
    }

    if (!res.ok) {
      lastErr = `Gemini (${model}) HTTP ${res.status}: ${await res.text()}`
      continue
    }

    const data = await res.json()
    const partsArr = data?.candidates?.[0]?.content?.parts || []
    const jsonPart = [...partsArr].reverse().find(p => !p.thought && typeof p.text === 'string') || partsArr[partsArr.length - 1]
    const rawText = jsonPart?.text || ''
    if (!rawText) {
      lastErr = `Gemini (${model}) vazio`
      continue
    }
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim()
    try {
      return JSON.parse(cleaned)
    } catch (parseErr) {
      lastErr = `Gemini (${model}) JSON inválido: ${parseErr.message}`
      continue
    }
  }

  throw new Error(lastErr || 'Falha ao consultar Gemini')
}

// ---------- 1) Interpretador Principal (Áudio, Texto e Foto de Cupom/Boleto) ----------
async function interpretWithGemini({ textInput, mediaBase64, mediaMimeType, mediaKind, defaultStoreId, lockedStoreId = null, configuredCardsByStore, geminiApiKey }) {
  const { dateISO, monthISO } = getBrazilNowParts()
  const tomorrowISO = shiftDateISO(dateISO, 1)
  const effectiveStoreId = lockedStoreId || defaultStoreId || 'loja_principal'
  const defaultStoreName = STORE_INFO[effectiveStoreId]?.shortName || 'Maná de Deus'

  const cardsContext = Object.entries(configuredCardsByStore || {})
    .map(([sid, cards]) => `${STORE_INFO[sid]?.shortName || sid}: ${(cards || []).map(c => `${c.name}${c.closingDay ? ` (fecha dia ${c.closingDay})` : ''}`).join(', ') || 'Cartão Principal, Nubank, Itaú'}`)
    .join(' | ')

  const storeRulesBlock = lockedStoreId
    ? `BLOQUEIO ESTRITO DE PERFIL ATIVO: Este número opera EXCLUSIVAMENTE na unidade "${lockedStoreId}" (${defaultStoreName}). Todo "targetStoreId" e todo "storeId" em "actions" DEVE ser "${lockedStoreId}".`
    : `A loja padrão é "${effectiveStoreId}" (${defaultStoreName}).
Lojas ("storeId"):
- "loja_principal" -> Maná, Maná de Deus, Padaria, Matriz (ou padrão quando não citar outra loja)
- "loja_bogados" -> Bogados
- "loja_bar" -> Bar`

  const systemInstruction = `Você é o Assessor Financeiro Pessoal e Empresarial do sistema "Missões da Loja".
Hoje no Brasil é ${dateISO} (amanhã é ${tomorrowISO}, mês atual ${monthISO}).
${storeRulesBlock}

Cartões cadastrados: ${cardsContext}

Categorias válidas de Cartão ("category"):
- Loja: "fornecedores", "insumos", "embalagens", "equipamentos", "servicos"
- Pessoal / Dia a dia: "mercado", "shopping", "cerveja_lazer" (cerveja, chopp, bebida, barzinho, lazer, festa), "restaurante" (almoço, jantar, lanche, iFood), "combustivel" (gasolina, posto, Uber), "saude" (farmácia, médico), "casa", "outros"

Analise o texto, áudio ou FOTO (cupom fiscal, nota de mercado/shopping, comprovante de maquininha/Pix ou boleto) e retorne APENAS JSON válido:
{
  "transcription": "transcrição fiel do áudio, texto ou resumo do que leu na foto",
  "intent": "launch" | "query" | "set_budget" | "add_bill" | "pay_bill" | "list_bills" | "undo" | "summary" | "help" | "unknown",
  "targetStoreId": "${effectiveStoreId}",
  "querySpec": {
    "question": "pergunta original do usuário (se intent='query')",
    "searchTerms": ["cerveja", "heineken", "chopp"],
    "categoryFilter": "" ,
    "monthKey": "${monthISO}"
  },
  "budgetSpec": {
    "category": "cerveja_lazer" | "shopping" | "mercado" | "restaurante" | "combustivel" | "fornecedores" | "outros",
    "monthlyLimit": 400.00
  },
  "billSpec": {
    "title": "nome do boleto/conta (ex: Boleto Ambev / Conta de Luz)",
    "amount": 850.00,
    "dueDate": "YYYY-MM-DD",
    "category": "boletos" | "fornecedores" | "impostos" | "casa" | "outros",
    "scope": "loja" | "pessoal",
    "recurringMonthly": false
  },
  "actions": [
    {
      "kind": "credit_card",
      "storeId": "${effectiveStoreId}",
      "cardName": "Cartão Principal",
      "category": "cerveja_lazer",
      "scope": "pessoal" | "loja",
      "description": "Cerveja",
      "totalAmount": 12.90,
      "installmentCount": 1,
      "purchaseDate": "${dateISO}",
      "invoiceMonth": "${monthISO}",
      "notes": ""
    },
    {
      "kind": "cash_inflow",
      "storeId": "${effectiveStoreId}",
      "channel": "pix" | "dinheiro" | "debito" | "credito" | "voucher" | "extra",
      "amount": 1200.00,
      "name": "",
      "date": "${dateISO}",
      "mode": "add" | "set"
    },
    {
      "kind": "cash_outflow",
      "storeId": "${effectiveStoreId}",
      "category": "passagem" | "boletos" | "depositos" | "fornecedores" | "insumos" | "manutencao" | "impostos" | "outros",
      "name": "Fornecedor",
      "amount": 200.00,
      "paymentMethod": "pix" | "dinheiro" | "debito",
      "date": "${dateISO}"
    }
  ]
}

Regras cruciais de roteamento ("intent"):
1. PERGUNTAS / CONSULTAS DE GASTOS ("quanto gastei de cerveja?", "quanto gastei no shopping?", "quanto foi de mercado?", "quais meus maiores gastos?", "gastei mais esse mês ou mês passado?", "quanto tenho de parcela mês que vem?") -> use intent = "query" e preencha querySpec (inclua sinônimos úteis em searchTerms e a categoryFilter correspondente se houver!).
2. DEFINIR META / LIMITE ("define limite de cerveja em 400", "meta de shopping 1500 por mês") -> use intent = "set_budget" e preencha budgetSpec.
3. AGENDAR BOLETO / LEMBRETE DE VENCIMENTO ("me lembra dia 10 do boleto X de 500", "hoje vence o boleto de luz de 380", "agenda conta de água dia 15", ou FOTO DE UM BOLETO A VENCER) -> use intent = "add_bill" e preencha billSpec (se disser "todo mês"/"mensal", recurringMonthly = true).
4. DAR BAIXA EM BOLETO AGENDADO ("já paguei o boleto X", "baixa o boleto de luz") -> use intent = "pay_bill" e coloque o nome em billSpec.title.
5. VER BOLETOS / CONTAS A VENCER ("quais boletos vencem?", "o que tem pra pagar essa semana?") -> use intent = "list_bills".
6. FOTO DE CUPOM FISCAL / COMPROVANTE DE COMPRA: se for nota de mercado, shopping, restaurante, posto ou comprovante de cartão avulso de compra, use intent = "launch" com kind = "credit_card" (ou "cash_outflow" se legenda disser que pagou no pix/dinheiro do caixa), extraindo nome do estabelecimento, categoria correta ("mercado", "shopping", "cerveja_lazer", "restaurante", etc.), escopo ("pessoal" para cerveja/shopping/mercado/restaurante/farmácia/casa, ou "loja" para fornecedores/insumos/embalagens) e valor total!
6b. FOTO DE FILIPETA DE FECHAMENTO / RESUMO DE VENDAS DA MAQUININHA STONE OU REDE (ou print do app Stone / app Rede com total vendido do dia): use intent = "launch" gerando um item "cash_inflow" (com mode = "add") para cada modalidade encontrada maior que zero ("credito", "debito", "voucher", "pix") na data do fechamento!
7. "desfazer" / "apaga o último" -> intent = "undo".
8. "resumo" / "saldo" / "fatura geral" -> intent = "summary".
9. "ajuda" / "funções" -> intent = "help".`

  const userParts = []
  if (mediaBase64) {
    userParts.push({
      inlineData: {
        mimeType: mediaMimeType || (mediaKind === 'image' ? 'image/jpeg' : 'audio/ogg'),
        data: mediaBase64
      }
    })
    if (mediaKind === 'image') {
      userParts.push({
        text: textInput
          ? `Analise esta foto junto com a legenda do usuário ("${textInput}") e extraia os dados financeiros conforme o esquema JSON.`
          : 'Analise esta foto de cupom fiscal, comprovante ou boleto e extraia os dados financeiros conforme o esquema JSON.'
      })
    } else {
      userParts.push({ text: 'Transcreva este áudio em português e extraia a intenção/lançamentos conforme o esquema JSON.' })
    }
  } else {
    userParts.push({ text: `Mensagem do usuário: "${textInput}"` })
  }

  return callGeminiJson({ systemInstruction, userParts, geminiApiKey, temperature: 0.1 })
}

// ---------- 2) Consultor IA para Perguntas Livres ("Quanto gastei de cerveja / shopping / mercado...") ----------
async function answerFinancialQuery({ querySpec, textInput, storeId, idToken, geminiApiKey }) {
  const { monthISO, dateISO } = getBrazilNowParts()
  const prevMonth = shiftMonthISO(monthISO, -1)
  const nextMonth = shiftMonthISO(monthISO, 1)
  const storeName = STORE_INFO[storeId]?.shortName || 'Maná de Deus'

  const [creditItems, days, bills, budgets] = await Promise.all([
    fsListCollection(`stores/${storeId}/state/finance_credit_expenses/items`, idToken, 400),
    fsListCollection(`stores/${storeId}/state/finance_days/items`, idToken, 120),
    fsListCollection(`stores/${storeId}/state/finance_bills/items`, idToken, 120),
    fsListCollection(`stores/${storeId}/state/finance_budgets/items`, idToken, 30)
  ])

  const validCredits = creditItems.filter(c => !c.storeId || c.storeId === storeId)
  const curMonthCredits = validCredits.filter(c => c.invoiceMonth === monthISO)
  const prevMonthCredits = validCredits.filter(c => c.invoiceMonth === prevMonth)
  const nextMonthCredits = validCredits.filter(c => c.invoiceMonth === nextMonth)

  // Agrega totais exatos por categoria no mês atual e anterior (para zero erro matemático!)
  const catTotalsCur = {}
  const catTotalsPrev = {}
  curMonthCredits.forEach(c => {
    const k = c.category || 'outros'
    catTotalsCur[k] = Math.round(((catTotalsCur[k] || 0) + (Number(c.amount) || 0)) * 100) / 100
  })
  prevMonthCredits.forEach(c => {
    const k = c.category || 'outros'
    catTotalsPrev[k] = Math.round(((catTotalsPrev[k] || 0) + (Number(c.amount) || 0)) * 100) / 100
  })

  // Saídas do caixa do mês atual
  const curOutflows = []
  days
    .filter(d => (!d.storeId || d.storeId === storeId) && String(d.date || '').startsWith(monthISO))
    .forEach(d => {
      ;(d.outflows || []).forEach(o => {
        curOutflows.push({ date: d.date, category: o.category, name: o.name, amount: Number(o.amount) || 0 })
      })
    })

  // Lista compacta dos lançamentos para o Gemini cruzar palavras específicas (ex: "cerveja", "heineken", "shopping", etc.)
  const compactCurCredits = curMonthCredits.map(c => ({
    d: c.purchaseDate,
    cat: c.category,
    scope: c.scope || 'loja',
    card: c.cardName,
    desc: c.description,
    val: Number(c.amount) || 0,
    parc: c.installmentCount > 1 ? `${c.installmentIndex}/${c.installmentCount}` : '1x'
  }))

  const compactPrevCredits = prevMonthCredits.slice(0, 80).map(c => ({
    d: c.purchaseDate,
    cat: c.category,
    desc: c.description,
    val: Number(c.amount) || 0
  }))

  const budgetMap = {}
  budgets.forEach(b => { if (b.category && b.monthlyLimit > 0) budgetMap[b.category] = Number(b.monthlyLimit) })

  const advisorSystem = `Você é o Assessor Financeiro Pessoal e Empresarial do Thiago no WhatsApp.
Hoje é ${dateISO} (mês atual: ${monthISO}, mês anterior: ${prevMonth}, próximo mês: ${nextMonth}).
Unidade consultada: ${storeName}.

Dados reais do banco de dados:
- Totais exatos de Cartão por Categoria neste mês (${monthISO}): ${JSON.stringify(catTotalsCur)}
- Total geral da fatura deste mês (${monthISO}): ${formatBRL(curMonthCredits.reduce((s, x) => s + (Number(x.amount) || 0), 0))}
- Totais de Cartão por Categoria no mês anterior (${prevMonth}): ${JSON.stringify(catTotalsPrev)}
- Total geral da fatura do mês anterior (${prevMonth}): ${formatBRL(prevMonthCredits.reduce((s, x) => s + (Number(x.amount) || 0), 0))}
- Parcelas já comprometidas para o próximo mês (${nextMonth}): ${formatBRL(nextMonthCredits.reduce((s, x) => s + (Number(x.amount) || 0), 0))} (${nextMonthCredits.length} itens)
- Metas/Limites mensais configurados: ${JSON.stringify(budgetMap)}
- Todos os gastos detalhados no Cartão neste mês (${monthISO}): ${JSON.stringify(compactCurCredits)}
- Gastos no Cartão no mês anterior (${prevMonth}): ${JSON.stringify(compactPrevCredits)}
- Saídas à vista do Caixa neste mês (${monthISO}): ${JSON.stringify(curOutflows.slice(0, 80))}
- Boletos pendentes: ${JSON.stringify(bills.filter(b => b.status !== 'paid').slice(0, 20).map(b => ({ title: b.title, val: b.amount, due: b.dueDate })))}

Responda em JSON: { "reply": "texto formatado para WhatsApp com *negrito* e emojis" }
Regras para montar "reply":
1. Some com 100% de precisão todos os itens que batem com o que o usuário perguntou (por exemplo: se perguntou de cerveja, some itens de cerveja/chopp/bebida/bar; se perguntou de shopping ou mercado, some a categoria e itens correspondentes).
2. Mostre o *Total Exato em R$*, liste cada compra encontrada (data DD/MM, descrição, cartão e valor) e, se houver meta configurada para a categoria, diga quantos % da meta já usou.
3. Seja direto, amigável e organizado como um assessor financeiro de verdade no WhatsApp.`

  const res = await callGeminiJson({
    systemInstruction: advisorSystem,
    userParts: [{ text: `Pergunta do usuário: "${querySpec?.question || textInput}"` }],
    geminiApiKey,
    temperature: 0.15
  })

  return res?.reply || 'Não encontrei lançamentos para essa consulta.'
}

// ---------- 3) Execução de Lançamentos + Checagem Automática de Meta ("Assessor no Pé") ----------
async function executeFinancialActions(actions, defaultStoreId, senderLabel, transcription, idToken, configuredCardsByStore, lockedStoreId = null) {
  const { dateISO, humanBR } = getBrazilNowParts()
  const receipts = []
  const budgetWarnings = []
  const undoRecords = []
  const dayMutationsByKey = new Map()

  for (const act of (actions || [])) {
    const storeId = (lockedStoreId && STORE_INFO[lockedStoreId])
      ? lockedStoreId
      : (STORE_INFO[act.storeId] ? act.storeId : defaultStoreId)
    const storeName = STORE_INFO[storeId].shortName

    if (act.kind === 'credit_card') {
      const totalVal = Math.max(0, Math.round((Number(act.totalAmount) || 0) * 100) / 100)
      if (totalVal <= 0) continue

      const count = Math.max(1, Math.min(48, parseInt(act.installmentCount, 10) || 1))
      const pDate = /^\d{4}-\d{2}-\d{2}$/.test(act.purchaseDate || '') ? act.purchaseDate : dateISO
      const cardName = String(act.cardName || 'Cartão Principal').trim()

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
      const personalCats = ['mercado', 'shopping', 'cerveja_lazer', 'restaurante', 'saude', 'casa']
      const scope = act.scope === 'pessoal' || personalCats.includes(category) ? 'pessoal' : 'loja'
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
          scope,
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
      const catTitle = CREDIT_CATEGORY_LABELS[category] || category
      const scopeBadge = scope === 'pessoal' ? '👤 Pessoal' : `🏪 ${storeName}`
      receipts.push(
        count > 1
          ? `💳 *[${scopeBadge}] ${cardName}* (${catTitle}): ${description} — *${formatBRL(totalVal)}* em *${count}x de ${formatBRL(amounts[0])}*`
          : `💳 *[${scopeBadge}] ${cardName}* (${catTitle}): ${description} — *${formatBRL(totalVal)}* à vista`
      )

      // Checa se existe meta de gastos para essa categoria neste mês
      const budgetDoc = await fsGetDoc(`stores/${storeId}/state/finance_budgets/items/${category}`, idToken)
      if (budgetDoc && Number(budgetDoc.monthlyLimit) > 0) {
        const allCred = await fsListCollection(`stores/${storeId}/state/finance_credit_expenses/items`, idToken, 300)
        const spentCat = allCred
          .filter(x => (!x.storeId || x.storeId === storeId) && x.invoiceMonth === firstMonth && x.category === category)
          .reduce((s, x) => s + (Number(x.amount) || 0), 0)
        const limit = Number(budgetDoc.monthlyLimit)
        const pct = Math.round((spentCat / limit) * 100)
        if (spentCat > limit) {
          budgetWarnings.push(`🚨 *META ESTOURADA (${catTitle}):* Você chegou a *${formatBRL(spentCat)}* no mês ${firstMonth} (limite era ${formatBRL(limit)} — passou *${formatBRL(spentCat - limit)}*)!`)
        } else if (pct >= 80) {
          budgetWarnings.push(`⚠️ *Alerta do Assessor (${catTitle}):* Você já usou *${pct}%* da sua meta mensal (${formatBRL(spentCat)} de ${formatBRL(limit)}).`)
        } else {
          budgetWarnings.push(`🎯 *Meta (${catTitle}):* ${formatBRL(spentCat)} de ${formatBRL(limit)} (${pct}% usado no mês).`)
        }
      }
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
          receipts.push(`🟢 *[${storeName}] Receita Extra (${formatDateBRShort(date)})*: ${name} — *+${formatBRL(item.amount)}*`)
        } else {
          if (item.mode === 'set') inflows[ch] = item.amount
          else inflows[ch] = Math.round((inflows[ch] + item.amount) * 100) / 100
          const chLabel = { pix: 'Pix', dinheiro: 'Dinheiro', credito: 'Crédito', debito: 'Débito', voucher: 'Voucher' }[ch] || ch
          receipts.push(`🟢 *[${storeName}] Entrada ${chLabel} (${formatDateBRShort(date)})*: *+${formatBRL(item.amount)}* (Dia: ${formatBRL(inflows[ch])})`)
        }
      } else if (item.kind === 'cash_outflow') {
        const cat = VALID_OUTFLOW_CATEGORIES.includes(item.category) ? item.category : 'outros'
        const id = 'out_wa_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5)
        const name = String(item.name || 'Saída via WhatsApp').trim()
        const pm = item.paymentMethod || 'pix'
        outflows.push({ id, category: cat, name, amount: item.amount, paymentMethod: pm, notes: `WhatsApp (${senderLabel})` })
        receipts.push(`🔴 *[${storeName}] Saída do Caixa (${formatDateBRShort(date)})*: ${name} — *-${formatBRL(item.amount)}* (${pm.toUpperCase()})`)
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

  return { receipts, budgetWarnings, logId }
}

// ---------- 4) Boletos Agendados & Metas via WhatsApp ----------
async function handleAddBill(billSpec, storeId, senderLabel, transcription, idToken) {
  const { dateISO, humanBR } = getBrazilNowParts()
  const billId = 'bill_wa_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5)
  const title = String(billSpec?.title || 'Boleto Agendado').trim()
  const amount = Math.max(0, Math.round((Number(billSpec?.amount) || 0) * 100) / 100)
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(billSpec?.dueDate || '') ? billSpec.dueDate : dateISO
  const scope = billSpec?.scope === 'pessoal' ? 'pessoal' : 'loja'
  const recurringMonthly = Boolean(billSpec?.recurringMonthly)

  await fsSetDoc(`stores/${storeId}/state/finance_bills/items/${billId}`, {
    id: billId,
    storeId,
    title,
    amount,
    dueDate,
    category: billSpec?.category || 'boletos',
    scope,
    status: 'pending',
    paidAtDate: '',
    recurringMonthly,
    notes: `Agendado via WhatsApp (${senderLabel})`,
    updatedBy: `WhatsApp (${senderLabel})`,
    createdAtHuman: humanBR,
    updatedAtMs: Date.now()
  }, idToken)

  await fsSetDoc(`stores/${storeId}/state/whatsapp_logs/items/walog_${Date.now().toString(36)}`, {
    id: 'walog_' + Date.now().toString(36),
    storeId,
    sender: senderLabel,
    transcription: String(transcription || ''),
    summaryLines: [`🗓️ Boleto agendado: ${title} — ${formatBRL(amount)} (Vencimento: ${formatDateBRShort(dueDate)})`],
    undoRecords: [{ type: 'bill', storeId, billId }],
    undone: false,
    createdAtHuman: humanBR,
    updatedAtMs: Date.now()
  }, idToken)

  return [
    '🗓️ *Boleto / Lembrete Agendado com Sucesso!*',
    `📄 *Descrição:* ${title}`,
    amount > 0 ? `💰 *Valor:* ${formatBRL(amount)}` : null,
    `📅 *Vencimento:* ${formatDateBRShort(dueDate)}${dueDate === dateISO ? ' *(VENCE HOJE! 🔔)*' : ''}`,
    recurringMonthly ? '🔁 *Recorrência:* Mensal automática' : null,
    '',
    '🔔 _O seu aplicativo vai exibir alerta e notificação automática no vencimento!_'
  ].filter(Boolean).join('\n')
}

async function handleListBills(storeId, idToken) {
  const { dateISO } = getBrazilNowParts()
  const storeName = STORE_INFO[storeId]?.shortName || 'Maná de Deus'
  const bills = (await fsListCollection(`stores/${storeId}/state/finance_bills/items`, idToken, 150))
    .filter(b => (!b.storeId || b.storeId === storeId) && b.status !== 'paid')
    .sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')))

  if (bills.length === 0) {
    return `✅ *Nenhum boleto ou conta pendente em ${storeName}!*`
  }

  const total = bills.reduce((s, b) => s + (Number(b.amount) || 0), 0)
  const lines = bills.slice(0, 15).map(b => {
    const statusIcon = b.dueDate < dateISO ? '🚨 ATRASADO' : b.dueDate === dateISO ? '🔔 HOJE' : '🗓️'
    return `${statusIcon} *${formatDateBRShort(b.dueDate)}* — ${b.title}: *${formatBRL(b.amount)}*`
  })

  return [
    `📄 *Boletos & Contas Pendentes (${storeName})*`,
    `━━━━━━━━━━━━━━━━━━━━`,
    ...lines,
    `━━━━━━━━━━━━━━━━━━━━`,
    `💰 *Total a Pagar:* ${formatBRL(total)}`,
    '💡 _Diga "já paguei o boleto X" para dar baixa._'
  ].join('\n')
}

async function handlePayBillByTitle(billSpec, storeId, senderLabel, idToken) {
  const { dateISO, humanBR } = getBrazilNowParts()
  const search = String(billSpec?.title || '').trim().toLowerCase()
  const bills = (await fsListCollection(`stores/${storeId}/state/finance_bills/items`, idToken, 150))
    .filter(b => (!b.storeId || b.storeId === storeId) && b.status !== 'paid')

  const match = bills.find(b => String(b.title || '').toLowerCase().includes(search)) || bills[0]
  if (!match) {
    return 'ℹ️ Não encontrei nenhum boleto pendente com esse nome.'
  }

  await fsSetDoc(`stores/${storeId}/state/finance_bills/items/${match.id}`, {
    ...match,
    status: 'paid',
    paidAtDate: dateISO,
    updatedBy: `WhatsApp (${senderLabel})`,
    updatedAtMs: Date.now()
  }, idToken)

  if (match.recurringMonthly && /^\d{4}-\d{2}-\d{2}$/.test(match.dueDate || '')) {
    const nextMonth = shiftMonthISO(match.dueDate.slice(0, 7), 1)
    const nextId = 'bill_rec_' + Date.now().toString(36)
    await fsSetDoc(`stores/${storeId}/state/finance_bills/items/${nextId}`, {
      ...match,
      id: nextId,
      dueDate: `${nextMonth}-${match.dueDate.slice(8, 10)}`,
      status: 'pending',
      paidAtDate: '',
      createdAtHuman: humanBR,
      updatedAtMs: Date.now()
    }, idToken)
  }

  return `✅ *Baixa realizada!* O boleto *${match.title}* (${formatBRL(match.amount)}) foi marcado como *PAGO* em ${formatDateBRShort(dateISO)}.`
}

async function handleSetBudget(budgetSpec, storeId, idToken) {
  const { monthISO } = getBrazilNowParts()
  const category = VALID_CREDIT_CATEGORIES.includes(budgetSpec?.category) ? budgetSpec.category : 'outros'
  const limit = Math.max(0, Math.round((Number(budgetSpec?.monthlyLimit) || 0) * 100) / 100)
  if (limit <= 0) return '⚠️ Informe um valor válido para a meta mensal.'

  await fsSetDoc(`stores/${storeId}/state/finance_budgets/items/${category}`, {
    id: category,
    storeId,
    category,
    monthlyLimit: limit,
    updatedBy: 'WhatsApp Assessor',
    updatedAtMs: Date.now()
  }, idToken)

  const cred = await fsListCollection(`stores/${storeId}/state/finance_credit_expenses/items`, idToken, 300)
  const spent = cred
    .filter(x => (!x.storeId || x.storeId === storeId) && x.invoiceMonth === monthISO && x.category === category)
    .reduce((s, x) => s + (Number(x.amount) || 0), 0)
  const pct = Math.round((spent / limit) * 100)
  const catLabel = CREDIT_CATEGORY_LABELS[category] || category

  return [
    `🎯 *Meta Mensal Configurada!*`,
    `Categoria: *${catLabel}*`,
    `Limite Mensal: *${formatBRL(limit)}*`,
    `Gasto atual em ${monthISO}: *${formatBRL(spent)}* (${pct}%)`,
    '',
    '_Sempre que você lançar gastos nessa categoria, vou te avisar como está sua meta!_'
  ].join('\n')
}

// ---------- 5) Desfazer Último Lançamento ----------
async function undoLastSenderLaunch(senderLabel, idToken, lockedStoreId = null) {
  const { humanBR } = getBrazilNowParts()
  const allLogs = []
  const allowedStores = (lockedStoreId && STORE_INFO[lockedStoreId]) ? [lockedStoreId] : Object.keys(STORE_INFO)
  for (const sid of allowedStores) {
    const docs = await fsListCollection(`stores/${sid}/state/whatsapp_logs/items`, idToken, 60)
    docs.forEach(d => allLogs.push({ ...d, _sid: sid }))
  }
  const candidates = allLogs
    .filter(l => l.sender === senderLabel && !l.undone && Array.isArray(l.undoRecords) && l.undoRecords.length > 0)
    .sort((a, b) => (Number(b.updatedAtMs) || 0) - (Number(a.updatedAtMs) || 0))

  const target = candidates[0]
  if (!target) return null

  for (const rec of target.undoRecords) {
    if (lockedStoreId && rec.storeId && rec.storeId !== lockedStoreId) continue
    if (rec.type === 'credit_card' && Array.isArray(rec.itemIds)) {
      for (const id of rec.itemIds) {
        await fsDeleteDoc(`stores/${rec.storeId}/state/finance_credit_expenses/items/${id}`, idToken)
      }
    } else if (rec.type === 'bill' && rec.billId) {
      await fsDeleteDoc(`stores/${rec.storeId}/state/finance_bills/items/${rec.billId}`, idToken)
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

// ---------- 6) Resumo Executivo + Boletos do Dia ----------
async function buildStoreSummaryReply(storeId, idToken) {
  const { monthISO, dateISO } = getBrazilNowParts()
  const storeName = STORE_INFO[storeId]?.shortName || 'Maná de Deus'

  const [monthDoc, days, payroll, creditItems, bills] = await Promise.all([
    fsGetDoc(`stores/${storeId}/state/finance_months/items/${monthISO}`, idToken),
    fsListCollection(`stores/${storeId}/state/finance_days/items`, idToken, 200),
    fsListCollection(`stores/${storeId}/state/finance_payroll/items`, idToken, 200),
    fsListCollection(`stores/${storeId}/state/finance_credit_expenses/items`, idToken, 300),
    fsListCollection(`stores/${storeId}/state/finance_bills/items`, idToken, 120)
  ])

  const opening = Number(monthDoc?.openingBalance) || 0
  const mDays = days.filter(d => (!d.storeId || d.storeId === storeId) && String(d.date || '').startsWith(monthISO))
  const mPay = payroll.filter(p => (!p.storeId || p.storeId === storeId) && String(p.date || '').startsWith(monthISO))
  const mCredit = creditItems.filter(c => (!c.storeId || c.storeId === storeId) && c.invoiceMonth === monthISO)
  const dueSoon = bills.filter(b => (!b.storeId || b.storeId === storeId) && b.status !== 'paid' && b.dueDate <= shiftDateISO(dateISO, 2))

  const inflows = mDays.reduce((s, d) => s + (Number(d.totalInflows) || 0), 0)
  const outflows = mDays.reduce((s, d) => s + (Number(d.totalOutflows) || 0), 0)
  const paySum = mPay.reduce((s, p) => s + (Number(p.amount) || 0), 0)
  const balance = opening + inflows - outflows - paySum

  const openCreditLoja = mCredit.filter(c => c.status !== 'paid' && c.scope !== 'pessoal').reduce((s, c) => s + (Number(c.amount) || 0), 0)
  const openCreditPessoal = mCredit.filter(c => c.status !== 'paid' && c.scope === 'pessoal').reduce((s, c) => s + (Number(c.amount) || 0), 0)
  const openCreditTotal = openCreditLoja + openCreditPessoal

  return [
    `📊 *Resumo Assessor — ${storeName} (${monthISO})*`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `💼 *Saldo Atual em Caixa:* ${formatBRL(balance)}`,
    `🟢 Entradas no mês: ${formatBRL(inflows)}`,
    `🔴 Saídas + Folha: ${formatBRL(outflows + paySum)}`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `💳 *Fatura Cartão Total Aberta:* ${formatBRL(openCreditTotal)}`,
    `   • 🏪 Loja: ${formatBRL(openCreditLoja)}`,
    `   • 👤 Pessoal: ${formatBRL(openCreditPessoal)}`,
    `📉 *Caixa Pós-Fatura Loja:* ${formatBRL(balance - openCreditLoja)}`,
    dueSoon.length > 0 ? `━━━━━━━━━━━━━━━━━━━━\n🔔 *Atenção:* ${dueSoon.length} boleto(s) vencendo hoje/próximos dias!` : null
  ].filter(Boolean).join('\n')
}

// ---------- 7) Cron Diário Matinal (08:00 BRT) para Alertar Boletos Vencendo Hoje (Isolado por Unidade) ----------
async function runDailyMorningAlerts({ phoneNumberId, whatsappToken, authorizedPhones }) {
  const telegramToken = process.env.TELEGRAM_BOT_TOKEN || ''
  const hasQr = Boolean((process.env.GREEN_ID_INSTANCE && process.env.GREEN_API_TOKEN) || (process.env.ZAPI_INSTANCE_ID && process.env.ZAPI_TOKEN))
  if (!telegramToken && !hasQr && (!phoneNumberId || !whatsappToken)) return { sent: 0, reason: 'missing_creds' }
  const { dateISO, monthISO, dayNum } = getBrazilNowParts()
  const tomorrowISO = shiftDateISO(dateISO, 1)
  const idToken = await getFirebaseAnonToken()

  const alertsByStore = {}
  let totalAlerts = 0
  for (const [sid, info] of Object.entries(STORE_INFO)) {
    const storeLines = []
    const [bills, cards, creds] = await Promise.all([
      fsListCollection(`stores/${sid}/state/finance_bills/items`, idToken, 150),
      fsListCollection(`stores/${sid}/state/finance_credit_cards/items`, idToken, 50),
      fsListCollection(`stores/${sid}/state/finance_credit_expenses/items`, idToken, 300)
    ])

    bills
      .filter(b => (!b.storeId || b.storeId === sid) && b.status !== 'paid')
      .forEach(b => {
        if (b.dueDate === dateISO) {
          storeLines.push(`🔔 *HOJE VENCE (${info.shortName}):* ${b.title} — *${formatBRL(b.amount)}*`)
        } else if (b.dueDate < dateISO) {
          storeLines.push(`🚨 *VENCIDO (${formatDateBRShort(b.dueDate)} - ${info.shortName}):* ${b.title} — *${formatBRL(b.amount)}*`)
        } else if (b.dueDate === tomorrowISO) {
          storeLines.push(`⏳ *Vence Amanhã (${info.shortName}):* ${b.title} — *${formatBRL(b.amount)}*`)
        }
      })

    cards.forEach(card => {
      if (Number(card.dueDay) === dayNum) {
        const openSum = creds
          .filter(c => c.invoiceMonth === monthISO && c.status !== 'paid' && c.cardName === card.name)
          .reduce((s, c) => s + (Number(c.amount) || 0), 0)
        if (openSum > 0) {
          storeLines.push(`💳 *HOJE VENCE FATURA (${card.name} - ${info.shortName}):* *${formatBRL(openSum)}* em aberto`)
        }
      }
    })

    alertsByStore[sid] = storeLines
    totalAlerts += storeLines.length
  }

  if (totalAlerts === 0) return { sent: 0, alerts: 0 }

  const buildMorningMessage = (lines, storeShort) => [
    `☀️ *Bom dia! Alerta de Vencimentos — ${storeShort} (${formatDateBRShort(dateISO)})*`,
    '',
    ...lines,
    '',
    '💡 _Abra o app ou responda "já paguei o boleto X" quando quitar._'
  ].join('\n')

  let sentCount = 0
  // Envia para chats pareados no Telegram respeitando estritamente a unidade de cada chat
  if (telegramToken) {
    for (const sid of ['loja_principal', 'loja_bogados']) {
      const lines = alertsByStore[sid] || []
      if (lines.length === 0) continue
      const tgAuthDoc = await fsGetDoc(`stores/${sid}/meta/telegram_auth_chats`, idToken)
      const tgChats = Array.isArray(tgAuthDoc?.chatIds) ? tgAuthDoc.chatIds : []
      const msgText = buildMorningMessage(lines, STORE_INFO[sid].shortName)
      for (const cid of tgChats) {
        await sendTelegramMessage(cid, msgText, telegramToken)
        sentCount++
      }
    }
  }

  const rawPhones = String(authorizedPhones || '')
    .split(/[,;\n]+/)
    .map(s => s.trim())
    .filter(Boolean)

  for (const entry of rawPhones) {
    const rawDigits = entry.split(':')[0].replace(/\D/g, '')
    if (rawDigits.length < 8) continue
    const resolved = resolveAuthorizedSender(rawDigits, authorizedPhones, 'loja_principal')
    const targetSid = resolved.lockedStoreId || resolved.defaultStoreId || 'loja_principal'
    const lines = alertsByStore[targetSid] || []
    if (lines.length === 0) continue
    const normalizedDigits = (rawDigits.length === 8 || rawDigits.length === 9) ? `5521${rawDigits}` : (rawDigits.startsWith('55') ? rawDigits : `55${rawDigits}`)
    const msgText = buildMorningMessage(lines, STORE_INFO[targetSid]?.shortName || 'Unidade')
    await sendWhatsAppReply(normalizedDigits, msgText, phoneNumberId, whatsappToken)
    sentCount++
  }

  return { sent: sentCount, alerts: totalAlerts }
}

// ---------- Handler Principal Vercel Serverless ----------
export default async function handler(req, res) {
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
  const expectedWabaId = process.env.WHATSAPP_WABA_ID || '1825456598502641'

  // 0) Cron Matinal de Alertas de Boletos (08:00 BRT)
  if (req.method === 'GET' && req.query?.cron === 'daily_alerts') {
    try {
      const cronRes = await runDailyMorningAlerts({ phoneNumberId, whatsappToken, authorizedPhones })
      return res.status(200).json({ ok: true, cron: cronRes })
    } catch (e) {
      return res.status(200).json({ ok: false, error: e.message })
    }
  }

  // 1) Diagnóstico seguro de saúde (?health=1)
  if (req.method === 'GET' && req.query?.health === '1') {
    const isWildcard = String(authorizedPhones).trim() === '*'
    const authCount = isWildcard ? 'meta_verified' : String(authorizedPhones).split(/[,;\n]+/).map(s => s.trim()).filter(Boolean).length
    const hasGreenQr = Boolean(process.env.GREEN_ID_INSTANCE && process.env.GREEN_API_TOKEN)
    const hasZapiQr = Boolean(process.env.ZAPI_INSTANCE_ID && process.env.ZAPI_TOKEN)
    const hasTelegram = Boolean(process.env.TELEGRAM_BOT_TOKEN)
    return res.status(200).json({
      ok: true,
      version: 'v5.6-store-lock',
      service: 'missoes-whatsapp-cloud-webhook',
      checks: {
        hasGeminiKey: Boolean(geminiApiKey),
        hasTelegram,
        hasGreenQr,
        hasZapiQr,
        hasWhatsappToken: Boolean(whatsappToken),
        hasPhoneNumberId: Boolean(phoneNumberId) || 'auto_from_webhook',
        hasVerifyToken: Boolean(verifyToken),
        hasWebhookSecret: Boolean(webhookUrlSecret),
        authorizedPhonesCount: authCount,
        defaultStoreId: defaultStoreEnv,
        storeLocks: {
          '964396596': 'loja_bogados',
          '964422488': 'loja_principal'
        }
      }
    })
  }

  // 2) Validação Oficial do Webhook da Meta (GET hub.mode=subscribe)
  if (req.method === 'GET') {
    if (webhookUrlSecret && req.query?.secret !== webhookUrlSecret) {
      return res.status(403).json({ error: 'Assinatura de URL do webhook inválida.' })
    }
    const mode = req.query?.['hub.mode']
    const token = req.query?.['hub.verify_token']
    const challenge = req.query?.['hub.challenge']

    if (mode === 'subscribe' && token === verifyToken) {
      return res.status(200).send(challenge)
    }
    return res.status(403).json({ error: 'Verify token inválido ou requisição não reconhecida.' })
  }

  // 3) Recebimento Unificado: Green-API QR Code | Z-API QR Code | Meta Cloud API (POST)
  if (req.method === 'POST') {
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {})

      // Normaliza evento de entrada independente do provedor (Siri iPhone | Telegram | QR Code | Meta)
      const telegramToken = process.env.TELEGRAM_BOT_TOKEN || ''
      const isSiriRequest = req.query?.siri === '1' || body?.source === 'siri'
      let senderPhone = ''
      let replyTarget = ''
      let msgId = ''
      let msgType = ''
      let directText = ''
      let directMediaUrl = ''
      let directMediaMime = ''
      let directBase64 = ''
      let telegramFileId = ''
      let metaMediaId = ''
      let metaPhoneId = phoneNumberId
      let preAuthorized = false
      let preAuthorizedStoreLock = null

      // S) Comando direto da Siri no iPhone (Atalhos / Shortcuts -> Responde em voz na Siri E envia cópia pro Telegram!)
      if (isSiriRequest) {
        if (webhookUrlSecret && req.query?.secret !== webhookUrlSecret && body?.secret !== webhookUrlSecret) {
          return res.status(403).json({ ok: false, speech: 'Chave secreta inválida no atalho da Siri.' })
        }
        preAuthorized = true
        preAuthorizedStoreLock = (body?.storeLock === 'loja_bogados' || req.query?.k === 'bogados2026')
          ? 'loja_bogados'
          : 'loja_principal'
        senderPhone = preAuthorizedStoreLock === 'loja_bogados' ? 'Siri-Bogados' : 'Siri-iPhone'
        replyTarget = 'siri:only'
        msgId = 'siri_' + Date.now()
        if (body?.audioBase64) {
          msgType = 'audio'
          directBase64 = String(body.audioBase64)
          directMediaMime = String(body.mimeType || 'audio/m4a').split(';')[0].trim()
        } else {
          msgType = 'text'
          directText = String(body?.text || req.query?.text || '').trim()
        }
        if (!directText && !directBase64) {
          return res.status(200).json({ ok: false, speech: 'Não ouvi nenhum comando. Tente novamente.' })
        }
      }
      // T) Bot Oficial do Telegram (100% Nuvem, Sem Aparelho Físico, Zero Banimento!)
      else if (body?.update_id !== undefined) {
        if (webhookUrlSecret && req.query?.secret !== webhookUrlSecret) {
          return res.status(403).json({ error: 'Secret inválido no webhook do Telegram.' })
        }
        const tgMsg = body.message || body.edited_message
        if (!tgMsg || !tgMsg.chat) {
          return res.status(200).json({ status: 'ignored_tg_update' })
        }
        const chatId = String(tgMsg.chat.id)
        const rawTxt = String(tgMsg.text || tgMsg.caption || '').trim()
        const tokTemp = await getFirebaseAnonToken()
        const [tgManaDoc, tgBogadosDoc] = await Promise.all([
          fsGetDoc('stores/loja_principal/meta/telegram_auth_chats', tokTemp),
          fsGetDoc('stores/loja_bogados/meta/telegram_auth_chats', tokTemp)
        ])
        const pairedManaChats = Array.isArray(tgManaDoc?.chatIds) ? tgManaDoc.chatIds.map(String) : []
        const pairedBogadosChats = Array.isArray(tgBogadosDoc?.chatIds) ? tgBogadosDoc.chatIds.map(String) : []
        const envChats = String(process.env.TELEGRAM_ALLOWED_CHATS || '').split(/[,;\s]+/).filter(Boolean)

        const isPairedBogados = pairedBogadosChats.includes(chatId)
        const isPairedMana = pairedManaChats.includes(chatId) || envChats.includes(chatId)
        const isPaired = isPairedMana || isPairedBogados
        const activationPassMana = process.env.TELEGRAM_PAIR_CODE || 'mana2026'
        const activationPassBogados = 'bogados2026'

        // Pareamento instantâneo digitando mana2026 (Maná) ou bogados2026 (Bogados)
        if (!isPaired || rawTxt.toLowerCase() === activationPassMana.toLowerCase() || rawTxt.toLowerCase() === activationPassBogados.toLowerCase()) {
          const wantsBogados = rawTxt.toLowerCase().includes(activationPassBogados)
          const wantsMana = rawTxt.toLowerCase().includes(activationPassMana.toLowerCase())
          if (wantsBogados || wantsMana) {
            const targetSid = wantsBogados ? 'loja_bogados' : 'loja_principal'
            const cleanMana = pairedManaChats.filter(id => id !== chatId)
            const cleanBogados = pairedBogadosChats.filter(id => id !== chatId)
            if (wantsBogados) cleanBogados.push(chatId)
            else cleanMana.push(chatId)

            await Promise.all([
              fsSetDoc('stores/loja_principal/meta/telegram_auth_chats', { chatIds: Array.from(new Set(cleanMana)), updatedAtMs: Date.now() }, tokTemp),
              fsSetDoc('stores/loja_bogados/meta/telegram_auth_chats', { chatIds: Array.from(new Set(cleanBogados)), updatedAtMs: Date.now() }, tokTemp)
            ])
            await sendTelegramMessage(
              chatId,
              [
                `✅ *Assessor Conectado — Exclusivo ${STORE_INFO[targetSid].shortName}!*`,
                '',
                `🔒 Este chat agora faz lançamentos e consultas *somente* no perfil *${STORE_INFO[targetSid].shortName}*.`,
                '🎙️ Você já pode mandar *áudios*, *fotos de cupom/boleto*, *lançamentos* ou *perguntas*!'
              ].join('\n'),
              telegramToken
            )
            return res.status(200).json({ status: 'telegram_paired', chatId, storeId: targetSid })
          }
          if (!isPaired) {
            await sendTelegramMessage(
              chatId,
              '🔒 *Assessor Privado.*\nEnvie `mana2026` para vincular ao perfil *Maná de Deus* ou `bogados2026` para vincular ao perfil *Bogados*.',
              telegramToken
            )
            return res.status(200).json({ status: 'telegram_unpaired_prompted' })
          }
        }

        preAuthorizedStoreLock = isPairedBogados ? 'loja_bogados' : 'loja_principal'

        if (rawTxt === '/start') {
          await sendTelegramMessage(
            chatId,
            `🤖 *Assessor Online (${STORE_INFO[preAuthorizedStoreLock].shortName})!* Mande um áudio, foto de nota/boleto ou pergunta.`,
            telegramToken
          )
          return res.status(200).json({ status: 'telegram_start_ack' })
        }

        preAuthorized = true
        senderPhone = `tg_${chatId}`
        replyTarget = `tg:${chatId}`
        msgId = `tg_${tgMsg.message_id}_${chatId}`

        if (tgMsg.voice || tgMsg.audio) {
          msgType = 'audio'
          telegramFileId = (tgMsg.voice || tgMsg.audio).file_id
          directMediaMime = String((tgMsg.voice || tgMsg.audio).mime_type || 'audio/ogg').split(';')[0].trim()
        } else if (Array.isArray(tgMsg.photo) && tgMsg.photo.length > 0) {
          msgType = 'image'
          telegramFileId = tgMsg.photo[tgMsg.photo.length - 1].file_id
          directMediaMime = 'image/jpeg'
          directText = String(tgMsg.caption || '').trim()
        } else if (tgMsg.text) {
          msgType = 'text'
          directText = rawTxt
        } else {
          msgType = 'unsupported'
        }
      }
      // A) Formato Green-API (QR Code Gratuito)
      else if (body?.typeWebhook) {
        const isIncoming = body.typeWebhook === 'incomingMessageReceived'
        // Também permite "conversa consigo mesmo" (chatId === wid), ignorando respostas do próprio bot (\u200B)
        const isSelfChat = body.typeWebhook === 'outgoingMessageReceived' &&
          body?.senderData?.chatId &&
          body?.senderData?.chatId === body?.instanceData?.wid

        if (!isIncoming && !isSelfChat) {
          return res.status(200).json({ status: 'ignored_green_event', type: body.typeWebhook })
        }
        if (webhookUrlSecret && req.query?.secret !== webhookUrlSecret) {
          return res.status(403).json({ error: 'Secret inválido.' })
        }
        const chatStr = String(body?.senderData?.chatId || '')
        if (chatStr.endsWith('@g.us')) {
          return res.status(200).json({ status: 'ignored_group_chat' })
        }

        senderPhone = String(body?.senderData?.sender || chatStr).replace(/@.*$/, '').replace(/\D/g, '')
        replyTarget = chatStr || senderPhone
        msgId = String(body?.idMessage || '')
        const mData = body?.messageData || {}
        const tMsg = mData.typeMessage || ''

        if (tMsg === 'textMessage' || tMsg === 'extendedTextMessage' || tMsg === 'quotedMessage') {
          msgType = 'text'
          directText = String(mData?.textMessageData?.textMessage || mData?.extendedTextMessageData?.text || '').trim()
          // Ignora mensagens enviadas pelo próprio robô (marcadas com zero-width space \u200B)
          if (directText.startsWith('\u200B')) {
            return res.status(200).json({ status: 'ignored_bot_echo' })
          }
        } else if (tMsg === 'audioMessage' || tMsg === 'voiceMessage') {
          msgType = 'audio'
          directMediaUrl = mData?.fileMessageData?.downloadUrl || ''
          directMediaMime = String(mData?.fileMessageData?.mimeType || 'audio/ogg').split(';')[0].trim()
        } else if (tMsg === 'imageMessage') {
          msgType = 'image'
          directMediaUrl = mData?.fileMessageData?.downloadUrl || ''
          directMediaMime = String(mData?.fileMessageData?.mimeType || 'image/jpeg').split(';')[0].trim()
          directText = String(mData?.fileMessageData?.caption || '').trim()
        } else {
          msgType = 'unsupported'
        }
      }
      // B) Formato Z-API (QR Code)
      else if (body?.instanceId && body?.phone) {
        if (webhookUrlSecret && req.query?.secret !== webhookUrlSecret) {
          return res.status(403).json({ error: 'Secret inválido.' })
        }
        if (body.isGroup) return res.status(200).json({ status: 'ignored_group' })
        const rawTxt = String(body?.text?.message || '')
        if (rawTxt.startsWith('\u200B') || (body.fromMe && body.phone !== body.connectedPhone)) {
          return res.status(200).json({ status: 'ignored_zapi_self_or_echo' })
        }
        senderPhone = String(body.phone).replace(/\D/g, '')
        replyTarget = senderPhone
        msgId = String(body.messageId || '')
        if (body.text?.message) {
          msgType = 'text'
          directText = rawTxt.trim()
        } else if (body.audio?.audioUrl) {
          msgType = 'audio'
          directMediaUrl = body.audio.audioUrl
          directMediaMime = String(body.audio.mimeType || 'audio/ogg').split(';')[0].trim()
        } else if (body.image?.imageUrl) {
          msgType = 'image'
          directMediaUrl = body.image.imageUrl
          directMediaMime = String(body.image.mimeType || 'image/jpeg').split(';')[0].trim()
          directText = String(body.image.caption || '').trim()
        } else {
          msgType = 'unsupported'
        }
      }
      // C) Formato Meta Cloud API Oficial
      else {
        const entry = body?.entry?.[0]
        if (webhookUrlSecret && req.query?.secret !== webhookUrlSecret && String(entry?.id || '') !== expectedWabaId) {
          return res.status(403).json({ error: 'Origem de webhook não autorizada.' })
        }
        const change = entry?.changes?.[0]?.value
        const msg = change?.messages?.[0]
        const statusEv = change?.statuses?.[0]
        metaPhoneId = change?.metadata?.phone_number_id || phoneNumberId

        if (!msg) {
          if (statusEv && statusEv.status === 'failed') {
            try {
              const tok = await getFirebaseAnonToken()
              await fsSetDoc(`stores/${defaultStoreEnv}/meta/wa_last_failed_status`, {
                recipient: statusEv.recipient_id || '',
                status: statusEv.status,
                errors: JSON.stringify(statusEv.errors || []),
                atMs: Date.now()
              }, tok)
            } catch {}
          }
          return res.status(200).json({ status: 'ignored_non_message_event' })
        }

        senderPhone = String(msg.from || '').replace(/\D/g, '')
        replyTarget = senderPhone
        msgId = String(msg.id || '')
        if (msg.type === 'text') {
          msgType = 'text'
          directText = String(msg.text?.body || '').trim()
        } else if (msg.type === 'audio' || msg.type === 'voice') {
          msgType = 'audio'
          metaMediaId = msg.audio?.id || msg.voice?.id || ''
        } else if (msg.type === 'image') {
          msgType = 'image'
          metaMediaId = msg.image?.id || ''
          directText = String(msg.image?.caption || '').trim()
        } else {
          msgType = 'unsupported'
        }
      }

      const authCheck = preAuthorized
        ? {
            allowed: true,
            defaultStoreId: preAuthorizedStoreLock || (STORE_INFO[defaultStoreEnv] ? defaultStoreEnv : 'loja_principal'),
            lockedStoreId: preAuthorizedStoreLock || 'loja_principal'
          }
        : resolveAuthorizedSender(senderPhone, authorizedPhones, defaultStoreEnv)
      if (!authCheck.allowed) {
        return res.status(200).json({ status: 'unauthorized_sender' })
      }

      if (!geminiApiKey) {
        await sendWhatsAppReply(replyTarget, '⚠️ Chave GEMINI_API_KEY ausente na Vercel.', metaPhoneId, whatsappToken)
        return res.status(200).json({ status: 'missing_env_keys' })
      }

      const idToken = await getFirebaseAnonToken()

      const safeMsgId = msgId ? msgId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 90) : ''
      const dedupPath = safeMsgId ? `stores/${authCheck.defaultStoreId}/meta/wa_dedup_${safeMsgId}` : ''
      if (dedupPath) {
        const already = await fsGetDoc(dedupPath, idToken)
        if (already && (already.status === 'done' || (already.status === 'processing' && (Date.now() - Number(already.processedAtMs || 0)) < 25000))) {
          return res.status(200).json({ status: 'duplicate_ignored' })
        }
        await fsSetDoc(dedupPath, { status: 'processing', processedAtMs: Date.now(), sender: senderPhone }, idToken)
      }

      let textInput = directText
      let mediaBase64 = ''
      let mediaMimeType = ''
      let mediaKind = ''
      const configuredCardsByStore = {}
      const storeIdsToLoad = authCheck.lockedStoreId ? [authCheck.lockedStoreId] : Object.keys(STORE_INFO)

      const cardsPromise = Promise.all(
        storeIdsToLoad.map(async (sid) => {
          configuredCardsByStore[sid] = await fsListCollection(`stores/${sid}/state/finance_credit_cards/items`, idToken, 50)
        })
      )

      if (msgType === 'text') {
        await cardsPromise
      } else if (msgType === 'audio') {
        if (!directBase64 && !telegramFileId && !directMediaUrl && !metaMediaId) {
          await sendWhatsAppReply(replyTarget, '⚠️ Não consegui ler o áudio enviado.', metaPhoneId, whatsappToken)
          return res.status(200).json({ status: 'empty_audio' })
        }
        const [downloaded] = await Promise.all([
          directBase64
            ? Promise.resolve({ base64: directBase64, mimeType: directMediaMime || 'audio/m4a' })
            : telegramFileId
              ? downloadTelegramFile(telegramFileId, telegramToken, directMediaMime || 'audio/ogg')
              : directMediaUrl
                ? downloadDirectMediaUrl(directMediaUrl, directMediaMime || 'audio/ogg')
                : downloadWhatsAppMedia(metaMediaId, whatsappToken, 'audio/ogg'),
          cardsPromise
        ])
        mediaBase64 = downloaded.base64
        mediaMimeType = downloaded.mimeType
        mediaKind = 'audio'
      } else if (msgType === 'image') {
        if (!telegramFileId && !directMediaUrl && !metaMediaId) {
          await sendWhatsAppReply(replyTarget, '⚠️ Não consegui baixar a foto enviada.', metaPhoneId, whatsappToken)
          return res.status(200).json({ status: 'empty_image' })
        }
        const [downloaded] = await Promise.all([
          telegramFileId
            ? downloadTelegramFile(telegramFileId, telegramToken, 'image/jpeg')
            : directMediaUrl
              ? downloadDirectMediaUrl(directMediaUrl, directMediaMime || 'image/jpeg')
              : downloadWhatsAppMedia(metaMediaId, whatsappToken, 'image/jpeg'),
          cardsPromise
        ])
        mediaBase64 = downloaded.base64
        mediaMimeType = downloaded.mimeType
        mediaKind = 'image'
      } else {
        await sendWhatsAppReply(
          replyTarget,
          '🎙️📸 Envie *áudio*, *texto* ou *foto de cupom/boleto*!\nDigite *ajuda* para ver tudo o que seu Assessor faz.',
          metaPhoneId,
          whatsappToken
        )
        return res.status(200).json({ status: 'unsupported_message_type' })
      }

      const parsed = await interpretWithGemini({
        textInput,
        mediaBase64,
        mediaMimeType,
        mediaKind,
        defaultStoreId: authCheck.defaultStoreId,
        lockedStoreId: authCheck.lockedStoreId,
        configuredCardsByStore,
        geminiApiKey
      })

      const targetStore = authCheck.lockedStoreId || (STORE_INFO[parsed?.targetStoreId] ? parsed.targetStoreId : authCheck.defaultStoreId)
      const markDone = async () => {
        if (dedupPath) await fsSetDoc(dedupPath, { status: 'done', processedAtMs: Date.now(), sender: senderPhone }, idToken)
      }

      // Helper que responde no canal atual + espelha no Telegram da mesma loja quando acionado pela Siri + devolve texto falado para Siri!
      const finishWithReply = async (replyText, jsonMeta = {}) => {
        const waRes = await sendWhatsAppReply(replyTarget, replyText, metaPhoneId, whatsappToken)
        if (isSiriRequest && telegramToken) {
          try {
            const echoSid = authCheck.lockedStoreId || 'loja_principal'
            const tgAuthDoc = await fsGetDoc(`stores/${echoSid}/meta/telegram_auth_chats`, idToken)
            const tgChats = Array.isArray(tgAuthDoc?.chatIds) ? tgAuthDoc.chatIds : []
            const siriEcho = `🎙️ *[Via Siri no iPhone — ${STORE_INFO[echoSid].shortName}]*\n_"${parsed?.transcription || textInput}"_\n\n${replyText}`
            for (const cid of tgChats) {
              await sendTelegramMessage(cid, siriEcho, telegramToken)
            }
          } catch {}
        }
        return res.status(200).json({
          ok: true,
          ...jsonMeta,
          storeId: targetStore,
          waSent: Boolean(waRes?.ok),
          reply: replyText,
          speech: cleanForSiriSpeech(replyText)
        })
      }

      // Bloqueio explícito se um número restrito tentar mandar comando citando a outra loja
      if (authCheck.lockedStoreId && parsed?.intent !== 'help') {
        const forbiddenStore = detectForbiddenCrossStoreMention(
          `${textInput || ''} ${parsed?.transcription || ''}`,
          authCheck.lockedStoreId
        )
        if (forbiddenStore) {
          await markDone()
          const allowedName = STORE_INFO[authCheck.lockedStoreId]?.shortName || authCheck.lockedStoreId
          const blockedName = STORE_INFO[forbiddenStore]?.shortName || forbiddenStore
          return finishWithReply(
            [
              `🔒 *Perfil Exclusivo — ${allowedName}*`,
              '',
              `Este número está autorizado a fazer lançamentos e consultas *somente* no perfil *${allowedName}*.`,
              `Nenhuma movimentação foi feita em *${blockedName}*.`
            ].join('\n'),
            { status: 'blocked_cross_store', lockedStoreId: authCheck.lockedStoreId, attemptedStoreId: forbiddenStore }
          )
        }
      }

      if (parsed?.intent === 'help') {
        await markDone()
        return finishWithReply(
          [
            '🤖 *Seu Assessor Financeiro — Funções Ativas*',
            '',
            '💳 *Lançar Gastos (Pessoal ou Loja):*',
            '• _"Lança 45 de cerveja no cartão"_',
            '• _"Passei 380 em 3x no shopping"_',
            '• _"Entrou 1400 no Pix hoje na Maná"_',
            '',
            '📸 *Foto Inteligente:*',
            '• Envie foto de *cupom fiscal, nota de mercado ou boleto*!',
            '',
            '🔍 *Perguntas ao Assessor:*',
            '• _"Quanto gastei de cerveja esse mês?"_',
            '• _"Quanto foi de shopping e mercado?"_',
            '• _"Gastei mais esse mês ou mês passado?"_',
            '',
            '🎯 *Metas & Boletos:*',
            '• _"Define meu limite de cerveja em 400 reais"_',
            '• _"Me lembra dia 10 que vence o boleto Ambev de 890"_',
            '• _"Quais boletos vencem essa semana?"_',
            '• *resumo* | *desfazer*'
          ].join('\n'),
          { status: 'help_sent' }
        )
      }

      if (parsed?.intent === 'undo') {
        const undone = await undoLastSenderLaunch(senderPhone, idToken, authCheck.lockedStoreId)
        await markDone()
        return finishWithReply(
          !undone
            ? 'ℹ️ Nenhum lançamento recente para desfazer.'
            : `↩️ *Desfeito com sucesso!*\n\nRemovido:\n${(undone.summaryLines || []).join('\n')}`,
          { status: 'undo_processed' }
        )
      }

      if (parsed?.intent === 'summary') {
        const summaryMsg = await buildStoreSummaryReply(targetStore, idToken)
        await markDone()
        return finishWithReply(summaryMsg, { status: 'summary_sent' })
      }

      if (parsed?.intent === 'query') {
        const answer = await answerFinancialQuery({
          querySpec: parsed.querySpec,
          textInput: parsed.transcription || textInput,
          storeId: targetStore,
          idToken,
          geminiApiKey
        })
        const { humanBR } = getBrazilNowParts()
        await fsSetDoc(`stores/${targetStore}/state/whatsapp_logs/items/walog_q_${Date.now().toString(36)}`, {
          id: 'walog_q_' + Date.now().toString(36),
          storeId: targetStore,
          sender: senderPhone,
          transcription: String(parsed.transcription || textInput || ''),
          summaryLines: [`💬 Resposta do Assessor:\n${String(answer).slice(0, 500)}`],
          undoRecords: [],
          undone: false,
          createdAtHuman: humanBR,
          updatedAtMs: Date.now()
        }, idToken)
        await markDone()
        return finishWithReply(answer, { status: 'query_answered' })
      }

      if (parsed?.intent === 'set_budget') {
        const msgBudget = await handleSetBudget(parsed.budgetSpec, targetStore, idToken)
        await markDone()
        return finishWithReply(msgBudget, { status: 'budget_set' })
      }

      if (parsed?.intent === 'add_bill') {
        const msgBill = await handleAddBill(parsed.billSpec, targetStore, senderPhone, parsed.transcription || textInput, idToken)
        await markDone()
        return finishWithReply(msgBill, { status: 'bill_added' })
      }

      if (parsed?.intent === 'list_bills') {
        const msgList = await handleListBills(targetStore, idToken)
        await markDone()
        return finishWithReply(msgList, { status: 'bills_listed' })
      }

      if (parsed?.intent === 'pay_bill') {
        const msgPaid = await handlePayBillByTitle(parsed.billSpec, targetStore, senderPhone, idToken)
        await markDone()
        return finishWithReply(msgPaid, { status: 'bill_paid' })
      }

      if (!Array.isArray(parsed?.actions) || parsed.actions.length === 0) {
        await markDone()
        return finishWithReply(
          `🤔 Entendi: _"${parsed?.transcription || textInput}"_\n\nNão identifiquei valores ou consulta. Diga por exemplo: "Lança 20 reais de pães no cartão".`,
          { status: 'no_actions_extracted' }
        )
      }

      const { receipts, budgetWarnings } = await executeFinancialActions(
        parsed.actions,
        authCheck.defaultStoreId,
        senderPhone,
        parsed.transcription || textInput,
        idToken,
        configuredCardsByStore,
        authCheck.lockedStoreId
      )
      await markDone()

      const replyLines = [
        '✅ *Lançamento Registrado!*',
        mediaKind && parsed.transcription ? `${mediaKind === 'image' ? '📸' : '🎙️'} _"${parsed.transcription}"_` : null,
        '',
        ...receipts,
        ...(budgetWarnings.length > 0 ? ['', ...budgetWarnings] : []),
        '',
        '💡 _Responda *desfazer* se quiser corrigir._'
      ].filter(v => v !== null)

      return finishWithReply(replyLines.join('\n'), { status: 'launched', count: receipts.length })
    } catch (err) {
      console.error('Erro no webhook Assessor WhatsApp:', err)
      try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {})
        const change = body?.entry?.[0]?.changes?.[0]?.value
        const senderPhone = String(change?.messages?.[0]?.from || '').replace(/\D/g, '')
        const metaPhoneId = change?.metadata?.phone_number_id || phoneNumberId
        if (senderPhone && whatsappToken && metaPhoneId) {
          await sendWhatsAppReply(senderPhone, '⚠️ Tive uma instabilidade rápida ao processar sua mensagem. Pode repetir, por favor?', metaPhoneId, whatsappToken)
        }
      } catch {}
      return res.status(200).json({ status: 'error_logged', message: err.message })
    }
  }

  return res.status(405).json({ error: 'Método não permitido' })
}
