import { useState, useMemo, useRef } from 'react'
import toast from 'react-hot-toast'
import { useAuth } from '../hooks/useAuth'
import { useStore } from '../hooks/useStore'
import { formatCurrency } from '../utils/constants'
import {
  CREDIT_CARD_CATEGORIES,
  DEFAULT_CREDIT_CARDS,
  PAYMENT_CHANNELS,
  computeCreditMonthMetrics,
  formatDateBR,
  formatMonthLabel,
  getCreditCatMeta,
  localDateISO,
  parseMoneyInput,
  shiftMonthISO,
  splitInstallmentAmounts
} from '../utils/financeUtils'

export default function CreditCardManager({
  selectedMonth,
  onSelectMonth,
  walletBalance = 0,
  onOpenWhatsApp
}) {
  const { store, storeId } = useAuth()
  const {
    financeCreditCardsAll = [],
    saveCreditCardConfig,
    deleteCreditCardConfig,
    financeCreditExpensesAll = [],
    saveCreditCardExpense,
    deleteCreditCardExpense,
    settleCreditCardInvoice
  } = useStore()

  // Available card names (custom cards first + defaults)
  const cardOptions = useMemo(() => {
    const map = new Map()
    ;(financeCreditCardsAll || []).forEach(c => {
      if (c.name) map.set(c.name.trim().toUpperCase(), c.name.trim())
    })
    ;(financeCreditExpensesAll || []).forEach(e => {
      if (e.cardName) map.set(e.cardName.trim().toUpperCase(), e.cardName.trim())
    })
    DEFAULT_CREDIT_CARDS.forEach(name => {
      const k = name.toUpperCase()
      if (!map.has(k)) map.set(k, name)
    })
    return Array.from(map.values())
  }, [financeCreditCardsAll, financeCreditExpensesAll])

  // Expense Form State
  const [editingId, setEditingId] = useState(null)
  const [editingGroupId, setEditingGroupId] = useState('')
  const [cardName, setCardName] = useState('Cartão Principal')
  const [isManualCard, setIsManualCard] = useState(false)
  const [manualCardName, setManualCardName] = useState('')
  const [category, setCategory] = useState('fornecedores')
  const [scope, setScope] = useState('loja')
  const [description, setDescription] = useState('')
  const [amountInput, setAmountInput] = useState('')
  const [installmentCount, setInstallmentCount] = useState(1)
  const [purchaseDate, setPurchaseDate] = useState(localDateISO())
  const [invoiceMonth, setInvoiceMonth] = useState(selectedMonth)
  const [notes, setNotes] = useState('')
  const [savingExp, setSavingExp] = useState(false)
  const cardFormRef = useRef(null)

  // Filters
  const [filterScope, setFilterScope] = useState('ALL')
  const [filterCard, setFilterCard] = useState('ALL')
  const [filterCategory, setFilterCategory] = useState('ALL')
  const [filterStatus, setFilterStatus] = useState('ALL')
  const [searchQuery, setSearchQuery] = useState('')

  // Custom Card Config Modal
  const [showCardModal, setShowCardModal] = useState(false)
  const [newCardName, setNewCardName] = useState('')
  const [newCardClosing, setNewCardClosing] = useState('')
  const [newCardDue, setNewCardDue] = useState('')
  const [newCardLimit, setNewCardLimit] = useState('')
  const [savingCard, setSavingCard] = useState(false)

  // Invoice Settlement Modal ("Contabilizar no final do mês")
  const [showSettleModal, setShowSettleModal] = useState(false)
  const [settleCardTarget, setSettleCardTarget] = useState('ALL')
  const [settlePayDate, setSettlePayDate] = useState(localDateISO())
  const [settleDeductCashbox, setSettleDeductCashbox] = useState(true)
  const [settleChannel, setSettleChannel] = useState('pix')
  const [settling, setSettling] = useState(false)

  // Metrics for selectedMonth
  const creditMetrics = useMemo(
    () => computeCreditMonthMetrics(selectedMonth, financeCreditExpensesAll, financeCreditCardsAll),
    [selectedMonth, financeCreditExpensesAll, financeCreditCardsAll]
  )

  // Next 5 months installment commitment preview
  const futureCommitments = useMemo(() => {
    const arr = []
    for (let i = 1; i <= 5; i++) {
      const mk = shiftMonthISO(selectedMonth, i)
      const m = computeCreditMonthMetrics(mk, financeCreditExpensesAll, financeCreditCardsAll)
      if (m.totalInvoice > 0) {
        arr.push({ monthKey: mk, total: m.totalInvoice, count: m.items.length })
      }
    }
    return arr
  }, [selectedMonth, financeCreditExpensesAll, financeCreditCardsAll])

  // Recent merchant/description suggestions for 1-tap fill
  const suggestedMerchants = useMemo(() => {
    const map = new Map()
    ;(financeCreditExpensesAll || []).forEach(x => {
      if (x.category === category && x.description) {
        const clean = x.description.trim()
        if (clean) map.set(clean.toUpperCase(), clean)
      }
    })
    return Array.from(map.values()).slice(0, 7)
  }, [financeCreditExpensesAll, category])

  // Live preview of installments while typing
  const parsedAmount = parseMoneyInput(amountInput)
  const previewInstallments = useMemo(
    () => splitInstallmentAmounts(parsedAmount, installmentCount),
    [parsedAmount, installmentCount]
  )

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return creditMetrics.items.filter(item => {
      const itemScope = item.scope || 'loja'
      if (filterScope !== 'ALL' && itemScope !== filterScope) return false
      if (filterCard !== 'ALL' && item.cardName !== filterCard) return false
      if (filterCategory !== 'ALL' && item.category !== filterCategory) return false
      if (filterStatus !== 'ALL' && item.status !== filterStatus) return false
      if (q) {
        const hay = `${item.description || ''} ${item.cardName || ''} ${item.notes || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [creditMetrics.items, filterScope, filterCard, filterCategory, filterStatus, searchQuery])

  const filteredSubtotal = useMemo(
    () => filteredItems.reduce((s, x) => s + (Number(x.amount) || 0), 0),
    [filteredItems]
  )

  const projectedBalanceAfterCard = walletBalance - creditMetrics.totalOpen

  function resetForm() {
    setEditingId(null)
    setEditingGroupId('')
    setIsManualCard(false)
    setManualCardName('')
    setDescription('')
    setAmountInput('')
    setInstallmentCount(1)
    setPurchaseDate(localDateISO())
    setInvoiceMonth(selectedMonth)
    setNotes('')
  }

  function startEditItem(item) {
    setEditingId(item.id)
    setEditingGroupId(item.purchaseGroupId || item.id)
    if (cardOptions.includes(item.cardName)) {
      setIsManualCard(false)
      setCardName(item.cardName)
    } else {
      setIsManualCard(true)
      setManualCardName(item.cardName || '')
    }
    setCategory(item.category || 'fornecedores')
    setDescription(item.description || '')
    setAmountInput(String(item.amount || ''))
    setInstallmentCount(item.installmentCount || 1)
    setPurchaseDate(item.purchaseDate || localDateISO())
    setInvoiceMonth(item.invoiceMonth || selectedMonth)
    setNotes(item.notes || '')
    window.scrollTo({ top: 180, behavior: 'smooth' })
  }

  async function handleSaveExpense(e) {
    e?.preventDefault?.()
    const finalCard = (isManualCard ? manualCardName : cardName).trim() || 'Cartão Principal'
    const amt = parseMoneyInput(amountInput)
    if (amt <= 0) {
      toast.error('Informe o valor do gasto no cartão.')
      return
    }
    if (!purchaseDate) {
      toast.error('Informe a data da compra.')
      return
    }
    const targetMonth = invoiceMonth || purchaseDate.slice(0, 7)
    const catMeta = getCreditCatMeta(category)
    const finalDesc = description.trim() || catMeta.label

    setSavingExp(true)
    try {
      if (editingId) {
        await saveCreditCardExpense({
          id: editingId,
          purchaseGroupId: editingGroupId,
          purchaseDate,
          invoiceMonth: targetMonth,
          cardName: finalCard,
          category,
          scope,
          description: finalDesc,
          amount: amt,
          notes
        })
        toast.success('Gasto no cartão atualizado!')
      } else {
        await saveCreditCardExpense({
          purchaseDate,
          invoiceMonth: targetMonth,
          cardName: finalCard,
          category,
          scope,
          description: finalDesc,
          totalPurchaseAmount: amt,
          amount: amt,
          installmentCount,
          status: 'open',
          notes
        })
        if (installmentCount > 1) {
          toast.success(`Compra parcelada em ${installmentCount}x lançada nas faturas!`)
        } else {
          toast.success(`Gasto lançado na fatura de ${formatMonthLabel(targetMonth, true)}!`)
        }
      }
      if (targetMonth !== selectedMonth && onSelectMonth) {
        onSelectMonth(targetMonth)
      }
      resetForm()
    } catch (err) {
      console.error('Erro ao salvar gasto no cartão:', err)
      toast.error('Erro ao salvar lançamento: ' + (err.message || 'Tente novamente.'))
    } finally {
      setSavingExp(false)
    }
  }

  async function handleTogglePaidItem(item) {
    const nextStatus = item.status === 'paid' ? 'open' : 'paid'
    try {
      await saveCreditCardExpense({
        ...item,
        status: nextStatus,
        paidAtDate: nextStatus === 'paid' ? localDateISO() : ''
      })
      toast.success(nextStatus === 'paid' ? 'Marcado como pago/contabilizado!' : 'Reaberto na fatura.')
    } catch (err) {
      console.error(err)
      toast.error('Erro ao alterar status.')
    }
  }

  async function handleDeleteItem(item) {
    const isInstallment = (item.installmentCount || 1) > 1
    if (isInstallment) {
      const deleteAll = confirm(
        `Esta compra possui ${item.installmentCount} parcelas (${item.installmentIndex}/${item.installmentCount}).\n\nClique em OK para excluir TODAS as parcelas desta compra em todos os meses, ou Cancelar para escolher excluir apenas esta parcela.`
      )
      if (deleteAll) {
        await deleteCreditCardExpense(item, true)
        toast.success('Todas as parcelas desta compra foram excluídas.')
        return
      }
      if (confirm(`Deseja excluir APENAS a parcela ${item.installmentIndex}/${item.installmentCount} deste mês?`)) {
        await deleteCreditCardExpense(item, false)
        toast.success('Parcela excluída.')
      }
    } else {
      if (confirm(`Excluir o gasto "${item.description}" de ${formatCurrency(item.amount)}?`)) {
        await deleteCreditCardExpense(item, false)
        toast.success('Gasto excluído da fatura.')
      }
    }
  }

  async function handleSaveCustomCard(e) {
    e?.preventDefault?.()
    if (!newCardName.trim()) {
      toast.error('Digite o nome do cartão (ex: Nubank PJ, Itaú Loja).')
      return
    }
    setSavingCard(true)
    try {
      await saveCreditCardConfig({
        name: newCardName.trim(),
        closingDay: newCardClosing ? Number(newCardClosing) : '',
        dueDay: newCardDue ? Number(newCardDue) : '',
        limitAmount: parseMoneyInput(newCardLimit)
      })
      setCardName(newCardName.trim())
      setNewCardName('')
      setNewCardClosing('')
      setNewCardDue('')
      setNewCardLimit('')
      setShowCardModal(false)
      toast.success('Cartão cadastrado com sucesso!')
    } catch (err) {
      console.error(err)
      toast.error('Erro ao cadastrar cartão.')
    } finally {
      setSavingCard(false)
    }
  }

  function openSettleInvoiceModal(targetCard = 'ALL') {
    setSettleCardTarget(targetCard)
    setSettlePayDate(localDateISO())
    setSettleDeductCashbox(true)
    setSettleChannel('pix')
    setShowSettleModal(true)
  }

  const settlePreviewAmount = useMemo(() => {
    return creditMetrics.items
      .filter(x => x.status !== 'paid' && (settleCardTarget === 'ALL' || x.cardName === settleCardTarget))
      .reduce((s, x) => s + (Number(x.amount) || 0), 0)
  }, [creditMetrics.items, settleCardTarget])

  async function handleConfirmSettle(e) {
    e?.preventDefault?.()
    if (settlePreviewAmount <= 0) {
      toast.error('Não há lançamentos em aberto para contabilizar nesta seleção.')
      return
    }
    setSettling(true)
    try {
      const res = await settleCreditCardInvoice({
        invoiceMonth: selectedMonth,
        cardName: settleCardTarget,
        paymentDate: settlePayDate,
        deductFromStoreCashbox: settleDeductCashbox,
        paymentChannel: settleChannel
      })
      setShowSettleModal(false)
      toast.success(
        settleDeductCashbox
          ? `Fatura contabilizada (${formatCurrency(res.total)}) e lançada nas saídas do caixa!`
          : `Fatura marcada como paga/contabilizada (${formatCurrency(res.total)})!`
      )
    } catch (err) {
      console.error(err)
      toast.error('Erro ao contabilizar fatura: ' + (err.message || 'Tente novamente.'))
    } finally {
      setSettling(false)
    }
  }

  // Export WhatsApp Summary
  function handleExportWhatsApp() {
    let txt = `💳 *FATURA CARTÃO DE CRÉDITO — ${(store?.shortName || 'LOJA').toUpperCase()}*\n`
    txt += `📅 *Fatura de Referência:* ${formatMonthLabel(selectedMonth)}\n\n`
    txt += `📊 *RESUMO DO MÊS*\n`
    txt += `• Total de Gastos no Crédito: *${formatCurrency(creditMetrics.totalInvoice)}*\n`
    txt += `• Em Aberto (A Pagar): ${formatCurrency(creditMetrics.totalOpen)}\n`
    txt += `• Já Contabilizado/Pago: ${formatCurrency(creditMetrics.totalPaid)}\n\n`

    if (creditMetrics.byCard.length > 0) {
      txt += `💳 *POR CARTÃO*\n`
      creditMetrics.byCard.forEach(c => {
        txt += `• ${c.cardName}: ${formatCurrency(c.total)} (${c.count} lanç.)\n`
      })
      txt += `\n`
    }

    txt += `🧾 *LANÇAMENTOS (${filteredItems.length})*\n`
    filteredItems.slice(0, 35).forEach(item => {
      const inst = (item.installmentCount || 1) > 1 ? ` [${item.installmentIndex}/${item.installmentCount}]` : ''
      const st = item.status === 'paid' ? '✅' : '🟡'
      txt += `${st} ${formatDateBR(item.purchaseDate).slice(0, 5)} • ${item.description}${inst}: *${formatCurrency(item.amount)}* (${item.cardName})\n`
    })

    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(txt)}`, '_blank')
  }

  // Export CSV (Excel)
  function handleExportCSV() {
    const rows = [
      ['Data Compra', 'Mês Fatura', 'Cartão', 'Categoria', 'Descrição', 'Parcela', 'Valor na Fatura', 'Valor Total Compra', 'Status', 'Observação']
    ]
    filteredItems.forEach(item => {
      rows.push([
        formatDateBR(item.purchaseDate),
        item.invoiceMonth,
        `"${String(item.cardName || '').replace(/"/g, '""')}"`,
        getCreditCatMeta(item.category).label,
        `"${String(item.description || '').replace(/"/g, '""')}"`,
        `${item.installmentIndex || 1}/${item.installmentCount || 1}`,
        Number(item.amount || 0).toFixed(2).replace('.', ','),
        Number(item.totalPurchaseAmount || item.amount || 0).toFixed(2).replace('.', ','),
        item.status === 'paid' ? 'Pago/Contabilizado' : 'Em Aberto',
        `"${String(item.notes || '').replace(/"/g, '""')}"`
      ])
    })
    const csv = '\uFEFF' + rows.map(r => r.join(';')).join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `fatura_cartao_${storeId}_${selectedMonth}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    toast.success('Planilha da fatura gerada com sucesso!')
  }

  // Print A4 / PDF Statement
  function handlePrintStatement() {
    const win = window.open('', '_blank')
    if (!win) {
      toast.error('Permita pop-ups para imprimir a fatura.')
      return
    }
    const rowsHtml = filteredItems.map(item => `
      <tr>
        <td>${formatDateBR(item.purchaseDate)}</td>
        <td>${item.cardName}</td>
        <td>${getCreditCatMeta(item.category).label}</td>
        <td><strong>${item.description}</strong>${item.notes ? ` <span style="color:#64748b">(${item.notes})</span>` : ''}</td>
        <td style="text-align:center">${(item.installmentCount || 1) > 1 ? `${item.installmentIndex}/${item.installmentCount}` : 'À vista'}</td>
        <td style="text-align:center">${item.status === 'paid' ? 'Pago' : 'Aberto'}</td>
        <td style="text-align:right;font-weight:700">${formatCurrency(item.amount)}</td>
      </tr>
    `).join('')

    win.document.write(`
      <!DOCTYPE html>
      <html lang="pt-BR">
      <head>
        <meta charset="utf-8" />
        <title>Fatura Cartão de Crédito - ${store?.shortName} - ${formatMonthLabel(selectedMonth)}</title>
        <style>
          @page { size: A4 portrait; margin: 12mm; }
          body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; font-size: 11px; margin: 0; }
          .hdr { display:flex; justify-content:space-between; border-bottom:2px solid #0f172a; padding-bottom:10px; margin-bottom:14px; }
          .kpis { display:grid; grid-template-columns: repeat(4, 1fr); gap:8px; margin-bottom:16px; }
          .kpi { border:1px solid #cbd5e1; border-radius:8px; padding:8px 10px; background:#f8fafc; }
          .kpi-l { font-size:9px; text-transform:uppercase; color:#64748b; font-weight:700; }
          .kpi-v { font-size:14px; font-weight:800; margin-top:3px; }
          table { width:100%; border-collapse:collapse; }
          th, td { border-bottom:1px solid #e2e8f0; padding:6px; text-align:left; font-size:10.5px; }
          th { background:#f1f5f9; font-weight:700; }
        </style>
      </head>
      <body>
        <div class="hdr">
          <div>
            <h1 style="margin:0;font-size:17px">${store?.name} — Controle de Gastos no Cartão de Crédito</h1>
            <div style="color:#64748b;margin-top:3px">Competência da Fatura: <strong>${formatMonthLabel(selectedMonth)}</strong></div>
          </div>
          <div style="text-align:right;color:#64748b">Emitido em ${new Date().toLocaleString('pt-BR')}</div>
        </div>
        <div class="kpis">
          <div class="kpi"><div class="kpi-l">Total Fatura Mês</div><div class="kpi-v">${formatCurrency(creditMetrics.totalInvoice)}</div></div>
          <div class="kpi"><div class="kpi-l">Em Aberto</div><div class="kpi-v" style="color:#d97706">${formatCurrency(creditMetrics.totalOpen)}</div></div>
          <div class="kpi"><div class="kpi-l">Já Contabilizado</div><div class="kpi-v" style="color:#059669">${formatCurrency(creditMetrics.totalPaid)}</div></div>
          <div class="kpi"><div class="kpi-l">Saldo Caixa Pós-Fatura</div><div class="kpi-v" style="color:#312e81">${formatCurrency(projectedBalanceAfterCard)}</div></div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Data</th><th>Cartão</th><th>Categoria</th><th>Descrição</th><th style="text-align:center">Parcela</th><th style="text-align:center">Status</th><th style="text-align:right">Valor</th>
            </tr>
          </thead>
          <tbody>${rowsHtml || '<tr><td colspan="7">Nenhum gasto registrado neste mês.</td></tr>'}</tbody>
        </table>
        <script>window.onload = () => setTimeout(() => window.print(), 250);</script>
      </body>
      </html>
    `)
    win.document.close()
  }

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Atalho para Associar e Lançar pelo WhatsApp / Comando de Voz */}
      {onOpenWhatsApp && (
        <div className="rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-700 text-white px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm">
            <span className="text-xl">📲</span>
            <span>
              <strong>Associado ao WhatsApp & Voz IA:</strong> envie um áudio no WhatsApp (ou fale por voz) para lançar compras no cartão e receitas automaticamente!
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenWhatsApp}
            className="px-3.5 py-1.5 rounded-xl bg-white text-emerald-800 text-xs font-extrabold shadow hover:bg-emerald-50 transition cursor-pointer shrink-0 self-start sm:self-center"
          >
            🎙️ Abrir WhatsApp & Voz IA
          </button>
        </div>
      )}

      {/* Executive KPI Summary Banner for Credit Card Invoice */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card p-4 bg-white border-l-4 border-l-violet-600">
          <div className="text-[10px] font-bold uppercase text-slate-400">
            Total no Crédito ({formatMonthLabel(selectedMonth, true)})
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 mt-1">
            {formatCurrency(creditMetrics.totalInvoice)}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            {creditMetrics.items.length} {creditMetrics.items.length === 1 ? 'lançamento' : 'lançamentos'}
          </div>
        </div>

        <div className="card p-4 bg-white border-l-4 border-l-amber-500">
          <div className="text-[10px] font-bold uppercase text-slate-400">
            Fatura em Aberto (A Pagar)
          </div>
          <div className="text-xl sm:text-2xl font-black text-amber-600 mt-1">
            {formatCurrency(creditMetrics.totalOpen)}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            Aguardando fechamento do mês
          </div>
        </div>

        <div className="card p-4 bg-white border-l-4 border-l-emerald-500">
          <div className="text-[10px] font-bold uppercase text-slate-400">
            Já Contabilizado / Pago
          </div>
          <div className="text-xl sm:text-2xl font-black text-emerald-600 mt-1">
            {formatCurrency(creditMetrics.totalPaid)}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            Baixado neste mês
          </div>
        </div>

        <div className="card p-4 bg-white border-l-4 border-l-indigo-600">
          <div className="text-[10px] font-bold uppercase text-slate-400">
            Projeção Caixa Pós-Cartão
          </div>
          <div className={`text-xl sm:text-2xl font-black mt-1 ${projectedBalanceAfterCard >= 0 ? 'text-indigo-700' : 'text-rose-600'}`}>
            {formatCurrency(projectedBalanceAfterCard)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Caixa atual menos fatura aberta
          </div>
        </div>
      </div>

      {/* Main Split: Left = Launch Expense Form | Right = Cards Summary + Monthly Invoice List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* LEFT COLUMN: FORMULÁRIO DE LANÇAMENTO NO CRÉDITO */}
        <div className="lg:col-span-5 space-y-4">
          <div className="card p-5 bg-white space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-extrabold text-slate-900 text-base flex items-center gap-2">
                  <span>{editingId ? '✏️ Editar Gasto no Crédito' : '💳 Novo Gasto no Cartão de Crédito'}</span>
                </h2>
                <p className="text-xs text-slate-500">
                  Registre compras à vista ou parceladas para contabilizar no fechamento do mês
                </p>
              </div>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
              )}
            </div>

            <form
              ref={cardFormRef}
              onSubmit={handleSaveExpense}
              onBlur={e => {
                if (!editingId && !savingExp && !cardFormRef.current?.contains(e.relatedTarget) && parseMoneyInput(amountInput) > 0) {
                  handleSaveExpense(null)
                }
              }}
              className="space-y-3.5"
            >
              {/* Card Selector + Add Custom Card */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-600 uppercase">
                    Cartão Utilizado *
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsManualCard(prev => !prev)}
                      className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                    >
                      {isManualCard ? 'Escolher da lista' : 'Digitar outro'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCardModal(true)}
                      className="text-[11px] font-bold text-emerald-600 hover:underline cursor-pointer"
                    >
                      ⚙️ Meus Cartões
                    </button>
                  </div>
                </div>
                {isManualCard ? (
                  <input
                    type="text"
                    autoComplete="off"
                    placeholder="Ex: Sicoob Empresarial, Amex..."
                    value={manualCardName}
                    onChange={e => setManualCardName(e.target.value)}
                    className="input text-sm font-semibold"
                  />
                ) : (
                  <select
                    value={cardName}
                    onChange={e => setCardName(e.target.value)}
                    className="input text-sm font-bold"
                  >
                    {cardOptions.map(c => (
                      <option key={c} value={c}>💳 {c}</option>
                    ))}
                  </select>
                )}
              </div>

              {/* Escopo Loja vs Pessoal + Category Pills */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-600 uppercase">
                    Categoria & Tipo do Gasto
                  </label>
                  <div className="inline-flex rounded-xl bg-slate-100 p-0.5">
                    <button
                      type="button"
                      onClick={() => setScope('loja')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                        scope === 'loja' ? 'bg-white text-indigo-800 shadow-xs' : 'text-slate-500'
                      }`}
                    >
                      🏪 Loja
                    </button>
                    <button
                      type="button"
                      onClick={() => setScope('pessoal')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                        scope === 'pessoal' ? 'bg-white text-pink-700 shadow-xs' : 'text-slate-500'
                      }`}
                    >
                      👤 Pessoal
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CREDIT_CARD_CATEGORIES.map(cat => {
                    const active = category === cat.key
                    return (
                      <button
                        key={cat.key}
                        type="button"
                        onClick={() => {
                          setCategory(cat.key)
                          if (cat.scope === 'pessoal') setScope('pessoal')
                          else if (cat.scope === 'loja') setScope('loja')
                        }}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition ${
                          active
                            ? 'bg-violet-700 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        <span>{cat.icon}</span>
                        <span>{cat.label.split(' / ')[0]}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Description + Quick Merchant Suggestions */}
              <div>
                <label className="text-xs font-bold text-slate-600 uppercase block mb-1">
                  Descrição / Estabelecimento *
                </label>
                <input
                  type="text"
                  placeholder="Ex: Assaí Atacadista, Forno Novo, Embalagens..."
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className="input text-sm font-semibold"
                />
                {suggestedMerchants.length > 0 && (
                  <div className="flex items-center gap-1 flex-wrap mt-1.5">
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Recentes:</span>
                    {suggestedMerchants.map(m => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDescription(m)}
                        className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 cursor-pointer transition"
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Amount + Installments */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase block mb-1">
                    {editingId ? 'Valor desta Parcela (R$) *' : 'Valor Total da Compra (R$) *'}
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3 text-sm font-bold text-slate-400">R$</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0,00"
                      value={amountInput}
                      onChange={e => setAmountInput(e.target.value)}
                      className="input pl-10 text-base font-extrabold"
                    />
                  </div>
                </div>

                {!editingId && (
                  <div>
                    <label className="text-xs font-bold text-slate-600 uppercase block mb-1">
                      Parcelamento
                    </label>
                    <select
                      value={installmentCount}
                      onChange={e => setInstallmentCount(Number(e.target.value))}
                      className="input text-sm font-bold"
                    >
                      <option value={1}>1x à vista na fatura</option>
                      {[2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 18, 24].map(n => (
                        <option key={n} value={n}>
                          {n}x {parsedAmount > 0 ? `de ${formatCurrency(parsedAmount / n)}` : 'parcelado'}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Installment Live Preview */}
              {!editingId && installmentCount > 1 && parsedAmount > 0 && (
                <div className="p-3 rounded-2xl bg-violet-50 border border-violet-200 text-xs text-violet-900">
                  <strong>📅 Projeção Automática:</strong> Serão lançadas{' '}
                  <strong>{installmentCount} parcelas de {formatCurrency(previewInstallments[1] || previewInstallments[0])}</strong>{' '}
                  de <strong>{formatMonthLabel(invoiceMonth, true)}</strong> até{' '}
                  <strong>{formatMonthLabel(shiftMonthISO(invoiceMonth, installmentCount - 1), true)}</strong>.
                </div>
              )}

              {/* Purchase Date + First Invoice Month */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase block mb-1">
                    Data da Compra *
                  </label>
                  <input
                    type="date"
                    value={purchaseDate}
                    onChange={e => {
                      const val = e.target.value
                      setPurchaseDate(val)
                      if (val && !editingId) {
                        setInvoiceMonth(val.slice(0, 7))
                      }
                    }}
                    className="input text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase block mb-1">
                    {installmentCount > 1 ? 'Mês da 1ª Fatura *' : 'Mês da Fatura *'}
                  </label>
                  <input
                    type="month"
                    value={invoiceMonth}
                    onChange={e => setInvoiceMonth(e.target.value)}
                    className="input text-xs font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 uppercase block mb-1">
                  Observação (Opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Compra emergencial, reposição estoque, NF 4512..."
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  className="input text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={savingExp}
                className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-700 hover:opacity-95 text-white font-extrabold text-sm shadow-lg cursor-pointer transition"
              >
                {savingExp
                  ? 'Salvando...'
                  : editingId
                    ? '💾 Salvar Alteração na Fatura'
                    : '💳 Registrar Gasto no Cartão'}
              </button>
            </form>
          </div>

          {/* Future Installments Commitment Card */}
          {futureCommitments.length > 0 && (
            <div className="card p-4 bg-white space-y-2.5">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                🗓️ Próximas Faturas Comprometidas (Parcelas)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {futureCommitments.map(fc => (
                  <button
                    key={fc.monthKey}
                    type="button"
                    onClick={() => onSelectMonth && onSelectMonth(fc.monthKey)}
                    className="p-2.5 rounded-xl bg-slate-50 hover:bg-violet-50 border border-slate-200 hover:border-violet-300 text-left transition cursor-pointer"
                  >
                    <div className="text-[11px] font-bold text-slate-600">
                      {formatMonthLabel(fc.monthKey, true)}
                    </div>
                    <div className="text-sm font-black text-violet-700 mt-0.5">
                      {formatCurrency(fc.total)}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {fc.count} {fc.count === 1 ? 'item' : 'itens'}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: FATURA DO MÊS, CARTÕES, CATEGORIAS & BAIXA DE FIM DE MÊS */}
        <div className="lg:col-span-7 space-y-4">
          {/* End-of-Month Accounting Action Bar + Cards Breakdown */}
          <div className="card p-5 bg-white space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold text-slate-900 text-base">
                  🏦 Fechamento & Faturas por Cartão — {formatMonthLabel(selectedMonth)}
                </h3>
                <p className="text-xs text-slate-500">
                  Contabilize a fatura no final do mês e desconte do caixa da loja quando realizar o pagamento
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {creditMetrics.totalOpen > 0 && (
                  <button
                    type="button"
                    onClick={() => openSettleInvoiceModal(filterCard)}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm cursor-pointer transition flex items-center gap-1.5"
                  >
                    ✅ Contabilizar / Pagar Fatura
                  </button>
                )}
              </div>
            </div>

            {/* Per-Card Summary Pills */}
            {creditMetrics.byCard.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {creditMetrics.byCard.map(c => {
                  const isFiltered = filterCard === c.cardName
                  const limitPct = c.limitAmount > 0 ? Math.min(100, (c.total / c.limitAmount) * 100) : 0
                  return (
                    <div
                      key={c.cardName}
                      onClick={() => setFilterCard(isFiltered ? 'ALL' : c.cardName)}
                      className={`p-3.5 rounded-2xl border transition cursor-pointer ${
                        isFiltered
                          ? 'bg-violet-50 border-violet-400 ring-1 ring-violet-300'
                          : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-sm text-slate-900 flex items-center gap-1.5 truncate">
                          <span>💳</span>
                          <span className="truncate">{c.cardName}</span>
                        </span>
                        <span className="font-black text-sm text-violet-700 shrink-0">
                          {formatCurrency(c.total)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                        <span>
                          {c.open > 0 ? (
                            <b className="text-amber-600">Aberto: {formatCurrency(c.open)}</b>
                          ) : (
                            <b className="text-emerald-600">✓ Fatura quitada</b>
                          )}
                        </span>
                        <span>{c.count} lanç.</span>
                      </div>

                      {c.limitAmount > 0 && (
                        <div className="mt-2">
                          <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                            <span>Limite: {formatCurrency(c.limitAmount)}</span>
                            <span>{limitPct.toFixed(0)}%</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${limitPct > 85 ? 'bg-rose-500' : 'bg-violet-600'}`}
                              style={{ width: `${limitPct}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {c.open > 0 && (
                        <div className="mt-2 pt-2 border-t border-slate-200/80 flex justify-end">
                          <button
                            type="button"
                            onClick={ev => {
                              ev.stopPropagation()
                              openSettleInvoiceModal(c.cardName)
                            }}
                            className="text-[11px] font-extrabold text-emerald-700 hover:underline cursor-pointer"
                          >
                            Dar baixa nesta fatura →
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {/* Category Breakdown Bars */}
            {creditMetrics.totalInvoice > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-[11px] font-bold uppercase text-slate-400">
                  Gastos no Crédito por Categoria
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                  {CREDIT_CARD_CATEGORIES.filter(cat => (creditMetrics.byCategory[cat.key] || 0) > 0).map(cat => {
                    const val = creditMetrics.byCategory[cat.key] || 0
                    const pct = (val / creditMetrics.totalInvoice) * 100
                    return (
                      <div key={cat.key} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-semibold text-slate-700">{cat.icon} {cat.label.split(' / ')[0]}</span>
                          <span className="font-bold text-slate-900">{formatCurrency(val)} ({pct.toFixed(0)}%)</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct}%`, backgroundColor: cat.color }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Detailed Invoice Items List + Filters + Export */}
          <div className="card p-5 bg-white space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="font-extrabold text-slate-900 text-base">
                  🧾 Extrato da Fatura ({filteredItems.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Subtotal exibido: <strong>{formatCurrency(filteredSubtotal)}</strong>
                </p>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={handlePrintStatement}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  🖨️ PDF
                </button>
                <button
                  type="button"
                  onClick={handleExportWhatsApp}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  📲 WhatsApp
                </button>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
                >
                  📥 CSV
                </button>
              </div>
            </div>

            {/* Escopo Rápido (Todos | Loja | Pessoal) */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { key: 'ALL', label: '📋 Todos os Gastos' },
                { key: 'loja', label: `🏪 Só ${store?.shortName || 'Loja'}` },
                { key: 'pessoal', label: '👤 Só Pessoais (Cerveja, Shopping, Mercado...)' }
              ].map(opt => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFilterScope(opt.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                    filterScope === opt.key
                      ? 'bg-violet-700 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Filter Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                placeholder="🔍 Buscar estabelecimento ou obs..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="sm:col-span-5 input text-xs py-2 min-h-[38px]"
              />
              <select
                value={filterCard}
                onChange={e => setFilterCard(e.target.value)}
                className="sm:col-span-3 input text-xs font-bold py-2 min-h-[38px]"
              >
                <option value="ALL">Todos Cartões</option>
                {cardOptions.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select
                value={filterCategory}
                onChange={e => setFilterCategory(e.target.value)}
                className="sm:col-span-2 input text-xs font-bold py-2 min-h-[38px]"
              >
                <option value="ALL">Categorias</option>
                {CREDIT_CARD_CATEGORIES.map(c => (
                  <option key={c.key} value={c.key}>{c.icon} {c.label.split(' / ')[0]}</option>
                ))}
              </select>
              <select
                value={filterStatus}
                onChange={e => setFilterStatus(e.target.value)}
                className="sm:col-span-2 input text-xs font-bold py-2 min-h-[38px]"
              >
                <option value="ALL">Status</option>
                <option value="open">🟡 Em Aberto</option>
                <option value="paid">🟢 Pago</option>
              </select>
            </div>

            {/* Items */}
            {filteredItems.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
                Nenhum gasto no cartão de crédito registrado para {formatMonthLabel(selectedMonth)}.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1 scrollbar-thin">
                {filteredItems.map(item => {
                  const catMeta = getCreditCatMeta(item.category)
                  const isPaid = item.status === 'paid'
                  return (
                    <div
                      key={item.id}
                      className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                        isPaid
                          ? 'bg-emerald-50/40 border-emerald-200/80'
                          : 'bg-slate-50 border-slate-200/90 hover:border-violet-300'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-lg shrink-0">
                          {catMeta.icon}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-sm text-slate-900 truncate">
                              {item.description}
                            </span>
                            {item.scope === 'pessoal' && (
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-pink-100 text-pink-800 border border-pink-200">
                                👤 Pessoal
                              </span>
                            )}
                            {(item.installmentCount || 1) > 1 && (
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-violet-100 text-violet-800 border border-violet-200">
                                Parcela {item.installmentIndex}/{item.installmentCount}
                              </span>
                            )}
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              isPaid ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                            }`}>
                              {isPaid ? '✓ Contabilizado' : 'Em Aberto'}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 mt-0.5">
                            <span className="font-bold text-slate-700">💳 {item.cardName}</span>
                            <span>• Compra: {formatDateBR(item.purchaseDate)}</span>
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${catMeta.badgeClass}`}>
                              {catMeta.label.split(' / ')[0]}
                            </span>
                          </div>
                          {item.notes && (
                            <div className="text-xs text-slate-500 mt-1 italic">{item.notes}</div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200">
                        <div className="text-left sm:text-right mr-1">
                          <div className="font-black text-base text-slate-900">
                            {formatCurrency(item.amount)}
                          </div>
                          {(item.installmentCount || 1) > 1 && (
                            <div className="text-[10px] text-slate-400">
                              Total: {formatCurrency(item.totalPurchaseAmount)}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleTogglePaidItem(item)}
                            className={`w-8 h-8 rounded-lg border text-xs font-bold flex items-center justify-center cursor-pointer ${
                              isPaid
                                ? 'bg-emerald-100 border-emerald-300 text-emerald-700'
                                : 'bg-white border-slate-200 hover:bg-emerald-50 text-slate-500'
                            }`}
                            title={isPaid ? 'Reabrir lançamento' : 'Marcar como pago'}
                          >
                            ✓
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditItem(item)}
                            className="w-8 h-8 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs flex items-center justify-center cursor-pointer"
                            title="Editar"
                          >
                            ✏️
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item)}
                            className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-600 text-xs font-bold flex items-center justify-center cursor-pointer"
                            title="Excluir"
                          >
                            🗑️
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* MODAL 1: CADASTRAR / GERENCIAR MEUS CARTÕES */}
      {showCardModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold text-slate-900 text-lg">💳 Cartões da Unidade ({store?.shortName})</h3>
                <p className="text-xs text-slate-500">Cadastre cartões personalizados com limite e vencimento</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCardModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-600 flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveCustomCard} className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-600 uppercase block mb-1">Nome do Cartão *</label>
                <input
                  type="text"
                  placeholder="Ex: Nubank PJ Loja, Itaú Empresarial..."
                  value={newCardName}
                  onChange={e => setNewCardName(e.target.value)}
                  className="input text-sm font-semibold"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">Dia Fech.</label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    placeholder="Ex: 25"
                    value={newCardClosing}
                    onChange={e => setNewCardClosing(e.target.value)}
                    className="input text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">Dia Venc.</label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    placeholder="Ex: 5"
                    value={newCardDue}
                    onChange={e => setNewCardDue(e.target.value)}
                    className="input text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">Limite (R$)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Opcional"
                    value={newCardLimit}
                    onChange={e => setNewCardLimit(e.target.value)}
                    className="input text-xs font-bold"
                  />
                </div>
              </div>
              <button type="submit" disabled={savingCard} className="btn btn-primary w-full text-xs">
                {savingCard ? 'Salvando...' : '➕ Salvar Cartão'}
              </button>
            </form>

            {financeCreditCardsAll.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="text-xs font-bold text-slate-500 uppercase">Cartões Cadastrados</div>
                {financeCreditCardsAll.map(c => (
                  <div key={c.id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <div>
                      <div className="font-bold text-slate-900">💳 {c.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.closingDay ? `Fecha dia ${c.closingDay}` : ''}
                        {c.dueDay ? ` • Vence dia ${c.dueDay}` : ''}
                        {c.limitAmount > 0 ? ` • Limite ${formatCurrency(c.limitAmount)}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteCreditCardConfig(c.id)}
                      className="text-rose-600 font-bold hover:underline cursor-pointer px-2"
                    >
                      Excluir
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 2: CONTABILIZAR / PAGAR FATURA NO FINAL DO MÊS */}
      {showSettleModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold text-slate-900 text-lg">
                  ✅ Contabilizar Fatura de {formatMonthLabel(selectedMonth)}
                </h3>
                <p className="text-xs text-slate-500">
                  Dê baixa nos gastos em aberto e escolha se deseja descontar do caixa da loja
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSettleModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-600 flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleConfirmSettle} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-600 uppercase block mb-1">
                  Qual Cartão Contabilizar?
                </label>
                <select
                  value={settleCardTarget}
                  onChange={e => setSettleCardTarget(e.target.value)}
                  className="input text-sm font-bold"
                >
                  <option value="ALL">Todos os cartões em aberto neste mês</option>
                  {creditMetrics.byCard.filter(c => c.open > 0).map(c => (
                    <option key={c.cardName} value={c.cardName}>
                      💳 {c.cardName} ({formatCurrency(c.open)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="p-4 rounded-2xl bg-violet-50 border border-violet-200 text-center">
                <div className="text-xs font-bold uppercase text-violet-600">Valor Total a Contabilizar</div>
                <div className="text-2xl font-black text-violet-950 mt-0.5">
                  {formatCurrency(settlePreviewAmount)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase block mb-1">
                    Data do Pagamento
                  </label>
                  <input
                    type="date"
                    value={settlePayDate}
                    onChange={e => setSettlePayDate(e.target.value)}
                    className="input text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase block mb-1">
                    Meio Utilizado
                  </label>
                  <select
                    value={settleChannel}
                    onChange={e => setSettleChannel(e.target.value)}
                    className="input text-xs font-bold"
                  >
                    {PAYMENT_CHANNELS.map(ch => (
                      <option key={ch.key} value={ch.key}>{ch.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settleDeductCashbox}
                  onChange={e => setSettleDeductCashbox(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-emerald-600"
                />
                <div className="text-xs">
                  <div className="font-extrabold text-slate-900">
                    Descontar pagamento automaticamente do Caixa da Loja
                  </div>
                  <div className="text-slate-500 mt-0.5">
                    Lança uma saída em Boletos/Faturas na data escolhida acima para abater do saldo de {store?.shortName}.
                  </div>
                </div>
              </label>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowSettleModal(false)}
                  className="btn btn-ghost flex-1"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={settling || settlePreviewAmount <= 0}
                  className="btn btn-success flex-1 font-extrabold"
                >
                  {settling ? 'Processando...' : '✅ Confirmar Baixa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
