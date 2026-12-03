// ============================================================================
// Integração Oficial Stone & Rede (Itaú) — API Gestão de Vendas + Conciliação + OCR Filipeta
// Isolado estritamente por loja (loja_principal = Maná | loja_bogados = Bogados)
// ============================================================================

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

// ---------- Autenticação OAuth2 Rede (Tenta Produção -> Fallback Automático Sandbox) ----------
async function getRedeAccessToken(clientId, clientSecret, preferredEnv = 'auto') {
  const cid = String(clientId || '').trim()
  const sec = String(clientSecret || '').trim()
  if (!cid || !sec) {
    throw new Error('Credenciais da Rede (REDE_CLIENT_ID / REDE_CLIENT_SECRET) não configuradas.')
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

  let lastErr = ''
  for (const candidate of bases) {
    try {
      const resp = await fetch(`${candidate.url}/oauth2/token`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: 'grant_type=client_credentials'
      })
      const text = await resp.text()
      let data = {}
      try { data = JSON.parse(text) } catch {}

      if (resp.ok && data.access_token) {
        let scope = data.scope || ''
        try {
          const jwtPayload = JSON.parse(Buffer.from(data.access_token.split('.')[1], 'base64').toString('utf8'))
          scope = jwtPayload.scope || scope
        } catch {}
        return {
          ok: true,
          environment: candidate.env,
          baseUrl: candidate.url,
          accessToken: data.access_token,
          scope
        }
      }
      lastErr = `HTTP ${resp.status} (${candidate.env}): ${text.slice(0, 160)}`
    } catch (err) {
      lastErr = `${candidate.env}: ${err.message}`
    }
  }

  throw new Error(`Falha na autenticação OAuth2 Rede — ${lastErr}`)
}

// ---------- Consulta Vendas na API Gestão de Vendas da Rede ----------
async function fetchRedeSalesByPeriod({ pv, startDate, endDate, clientId, clientSecret }) {
  const cleanPv = String(pv || '').replace(/\D/g, '')
  if (!cleanPv) {
    throw new Error('Informe o Número PV (Filiação Rede) da loja para consultar as vendas.')
  }

  const auth = await getRedeAccessToken(clientId, clientSecret, 'auto')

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
        message:
          'Autenticação OAuth2 da Rede validada com sucesso no Sandbox! Para puxar as vendas reais do seu PV (' +
          cleanPv +
          '), envie o e-mail para ecommerce@userede.com.br pedindo a chave de Produção (enquanto isso, use a aba de Planilha CSV ou Foto da Filipeta ao lado!).',
        rawStatus: resp.status
      }
    }
    throw new Error(payload?.message || `Rede retornou HTTP ${resp.status}: ${rawText.slice(0, 180)}`)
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

function shiftIsoDate(dateISO, deltaDays) {
  const [y, m, d] = String(dateISO).split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays))
  return dt.toISOString().slice(0, 10)
}

function extractXmlTag(block, tagName) {
  const rx = new RegExp(`<${tagName}>([^<]*)</${tagName}>`, 'i')
  const m = block.match(rx)
  return m ? m[1].trim() : ''
}

function mapStoneAccountType(accType = '', brandCode = '') {
  const t = String(accType).toUpperCase().trim()
  if (t === 'PIX') return 'pix'
  if (t === 'VCHR' || t === 'ALIM' || t === 'REFE' || t === 'BNFC') return 'voucher'
  if (t === 'DEBT') return 'debito'
  if (t === 'CRDT') return 'credito'
  return classifyModality(accType, brandCode)
}

// ---------- Consulta Vendas Reais na API Oficial de Conciliação Stone v2 ----------
async function fetchStoneSalesByPeriod({ stoneCode, stoneSecretKey, startDate, endDate }) {
  const sk = String(stoneSecretKey || '').trim()
  if (!sk) {
    throw new Error('Chave STONE_SECRET_KEY não configurada.')
  }
  const cleanCode = String(stoneCode || '').replace(/\D/g, '')
  if (!cleanCode) {
    throw new Error('Digite o Stone Code (9 dígitos) desta loja para puxar as vendas da Stone.')
  }

  const basic = Buffer.from(`${sk}:`).toString('base64')
  const todayISO = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)

  // Na API de Conciliação v2 da Stone, as vendas do dia D normalmente saem no arquivo referenceDate = D+1 (após fechamento noturno) ou D
  const candidateRefDates = new Set()
  let cursor = startDate
  while (cursor <= (endDate || startDate) && candidateRefDates.size < 10) {
    candidateRefDates.add(cursor)
    const nextDay = shiftIsoDate(cursor, 1)
    if (nextDay <= shiftIsoDate(todayISO, 1)) {
      candidateRefDates.add(nextDay)
    }
    cursor = nextDay
  }

  const seenTxKeys = new Set()
  const byDate = {}
  let fetchedFilesCount = 0
  let forbiddenStoneCode = false

  for (const refDate of candidateRefDates) {
    const url = `https://conciliation.stone.com.br/v2/merchant/conciliation-file?affiliationCode=${cleanCode}&referenceDate=${refDate}`
    const resp = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        Authorization: `Basic ${basic}`,
        'x-user-type': 'client',
        'X-Accept-Redirect': 'true',
        Accept: 'application/xml, application/json, text/xml, */*'
      }
    })

    if (resp.status === 401) {
      throw new Error('Chave de conciliação da Stone recusada (401). Verifique se a chave pertence a esta conta.')
    }
    if (resp.status === 403) {
      forbiddenStoneCode = true
      continue
    }
    if (resp.status === 404 || resp.status === 204) {
      continue
    }
    if (!resp.ok) {
      continue
    }

    const xmlText = await resp.text()
    if (!xmlText || (!xmlText.includes('<FinancialTransactions') && !xmlText.includes('<Conciliation'))) {
      continue
    }
    fetchedFilesCount += 1

    // Extrai cada bloco <Transaction>...</Transaction> dentro de <FinancialTransactions>
    const finSectionMatch = xmlText.match(/<FinancialTransactions>([\s\S]*?)<\/FinancialTransactions>/i)
    const finXml = finSectionMatch ? finSectionMatch[1] : xmlText
    const txBlocks = finXml.match(/<Transaction>[\s\S]*?<\/Transaction>/gi) || []

    for (const block of txBlocks) {
      const txKey = extractXmlTag(block, 'AcquirerTransactionKey') || extractXmlTag(block, 'InitiatorTransactionKey')
      if (txKey && seenTxKeys.has(txKey)) continue
      if (txKey) seenTxKeys.add(txKey)

      const rawDt = extractXmlTag(block, 'AuthorizationDateTime') || extractXmlTag(block, 'CaptureDateTime')
      let saleDate = refDate
      if (/^\d{8}/.test(rawDt)) {
        saleDate = `${rawDt.slice(0, 4)}-${rawDt.slice(4, 6)}-${rawDt.slice(6, 8)}`
      }
      if (saleDate < startDate || saleDate > (endDate || startDate)) continue

      const captured = parseFloat(extractXmlTag(block, 'CapturedAmount') || extractXmlTag(block, 'AuthorizedAmount') || '0') || 0
      const canceled = parseFloat(extractXmlTag(block, 'CanceledAmount') || '0') || 0
      const gross = round2(Math.max(0, captured - canceled))
      if (gross <= 0) continue

      // Soma NetAmount das parcelas (<Installment><NetAmount>...</NetAmount></Installment>) se presente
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
    throw new Error(
      `O Stone Code ${cleanCode} não pertence à conta dessa chave Stone (ou cada loja possui sua própria conta Stone). Confira os 9 dígitos do Stone Code desta unidade!`
    )
  }

  return {
    ok: true,
    stoneCode: cleanCode,
    fetchedFilesCount,
    days,
    totalTransactions: seenTxKeys.size,
    note:
      days.length === 0 && startDate >= todayISO
        ? 'A Stone gera o arquivo oficial de conciliação após o fechamento noturno do dia (D+1). Teste puxar a data de ONTEM ou use a Foto da Filipeta para parciais do próprio dia!'
        : ''
  }
}

// ---------- Leitura IA de Foto da Filipeta / Print do App Stone ou Rede ----------
async function parseAcquirerSlipImage({ imageBase64, mimeType = 'image/jpeg', geminiApiKey }) {
  if (!geminiApiKey) throw new Error('GEMINI_API_KEY não configurada na Vercel.')
  const cleanB64 = String(imageBase64 || '').replace(/^data:[^;]+;base64,/, '').trim()
  if (!cleanB64) throw new Error('Imagem vazia.')

  const todayISO = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)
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

  const envRedeClientId = process.env.REDE_CLIENT_ID || ''
  const envRedeClientSecret = process.env.REDE_CLIENT_SECRET || ''
  const envStoneSecret = process.env.STONE_SECRET_KEY || ''
  const geminiApiKey = process.env.GEMINI_API_KEY || ''

  if (req.method === 'GET') {
    if (req.query?.testRede === '1') {
      try {
        const auth = await getRedeAccessToken(envRedeClientId, envRedeClientSecret, 'auto')
        return res.status(200).json({
          ok: true,
          hasRedeEnv: true,
          environment: auth.environment,
          scope: auth.scope
        })
      } catch (e) {
        return res.status(200).json({ ok: false, error: e.message })
      }
    }

    return res.status(200).json({
      ok: true,
      version: 'v5.8-stone-rede',
      hasRedeCredentials: Boolean(envRedeClientId && envRedeClientSecret),
      hasStoneCredentials: Boolean(envStoneSecret),
      hasOcrReader: Boolean(geminiApiKey)
    })
  }

  if (req.method === 'POST') {
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {})
      const action = body.action || ''

      if (action === 'test_rede') {
        const cid = body.clientId || envRedeClientId
        const sec = body.clientSecret || envRedeClientSecret
        const auth = await getRedeAccessToken(cid, sec, 'auto')
        return res.status(200).json({
          ok: true,
          environment: auth.environment,
          scope: auth.scope
        })
      }

      if (action === 'sync_rede') {
        const cid = body.clientId || envRedeClientId
        const sec = body.clientSecret || envRedeClientSecret
        const result = await fetchRedeSalesByPeriod({
          pv: body.pv,
          startDate: body.startDate,
          endDate: body.endDate || body.startDate,
          clientId: cid,
          clientSecret: sec
        })
        return res.status(200).json(result)
      }

      if (action === 'sync_stone') {
        const sk = body.stoneSecretKey || envStoneSecret
        const result = await fetchStoneSalesByPeriod({
          stoneCode: body.stoneCode,
          stoneSecretKey: sk,
          startDate: body.startDate,
          endDate: body.endDate || body.startDate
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
