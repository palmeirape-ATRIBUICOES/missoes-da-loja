// ============================================================================
// Integração Automática 24h Stone & Rede (Itaú) — Conciliação Diária + Refresh ao Entrar
// Isolamento Estrito por Loja:
//   - loja_principal (Maná de Deus) -> STONE_SECRET_KEY_MANA | REDE_CLIENT_ID_MANA / REDE_CLIENT_SECRET_MANA
//   - loja_bogados   (Bogados)      -> STONE_SECRET_KEY_BOGADOS | REDE_CLIENT_ID_BOGADOS / REDE_CLIENT_SECRET_BOGADOS
// ============================================================================

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'missoes-drive'
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || 'AIzaSyDsWJ9VVMSIsQNtifkLVnRNnbzU7favF7s'
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`

const REDE_PROD_BASE = 'https://api.userede.com.br/redelabs'
const REDE_SANDBOX_BASE = 'https://rl7-sandbox-api.useredecloud.com.br'

const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.1-flash-lite'
]

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100
}

function getBrazilNowParts(date = new Date()) {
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
  return {
    dateISO: `${parts.year}-${parts.month}-${parts.day}`,
    timeHM: `${parts.hour}:${parts.minute}`,
    humanBR: `${parts.day}/${parts.month}/${parts.year}, ${parts.hour}:${parts.minute}:${parts.second}`
  }
}

function shiftIsoDate(dateISO, deltaDays) {
  const [y, m, d] = String(dateISO).split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays))
  return dt.toISOString().slice(0, 10)
}

// ---------- Isolamento Estrito de Credenciais por Unidade ----------
export function getStoreAcquirerCredentials(storeId) {
  if (storeId === 'loja_principal') {
    return {
      storeId: 'loja_principal',
      stoneSecretKey: process.env.STONE_SECRET_KEY_MANA || process.env.STONE_SECRET_KEY || '',
      redeClientId: process.env.REDE_CLIENT_ID_MANA || process.env.REDE_CLIENT_ID || '',
      redeClientSecret: process.env.REDE_CLIENT_SECRET_MANA || process.env.REDE_CLIENT_SECRET || '',
      redeUsername: process.env.REDE_USERNAME_MANA || '',
      redePassword: process.env.REDE_PASSWORD_MANA || ''
    }
  }
  if (storeId === 'loja_bogados') {
    return {
      storeId: 'loja_bogados',
      stoneSecretKey: process.env.STONE_SECRET_KEY_BOGADOS || '',
      redeClientId: process.env.REDE_CLIENT_ID_BOGADOS || '',
      redeClientSecret: process.env.REDE_CLIENT_SECRET_BOGADOS || '',
      redeUsername: process.env.REDE_USERNAME_BOGADOS || '',
      redePassword: process.env.REDE_PASSWORD_BOGADOS || ''
    }
  }
  if (storeId === 'loja_bar') {
    return {
      storeId: 'loja_bar',
      stoneSecretKey: process.env.STONE_SECRET_KEY_BAR || '',
      redeClientId: process.env.REDE_CLIENT_ID_BAR || '',
      redeClientSecret: process.env.REDE_CLIENT_SECRET_BAR || '',
      redeUsername: process.env.REDE_USERNAME_BAR || '',
      redePassword: process.env.REDE_PASSWORD_BAR || ''
    }
  }
  return { storeId: storeId || 'unknown', stoneSecretKey: '', redeClientId: '', redeClientSecret: '', redeUsername: '', redePassword: '' }
}

// ---------- Firestore REST Helpers ----------
function jsToFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null }
  if (typeof val === 'boolean') return { booleanValue: val }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' }
    if (Number.isInteger(val)) return { integerValue: String(val) }
    return { doubleValue: val }
  }
  if (typeof val === 'string') return { stringValue: val }
  if (Array.isArray(val)) return { arrayValue: { values: val.map(jsToFirestoreValue) } }
  if (typeof val === 'object') {
    const fields = {}
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = jsToFirestoreValue(v)
    }
    return { mapValue: { fields } }
  }
  return { stringValue: String(val) }
}

function jsToFirestoreFields(obj) {
  const fields = {}
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== undefined) fields[k] = jsToFirestoreValue(v)
  }
  return fields
}

function firestoreValueToJs(fVal) {
  if (!fVal || typeof fVal !== 'object') return null
  if ('stringValue' in fVal) return fVal.stringValue
  if ('integerValue' in fVal) return Number(fVal.integerValue)
  if ('doubleValue' in fVal) return Number(fVal.doubleValue)
  if ('booleanValue' in fVal) return Boolean(fVal.booleanValue)
  if ('timestampValue' in fVal) return fVal.timestampValue
  if ('nullValue' in fVal) return null
  if ('arrayValue' in fVal) return (fVal.arrayValue?.values || []).map(firestoreValueToJs)
  if ('mapValue' in fVal) return firestoreFieldsToJs(fVal.mapValue?.fields || {})
  return null
}

function firestoreFieldsToJs(fields) {
  const out = {}
  for (const [k, v] of Object.entries(fields || {})) {
    out[k] = firestoreValueToJs(v)
  }
  return out
}

async function getFirebaseAnonToken() {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE_API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true })
  })
  if (!res.ok) throw new Error(`Firebase Auth REST erro ${res.status}`)
  const data = await res.json()
  return data.idToken
}

async function fsGetDoc(docPath, idToken) {
  const res = await fetch(`${FIRESTORE_BASE}/${docPath}`, {
    headers: idToken ? { Authorization: `Bearer ${idToken}` } : {}
  })
  if (res.status === 404) return null
  if (!res.ok) return null
  const doc = await res.json()
  const id = doc.name ? doc.name.split('/').pop() : ''
  return { id, ...firestoreFieldsToJs(doc.fields || {}) }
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
    throw new Error(`Firestore write erro (${docPath}): ${res.status} ${txt.slice(0, 120)}`)
  }
}

// ---------- Classificadores de Modalidade ----------
function classifyModality(rawModality = '', rawBrand = '') {
  const s = `${rawModality} ${rawBrand}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

  if (/\bpix\b/.test(s)) return 'pix'
  if (/voucher|beneficio|refeicao|alimentacao|alelo|sodexo|pluxee|ticket|vr\b|ben\b/.test(s)) return 'voucher'
  if (/debit|debito|maestro|visa\s*electron/.test(s)) return 'debito'
  return 'credito'
}

function extractXmlTag(block, tagName) {
  const rx = new RegExp(`<${tagName}>([^<]*)</${tagName}>`, 'i')
  const m = block.match(rx)
  return m ? m[1].trim() : ''
}

function mapStoneAccountType(accType = '', brandCode = '') {
  const t = String(accType).toUpperCase().trim()
  // Tabela Oficial Stone Conciliação v2 (accounttype.md):
  // 1 = Debit | 2 = Credit | 3 = Prepaid Debit | 4 = Prepaid Credit | 5 = Voucher
  if (t === '1' || t === '3' || t === 'DEBT') return 'debito'
  if (t === '2' || t === '4' || t === 'CRDT') return 'credito'
  if (t === '5' || t === 'VCHR' || t === 'ALIM' || t === 'REFE' || t === 'BNFC') return 'voucher'
  if (t === 'PIX' || t === '11') return 'pix'
  return classifyModality(accType, brandCode)
}

// ---------- Autenticação OAuth2 Rede (Suporta client_credentials E password grant de Produção) ----------
async function getRedeAccessToken(clientId, clientSecret, preferredEnv = 'auto', redeUsername = '', redePassword = '') {
  const cid = String(clientId || '').trim()
  const sec = String(clientSecret || '').trim()
  if (!cid || !sec) {
    throw new Error('Credenciais da Rede não configuradas para esta loja.')
  }

  const basic = Buffer.from(`${cid}:${sec}`).toString('base64')
  const bases = preferredEnv === 'sandbox'
    ? [{ env: 'sandbox', url: REDE_SANDBOX_BASE }]
    : preferredEnv === 'production'
      ? [{ env: 'production', url: REDE_PROD_BASE }]
      : [
          { env: 'production', url: REDE_PROD_BASE },
          { env: 'sandbox', url: REDE_SANDBOX_BASE }
        ]

  const tokenAttempts = []
  for (const b of bases) {
    if (redeUsername && redePassword) {
      const pwBody = new URLSearchParams({
        grant_type: 'password',
        username: redeUsername,
        password: redePassword
      }).toString()
      tokenAttempts.push({ ...b, path: '/oauth/token', body: pwBody })
      tokenAttempts.push({ ...b, path: '/oauth2/token', body: pwBody })
    }
    tokenAttempts.push({ ...b, path: '/oauth2/token', body: 'grant_type=client_credentials' })
    tokenAttempts.push({ ...b, path: '/oauth/token', body: 'grant_type=client_credentials' })
  }

  let lastErr = ''
  for (const candidate of tokenAttempts) {
    try {
      const resp = await fetch(`${candidate.url}${candidate.path}`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: candidate.body
      })
      const text = await resp.text()
      let data = {}
      try { data = JSON.parse(text) } catch {}

      if (resp.ok && data.access_token) {
        let scope = data.scope || ''
        try {
          const parts = data.access_token.split('.')
          if (parts.length >= 2) {
            const jwtPayload = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf8'))
            scope = jwtPayload.scope || scope
          }
        } catch {}
        return {
          ok: true,
          environment: candidate.env,
          baseUrl: candidate.url,
          accessToken: data.access_token,
          scope
        }
      }
      lastErr = `HTTP ${resp.status} (${candidate.env})`
    } catch (err) {
      lastErr = `${candidate.env}: ${err.message}`
    }
  }

  throw new Error(`Falha na autenticação OAuth2 Rede — ${lastErr}`)
}

// ---------- Solicitação de Opt-in de Extrato (API Gestão de Acessos da Rede) ----------
async function requestRedeStatementOptIn({ pv, clientId, clientSecret, redeUsername, redePassword }) {
  const cleanPv = String(pv || '').replace(/\D/g, '')
  if (!cleanPv) throw new Error('Informe o Número PV da Rede para enviar o pedido de Opt-in.')

  const auth = await getRedeAccessToken(clientId, clientSecret, 'auto', redeUsername, redePassword)
  if (auth.environment === 'sandbox') {
    return {
      ok: false,
      environment: 'sandbox',
      needsProductionKeys: true,
      message:
        'Suas chaves atuais na Vercel ainda são de Sandbox. Responda o e-mail da Silmara (Atend: 01077355) com os dados preenchidos abaixo; assim que ela enviar as chaves de Produção, clique aqui para disparar o Opt-in no PV ' +
        cleanPv +
        '!'
    }
  }

  const candidateRoutes = [
    '/partner/v1/organizations/requests/features/merchant-statement',
    '/access-management/v1/statement-access-requests',
    '/merchant-statement/v1/access-requests'
  ]

  let lastMsg = ''
  for (const route of candidateRoutes) {
    const resp = await fetch(`${auth.baseUrl}${route}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.accessToken}`,
        'Content-Type': 'application/json; charset=utf-8',
        Accept: 'application/json'
      },
      body: JSON.stringify({ requestCompanyNumber: Number(cleanPv) })
    })
    const txt = await resp.text()
    if (resp.status === 200 || resp.status === 201 || resp.status === 202) {
      let data = {}
      try { data = JSON.parse(txt) } catch {}
      return {
        ok: true,
        environment: auth.environment,
        pv: cleanPv,
        requestId: data.requestId || data.id || '',
        status: data.status || 'PENDING',
        message: `Opt-in enviado com sucesso para o PV ${cleanPv}! Em até 1h, acesse o Portal Rede -> Minha Rede -> PV ${cleanPv} -> Conciliação -> clique em "Compartilhar".`
      }
    }
    lastMsg = `HTTP ${resp.status}: ${txt.slice(0, 180)}`
  }

  throw new Error(`Não foi possível registrar o Opt-in (${lastMsg})`)
}

// ---------- Consulta Vendas Rede (API Gestão de Vendas) ----------
async function fetchRedeSalesByPeriod({ pv, startDate, endDate, clientId, clientSecret, redeUsername = '', redePassword = '' }) {
  const cleanPv = String(pv || '').replace(/\D/g, '')
  if (!cleanPv) {
    throw new Error('Informe o Número PV (Filiação Rede) desta loja.')
  }

  const auth = await getRedeAccessToken(clientId, clientSecret, 'auto', redeUsername, redePassword)
  const params = new URLSearchParams({
    parentCompanyNumber: cleanPv,
    subsidiaries: cleanPv,
    startDate,
    endDate
  })

  const url = `${auth.baseUrl}/merchant-statement/v1/sales?${params.toString()}`
  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${auth.accessToken}`,
      Accept: 'application/json'
    }
  })

  const rawText = await resp.text()
  let payload = {}
  try { payload = JSON.parse(rawText) } catch {}

  if (!resp.ok) {
    if (auth.environment === 'sandbox') {
      return {
        ok: false,
        environment: 'sandbox',
        needsProductionUpgrade: true,
        message: `Chave Rede validada em Sandbox! Assim que a Rede liberar sua chave de Produção para o PV ${cleanPv}, a sincronização automática puxará as vendas reais.`
      }
    }
    throw new Error(payload?.message || `Rede retornou HTTP ${resp.status}`)
  }

  const rawList =
    payload?.content?.transactions ||
    payload?.transactions ||
    payload?.sales ||
    (Array.isArray(payload?.content) ? payload.content : [])

  const byDate = {}
  for (const tx of rawList) {
    const status = String(tx.status || tx.saleStatus || 'APPROVED').toUpperCase()
    if (/CANCEL|DENIED|REJECT|REVERS|ESTORN/.test(status)) continue

    const dt = String(tx.saleDate || tx.movementDate || tx.date || startDate).slice(0, 10)
    const modType = tx?.modality?.type || tx?.modality || tx?.productType || tx?.captureType || ''
    const brand = tx?.brand || tx?.cardBrand || ''
    const bucket = classifyModality(modType, brand)

    const gross = Number(tx.amount ?? tx.grossAmount ?? tx.saleAmount ?? 0) || 0
    const fee = Number(tx.mdrAmount ?? tx.feeAmount ?? tx.discountAmount ?? 0) || 0
    const net = Number(tx.netAmount ?? (gross - fee)) || 0

    if (!byDate[dt]) {
      byDate[dt] = {
        date: dt,
        gross: { credito: 0, debito: 0, voucher: 0, pix: 0 },
        net: { credito: 0, debito: 0, voucher: 0, pix: 0 },
        grossTotal: 0,
        feeTotal: 0,
        netTotal: 0,
        txCount: 0
      }
    }
    byDate[dt].gross[bucket] = round2(byDate[dt].gross[bucket] + gross)
    byDate[dt].net[bucket] = round2(byDate[dt].net[bucket] + net)
    byDate[dt].grossTotal = round2(byDate[dt].grossTotal + gross)
    byDate[dt].feeTotal = round2(byDate[dt].feeTotal + fee)
    byDate[dt].netTotal = round2(byDate[dt].netTotal + net)
    byDate[dt].txCount += 1
  }

  return {
    ok: true,
    environment: auth.environment,
    pv: cleanPv,
    days: Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date)),
    totalTransactions: rawList.length
  }
}

// ---------- Consulta Vendas Stone (API Oficial de Conciliação v2 - Cliente Stone) ----------
async function fetchStoneSalesByPeriod({ stoneCode, stoneSecretKey, startDate, endDate }) {
  const sk = String(stoneSecretKey || '').trim()
  if (!sk) {
    throw new Error('Chave da Stone não configurada para esta loja.')
  }
  const cleanCode = String(stoneCode || '').replace(/\D/g, '')
  if (!cleanCode) {
    throw new Error('Stone Code (9 dígitos) ainda não configurado para esta loja.')
  }

  const basic = Buffer.from(`${sk}:`).toString('base64')
  const { dateISO: todayISO } = getBrazilNowParts()

  // Gera lista de datas AAAAMMDD (na Stone Conciliação, arquivos fecham a partir das 04:00 BRT do dia seguinte)
  const candidateDatesISO = []
  let cursor = startDate
  const finalEnd = endDate || startDate
  while (cursor <= finalEnd && candidateDatesISO.length < 15) {
    if (cursor < todayISO) {
      candidateDatesISO.push(cursor)
    }
    cursor = shiftIsoDate(cursor, 1)
  }

  const seenTxKeys = new Set()
  const byDate = {}
  let fetchedFilesCount = 0
  let forbiddenStoneCode = false
  let before4amLock = false

  const responses = await Promise.all(
    candidateDatesISO.map(async (refDateISO) => {
      const yyyymmdd = refDateISO.replace(/-/g, '')
      try {
        const url = `https://conciliation.stone.com.br/v2/merchant/${cleanCode}/conciliation-file/${yyyymmdd}?layout=XML2_2`
        const resp = await fetch(url, {
          method: 'GET',
          redirect: 'follow',
          headers: {
            Authorization: `Basic ${basic}`,
            'Accept-Encoding': 'gzip',
            'x-user-type': 'client'
          }
        })
        const text = await resp.text()
        return { refDateISO, status: resp.status, ok: resp.ok, text }
      } catch {
        return { refDateISO, status: 0, ok: false, text: '' }
      }
    })
  )

  for (const item of responses) {
    if (item.status === 401) {
      throw new Error('Chave de conciliação da Stone recusada (401).')
    }
    if (item.status === 403) {
      forbiddenStoneCode = true
      continue
    }
    if (item.status === 400 && item.text.includes('04:00')) {
      before4amLock = true
      continue
    }
    if (!item.ok || !item.text) continue
    if (!item.text.includes('<FinancialTransactions') && !item.text.includes('<Conciliation')) continue

    fetchedFilesCount += 1
    const finSectionMatch = item.text.match(/<FinancialTransactions>([\s\S]*?)<\/FinancialTransactions>/i)
    const finXml = finSectionMatch ? finSectionMatch[1] : ''
    const txBlocks = finXml ? (finXml.match(/<Transaction>[\s\S]*?<\/Transaction>/gi) || []) : []

    for (const block of txBlocks) {
      // Conta EXCLUSIVAMENTE vendas capturadas no dia (<Captures>1</Captures>), ignorando liquidações de meses anteriores!
      const capturesFlag = extractXmlTag(block, 'Captures')
      if (capturesFlag !== '1') continue

      const txKey = extractXmlTag(block, 'AcquirerTransactionKey') || extractXmlTag(block, 'InitiatorTransactionKey')
      if (txKey && seenTxKeys.has(txKey)) continue
      if (txKey) seenTxKeys.add(txKey)

      const rawDt = extractXmlTag(block, 'CaptureLocalDateTime') || extractXmlTag(block, 'AuthorizationDateTime')
      let saleDate = item.refDateISO
      if (/^\d{8}/.test(rawDt)) {
        saleDate = `${rawDt.slice(0, 4)}-${rawDt.slice(4, 6)}-${rawDt.slice(6, 8)}`
      }
      if (saleDate < startDate || saleDate > finalEnd) continue

      const captured = parseFloat(extractXmlTag(block, 'CapturedAmount') || extractXmlTag(block, 'AuthorizedAmount') || '0') || 0
      const canceled = parseFloat(extractXmlTag(block, 'CanceledAmount') || '0') || 0
      const gross = round2(Math.max(0, captured - canceled))
      if (gross <= 0) continue

      const instBlocks = block.match(/<Installment>[\s\S]*?<\/Installment>/gi) || []
      let netSum = 0
      for (const ib of instBlocks) {
        netSum += parseFloat(extractXmlTag(ib, 'NetAmount') || '0') || 0
      }
      const net = netSum > 0 ? round2(netSum) : gross
      const fee = round2(Math.max(0, gross - net))

      const accType = extractXmlTag(block, 'AccountType')
      const brandId = extractXmlTag(block, 'BrandId') || extractXmlTag(block, 'Product')
      const bucket = mapStoneAccountType(accType, brandId)

      if (!byDate[saleDate]) {
        byDate[saleDate] = {
          date: saleDate,
          gross: { credito: 0, debito: 0, voucher: 0, pix: 0 },
          net: { credito: 0, debito: 0, voucher: 0, pix: 0 },
          grossTotal: 0,
          feeTotal: 0,
          netTotal: 0,
          txCount: 0
        }
      }

      byDate[saleDate].gross[bucket] = round2(byDate[saleDate].gross[bucket] + gross)
      byDate[saleDate].net[bucket] = round2(byDate[saleDate].net[bucket] + net)
      byDate[saleDate].grossTotal = round2(byDate[saleDate].grossTotal + gross)
      byDate[saleDate].feeTotal = round2(byDate[saleDate].feeTotal + fee)
      byDate[saleDate].netTotal = round2(byDate[saleDate].netTotal + net)
      byDate[saleDate].txCount += 1
    }
  }

  const days = Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date))
  if (days.length === 0 && forbiddenStoneCode && fetchedFilesCount === 0) {
    throw new Error(`O Stone Code ${cleanCode} não pertence à chave configurada desta loja.`)
  }

  return {
    ok: true,
    stoneCode: cleanCode,
    fetchedFilesCount,
    days,
    totalTransactions: seenTxKeys.size,
    note: before4amLock
      ? 'O fechamento de ontem na Stone libera automaticamente às 04:00h da manhã (os dias anteriores já foram conciliados!).'
      : days.length === 0 && startDate >= todayISO
        ? 'A Stone disponibiliza o arquivo fechado a partir das 04:00h da manhã seguinte (nosso robô puxa sozinho às 06:30h e sempre que você abre o app!).'
        : ''
  }
}

// ---------- Motor Idempotente de Conciliação Automática no Firestore ----------
export async function autoReconcileStore({ storeId, lookbackDays = 5, idToken: existingToken = null }) {
  if (!storeId || !['loja_principal', 'loja_bogados', 'loja_bar'].includes(storeId)) {
    return { ok: false, error: 'Loja inválida para conciliação.' }
  }

  const creds = getStoreAcquirerCredentials(storeId)
  const hasAnyEnvCred = Boolean(creds.stoneSecretKey || (creds.redeClientId && creds.redeClientSecret))
  if (!hasAnyEnvCred) {
    return {
      ok: true,
      skipped: true,
      storeId,
      reason: 'no_store_credentials_configured',
      message: 'Aguardando cadastro das chaves próprias desta loja.'
    }
  }

  const idToken = existingToken || (await getFirebaseAnonToken())
  const cfg = (await fsGetDoc(`stores/${storeId}/config/acquirers`, idToken)) || {}
  const stoneCode = String(cfg.stoneCode || '').replace(/\D/g, '')
  const redePv = String(cfg.redePv || '').replace(/\D/g, '')
  const valueMode = cfg.valueMode === 'net' ? 'net' : 'gross'

  if (!stoneCode && !redePv) {
    return {
      ok: true,
      needsIdentifierSetup: true,
      storeId,
      hasStoneKey: Boolean(creds.stoneSecretKey),
      hasRedeKey: Boolean(creds.redeClientId && creds.redeClientSecret),
      message: 'Informe 1 única vez o Stone Code / Nº PV Rede desta loja para ativar a conciliação 100% automática.'
    }
  }

  const { dateISO: todayISO, humanBR, timeHM } = getBrazilNowParts()
  const safeLookback = Math.max(1, Math.min(10, Number(lookbackDays) || 5))
  const startDate = shiftIsoDate(todayISO, -safeLookback)
  const endDate = todayISO

  let stoneRes = null
  let stoneErr = ''
  let redeRes = null
  let redeErr = ''

  await Promise.all([
    (async () => {
      if (creds.stoneSecretKey && stoneCode) {
        try {
          stoneRes = await fetchStoneSalesByPeriod({
            stoneCode,
            stoneSecretKey: creds.stoneSecretKey,
            startDate,
            endDate
          })
        } catch (e) {
          stoneErr = e.message
        }
      }
    })(),
    (async () => {
      if (creds.redeClientId && creds.redeClientSecret && redePv) {
        try {
          redeRes = await fetchRedeSalesByPeriod({
            pv: redePv,
            startDate,
            endDate,
            clientId: creds.redeClientId,
            clientSecret: creds.redeClientSecret,
            redeUsername: creds.redeUsername,
            redePassword: creds.redePassword
          })
          if (redeRes && !redeRes.ok) {
            redeErr = redeRes.environment === 'sandbox' ? 'sandbox_homologated' : (redeRes.message || 'erro_rede')
          }
        } catch (e) {
          redeErr = e.message
        }
      }
    })()
  ])

  const stoneByDate = {}
  for (const d of (stoneRes?.days || [])) stoneByDate[d.date] = d

  const redeByDate = {}
  if (redeRes?.ok) {
    for (const d of (redeRes.days || [])) redeByDate[d.date] = d
  }

  const allDates = Array.from(new Set([...Object.keys(stoneByDate), ...Object.keys(redeByDate)])).sort()
  let updatedDaysCount = 0

  for (const dt of allDates) {
    const docPath = `stores/${storeId}/state/finance_days/items/${dt}`
    const existing = await fsGetDoc(docPath, idToken)
    const prevInf = existing?.inflows || { credito: 0, debito: 0, voucher: 0, pix: 0, dinheiro: 0 }
    const prevAuto = existing?.autoAcquirers || {}
    const prevStone = prevAuto.stone || { credito: 0, debito: 0, voucher: 0, pix: 0 }
    const prevRede = prevAuto.rede || { credito: 0, debito: 0, voucher: 0, pix: 0 }

    const nextAuto = { ...prevAuto }
    if (stoneByDate[dt]) {
      const sb = valueMode === 'net' ? stoneByDate[dt].net : stoneByDate[dt].gross
      nextAuto.stone = {
        ...sb,
        grossTotal: stoneByDate[dt].grossTotal,
        feeTotal: stoneByDate[dt].feeTotal,
        netTotal: stoneByDate[dt].netTotal,
        txCount: stoneByDate[dt].txCount,
        valueMode,
        syncedAtMs: Date.now()
      }
    }
    if (redeByDate[dt]) {
      const rb = valueMode === 'net' ? redeByDate[dt].net : redeByDate[dt].gross
      nextAuto.rede = {
        ...rb,
        grossTotal: redeByDate[dt].grossTotal,
        feeTotal: redeByDate[dt].feeTotal,
        netTotal: redeByDate[dt].netTotal,
        txCount: redeByDate[dt].txCount,
        valueMode,
        syncedAtMs: Date.now()
      }
    }

    const effStone = nextAuto.stone || prevStone
    const effRede = nextAuto.rede || prevRede

    const nextInflows = {
      credito: Number(prevInf.credito) || 0,
      debito: Number(prevInf.debito) || 0,
      voucher: Number(prevInf.voucher) || 0,
      pix: Number(prevInf.pix) || 0,
      dinheiro: Number(prevInf.dinheiro) || 0
    }

    for (const mod of ['credito', 'debito', 'voucher', 'pix']) {
      const manualPart = Math.max(
        0,
        round2((Number(prevInf[mod]) || 0) - (Number(prevStone[mod]) || 0) - (Number(prevRede[mod]) || 0))
      )
      nextInflows[mod] = round2(manualPart + (Number(effStone[mod]) || 0) + (Number(effRede[mod]) || 0))
    }

    const changed = ['credito', 'debito', 'voucher', 'pix'].some(
      m => Math.abs((Number(nextInflows[m]) || 0) - (Number(prevInf[m]) || 0)) >= 0.01
    )

    if (!changed && existing?.autoAcquirers) {
      continue
    }

    const extraInflows = Array.isArray(existing?.extraInflows) ? existing.extraInflows : []
    const outflows = Array.isArray(existing?.outflows) ? existing.outflows : []
    const baseSum = nextInflows.credito + nextInflows.debito + nextInflows.voucher + nextInflows.pix + nextInflows.dinheiro
    const extraSum = extraInflows.reduce((s, x) => s + (Number(x.amount) || 0), 0)
    const totalInflows = round2(baseSum + extraSum)
    const totalOutflows = round2(outflows.reduce((s, x) => s + (Number(x.amount) || 0), 0))
    const netDay = round2(totalInflows - totalOutflows)

    const curNotes = String(existing?.notes || '')
    const autoBadge = '[Auto-Conciliado Stone/Rede]'
    const nextNotes = curNotes.includes(autoBadge) ? curNotes : `${curNotes ? curNotes + ' • ' : ''}${autoBadge}`

    await fsSetDoc(docPath, {
      id: dt,
      storeId,
      date: dt,
      monthKey: dt.slice(0, 7),
      inflows: nextInflows,
      extraInflows,
      outflows,
      autoAcquirers: nextAuto,
      totalInflows,
      totalOutflows,
      netDay,
      notes: nextNotes,
      updatedBy: 'Conciliação Automática',
      updatedAtHuman: humanBR,
      updatedAtMs: Date.now()
    }, idToken)

    updatedDaysCount += 1
  }

  const statusSummary = {
    storeId,
    lastSyncAtMs: Date.now(),
    lastSyncHuman: humanBR,
    lastSyncTimeHM: timeHM,
    updatedDaysCount,
    stoneConfigured: Boolean(creds.stoneSecretKey && stoneCode),
    stoneTxCount: stoneRes?.totalTransactions || 0,
    stoneError: stoneErr || '',
    redeConfigured: Boolean(creds.redeClientId && creds.redeClientSecret && redePv),
    redeTxCount: redeRes?.ok ? (redeRes.totalTransactions || 0) : 0,
    redeStatus: redeErr || (redeRes?.ok ? 'production_ok' : 'idle')
  }

  await fsSetDoc(`stores/${storeId}/meta/acquirer_sync_status`, statusSummary, idToken)
  return { ok: true, ...statusSummary }
}

// ---------- Leitura IA de Foto da Filipeta / Print ----------
async function parseAcquirerSlipImage({ imageBase64, mimeType = 'image/jpeg', geminiApiKey }) {
  if (!geminiApiKey) throw new Error('GEMINI_API_KEY não configurada na Vercel.')
  const cleanB64 = String(imageBase64 || '').replace(/^data:[^;]+;base64,/, '').trim()
  if (!cleanB64) throw new Error('Imagem vazia.')

  const { dateISO: todayISO } = getBrazilNowParts()
  const systemPrompt = `Você é um leitor contábil especialista em comprovantes de fechamento de maquininha (filipeta impressa ou print de tela) da STONE e da REDE (Itaú).
Extraia os totais de vendas por modalidade da imagem e retorne APENAS um JSON válido neste formato exato:
{
  "acquirer": "Stone" | "Rede" | "Maquininha",
  "date": "YYYY-MM-DD",
  "credito": 0.00,
  "debito": 0.00,
  "voucher": 0.00,
  "pix": 0.00,
  "feeTotal": 0.00,
  "summary": "resumo curto do que identificou"
}
Regras:
- Se não houver data visível na imagem, use "${todayISO}".
- Some vendas de Crédito à vista + Crédito parcelado dentro de "credito".
- Some VR, Alelo, Sodexo, Pluxee, Ticket, Alimentação e Refeição dentro de "voucher".
- Use números decimais com ponto (ex: 1450.50). Se uma modalidade não aparecer, retorne 0.`

  let lastErr = ''
  for (const model of GEMINI_MODELS) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiApiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { mimeType, data: cleanB64 } },
                  { text: 'Extraia os valores de fechamento desta maquininha em JSON.' }
                ]
              }
            ],
            generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
          })
        }
      )
      if (!resp.ok) {
        lastErr = `Gemini ${model} HTTP ${resp.status}`
        continue
      }
      const data = await resp.json()
      const parts = data?.candidates?.[0]?.content?.parts || []
      const textPart = [...parts].reverse().find(p => !p.thought && typeof p.text === 'string') || parts[parts.length - 1]
      const cleaned = String(textPart?.text || '').replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim()
      const parsed = JSON.parse(cleaned)
      return {
        ok: true,
        acquirer: parsed.acquirer || 'Maquininha',
        date: /^\d{4}-\d{2}-\d{2}$/.test(parsed.date || '') ? parsed.date : todayISO,
        credito: round2(parsed.credito),
        debito: round2(parsed.debito),
        voucher: round2(parsed.voucher),
        pix: round2(parsed.pix),
        feeTotal: round2(parsed.feeTotal),
        summary: parsed.summary || ''
      }
    } catch (e) {
      lastErr = e.message
    }
  }
  throw new Error(`Não foi possível ler a imagem da maquininha (${lastErr}).`)
}

export default async function acquirersHandler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')

  if (req.method === 'OPTIONS') return res.status(200).end()

  const geminiApiKey = process.env.GEMINI_API_KEY || ''

  // 0) Cron Automático Diário (06:30 BRT) — concilia cada loja isoladamente!
  if (req.method === 'GET' && req.query?.cron === 'daily_reconcile') {
    try {
      const idToken = await getFirebaseAnonToken()
      const results = {}
      for (const sid of ['loja_principal', 'loja_bogados']) {
        results[sid] = await autoReconcileStore({ storeId: sid, lookbackDays: 6, idToken })
      }
      return res.status(200).json({ ok: true, cron: 'daily_reconcile', results })
    } catch (e) {
      return res.status(200).json({ ok: false, error: e.message })
    }
  }

  if (req.method === 'GET') {
    const queryStoreId = req.query?.storeId || 'loja_principal'
    const creds = getStoreAcquirerCredentials(queryStoreId)

    if (req.query?.testRede === '1') {
      if (!creds.redeClientId || !creds.redeClientSecret) {
        return res.status(200).json({ ok: false, hasRedeEnv: false, storeId: queryStoreId })
      }
      try {
        const auth = await getRedeAccessToken(
          creds.redeClientId,
          creds.redeClientSecret,
          'auto',
          creds.redeUsername,
          creds.redePassword
        )
        return res.status(200).json({
          ok: true,
          storeId: queryStoreId,
          hasRedeEnv: true,
          environment: auth.environment,
          scope: auth.scope
        })
      } catch (e) {
        return res.status(200).json({ ok: false, storeId: queryStoreId, error: e.message })
      }
    }

    return res.status(200).json({
      ok: true,
      version: 'v6.1-stone-live',
      storeId: queryStoreId,
      hasRedeCredentials: Boolean(creds.redeClientId && creds.redeClientSecret),
      hasStoneCredentials: Boolean(creds.stoneSecretKey),
      hasOcrReader: Boolean(geminiApiKey)
    })
  }

  if (req.method === 'POST') {
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {})
      const action = body.action || ''
      const storeId = body.storeId || 'loja_principal'
      const creds = getStoreAcquirerCredentials(storeId)

      // Conciliação Automática ao entrar no sistema (ou botão Atualizar Agora)
      if (action === 'auto_reconcile') {
        const result = await autoReconcileStore({
          storeId,
          lookbackDays: body.lookbackDays || 5
        })
        return res.status(200).json(result)
      }

      // Ler configuração salva da loja no Firestore
      if (action === 'get_config') {
        const idToken = await getFirebaseAnonToken()
        const [cfg, syncStatus] = await Promise.all([
          fsGetDoc(`stores/${storeId}/config/acquirers`, idToken),
          fsGetDoc(`stores/${storeId}/meta/acquirer_sync_status`, idToken)
        ])
        return res.status(200).json({
          ok: true,
          storeId,
          hasStoneCredentials: Boolean(creds.stoneSecretKey),
          hasRedeCredentials: Boolean(creds.redeClientId && creds.redeClientSecret),
          config: cfg || { stoneCode: '', redePv: '', valueMode: 'gross', autoSyncEnabled: true },
          syncStatus: syncStatus || null
        })
      }

      // Salvar Stone Code / PV Rede da loja na nuvem e já disparar conciliação imediata!
      if (action === 'save_config') {
        const idToken = await getFirebaseAnonToken()
        const { humanBR } = getBrazilNowParts()
        const cleanStone = String(body.stoneCode || '').replace(/\D/g, '')
        const cleanPv = String(body.redePv || '').replace(/\D/g, '')
        const valueMode = body.valueMode === 'net' ? 'net' : 'gross'
        await fsSetDoc(`stores/${storeId}/config/acquirers`, {
          storeId,
          stoneCode: cleanStone,
          redePv: cleanPv,
          valueMode,
          autoSyncEnabled: true,
          updatedAtHuman: humanBR,
          updatedAtMs: Date.now()
        }, idToken)

        const reconcileRes = await autoReconcileStore({ storeId, lookbackDays: 6, idToken })
        return res.status(200).json({
          ok: true,
          saved: true,
          reconcile: reconcileRes
        })
      }

      if (action === 'rede_optin') {
        const cid = body.clientId || creds.redeClientId
        const sec = body.clientSecret || creds.redeClientSecret
        const result = await requestRedeStatementOptIn({
          pv: body.pv,
          clientId: cid,
          clientSecret: sec,
          redeUsername: creds.redeUsername,
          redePassword: creds.redePassword
        })
        return res.status(200).json(result)
      }

      if (action === 'sync_rede') {
        const cid = body.clientId || creds.redeClientId
        const sec = body.clientSecret || creds.redeClientSecret
        const result = await fetchRedeSalesByPeriod({
          pv: body.pv,
          startDate: body.startDate,
          endDate: body.endDate || body.startDate,
          clientId: cid,
          clientSecret: sec,
          redeUsername: creds.redeUsername,
          redePassword: creds.redePassword
        })
        return res.status(200).json(result)
      }

      if (action === 'sync_stone') {
        const sk = body.stoneSecretKey || creds.stoneSecretKey
        const result = await fetchStoneSalesByPeriod({
          stoneCode: body.stoneCode,
          stoneSecretKey: sk,
          startDate: body.startDate,
          endDate: body.endDate || body.endDate || body.startDate
        })
        return res.status(200).json(result)
      }

      if (action === 'parse_slip') {
        const result = await parseAcquirerSlipImage({
          imageBase64: body.imageBase64,
          mimeType: body.mimeType || 'image/jpeg',
          geminiApiKey
        })
        return res.status(200).json(result)
      }

      return res.status(400).json({ ok: false, error: 'Ação desconhecida em /api/acquirers.' })
    } catch (err) {
      return res.status(200).json({ ok: false, error: err.message || 'Erro ao comunicar com a operadora.' })
    }
  }

  return res.status(405).json({ ok: false, error: 'Método não permitido.' })
}
