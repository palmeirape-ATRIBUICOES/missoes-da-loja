import { useState, useMemo, useRef } from 'react'
import { useAuth } from '../hooks/useAuth'
import { useStore } from '../hooks/useStore'
import { formatCurrency } from '../utils/constants'
import { getCreditCatMeta, splitInstallmentAmounts, localDateISO } from '../utils/financeUtils'
import { parseNaturalFinanceText } from '../utils/smartFinanceParser'

const Mic = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>
)
const MicOff = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="2" x2="22" y1="2" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" x2="12" y1="19" y2="22"/></svg>
)
const Send = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>
)
const CheckCircle2 = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>
)
const AlertCircle = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>
)
const RotateCcw = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
)
const Copy = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>
)
const Check = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
)
const ExternalLink = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>
)
const Smartphone = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/></svg>
)
const Sparkles = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>
)
const ShieldCheck = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>
)
const Server = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/></svg>
)
const RefreshCw = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>
)
const HelpCircle = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>
)

const ENV_VARS_TEMPLATE = [
  {
    key: 'GEMINI_API_KEY',
    desc: 'Chave gratuita gerada no Google AI Studio (ouve seus áudios em português e extrai os valores).',
    example: 'AIzaSy...'
  },
  {
    key: 'WHATSAPP_TOKEN',
    desc: 'Token de Acesso copiado na tela "Configuração da API" do WhatsApp no Meta for Developers.',
    example: 'EAAG...'
  },
  {
    key: 'WHATSAPP_PHONE_NUMBER_ID',
    desc: 'ID do Número de Telefone (Phone Number ID) do número gratuito fornecido pela própria Meta.',
    example: '104829384756...'
  },
  {
    key: 'WHATSAPP_VERIFY_TOKEN',
    desc: 'Senha simples de verificação para colar também no campo "Verificar token" da Meta.',
    example: 'mana_whatsapp_2026'
  },
  {
    key: 'AUTHORIZED_PHONES',
    desc: 'Números autorizados com isolamento estrito por unidade (ex: 964422488 -> Maná | 964396596 -> Bogados).',
    example: '5521964422488:loja_principal,5521964396596:loja_bogados'
  }
]

export default function WhatsAppAssistantPanel() {
  const { store, storeId } = useAuth()
  const {
    financeDaysAll = [],
    financeCreditCardsAll = [],
    financeCreditExpensesAll = [],
    financeBillsAll = [],
    financeBudgetsAll = [],
    whatsappLogsAll = [],
    saveCreditCardExpense,
    saveFinanceDay,
    saveWhatsappLog,
    undoWhatsappLog
  } = useStore()

  const storeAccent = store?.theme?.accent || '#16a34a'
  const storeShort = store?.shortName || 'Maná de Deus'

  const [subTab, setSubTab] = useState('assistant') // 'assistant' | 'setup'
  const [messageText, setMessageText] = useState('')
  const [isRecording, setIsRecording] = useState(false)
  const [launching, setLaunching] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [copiedKey, setCopiedKey] = useState('')

  // Diagnóstico do servidor Webhook na Vercel
  const [webhookUrl, setWebhookUrl] = useState(() => {
    try { return localStorage.getItem('mdl_wa_webhook_url') || 'https://missoes-da-loja.vercel.app/api/whatsapp' } catch { return 'https://missoes-da-loja.vercel.app/api/whatsapp' }
  })
  const [testingHealth, setTestingHealth] = useState(false)
  const [healthResult, setHealthResult] = useState(null)

  const recognitionRef = useRef(null)

  // Prévia instantânea do que a frase digitada/falada vai lançar
  const previewActions = useMemo(
    () => parseNaturalFinanceText(messageText, financeCreditCardsAll),
    [messageText, financeCreditCardsAll]
  )

  function copyToClipboard(text, tag) {
    navigator.clipboard?.writeText(text)
    setCopiedKey(tag)
    setTimeout(() => setCopiedKey(''), 2000)
  }

  function toggleVoiceRecording() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) {
      setFeedback({ type: 'error', text: 'Seu navegador não suporta ditado direto. Digite a frase ou envie áudio direto pelo WhatsApp conectado!' })
      return
    }

    if (isRecording && recognitionRef.current) {
      recognitionRef.current.stop()
      setIsRecording(false)
      return
    }

    const rec = new SpeechRecognition()
    rec.lang = 'pt-BR'
    rec.continuous = false
    rec.interimResults = true

    rec.onstart = () => {
      setIsRecording(true)
      setFeedback(null)
    }
    rec.onresult = (event) => {
      let transcript = ''
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript
      }
      setMessageText(transcript)
    }
    rec.onerror = () => {
      setIsRecording(false)
    }
    rec.onend = () => {
      setIsRecording(false)
    }

    recognitionRef.current = rec
    rec.start()
  }

  async function handleExecuteQuickLaunch(e) {
    if (e) e.preventDefault()
    const raw = messageText.trim()
    if (!raw) return

    // Se for uma PERGUNTA ao Assessor (ex: "quanto gastei de cerveja?", "quanto foi de shopping?", "resumo")
    const isQuestion = /\?|\b(quanto|quais|qual|como t[aá]|resumo|saldo|fatura|boletos?)\b/i.test(raw) && previewActions.length === 0
    if (isQuestion) {
      const monthISO = localDateISO().slice(0, 7)
      const monthItems = (financeCreditExpensesAll || []).filter(x => x.invoiceMonth === monthISO)
      const qLower = raw.toLowerCase()
      const catRules = [
        { key: 'cerveja_lazer', label: '🍺 Cerveja, Bar & Lazer', rx: /cerveja|chopp|bar|bebida|lazer|heineken|brahma/i },
        { key: 'shopping', label: '🛍️ Shopping & Roupas', rx: /shopping|roupa|t[eê]nis|presente/i },
        { key: 'mercado', label: '🛒 Mercado', rx: /mercado|supermercado|feira/i },
        { key: 'combustivel', label: '⛽ Combustível & Uber', rx: /gasolina|combust[ií]vel|posto|uber/i },
        { key: 'restaurante', label: '🍽️ Restaurante & iFood', rx: /restaurante|ifood|lanche|pizza/i },
        { key: 'fornecedores', label: '🚚 Fornecedores', rx: /fornecedor|mercadoria/i }
      ]
      const hitCat = catRules.find(r => r.rx.test(qLower))
      if (hitCat) {
        const matches = monthItems.filter(x => x.category === hitCat.key || hitCat.rx.test(`${x.description || ''} ${x.notes || ''}`))
        const sum = matches.reduce((s, x) => s + (Number(x.amount) || 0), 0)
        const budget = (financeBudgetsAll || []).find(b => b.category === hitCat.key)
        const budgetTxt = budget?.monthlyLimit > 0 ? ` (${Math.round((sum / budget.monthlyLimit) * 100)}% da meta de ${formatCurrency(budget.monthlyLimit)})` : ''
        setFeedback({
          type: 'success',
          text: `${hitCat.label} em ${monthISO}: ${formatCurrency(sum)} em ${matches.length} lançamento(s)${budgetTxt}.`
        })
      } else {
        const totalOpen = monthItems.filter(x => x.status !== 'paid').reduce((s, x) => s + (Number(x.amount) || 0), 0)
        const pendingBills = (financeBillsAll || []).filter(b => b.status !== 'paid').length
        setFeedback({
          type: 'success',
          text: `📊 Resumo ${storeShort} (${monthISO}): Fatura aberta no cartão = ${formatCurrency(totalOpen)} (${monthItems.length} itens) • ${pendingBills} boleto(s) pendente(s).`
        })
      }
      setMessageText('')
      return
    }

    if (previewActions.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Diga um lançamento ("Passei 45 de cerveja no cartão") ou faça uma pergunta ("Quanto gastei de cerveja?").'
      })
      return
    }

    setLaunching(true)
    setFeedback(null)
    try {
      const summaryLines = []
      const undoRecords = []
      const today = localDateISO()

      // Agrupa lançamentos de caixa do dia
      const cashActions = previewActions.filter(a => a.kind === 'cash_inflow' || a.kind === 'cash_outflow')
      const creditActions = previewActions.filter(a => a.kind === 'credit_card')

      for (const act of creditActions) {
        const createdIds = await saveCreditCardExpense({
          purchaseDate: act.purchaseDate || today,
          invoiceMonth: act.invoiceMonth || today.slice(0, 7),
          cardName: act.cardName,
          category: act.category,
          description: act.description,
          totalPurchaseAmount: act.totalAmount,
          amount: act.totalAmount,
          installmentCount: act.installmentCount,
          status: 'open',
          notes: 'Lançado via Assistente Rápido (Voz/Texto)'
        })
        const parts = splitInstallmentAmounts(act.totalAmount, act.installmentCount)
        undoRecords.push({ type: 'credit_card', storeId, itemIds: createdIds })
        summaryLines.push(
          act.installmentCount > 1
            ? `💳 Cartão (${act.cardName}): ${act.description} — ${formatCurrency(act.totalAmount)} em ${act.installmentCount}x de ${formatCurrency(parts[0])}`
            : `💳 Cartão (${act.cardName}): ${act.description} — ${formatCurrency(act.totalAmount)} à vista`
        )
      }

      if (cashActions.length > 0) {
        const existingDay = financeDaysAll.find(d => d.date === today)
        const prevSnapshot = existingDay
          ? {
              existed: true,
              inflows: { ...(existingDay.inflows || { credito: 0, debito: 0, voucher: 0, pix: 0, dinheiro: 0 }) },
              extraInflows: [...(existingDay.extraInflows || [])],
              outflows: [...(existingDay.outflows || [])],
              notes: existingDay.notes || ''
            }
          : { existed: false }

        const inflows = {
          credito: Number(existingDay?.inflows?.credito) || 0,
          debito: Number(existingDay?.inflows?.debito) || 0,
          voucher: Number(existingDay?.inflows?.voucher) || 0,
          pix: Number(existingDay?.inflows?.pix) || 0,
          dinheiro: Number(existingDay?.inflows?.dinheiro) || 0
        }
        const extraInflows = [...(existingDay?.extraInflows || [])]
        const outflows = [...(existingDay?.outflows || [])]

        for (const item of cashActions) {
          if (item.kind === 'cash_inflow') {
            if (item.channel === 'extra') {
              extraInflows.push({
                id: 'in_va_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
                name: item.name || 'Receita Extra',
                amount: item.amount,
                notes: 'Assistente Voz/Texto'
              })
              summaryLines.push(`🟢 Receita Extra: +${formatCurrency(item.amount)}`)
            } else {
              inflows[item.channel] = Math.round((inflows[item.channel] + item.amount) * 100) / 100
              summaryLines.push(`🟢 Entrada ${item.label || item.channel}: +${formatCurrency(item.amount)}`)
            }
          } else if (item.kind === 'cash_outflow') {
            outflows.push({
              id: 'out_va_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
              category: item.category || 'outros',
              name: item.name || 'Saída',
              amount: item.amount,
              paymentMethod: item.paymentMethod || 'pix',
              notes: 'Assistente Voz/Texto'
            })
            summaryLines.push(`🔴 Saída (${item.name}): -${formatCurrency(item.amount)}`)
          }
        }

        await saveFinanceDay({
          date: today,
          inflows,
          extraInflows,
          outflows,
          notes: existingDay?.notes || ''
        })
        undoRecords.push({ type: 'finance_day', storeId, date: today, prevSnapshot })
      }

      await saveWhatsappLog({
        sender: 'App (Voz/Texto)',
        transcription: messageText.trim(),
        summaryLines,
        undoRecords
      })

      setMessageText('')
      setFeedback({ type: 'success', text: `Lançado com sucesso em ${storeShort}!` })
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Erro ao registrar lançamento.' })
    } finally {
      setLaunching(false)
    }
  }

  async function handleTestWebhookHealth() {
    const cleanUrl = webhookUrl.trim().replace(/\?.*$/, '')
    if (!cleanUrl) return
    try { localStorage.setItem('mdl_wa_webhook_url', cleanUrl) } catch {}
    setTestingHealth(true)
    setHealthResult(null)
    try {
      const res = await fetch(`${cleanUrl}?health=1`)
      if (!res.ok) throw new Error(`HTTP ${res.status} — Verifique se a URL termina em /api/whatsapp e se o deploy na Vercel foi concluído.`)
      const json = await res.json()
      setHealthResult({ ok: true, data: json })
    } catch (err) {
      setHealthResult({ ok: false, error: err.message || 'Não foi possível conectar ao servidor.' })
    } finally {
      setTestingHealth(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Cabeçalho estilo WhatsApp Business */}
      <div className="rounded-2xl bg-gradient-to-r from-emerald-600 via-green-600 to-teal-700 text-white p-5 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur flex items-center justify-center text-2xl shrink-0">
              📲
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">
                  WhatsApp Oficial & Comando de Voz IA
                </h2>
                <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/20">
                  Unidade: {storeShort}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-emerald-50 mt-1">
                Envie áudios ou textos no WhatsApp (ou fale direto aqui) para lançar compras no <strong>Cartão de Crédito</strong> e <strong>Receitas/Saídas no Caixa</strong>.
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-2.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-black/25 px-2.5 py-1 rounded-lg">
                  🔒 (21) 96442-2488 → Somente Maná de Deus
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold bg-black/25 px-2.5 py-1 rounded-lg">
                  🔒 (21) 96439-6596 → Somente Bogados
                </span>
              </div>
            </div>
          </div>

          <div className="flex bg-black/20 p-1 rounded-xl self-start sm:self-center">
            <button
              type="button"
              onClick={() => setSubTab('assistant')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                subTab === 'assistant' ? 'bg-white text-emerald-800 shadow' : 'text-white/90 hover:text-white'
              }`}
            >
              🎙️ Voz & Histórico ({whatsappLogsAll.filter(l => !l.undone).length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('setup')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                subTab === 'setup' ? 'bg-white text-emerald-800 shadow' : 'text-white/90 hover:text-white'
              }`}
            >
              ⚙️ Conectar Meta API
            </button>
          </div>
        </div>
      </div>

      {subTab === 'assistant' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Lançador Rápido Estilo WhatsApp (Voz + Texto) */}
          <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
            <div className="px-4 py-3.5 bg-emerald-50 border-b border-emerald-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                <span className="text-sm font-extrabold text-emerald-950">
                  Lançamento Instantâneo por Voz ou Frase
                </span>
              </div>
              <span className="text-[11px] font-semibold text-emerald-700">
                Caixa & Cartão • {storeShort}
              </span>
            </div>

            <div className="p-4 space-y-4 flex-1 flex flex-col justify-between bg-[#efeae2]/45">
              {/* Exemplos clicáveis */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-600">
                  Toque no microfone e fale naturalmente (ou clique num exemplo para testar):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Passei 450 em 3x no Nubank comprando embalagem',
                    'Entrou 1250 no Pix, 840 no débito e 320 em dinheiro',
                    'Paguei 210 de fornecedor no Pix'
                  ].map((sample, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setMessageText(sample)}
                      className="text-left text-[11px] bg-white hover:bg-emerald-50 text-slate-700 border border-slate-200 rounded-xl px-2.5 py-1.5 transition cursor-pointer shadow-2xs"
                    >
                      “{sample}”
                    </button>
                  ))}
                </div>
              </div>

              {/* Prévia inteligente antes de confirmar */}
              {messageText.trim() && (
                <div className="rounded-xl bg-white p-3.5 border border-emerald-200 shadow-xs space-y-2">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 flex items-center justify-between">
                    <span>Interpretação Automática ({storeShort})</span>
                    <span>{previewActions.length} item(ns)</span>
                  </div>
                  {previewActions.length === 0 ? (
                    <p className="text-xs text-amber-700">
                      Continue falando/digitando o valor e se foi no Cartão, Pix, Dinheiro, Débito ou Saída...
                    </p>
                  ) : (
                    <ul className="space-y-1.5 text-xs text-slate-800">
                      {previewActions.map((act, i) => {
                        if (act.kind === 'credit_card') {
                          const cat = getCreditCatMeta(act.category)
                          const parts = splitInstallmentAmounts(act.totalAmount, act.installmentCount)
                          return (
                            <li key={i} className="flex items-center justify-between gap-2 bg-violet-50 border border-violet-100 rounded-lg px-2.5 py-1.5">
                              <span>
                                💳 <strong>{act.cardName}</strong> • {act.description} ({cat.icon} {cat.label})
                              </span>
                              <strong className="text-violet-800 shrink-0">
                                {act.installmentCount > 1
                                  ? `${act.installmentCount}x ${formatCurrency(parts[0])}`
                                  : formatCurrency(act.totalAmount)}
                              </strong>
                            </li>
                          )
                        }
                        if (act.kind === 'cash_inflow') {
                          return (
                            <li key={i} className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-100 rounded-lg px-2.5 py-1.5">
                              <span>🟢 Entrada no Caixa: <strong>{act.label || act.channel}</strong></span>
                              <strong className="text-emerald-700 shrink-0">+{formatCurrency(act.amount)}</strong>
                            </li>
                          )
                        }
                        return (
                          <li key={i} className="flex items-center justify-between gap-2 bg-rose-50 border border-rose-100 rounded-lg px-2.5 py-1.5">
                            <span>🔴 Saída do Caixa: <strong>{act.name}</strong> ({act.paymentMethod})</span>
                            <strong className="text-rose-700 shrink-0">-{formatCurrency(act.amount)}</strong>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )}

              {feedback && (
                <div className={`rounded-xl p-3 text-xs font-semibold flex items-center gap-2 ${
                  feedback.type === 'success'
                    ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                    : 'bg-rose-100 text-rose-900 border border-rose-300'
                }`}>
                  {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                  <span>{feedback.text}</span>
                </div>
              )}

              {/* Barra inferior idêntica ao WhatsApp */}
              <form onSubmit={handleExecuteQuickLaunch} className="flex items-end gap-2 pt-1">
                <textarea
                  rows={2}
                  value={messageText}
                  onChange={e => setMessageText(e.target.value)}
                  placeholder={isRecording ? '🎙️ Ouvindo você falar...' : 'Digite ou grave: "Passei 300 em 2x no Nubank..."'}
                  className="flex-1 rounded-2xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
                />
                <button
                  type="button"
                  onClick={toggleVoiceRecording}
                  title={isRecording ? 'Parar gravação' : 'Falar pelo microfone'}
                  className={`w-11 h-11 rounded-full flex items-center justify-center text-white shadow transition cursor-pointer shrink-0 ${
                    isRecording ? 'bg-rose-600 animate-pulse' : 'bg-slate-700 hover:bg-slate-800'
                  }`}
                >
                  {isRecording ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                </button>
                <button
                  type="submit"
                  disabled={launching || !messageText.trim()}
                  style={{ backgroundColor: storeAccent }}
                  className="h-11 px-4 rounded-full flex items-center gap-1.5 text-white text-xs font-extrabold shadow disabled:opacity-50 transition cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span>Lançar</span>
                </button>
              </form>
            </div>
          </div>

          {/* Histórico em Tempo Real dos Áudios / Textos do WhatsApp */}
          <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
            <div className="px-4 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-emerald-600" />
                <span className="text-sm font-extrabold text-slate-800">
                  Últimos Lançamentos Recebidos (WhatsApp & Voz)
                </span>
              </div>
              <span className="text-[11px] font-semibold text-slate-500">
                 Sincronizado em tempo real
              </span>
            </div>

            <div className="p-4 flex-1 max-h-[420px] overflow-y-auto space-y-3">
              {whatsappLogsAll.length === 0 ? (
                <div className="text-center py-10 text-slate-400 space-y-2">
                  <div className="text-3xl">💬</div>
                  <p className="text-sm font-semibold text-slate-600">
                    Nenhum áudio/mensagem registrado ainda nesta loja ({storeShort}).
                  </p>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto">
                    Use o lançador ao lado agora mesmo ou conecte o número gratuito da Meta na aba <strong>"⚙️ Conectar Meta API"</strong> para mandar áudios direto do seu WhatsApp!
                  </p>
                </div>
              ) : (
                whatsappLogsAll.slice(0, 25).map(log => (
                  <div
                    key={log.id}
                    className={`rounded-xl border p-3.5 space-y-2 transition ${
                      log.undone ? 'bg-slate-50 border-slate-200 opacity-60' : 'bg-emerald-50/40 border-emerald-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
                        📱 {log.sender || 'WhatsApp'}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-500">{log.createdAtHuman}</span>
                        {!log.undone ? (
                          <button
                            type="button"
                            onClick={() => undoWhatsappLog(log)}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-800 bg-white border border-rose-200 px-2 py-0.5 rounded-lg cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" /> Desfazer
                          </button>
                        ) : (
                          <span className="text-[10px] font-bold uppercase text-rose-600 bg-rose-50 px-2 py-0.5 rounded">
                            Desfeito
                          </span>
                        )}
                      </div>
                    </div>

                    {log.transcription && (
                      <p className="text-xs italic text-slate-600 bg-white/80 rounded-lg px-2.5 py-1.5 border border-slate-100">
                        🎙️ “{log.transcription}”
                      </p>
                    )}

                    <ul className="space-y-1 text-xs font-semibold text-slate-800">
                      {(log.summaryLines || []).map((line, idx) => (
                        <li key={idx}>{line.replace(/\*/g, '')}</li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ABA 2: PASSO A PASSO OFICIAL META CLOUD API (OPÇÃO 1 — NÚMERO GRATUITO DA META) */
        <div className="space-y-5">
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-emerald-950 space-y-1">
              <p className="font-extrabold">
                Opção 1 Pronta no Código: API Oficial da Meta (Número Gratuito Incluso) + Servidor 24h (`api/whatsapp.js`)
              </p>
              <p className="text-emerald-800">
                O servidor do seu bot já está criado dentro deste projeto em <code className="bg-white px-1.5 py-0.5 rounded font-mono">api/whatsapp.js</code>. Siga os 3 passos rápidos abaixo uma única vez para ativar gratuitamente usando o próprio número de testes que a Meta fornece!
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Passo 1 */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-1 rounded-full bg-violet-100 text-violet-800 text-xs font-extrabold">
                  Passo 1 de 3
                </span>
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-bold text-violet-700 hover:underline"
                >
                  Abrir Google AI <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
              <h3 className="text-sm font-extrabold text-slate-900">
                1. Gerar Chave Gratuita de IA (Áudio)
              </h3>
              <ol className="text-xs text-slate-600 space-y-1.5 list-decimal pl-4">
                <li>Acesse <strong>aistudio.google.com/apikey</strong> com seu Gmail.</li>
                <li>Clique em <strong>"Create API Key"</strong> (100% gratuito).</li>
                <li>Guarde essa chave para colar como <code className="font-mono bg-slate-100 px-1 rounded">GEMINI_API_KEY</code> no Passo 3.</li>
              </ol>
            </div>

            {/* Passo 2 */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold">
                  Passo 2 de 3
                </span>
                <a
                  href="https://developers.facebook.com/apps"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                >
                  Abrir Meta Dev <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
              <h3 className="text-sm font-extrabold text-slate-900">
                2. Pegar Número Grátis da Meta
              </h3>
              <ol className="text-xs text-slate-600 space-y-1.5 list-decimal pl-4">
                <li>Em <strong>Meta for Developers</strong>, clique em <strong>Criar App → Outro → Empresa</strong>.</li>
                <li>Adicione o produto <strong>WhatsApp → Configuração da API</strong>.</li>
                <li>A Meta já te mostrará na hora um <strong>Número de Teste Gratuito</strong>, o <strong>Identificador do número de telefone</strong> (<code className="font-mono bg-slate-100 px-1 rounded">Phone Number ID</code>) e o <strong>Token de acesso</strong>.</li>
                <li>No campo <strong>"Para" (Gerenciar lista de números)</strong>, cadastre o seu WhatsApp pessoal (ex: <code className="font-mono bg-slate-100 px-1 rounded">5521964422488</code>) e confirme o código que chegará no seu WhatsApp!</li>
              </ol>
            </div>

            {/* Passo 3 */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-1 rounded-full bg-sky-100 text-sky-800 text-xs font-extrabold">
                  Passo 3 de 3
                </span>
                <a
                  href="https://vercel.com/new"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-bold text-sky-700 hover:underline"
                >
                  Abrir Vercel <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
              <h3 className="text-sm font-extrabold text-slate-900">
                3. Ligar Webhook na Vercel & Meta
              </h3>
              <ol className="text-xs text-slate-600 space-y-1.5 list-decimal pl-4">
                <li>Na Vercel, importe o repositório <strong>missoes-da-loja</strong> (ou abra o projeto <strong>missoes-deploy</strong> em <em>Settings → Environment Variables</em>).</li>
                <li>Adicione as 5 variáveis da tabela abaixo e clique em <strong>Deploy</strong>.</li>
                <li>Volte na Meta em <strong>WhatsApp → Configuração → Webhook</strong>, cole <code className="font-mono bg-slate-100 px-1 rounded">https://SEU-PROJETO.vercel.app/api/whatsapp</code> e o token <code className="font-mono bg-slate-100 px-1 rounded">mana_whatsapp_2026</code>, e marque a assinatura <strong>messages</strong>!</li>
              </ol>
            </div>
          </div>

          {/* Tabela das 5 Variáveis de Ambiente com Botão Copiar */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-slate-700" />
                <span className="text-sm font-extrabold text-slate-800">
                  Variáveis para Colar na Vercel (Settings → Environment Variables)
                </span>
              </div>
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                🔒 Suas chaves ficam criptografadas na Vercel
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {ENV_VARS_TEMPLATE.map(v => (
                <div key={v.key} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <code className="text-xs font-extrabold font-mono text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                        {v.key}
                      </code>
                      <span className="text-[11px] text-slate-400">Ex: {v.example}</span>
                    </div>
                    <p className="text-xs text-slate-600">{v.desc}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(v.key, v.key)}
                    className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer shrink-0"
                  >
                    {copiedKey === v.key ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedKey === v.key ? 'Copiado!' : 'Copiar Nome'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Verificador Ao Vivo do Servidor Webhook */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-extrabold text-slate-900">
                Testar Conexão do Seu Servidor Webhook
              </h3>
            </div>
            <p className="text-xs text-slate-600">
              Depois de publicar na Vercel, cole abaixo a URL do seu Webhook para confirmar se todas as 5 variáveis já estão ativas:
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={webhookUrl}
                onChange={e => setWebhookUrl(e.target.value)}
                placeholder="https://seu-projeto.vercel.app/api/whatsapp"
                className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-xs sm:text-sm font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="button"
                onClick={() => copyToClipboard(webhookUrl.trim(), 'webhook_url')}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedKey === 'webhook_url' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                Copiar URL
              </button>
              <button
                type="button"
                onClick={handleTestWebhookHealth}
                disabled={testingHealth}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${testingHealth ? 'animate-spin' : ''}`} />
                Diagnosticar Servidor
              </button>
            </div>

            {healthResult && (
              <div className={`rounded-xl p-3.5 text-xs border ${
                healthResult.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-950' : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}>
                {!healthResult.ok ? (
                  <p className="font-semibold">❌ {healthResult.error}</p>
                ) : (
                  <div className="space-y-2">
                    <p className="font-extrabold text-emerald-800">
                      ✅ Servidor Webhook Online e Respondendo!
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
                      <div className="bg-white rounded-lg p-2 border border-emerald-100">
                        GEMINI_API_KEY: <strong>{healthResult.data?.checks?.hasGeminiKey ? '✅ Ativa' : '⚠️ Pendente'}</strong>
                      </div>
                      <div className="bg-white rounded-lg p-2 border border-emerald-100">
                        WHATSAPP_TOKEN: <strong>{healthResult.data?.checks?.hasWhatsappToken ? '✅ Ativo' : '⚠️ Pendente'}</strong>
                      </div>
                      <div className="bg-white rounded-lg p-2 border border-emerald-100">
                        PHONE_NUMBER_ID: <strong>{healthResult.data?.checks?.hasPhoneNumberId ? '✅ Ativo' : '⚠️ Pendente'}</strong>
                      </div>
                      <div className="bg-white rounded-lg p-2 border border-emerald-100">
                        Números Autorizados: <strong>{healthResult.data?.checks?.authorizedPhonesCount || 0}</strong>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
