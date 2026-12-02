import whatsappHandler from './whatsapp.js'

export default async function siriHandler(req, res) {
  const key = req.query?.k || req.query?.secret || req.body?.k || req.body?.secret || ''
  const validSecret = process.env.WEBHOOK_URL_SECRET || ''
  const validPairMana = process.env.TELEGRAM_PAIR_CODE || 'mana2026'
  const validPairBogados = 'bogados2026'

  if (key !== validPairMana && key !== validPairBogados && (!validSecret || key !== validSecret)) {
    return res.status(403).json({ ok: false, speech: 'Chave de acesso inválida no atalho da Siri.' })
  }
  const storeLock = key === validPairBogados ? 'loja_bogados' : 'loja_principal'

  let extractedText = ''
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body)
      extractedText = parsed?.text || parsed?.q || ''
    } catch {
      extractedText = req.body
    }
  } else if (req.body && typeof req.body === 'object') {
    extractedText = req.body.text || req.body.q || Object.values(req.body)[0] || ''
  }
  if (!extractedText) {
    extractedText = req.query?.text || req.query?.q || ''
  }

  req.method = 'POST'
  req.query = { ...req.query, siri: '1', secret: validSecret }
  req.body = { source: 'siri', secret: validSecret, storeLock, text: String(extractedText || '').trim() }

  return whatsappHandler(req, res)
}
