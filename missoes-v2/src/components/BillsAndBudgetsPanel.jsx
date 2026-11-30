import { useState, useMemo } from 'react'
import toast from 'react-hot-toast'
import { useAuth } from '../hooks/useAuth'
import { useStore } from '../hooks/useStore'
import { formatCurrency } from '../utils/constants'
import {
  CREDIT_CARD_CATEGORIES,
  getCreditCatMeta,
  localDateISO,
  localMonthISO,
  parseMoneyInput,
  formatDateBR
} from '../utils/financeUtils'
import { dispatchDeviceNotification, playAlertChime } from './FinancialAlertsWatcher'

export default function BillsAndBudgetsPanel({ selectedMonth }) {
  const { store } = useAuth()
  const {
    financeBillsAll = [],
    saveFinanceBill,
    deleteFinanceBill,
    payFinanceBill,
    financeBudgetsAll = [],
    saveFinanceBudget,
    deleteFinanceBudget,
    financeCreditExpensesAll = []
  } = useStore()

  const activeMonth = selectedMonth || localMonthISO()
  const today = localDateISO()

  // Formulário de Boleto / Lembrete
  const [billTitle, setBillTitle] = useState('')
  const [billAmount, setBillAmount] = useState('')
  const [billDueDate, setBillDueDate] = useState(today)
  const [billScope, setBillScope] = useState('loja')
  const [billRecurring, setBillRecurring] = useState(false)
  const [savingBill, setSavingBill] = useState(false)

  // Formulário de Meta por Categoria
  const [budgetCat, setBudgetCat] = useState('cerveja_lazer')
  const [budgetLimit, setBudgetLimit] = useState('')
  const [savingBudget, setSavingBudget] = useState(false)

  const notifPermission = typeof window !== 'undefined' && 'Notification' in window
    ? Notification.permission
    : 'unsupported'
  const [permState, setPermState] = useState(notifPermission)

  const categorizedBills = useMemo(() => {
    const pending = (financeBillsAll || [])
      .filter(b => b.status !== 'paid')
      .sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')))
    const paid = (financeBillsAll || [])
      .filter(b => b.status === 'paid' && String(b.dueDate || '').startsWith(activeMonth))
      .sort((a, b) => String(b.paidAtDate || '').localeCompare(String(a.paidAtDate || '')))
    return { pending, paid }
  }, [financeBillsAll, activeMonth])

  const budgetRows = useMemo(() => {
    return (financeBudgetsAll || [])
      .filter(b => Number(b.monthlyLimit) > 0)
      .map(b => {
        const meta = getCreditCatMeta(b.category)
        const spent = (financeCreditExpensesAll || [])
          .filter(c => c.invoiceMonth === activeMonth && c.category === b.category)
          .reduce((s, c) => s + (Number(c.amount) || 0), 0)
        const limit = Number(b.monthlyLimit) || 1
        const pct = Math.round((spent / limit) * 100)
        return { ...b, meta, spent, limit, pct }
      })
      .sort((a, b) => b.pct - a.pct)
  }, [financeBudgetsAll, financeCreditExpensesAll, activeMonth])

  async function handleAddBillForm(e) {
    e.preventDefault()
    if (!billTitle.trim()) return toast.error('Informe o nome do boleto ou conta.')
    const val = parseMoneyInput(billAmount)
    if (val <= 0) return toast.error('Informe o valor do boleto.')
    if (!billDueDate) return toast.error('Escolha a data de vencimento.')

    setSavingBill(true)
    try {
      await saveFinanceBill({
        title: billTitle.trim(),
        amount: val,
        dueDate: billDueDate,
        scope: billScope,
        category: 'boletos',
        recurringMonthly: billRecurring,
        status: 'pending'
      })
      setBillTitle('')
      setBillAmount('')
      setBillRecurring(false)
      toast.success('Boleto agendado! O app vai te notificar no vencimento.')
    } catch (err) {
      toast.error(err.message || 'Erro ao salvar boleto.')
    } finally {
      setSavingBill(false)
    }
  }

  async function handleSaveBudgetForm(e) {
    e.preventDefault()
    const val = parseMoneyInput(budgetLimit)
    if (val <= 0) return toast.error('Informe um limite mensal maior que zero.')
    setSavingBudget(true)
    try {
      await saveFinanceBudget({ category: budgetCat, monthlyLimit: val })
      setBudgetLimit('')
      toast.success('Meta mensal configurada! Seu assessor avisará no WhatsApp e no App.')
    } catch (err) {
      toast.error(err.message || 'Erro ao salvar meta.')
    } finally {
      setSavingBudget(false)
    }
  }

  async function handleTestNotification() {
    if ('Notification' in window && Notification.permission !== 'granted') {
      const p = await Notification.requestPermission()
      setPermState(p)
      if (p !== 'granted') {
        toast.error('Permita notificações nas configurações do navegador/PWA para receber alertas.')
        return
      }
    }
    playAlertChime()
    const ok = await dispatchDeviceNotification(
      '🔔 Hoje vence o boleto: Exemplo Ambev',
      `Vencimento HOJE em ${store?.shortName || 'sua loja'} • R$ 890,00`,
      'mdl-test-' + Date.now()
    )
    if (ok) toast.success('Notificação disparada com sucesso no seu aparelho!')
    else toast('Alerta sonoro tocado! Para push na tela bloqueada do iPhone, abra pelo ícone instalado na Tela de Início.', { icon: '🔔' })
  }

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Topo: Central de Notificações do Aparelho */}
      <div className="rounded-2xl bg-gradient-to-r from-amber-500 via-orange-600 to-rose-600 text-white p-5 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg sm:text-xl font-extrabold">
              🔔 Boletos, Alertas de Vencimento & Metas do Assessor
            </h2>
            <span className="text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-white/20">
              {permState === 'granted' ? '✅ Notificações Ativas' : '⚠️ Clique ao lado para Ativar Push'}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-orange-50">
            Cadastre boletos aqui ou fale no WhatsApp (<em>“Me lembra dia 10 do boleto X”</em> / <em>“Define limite de cerveja 400”</em>). O app toca alerta no dia do vencimento e às 08h envia resumo no WhatsApp!
          </p>
        </div>

        <button
          type="button"
          onClick={handleTestNotification}
          className="px-4 py-2.5 rounded-xl bg-white text-rose-700 text-xs font-extrabold shadow hover:bg-orange-50 transition cursor-pointer shrink-0 self-start sm:self-center"
        >
          🔔 {permState === 'granted' ? 'Testar Notificação Agora' : 'Ativar & Testar Notificações'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* ESQUERDA: BOLETOS & CONTAS A PAGAR */}
        <div className="lg:col-span-7 space-y-4">
          <form onSubmit={handleAddBillForm} className="card p-5 bg-white space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="font-extrabold text-slate-900 text-base">
                📄 Agendar Boleto / Conta a Vencer
              </h3>
              <p className="text-xs text-slate-500">
                Você receberá alerta no App e aviso matinal no WhatsApp quando chegar o vencimento
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-6">
                <label className="text-xs font-bold text-slate-600 block mb-1">Descrição do Boleto / Conta</label>
                <input
                  type="text"
                  value={billTitle}
                  onChange={e => setBillTitle(e.target.value)}
                  placeholder="Ex: Boleto Ambev, Luz, Contador, Aluguel..."
                  className="input text-sm font-semibold py-2.5"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="text-xs font-bold text-slate-600 block mb-1">Valor (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={billAmount}
                  onChange={e => setBillAmount(e.target.value)}
                  placeholder="0,00"
                  className="input text-sm font-bold py-2.5"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="text-xs font-bold text-slate-600 block mb-1">Vencimento</label>
                <input
                  type="date"
                  value={billDueDate}
                  onChange={e => setBillDueDate(e.target.value)}
                  className="input text-sm font-semibold py-2.5"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="inline-flex rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setBillScope('loja')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                      billScope === 'loja' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    🏪 Conta da Loja
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillScope('pessoal')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                      billScope === 'pessoal' ? 'bg-white text-pink-700 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    👤 Conta Pessoal
                  </button>
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={billRecurring}
                    onChange={e => setBillRecurring(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>🔁 Repetir todo mês</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={savingBill}
                className="btn btn-primary px-5 py-2.5 text-xs font-extrabold cursor-pointer"
              >
                {savingBill ? 'Salvando...' : '➕ Agendar Lembrete'}
              </button>
            </div>
          </form>

          {/* Lista de Boletos Pendentes */}
          <div className="card p-5 bg-white space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 text-sm">
                🗓️ Próximos Vencimentos & Pendentes ({categorizedBills.pending.length})
              </h3>
              <span className="text-xs font-extrabold text-rose-600">
                Total: {formatCurrency(categorizedBills.pending.reduce((s, x) => s + (Number(x.amount) || 0), 0))}
              </span>
            </div>

            {categorizedBills.pending.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                Nenhum boleto pendente! Você também pode agendar falando no WhatsApp: <em>“Me lembra dia 15 do boleto de luz de 380 reais”</em>.
              </p>
            ) : (
              <div className="space-y-2">
                {categorizedBills.pending.map(bill => {
                  const isOverdue = bill.dueDate < today
                  const isToday = bill.dueDate === today
                  return (
                    <div
                      key={bill.id}
                      className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isOverdue
                          ? 'bg-rose-50 border-rose-300'
                          : isToday
                            ? 'bg-amber-50 border-amber-300'
                            : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                            isOverdue
                              ? 'bg-rose-600 text-white'
                              : isToday
                                ? 'bg-amber-500 text-white'
                                : 'bg-slate-200 text-slate-700'
                          }`}>
                            {isOverdue ? '🚨 VENCIDO' : isToday ? '🔔 VENCE HOJE' : formatDateBR(bill.dueDate)}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                            {bill.scope === 'pessoal' ? '👤 Pessoal' : `🏪 ${store?.shortName}`}
                          </span>
                          {bill.recurringMonthly && (
                            <span className="text-[10px] font-bold text-indigo-700">🔁 Mensal</span>
                          )}
                        </div>
                        <div className="font-extrabold text-sm text-slate-900">{bill.title}</div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center">
                        <span className="font-black text-sm text-slate-900 mr-1">
                          {formatCurrency(bill.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await payFinanceBill(bill, { deductFromCashbox: bill.scope !== 'pessoal', paymentChannel: 'pix' })
                            toast.success(`Boleto "${bill.title}" baixado como PAGO!`)
                          }}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
                        >
                          ✅ Dar Baixa
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteFinanceBill(bill.id)}
                          className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-rose-600 text-xs font-bold cursor-pointer"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {categorizedBills.paid.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-1.5">
                <div className="text-[11px] font-bold uppercase text-slate-400">
                  Já Pagos Neste Mês ({categorizedBills.paid.length})
                </div>
                {categorizedBills.paid.slice(0, 6).map(b => (
                  <div key={b.id} className="flex items-center justify-between text-xs text-slate-500 bg-slate-50 px-3 py-1.5 rounded-lg">
                    <span>✅ {b.title} (Pago em {formatDateBR(b.paidAtDate || b.dueDate)})</span>
                    <div className="flex items-center gap-2">
                      <strong>{formatCurrency(b.amount)}</strong>
                      <button
                        type="button"
                        onClick={() => deleteFinanceBill(b.id)}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* DIREITA: METAS DE GASTOS POR CATEGORIA ("ASSESSOR NO PÉ") */}
        <div className="lg:col-span-5 space-y-4">
          <form onSubmit={handleSaveBudgetForm} className="card p-5 bg-white space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="font-extrabold text-slate-900 text-base">
                🎯 Metas Mensais por Categoria
              </h3>
              <p className="text-xs text-slate-500">
                Defina quanto pode gastar em Cerveja/Lazer, Shopping, Mercado, etc. O Assessor avisa na hora no WhatsApp!
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-600 block mb-1">Categoria</label>
                <select
                  value={budgetCat}
                  onChange={e => setBudgetCat(e.target.value)}
                  className="input text-sm font-semibold py-2.5"
                >
                  {CREDIT_CARD_CATEGORIES.map(c => (
                    <option key={c.key} value={c.key}>
                      {c.icon} {c.label} ({c.scope === 'pessoal' ? 'Pessoal' : c.scope === 'loja' ? 'Loja' : 'Geral'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  value={budgetLimit}
                  onChange={e => setBudgetLimit(e.target.value)}
                  placeholder="Teto mensal ex: 400,00"
                  className="input flex-1 text-sm font-bold py-2.5"
                />
                <button
                  type="submit"
                  disabled={savingBudget}
                  className="btn btn-primary px-4 py-2.5 text-xs font-extrabold cursor-pointer shrink-0"
                >
                  Salvar Meta
                </button>
              </div>
            </div>
          </form>

          <div className="card p-5 bg-white space-y-3">
            <h3 className="font-extrabold text-slate-900 text-sm">
              📊 Termômetro das Suas Metas ({activeMonth})
            </h3>

            {budgetRows.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                Nenhuma meta cadastrada ainda. Cadastre acima ou diga no WhatsApp: <em>“Define meu limite de cerveja em 400 reais”</em>.
              </p>
            ) : (
              <div className="space-y-3">
                {budgetRows.map(row => {
                  const barColor = row.pct > 100 ? 'bg-rose-600' : row.pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500'
                  return (
                    <div key={row.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-800">
                          {row.meta.icon} {row.meta.label}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className={`text-xs font-black ${
                            row.pct > 100 ? 'text-rose-600' : row.pct >= 80 ? 'text-amber-600' : 'text-emerald-700'
                          }`}>
                            {row.pct}%
                          </span>
                          <button
                            type="button"
                            onClick={() => deleteFinanceBudget(row.category)}
                            className="text-[11px] text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Remover meta"
                          >
                            ✕
                          </button>
                        </div>
                      </div>

                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${barColor} transition-all`}
                          style={{ width: `${Math.min(100, row.pct)}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>Gasto: <strong className="text-slate-800">{formatCurrency(row.spent)}</strong></span>
                        <span>Meta: <strong className="text-slate-800">{formatCurrency(row.limit)}</strong></span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
