import { localDateISO, localMonthISO } from './financeUtils.js'

const CARD_KEYWORDS = [
  { match: /\bnubank\b/i, name: 'Nubank Empresarial' },
  { match: /\bita[uú]\b/i, name: 'Itaú Empresas' },
  { match: /\bsantander\b/i, name: 'Santander Negócios' },
  { match: /\bbradesco\b/i, name: 'Bradesco Empresarial' },
  { match: /\binter\b/i, name: 'Banco Inter' },
  { match: /\bc6\b/i, name: 'C6 Bank' },
  { match: /\bmercado\s*pago\b/i, name: 'Mercado Pago' },
  { match: /\bcaixa\b/i, name: 'Cartão Caixa' },
  { match: /\bbb\b|\bbanco do brasil\b/i, name: 'Banco do Brasil' }
]

const CREDIT_CAT_RULES = [
  { key: 'cerveja_lazer', scope: 'pessoal', rx: /\b(cerveja|heineken|brahma|skol|antarctica|stella|corona|amstel|chopp|chope|bebida|barzinho|resenha|lazer|cinema|ingresso|show|festa)\b/i },
  { key: 'shopping', scope: 'pessoal', rx: /\b(shopping|roupa|camisa|cal[cç]a|t[eê]nis|sapato|presente|perfume|renner|riachuelo|cea|c&a|zara|nike|adidas|loja)\b/i },
  { key: 'mercado', scope: 'pessoal', rx: /\b(mercado|supermercado|feira|hortifruti|a[cç]ougue|guanabara|mundial|carrefour|extra|prezunic|compras do m[eê]s)\b/i },
  { key: 'restaurante', scope: 'pessoal', rx: /\b(restaurante|ifood|lanche|hamb[uú]rguer|pizza|jantar|almo[cç]o|sushi|churrascaria|delivery)\b/i },
  { key: 'saude', scope: 'pessoal', rx: /\b(farm[aá]cia|rem[eé]dio|drogaria|pacheco|raia|consulta|exame|m[eé]dico|dentista)\b/i },
  { key: 'casa', scope: 'pessoal', rx: /\b(casa|condom[ií]nio|luz de casa|internet de casa|m[oó]vel|eletro)\b/i },
  { key: 'combustivel', scope: 'pessoal', rx: /\b(gasolina|combust[ií]vel|etanol|posto|ipiranga|shell|br|uber|99|ped[aá]gio|estacionamento)\b/i },
  { key: 'fornecedores', scope: 'loja', rx: /\b(mercadoria|estoque|farinha|trigo|ovos|acucar|açúcar|fornecedor|fornecedores|atacad[aã]o|assa[ií]|makro|distribuidora|latic[ií]nios|fribal|ambev)\b/i },
  { key: 'embalagens', scope: 'loja', rx: /\b(embalagem|embalagens|sacola|sacolas|papel|descart[aá]ve|bobina)\b/i },
  { key: 'insumos', scope: 'loja', rx: /\b(insumo|insumos|fermento|manteiga|g[aá]s|padaria)\b/i },
  { key: 'equipamentos', scope: 'loja', rx: /\b(equipamento|equipamentos|forno|freezer|geladeira|balc[aã]o|maquina|máquina|manuten[cç][aã]o|conserto|reparo|pe[cç]a)\b/i },
  { key: 'servicos', scope: 'loja', rx: /\b(imposto|impostos|taxa|das|simples|alvar[aá]|contador|tarifa|anuidade|sistema|internet|marketing|an[uú]ncio)\b/i }
]

const OUTFLOW_CAT_RULES = [
  { key: 'passagem', rx: /\b(passagem|transporte|uber|combust[ií]vel|gasolina|motoboy|frete)\b/i },
  { key: 'boletos', rx: /\b(boleto|boletos|energia|luz|[aá]gua|internet|aluguel|conta de)\b/i },
  { key: 'depositos', rx: /\b(dep[oó]sito|sangria|cofre|envelope)\b/i },
  { key: 'fornecedores', rx: /\b(fornecedor|fornecedores|distribuidora|atacad[aã]o|assa[ií]|latic[ií]nios)\b/i },
  { key: 'insumos', rx: /\b(insumo|embalagem|sacola|g[aá]s|limpeza)\b/i },
  { key: 'manutencao', rx: /\b(manuten[cç][aã]o|conserto|reparo|eletricista)\b/i },
  { key: 'impostos', rx: /\b(imposto|taxa|das|contador)\b/i }
]

function parseBrNumber(raw) {
  if (!raw) return 0
  let s = String(raw).trim().replace(/R\$\s*/gi, '')
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.')
  } else if (s.includes(',')) {
    s = s.replace(',', '.')
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '')
  }
  const n = parseFloat(s)
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0
}

/**
 * Interpreta comandos em linguagem natural (voz ou texto) localmente em milissegundos:
 * - Gastos de Cartão de Crédito (1x ou parcelado)
 * - Entradas / Receitas de vendas (Pix, Dinheiro, Débito, Crédito, Voucher, Extra)
 * - Saídas / Pagamentos do caixa diário
 */
export function parseNaturalFinanceText(rawText, configuredCards = []) {
  const text = String(rawText || '').trim()
  if (!text) return []

  const today = localDateISO()
  const currentMonth = localMonthISO()
  const lower = text.toLowerCase()
  const actions = []

  // Detecta se é compra no cartão de crédito:
  // Ex: "passei 450 em 3x no nubank comprando embalagem", "gastei 180 no cartão itaú com manutenção", "comprei no crédito 600 reais em 4 vezes"
  const mentionsInstallments = /(\d{1,2})\s*(?:x|vezes|parcelas)\b/i.exec(text)
  const mentionsCardBrand = CARD_KEYWORDS.some(k => k.match.test(text)) ||
    (configuredCards || []).some(c => c?.name && text.toLowerCase().includes(c.name.toLowerCase()))
  const mentionsCreditSpend =
    /\b(passei|comprei|gastei|lancei|lan[cç]a|compra|fatura)\b.*\b(cart[aã]o|cr[eé]dito|nubank|ita[uú]|santander|bradesco|inter|c6|parcelad)/i.test(text) ||
    /\bno\s+cart[aã]o\s+de\s+cr[eé]dito\b/i.test(text) ||
    Boolean(mentionsInstallments) ||
    (mentionsCardBrand && !/\b(entrou|recebi|vendas?)\b/i.test(text))

  if (mentionsCreditSpend) {
    // Remove trecho "em 3x" / "3 vezes" antes de extrair o valor principal para não confundir "3" com R$ 3
    const cleanedForAmount = text.replace(/\b(?:em\s+)?\d{1,2}\s*(?:x|vezes|parcelas)\b/gi, ' ')
    const amtMatch = /(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/i.exec(cleanedForAmount)
    const totalAmount = amtMatch ? parseBrNumber(amtMatch[1]) : 0

    if (totalAmount > 0) {
      const installmentCount = mentionsInstallments ? Math.max(1, Math.min(48, parseInt(mentionsInstallments[1], 10))) : 1

      // Identifica cartão configurado ou bandeira conhecida
      let cardName = 'Cartão Principal'
      const customHit = (configuredCards || []).find(c => c?.name && lower.includes(c.name.toLowerCase()))
      if (customHit) {
        cardName = customHit.name
      } else {
        const brandHit = CARD_KEYWORDS.find(k => k.match.test(text))
        if (brandHit) cardName = brandHit.name
      }

      // Identifica categoria e escopo (loja vs pessoal)
      let category = 'outros'
      let scope = /\b(pessoal|minha|meu|casa|shopping|cerveja|mercado)\b/i.test(text) ? 'pessoal' : 'loja'
      const catHit = CREDIT_CAT_RULES.find(r => r.rx.test(text))
      if (catHit) {
        category = catHit.key
        if (catHit.scope === 'pessoal') scope = 'pessoal'
      }

      // Limpa descrição amigável
      let desc = text
        .replace(/^(passei|comprei|gastei|lancei|lança|lanca)\s+/i, '')
        .replace(/(?:R\$\s*)?\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?\s*(?:reais|conto|pila)?/i, '')
        .replace(/\b(?:em\s+)?\d{1,2}\s*(?:x|vezes|parcelas)\b/gi, '')
        .replace(/\b(?:no|pelo|usando o|cart[aã]o|de cr[eé]dito|nubank|ita[uú]|santander|bradesco|inter|c6|empresarial)\b/gi, ' ')
        .replace(/^\s*(de|com|comprando|para|pra|em)\s+/i, '')
        .replace(/\s+/g, ' ')
        .trim()

      if (!desc || desc.length < 3) desc = 'Compra no Cartão'
      desc = desc.charAt(0).toUpperCase() + desc.slice(1)

      actions.push({
        kind: 'credit_card',
        cardName,
        category,
        scope,
        description: desc,
        totalAmount,
        installmentCount,
        purchaseDate: today,
        invoiceMonth: currentMonth
      })
      return actions
    }
  }

  // Detecta múltiplas entradas de canais do caixa (Ex: "Entrou 1200 no pix, 850 no débito e 300 em dinheiro")
  const channelPatterns = [
    { channel: 'pix', label: 'Pix', rx: /(?:(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:reais\s*)?(?:no|de|em|via)?\s*pix|pix\s*(?:de|:)?\s*(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?))/gi },
    { channel: 'debito', label: 'Débito', rx: /(?:(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:reais\s*)?(?:no|de|em)?\s*(?:cart[aã]o\s+de\s+)?d[eé]bito|d[eé]bito\s*(?:de|:)?\s*(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?))/gi },
    { channel: 'credito', label: 'Crédito (Vendas)', rx: /(?:(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:reais\s*)?(?:no|de|em)?\s*cr[eé]dito|cr[eé]dito\s*(?:de|:)?\s*(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?))/gi },
    { channel: 'voucher', label: 'Voucher', rx: /(?:(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:reais\s*)?(?:no|de|em)?\s*(?:voucher|vale|alelo|sodexo|vr|ticket)|(?:voucher|vale|vr|ticket)\s*(?:de|:)?\s*(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?))/gi },
    { channel: 'dinheiro', label: 'Dinheiro', rx: /(?:(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:reais\s*)?(?:no|de|em)?\s*(?:dinheiro|esp[eé]cie)|(?:dinheiro|esp[eé]cie)\s*(?:de|:)?\s*(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?))/gi }
  ]

  const isOutflowPhrase = /\b(paguei|pagamento|sa[ií]da|despesa|boleto|fornecedor|passagem)\b/i.test(text) && !/\b(entrou|vendi|receita|vendas)\b/i.test(text)

  if (!isOutflowPhrase) {
    for (const pat of channelPatterns) {
      let m
      while ((m = pat.rx.exec(text)) !== null) {
        const val = parseBrNumber(m[1] || m[2])
        if (val > 0) {
          actions.push({
            kind: 'cash_inflow',
            channel: pat.channel,
            label: pat.label,
            amount: val,
            date: today
          })
        }
      }
    }
  }

  // Se for saída do caixa (ex: "paguei 220 de fornecedor no pix")
  if (isOutflowPhrase || (actions.length === 0 && /\b(paguei|sa[ií]da|despesa)\b/i.test(text))) {
    const amtMatch = /(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/i.exec(text)
    const val = amtMatch ? parseBrNumber(amtMatch[1]) : 0
    if (val > 0) {
      const catHit = OUTFLOW_CAT_RULES.find(r => r.rx.test(text))
      const category = catHit ? catHit.key : 'outros'
      const pm = /\bpix\b/i.test(text) ? 'pix' : /\bd[eé]bito\b/i.test(text) ? 'debito' : 'dinheiro'
      let desc = text
        .replace(/^(paguei|sa[ií]da|despesa)\s+(de\s+)?/i, '')
        .replace(/(?:R\$\s*)?\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?\s*(?:reais)?/i, '')
        .replace(/\b(no pix|em dinheiro|no d[eé]bito)\b/gi, '')
        .replace(/^\s*(de|com|para|pra)\s+/i, '')
        .replace(/\s+/g, ' ')
        .trim()
      if (!desc) desc = 'Saída de Caixa'
      desc = desc.charAt(0).toUpperCase() + desc.slice(1)

      actions.push({
        kind: 'cash_outflow',
        category,
        name: desc,
        amount: val,
        paymentMethod: pm,
        date: today
      })
      return actions
    }
  }

  // Receita avulsa genérica ("receita de 350 de encomenda")
  if (actions.length === 0 && /\b(entrou|recebi|receita|venda|vendi)\b/i.test(text)) {
    const amtMatch = /(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/i.exec(text)
    const val = amtMatch ? parseBrNumber(amtMatch[1]) : 0
    if (val > 0) {
      actions.push({
        kind: 'cash_inflow',
        channel: 'extra',
        label: 'Receita Extra',
        name: text.slice(0, 60),
        amount: val,
        date: today
      })
    }
  }

  return actions
}
