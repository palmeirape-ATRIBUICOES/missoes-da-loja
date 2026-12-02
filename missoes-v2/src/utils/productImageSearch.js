/**
 * Buscador de Imagens de Produtos de Alta Compatibilidade (v5.5)
 * 100% compatível com Android WebView (M11Pro POS), iPhone Safari e Desktop:
 * - Zero regex Unicode (\p{L}), zero Promise.allSettled, zero certificados Let's Encrypt bloqueados
 * - Consulta servidor dedicado Vercel (Google Trust Services CA) + imagens CDN Microsoft (mm.bing.net - DigiCert CA)
 */

const PRIMARY_IMAGE_API = 'https://missoes-da-loja.vercel.app/api/product-images'

function fetchJsonWithTimeout(url, timeoutMs) {
  return new Promise(function (resolve) {
    var done = false
    var timer = setTimeout(function () {
      if (!done) {
        done = true
        resolve(null)
      }
    }, timeoutMs || 6500)

    fetch(url)
      .then(function (res) {
        if (!res || !res.ok) return null
        return res.json()
      })
      .then(function (data) {
        if (!done) {
          done = true
          clearTimeout(timer)
          resolve(data)
        }
      })
      .catch(function () {
        if (!done) {
          done = true
          clearTimeout(timer)
          resolve(null)
        }
      })
  })
}

export function simplifyProductQuery(rawQuery) {
  var str = String(rawQuery || '')
  // Remove medidas comuns (5kg, 350ml, 2l, etc.) apenas se sobrar texto útil
  var stripped = str
    .replace(/\b\d+([.,]\d+)?\s*(kg|g|mg|ml|l|lt|lts|un|und|unid|pct|cx|fd|pack)\b/gi, ' ')
    .replace(/[()[\]{}/*+_#$@!?;:|\\^~`"'<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return stripped || str.trim()
}

export async function searchProductImages(queryText, maxResults) {
  var limit = maxResults || 24
  var raw = String(queryText || '').trim()
  if (!raw) return []

  var cleaned = simplifyProductQuery(raw)
  var encoded = encodeURIComponent(cleaned)

  // 1) Se estiver rodando na própria Vercel, tenta rota relativa primeiro; senão vai direto na URL oficial Vercel (Google Trust Services SSL)
  var endpoints = []
  if (typeof window !== 'undefined' && window.location && window.location.hostname.indexOf('vercel.app') !== -1) {
    endpoints.push('/api/product-images?q=' + encoded + '&limit=' + limit)
  }
  endpoints.push(PRIMARY_IMAGE_API + '?q=' + encoded + '&limit=' + limit)

  for (var i = 0; i < endpoints.length; i++) {
    var data = await fetchJsonWithTimeout(endpoints[i], 6500)
    if (data && Array.isArray(data.items) && data.items.length > 0) {
      return data.items.slice(0, limit)
    }
  }

  // 2) Se a busca com marca/peso não trouxe nada, tenta apenas as 2 primeiras palavras principais
  var words = cleaned.split(' ').filter(function (w) { return w.length >= 2 })
  if (words.length > 2) {
    var shortTerm = encodeURIComponent(words.slice(0, 2).join(' '))
    var retryData = await fetchJsonWithTimeout(PRIMARY_IMAGE_API + '?q=' + shortTerm + '&limit=' + limit, 6000)
    if (retryData && Array.isArray(retryData.items) && retryData.items.length > 0) {
      return retryData.items.slice(0, limit)
    }
  }

  return []
}

/**
 * Comprime qualquer foto da câmera ou galeria para ~12-18 KB (300x300 JPEG)
 * evitando estourar o limite de 1 MB do documento Firestore config/products.
 */
export function compressImageFileToDataUrl(file, maxDim, quality) {
  var targetMax = maxDim || 300
  var jpgQuality = quality || 0.82

  return new Promise(function (resolve, reject) {
    if (!file || !file.type || file.type.indexOf('image/') !== 0) {
      reject(new Error('Selecione um arquivo de imagem válido.'))
      return
    }
    var reader = new FileReader()
    reader.onerror = function () { reject(new Error('Erro ao ler imagem.')) }
    reader.onload = function (ev) {
      var img = new Image()
      img.onerror = function () { resolve(ev.target.result) }
      img.onload = function () {
        try {
          var w = img.width || targetMax
          var h = img.height || targetMax
          if (w > targetMax || h > targetMax) {
            if (w > h) {
              h = Math.round((h * targetMax) / w)
              w = targetMax
            } else {
              w = Math.round((w * targetMax) / h)
              h = targetMax
            }
          }
          var canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          var ctx = canvas.getContext('2d')
          // Fundo branco limpo para PNGs transparentes virarem etiquetas nítidas
          ctx.fillStyle = '#FFFFFF'
          ctx.fillRect(0, 0, w, h)
          ctx.drawImage(img, 0, 0, w, h)
          resolve(canvas.toDataURL('image/jpeg', jpgQuality))
        } catch (err) {
          resolve(ev.target.result)
        }
      }
      img.src = ev.target.result
    }
    reader.readAsDataURL(file)
  })
}
