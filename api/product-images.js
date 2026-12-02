// ============================================================================
// Missões da Loja — Buscador Ultra-Rápido de Imagens de Produtos (/api/product-images)
// Compatível 100% com terminais PDV Android (M11Pro), iPhone e Desktop:
//  - Certificado Google Trust Services (Vercel) na chamada de busca
//  - Imagens servidas direto da CDN global Microsoft (ts*.mm.bing.net - DigiCert Root CA),
//    sem bloqueio de hotlink, sem erro de SSL em Android antigo e fundo limpo 360x360!
// ============================================================================

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7'
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

async function fetchBingProductImages(searchQuery, count = 30) {
  const q = encodeURIComponent(searchQuery.trim())
  const url = `https://www.bing.com/images/async?q=${q}&first=0&count=${count}&adlt=moderate&qft=+filterui:aspect-square`

  const res = await fetch(url, {
    headers: BROWSER_HEADERS,
    signal: AbortSignal.timeout(5500)
  })
  if (!res.ok) return []
  const html = await res.text()

  const results = []
  // Extrai blocos JSON escapados m="{...}" de cada card do Bing Async
  const cardMatches = html.matchAll(/\bm="([^"]+)"/g)
  for (const match of cardMatches) {
    try {
      const jsonStr = decodeHtmlEntities(match[1])
      const meta = JSON.parse(jsonStr)
      const rawThumb = String(meta.turl || '').trim()
      if (!rawThumb.startsWith('https://')) continue

      // Gera URL de alta nitidez (360x360, preenchimento branco limpo c=7) direto na CDN Microsoft
      const cleanBase = rawThumb.split('&')[0]
      const hdCdnUrl = `${cleanBase}&w=360&h=360&c=7&r=0&o=5&pid=1.7`
      const thumbCdnUrl = `${cleanBase}&w=220&h=220&c=7&r=0&o=5&pid=1.7`

      results.push({
        url: hdCdnUrl,
        thumbnail: thumbCdnUrl,
        originalUrl: String(meta.murl || ''),
        title: String(meta.t || meta.desc || searchQuery).replace(/[\uE000-\uF8FF]/g, '').trim()
      })
    } catch {}
  }

  return results
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800')

  if (req.method === 'OPTIONS') {
    return res.status(200).end()
  }

  const rawQuery = String(req.query?.q || '').trim()
  const limit = Math.max(1, Math.min(36, parseInt(req.query?.limit, 10) || 24))

  if (!rawQuery) {
    return res.status(200).json({ ok: true, items: [] })
  }

  try {
    // Busca simultânea: termo focado em embalagem de produto Brasil + termo geral sem filtro quadrado caso haja poucos itens
    const [squareProductHits, generalHits] = await Promise.all([
      fetchBingProductImages(`${rawQuery} produto embalagem`, 28).catch(() => []),
      fetchBingProductImages(`${rawQuery} produto`, 20).catch(() => [])
    ])

    // Se ainda vier pouco (ex: prato pronto de padaria "misto quente", "pão francês"), busca sem sufixo "embalagem"
    let extraHits = []
    if (squareProductHits.length + generalHits.length < 6) {
      const urlPlain = `https://www.bing.com/images/async?q=${encodeURIComponent(rawQuery)}&first=0&count=24&adlt=moderate`
      const rPlain = await fetch(urlPlain, { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(4500) }).catch(() => null)
      if (rPlain && rPlain.ok) {
        const htmlPlain = await rPlain.text()
        for (const m of htmlPlain.matchAll(/\bm="([^"]+)"/g)) {
          try {
            const meta = JSON.parse(decodeHtmlEntities(m[1]))
            if (meta.turl && String(meta.turl).startsWith('https://')) {
              const base = String(meta.turl).split('&')[0]
              extraHits.push({
                url: `${base}&w=360&h=360&c=7&r=0&o=5&pid=1.7`,
                thumbnail: `${base}&w=220&h=220&c=7&r=0&o=5&pid=1.7`,
                title: String(meta.t || rawQuery).replace(/[\uE000-\uF8FF]/g, '').trim()
              })
            }
          } catch {}
        }
      }
    }

    const seen = new Set()
    const unique = []
    for (const item of [...squareProductHits, ...generalHits, ...extraHits]) {
      const idKey = item.url.split('&')[0]
      if (!seen.has(idKey)) {
        seen.add(idKey)
        unique.push({
          url: item.url,
          thumbnail: item.thumbnail,
          title: item.title
        })
      }
      if (unique.length >= limit) break
    }

    return res.status(200).json({
      ok: true,
      query: rawQuery,
      count: unique.length,
      items: unique
    })
  } catch (err) {
    return res.status(200).json({
      ok: false,
      error: err.message,
      items: []
    })
  }
}
