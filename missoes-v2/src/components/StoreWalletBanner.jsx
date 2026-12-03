import { useState, useEffect, useMemo } from 'react'
import { useAuth } from '../hooks/useAuth'
import { useStore } from '../hooks/useStore'
import {
  computeMonthSummary,
  displayCurrency,
  formatDateBR,
  formatMonthLabel,
  localDateISO,
  localMonthISO,
  parseMoneyInput,
  shiftDateISO,
  shiftMonthISO
} from '../utils/financeUtils'
import { formatCurrency } from '../utils/constants'
import { triggerAcquirerAutoReconcile } from './AutoAcquirerReconciler'

const API_ACQUIRERS_URL = 'https://missoes-da-loja.vercel.app/api/acquirers'

export default function StoreWalletBanner({
  selectedMonth,
  selectedDate,
  onSelectMonth,
  compactDashboard = false,
  onOpenAdmin
}) {
  const { storeId, store, isManager } = useAuth()
  const {
    financeMonthsAll = [],
    financeDaysAll = [],
    financePayrollAll = [],
    financeCreditExpensesAll = [],
    saveFinanceMonth
  } = useStore()

  const activeMonth = selectedMonth || localMonthISO()

  // Persistent privacy & visibility states per store
  const maskStorageKey = `mdl_wallet_mask_${storeId}`
  const collapseStorageKey = `mdl_wallet_collapse_${storeId}`

  const [valuesHidden, setValuesHidden] = useState(() => {
    try { return localStorage.getItem(maskStorageKey) === '1' } catch { return false }
  })
  const [walletHidden, setWalletHidden] = useState(() => {
    try { return localStorage.getItem(collapseStorageKey) === '1' } catch { return false }
  })

  useEffect(() => {
    try { setValuesHidden(localStorage.getItem(maskStorageKey) === '1') } catch {}
    try { setWalletHidden(localStorage.getItem(collapseStorageKey) === '1') } catch {}
  }, [maskStorageKey, collapseStorageKey])

  function toggleMaskValues() {
    setValuesHidden(prev => {
      const next = !prev
      try {
        localStorage.setItem(maskStorageKey, next ? '1' : '0')
        window.dispatchEvent(new Event('mdl_wallet_vis_change'))
      } catch {}
      return next
    })
  }

  function toggleHideWallet() {
    setWalletHidden(prev => {
      const next = !prev
      try {
        localStorage.setItem(collapseStorageKey, next ? '1' : '0')
        window.dispatchEvent(new Event('mdl_wallet_vis_change'))
      } catch {}
      return next
    })
  }

  const summary = useMemo(
    () => computeMonthSummary(activeMonth, financeMonthsAll, financeDaysAll, financePayrollAll),
    [activeMonth, financeMonthsAll, financeDaysAll, financePayrollAll]
  )

  const openCreditInMonth = useMemo(() => {
    return (financeCreditExpensesAll || [])
      .filter(x => x.invoiceMonth === activeMonth && x.status !== 'paid')
      .reduce((s, x) => s + (Number(x.amount) || 0), 0)
  }, [activeMonth, financeCreditExpensesAll])

  const prevMonthKey = useMemo(() => shiftMonthISO(activeMonth, -1), [activeMonth])
  const prevSummary = useMemo(
    () => computeMonthSummary(prevMonthKey, financeMonthsAll, financeDaysAll, financePayrollAll),
    [prevMonthKey, financeMonthsAll, financeDaysAll, financePayrollAll]
  )

  // Modal state for Opening / Editing Month Cashbox
  const [showOpenModal, setShowOpenModal] = useState(false)
  const [openingInput, setOpeningInput] = useState('')
  const [goalInput, setGoalInput] = useState('')
  const [notesInput, setNotesInput] = useState('')
  const [statusInput, setStatusInput] = useState('open')
  const [savingMonth, setSavingMonth] = useState(false)

  // Live Auto-Conciliação + Saldo Atual de Hoje + Modal de Valores por Maquininha (Stone & Rede)
  const todayISO = localDateISO()
  const activeDayISO = selectedDate || todayISO
  const [showMachinesModal, setShowMachinesModal] = useState(false)
  const [machineModalDate, setMachineModalDate] = useState(activeDayISO)

  useEffect(() => {
    setMachineModalDate(selectedDate || todayISO)
  }, [selectedDate, todayISO])

  // Dias recentes que já possuem conciliação automática da Stone ou da Rede
  const recentReconciledDays = useMemo(() => {
    return [...(financeDaysAll || [])]
      .filter(d => d?.autoAcquirers && (d.autoAcquirers.stone || d.autoAcquirers.rede))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
      .slice(0, 8)
  }, [financeDaysAll])

  const getAcquirerBreakdownForDate = (targetDate) => {
    const doc = (financeDaysAll || []).find(d => d.date === targetDate) || null
    const st = doc?.autoAcquirers?.stone || null
    const rd = doc?.autoAcquirers?.rede || null

    const sumMod = (obj) => {
      if (!obj) return 0
      if (Number(obj.grossTotal) > 0) return Number(obj.grossTotal)
      return Math.round(((Number(obj.credito) || 0) + (Number(obj.debito) || 0) + (Number(obj.voucher) || 0) + (Number(obj.pix) || 0)) * 100) / 100
    }

    const stoneGross = sumMod(st)
    const redeGross = sumMod(rd)
    const stoneFee = Number(st?.feeTotal) || 0
    const redeFee = Number(rd?.feeTotal) || 0
    const stoneNet = Number(st?.netTotal) || Math.max(0, Math.round((stoneGross - stoneFee) * 100) / 100)
    const redeNet = Number(rd?.netTotal) || Math.max(0, Math.round((redeGross - redeFee) * 100) / 100)

    return {
      date: targetDate,
      stone: {
        active: Boolean(st && stoneGross > 0),
        credito: Number(st?.credito) || 0,
        debito: Number(st?.debito) || 0,
        voucher: Number(st?.voucher) || 0,
        pix: Number(st?.pix) || 0,
        grossTotal: stoneGross,
        feeTotal: stoneFee,
        netTotal: stoneNet,
        txCount: Number(st?.txCount) || 0,
        syncedAtMs: st?.syncedAtMs || 0
      },
      rede: {
        active: Boolean(rd && redeGross > 0),
        credito: Number(rd?.credito) || 0,
        debito: Number(rd?.debito) || 0,
        voucher: Number(rd?.voucher) || 0,
        pix: Number(rd?.pix) || 0,
        grossTotal: redeGross,
        feeTotal: redeFee,
        netTotal: redeNet,
        txCount: Number(rd?.txCount) || 0,
        syncedAtMs: rd?.syncedAtMs || 0
      },
      combinedGross: Math.round((stoneGross + redeGross) * 100) / 100,
      combinedFee: Math.round((stoneFee + redeFee) * 100) / 100,
      combinedNet: Math.round((stoneNet + redeNet) * 100) / 100
    }
  }

  const activeDayMachines = useMemo(
    () => getAcquirerBreakdownForDate(activeDayISO),
    [financeDaysAll, activeDayISO]
  )
  const latestClosedMachines = useMemo(
    () => (recentReconciledDays[0] ? getAcquirerBreakdownForDate(recentReconciledDays[0].date) : null),
    [financeDaysAll, recentReconciledDays]
  )
  const modalMachines = useMemo(
    () => getAcquirerBreakdownForDate(machineModalDate),
    [financeDaysAll, machineModalDate]
  )

  const todayMetrics = useMemo(() => {
    const dayDoc = (financeDaysAll || []).find(d => d.date === activeDayISO) || null
    const dayPay = (financePayrollAll || []).filter(p => p.date === activeDayISO)
    const inflows = Number(dayDoc?.totalInflows) || 0
    const opOut = Number(dayDoc?.totalOutflows) || 0
    const payOut = dayPay.reduce((s, x) => s + (Number(x.amount) || 0), 0)
    const totalOut = opOut + payOut
    return {
      inflows,
      totalOut,
      net: Math.round((inflows - totalOut) * 100) / 100
    }
  }, [financeDaysAll, financePayrollAll, activeDayISO])

  const [syncState, setSyncState] = useState(() => {
    try { return window.__mdlAcquirerSync?.[storeId] || null } catch { return null }
  })
  const [quickStoneCode, setQuickStoneCode] = useState('')
  const [quickRedePv, setQuickRedePv] = useState('')
  const [savingQuickCfg, setSavingQuickCfg] = useState(false)

  useEffect(() => {
    try { setSyncState(window.__mdlAcquirerSync?.[storeId] || null) } catch {}
    const onSync = (ev) => {
      if (!ev?.detail?.storeId || ev.detail.storeId === storeId) {
        setSyncState(ev.detail)
      }
    }
    window.addEventListener('mdl_acquirer_sync_update', onSync)
    return () => window.removeEventListener('mdl_acquirer_sync_update', onSync)
  }, [storeId])

  async function handleSaveQuickAcquirerConfig(e) {
    e?.preventDefault?.()
    const cleanStone = quickStoneCode.replace(/\D/g, '')
    const cleanPv = quickRedePv.replace(/\D/g, '')
    if (!cleanStone && !cleanPv) return
    setSavingQuickCfg(true)
    try {
      await fetch(API_ACQUIRERS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_config',
          storeId,
          stoneCode: cleanStone,
          redePv: cleanPv,
          valueMode: 'gross'
        })
      })
      setQuickStoneCode('')
      setQuickRedePv('')
      await triggerAcquirerAutoReconcile(storeId, 6)
    } catch (err) {
      console.error('Erro ao salvar config automática:', err)
    } finally {
      setSavingQuickCfg(false)
    }
  }

  if (!isManager) return null

  function openConfigModal() {
    setOpeningInput(summary.isOpened ? String(summary.openingBalance || 0) : '')
    setGoalInput(summary.revenueGoal > 0 ? String(summary.revenueGoal) : '')
    setNotesInput(summary.monthDoc?.notes || '')
    setStatusInput(summary.monthDoc?.status || 'open')
    setShowOpenModal(true)
  }

  async function handleSaveMonthConfig(e) {
    e?.preventDefault?.()
    setSavingMonth(true)
    try {
      await saveFinanceMonth({
        monthKey: activeMonth,
        openingBalance: parseMoneyInput(openingInput),
        revenueGoal: parseMoneyInput(goalInput),
        status: statusInput,
        notes: notesInput,
        openedAtHuman: summary.monthDoc?.openedAtHuman
      })
      setShowOpenModal(false)
    } catch (err) {
      console.error('Erro ao salvar caixa do mês:', err)
      alert('Erro ao salvar abertura de caixa: ' + (err.message || 'Tente novamente.'))
    } finally {
      setSavingMonth(false)
    }
  }

  const isNegative = summary.walletBalance < 0

  // Distinct visual theme per store so cashboxes are never visually confused
  const walletThemes = {
    loja_principal: {
      gradient: 'linear-gradient(135deg, #0f172a 0%, #312e81 55%, #0f172a 100%)',
      pillBg: 'bg-indigo-950 border-indigo-700/80',
      iconBg: 'from-violet-500 to-indigo-600',
      unitBadge: 'bg-indigo-500/25 text-indigo-200 border-indigo-400/30'
    },
    loja_bogados: {
      gradient: 'linear-gradient(135deg, #042f2e 0%, #0e7490 55%, #083344 100%)',
      pillBg: 'bg-cyan-950 border-cyan-700/80',
      iconBg: 'from-cyan-400 to-teal-600',
      unitBadge: 'bg-cyan-500/25 text-cyan-100 border-cyan-400/30'
    },
    loja_bar: {
      gradient: 'linear-gradient(135deg, #1c1917 0%, #9a3412 55%, #292524 100%)',
      pillBg: 'bg-stone-900 border-orange-700/80',
      iconBg: 'from-orange-500 to-amber-600',
      unitBadge: 'bg-orange-500/25 text-orange-100 border-orange-400/30'
    }
  }
  const wTheme = walletThemes[storeId] || walletThemes.loja_principal

  // Minimized / Hidden pill state ("opção de esconder ela também")
  if (walletHidden) {
    return (
      <div className={`flex items-center justify-between gap-2 text-white px-4 py-2.5 rounded-2xl shadow-md border ${wTheme.pillBg}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-base">🏦</span>
          <span className="text-xs sm:text-sm font-bold truncate">
            Caixa Individual — {store?.shortName || 'Loja'} ({formatMonthLabel(activeMonth, true)})
          </span>
          <span className={`text-xs font-extrabold px-2 py-0.5 rounded-full ${isNegative ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'}`}>
            {valuesHidden ? 'R$ ••••••' : formatCurrency(summary.walletBalance)}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMachineModalDate(activeDayISO)
              setShowMachinesModal(true)
            }}
            title="Ver valores conciliados da Stone e da Rede"
            className="px-2.5 py-1 rounded-lg bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/30 text-emerald-200 text-xs font-bold cursor-pointer transition flex items-center gap-1"
          >
            <span>📠</span>
            <span className="hidden sm:inline">Maquininhas</span>
          </button>
          <button
            type="button"
            onClick={toggleMaskValues}
            title={valuesHidden ? 'Mostrar valores' : 'Ocultar valores'}
            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-xs font-semibold cursor-pointer transition"
          >
            {valuesHidden ? '🙈' : '👁️'}
          </button>
          <button
            type="button"
            onClick={toggleHideWallet}
            className="px-3 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-white text-xs font-bold cursor-pointer transition"
          >
            Mostrar Caixa ▾
          </button>
        </div>
      </div>
    )
  }

  return (
    <>
      <div
        className="rounded-2xl sm:rounded-3xl p-4 sm:p-5 text-white shadow-xl border border-white/15 transition-all"
        style={{
          background: wTheme.gradient
        }}
      >
        {/* Top Row: Title + Month Selector + Visibility Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${wTheme.iconBg} flex items-center justify-center text-lg shadow-md shrink-0`}>
              🏦
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-white">
                  Caixa Individual — {store?.shortName || 'Unidade'}
                </span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${wTheme.unitBadge}`}>
                  🔒 Exclusivo desta Loja
                </span>
                {summary.isOpened ? (
                  summary.status === 'closed' ? (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30">
                      🔒 Caixa Fechado
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                      🟢 Caixa Aberto
                    </span>
                  )
                ) : (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/30">
                    ⚡ Abertura Pendente
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-300">
                {store?.name || 'Loja'} • Saldo isolado (não mistura com outras unidades)
              </div>
            </div>
          </div>

          {/* Month Switcher + Privacy Buttons */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {onSelectMonth ? (
              <div className="flex items-center bg-white/10 rounded-xl p-0.5 border border-white/10">
                <button
                  type="button"
                  onClick={() => onSelectMonth(shiftMonthISO(activeMonth, -1))}
                  className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-xs font-bold cursor-pointer"
                  title="Mês anterior"
                >
                  ◀
                </button>
                <input
                  type="month"
                  value={activeMonth}
                  onChange={e => e.target.value && onSelectMonth(e.target.value)}
                  className="bg-transparent text-white text-xs font-bold px-1.5 py-1 focus:outline-none cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => onSelectMonth(shiftMonthISO(activeMonth, 1))}
                  className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-xs font-bold cursor-pointer"
                  title="Próximo mês"
                >
                  ▶
                </button>
              </div>
            ) : (
              <span className="text-xs font-bold px-2.5 py-1 rounded-xl bg-white/10 text-slate-200">
                📅 {formatMonthLabel(activeMonth)}
              </span>
            )}

            <button
              type="button"
              onClick={() => {
                setMachineModalDate(activeDayISO)
                setShowMachinesModal(true)
              }}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500/30 to-orange-500/30 hover:from-emerald-500/45 hover:to-orange-500/45 border border-white/20 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition shadow-xs"
              title="Abrir janela com valores conciliados por maquininha (Stone e Rede)"
            >
              <span>📠</span>
              <span>Stone & Rede</span>
            </button>

            <button
              type="button"
              onClick={toggleMaskValues}
              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1 cursor-pointer transition"
              title={valuesHidden ? 'Mostrar valores financeiros' : 'Ocultar valores (Modo Privacidade)'}
            >
              <span>{valuesHidden ? '🙈' : '👁️'}</span>
              <span className="hidden sm:inline">{valuesHidden ? 'Mostrar' : 'Ocultar'}</span>
            </button>

            <button
              type="button"
              onClick={toggleHideWallet}
              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-slate-300 cursor-pointer transition"
              title="Minimizar / esconder carteira"
            >
              Esconder ▴
            </button>
          </div>
        </div>

        {/* Main Wallet Balance & Quick Actions */}
        <div className="mt-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Saldo Disponível em Caixa ({formatMonthLabel(activeMonth)})
            </div>
            <div className={`text-2xl sm:text-4xl font-black tracking-tight mt-0.5 ${isNegative ? 'text-rose-400' : 'text-emerald-400'}`}>
              {displayCurrency(summary.walletBalance, valuesHidden)}
            </div>
            <div className="text-xs text-slate-300 mt-1 flex items-center gap-2 flex-wrap">
              <span>
                Resultado operacional do mês:{' '}
                <strong className={summary.operationalNet >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                  {summary.operationalNet >= 0 && !valuesHidden ? '+' : ''}
                  {displayCurrency(summary.operationalNet, valuesHidden)}
                </strong>
              </span>
              {summary.totalInflows > 0 && !valuesHidden && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/10 text-slate-200 font-semibold">
                  Margem: {summary.netMarginPct.toFixed(1)}%
                </span>
              )}
            </div>

            {/* Saldo Atual do Dia + Resumo Stone & Rede + Botão Janela das Maquininhas */}
            <div className="mt-2.5 flex items-center gap-2 flex-wrap">
              <div className="inline-flex items-center gap-2 flex-wrap bg-black/25 border border-white/10 rounded-xl px-3 py-1.5 text-xs">
                <span className="font-bold text-slate-200">
                  📅 Saldo do Dia ({formatDateBR(activeDayISO).slice(0, 5)}):{' '}
                  <strong className={todayMetrics.net >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                    {todayMetrics.net >= 0 && !valuesHidden ? '+' : ''}
                    {displayCurrency(todayMetrics.net, valuesHidden)}
                  </strong>
                </span>
                {!valuesHidden && (todayMetrics.inflows > 0 || todayMetrics.totalOut > 0) && (
                  <span className="text-[11px] text-slate-300">
                    (🟢 {formatCurrency(todayMetrics.inflows)} • 🔴 {formatCurrency(todayMetrics.totalOut)})
                  </span>
                )}
                <span className="text-white/25">|</span>
                {syncState?.syncing ? (
                  <span className="text-[11px] font-bold text-amber-300 animate-pulse">
                    🔄 Conciliando Stone & Rede...
                  </span>
                ) : syncState?.result?.lastSyncTimeHM ? (
                  <button
                    type="button"
                    onClick={() => triggerAcquirerAutoReconcile(storeId, 5)}
                    title="Clique para forçar nova conciliação agora"
                    className="text-[11px] font-bold text-emerald-300 hover:underline cursor-pointer flex items-center gap-1"
                  >
                    <span>⚡ Conciliado às {syncState.result.lastSyncTimeHM}</span>
                    <span>↻</span>
                  </button>
                ) : syncState?.result?.skipped ? (
                  <span className="text-[11px] text-slate-400">
                    🔒 Isolado (aguardando chaves desta unidade)
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => triggerAcquirerAutoReconcile(storeId, 5)}
                    className="text-[11px] font-bold text-sky-300 hover:underline cursor-pointer"
                  >
                    🔄 Conciliar Agora
                  </button>
                )}
              </div>

              {/* Pílula clicável com valores conciliados da Stone e da Rede -> abre a janela detalhada! */}
              <button
                type="button"
                onClick={() => {
                  setMachineModalDate(activeDayISO)
                  setShowMachinesModal(true)
                }}
                title="Clique para abrir a janela detalhada da Stone e da Rede neste dia"
                className="inline-flex items-center gap-2 flex-wrap bg-white/10 hover:bg-white/20 border border-white/20 rounded-xl px-3 py-1.5 text-xs cursor-pointer transition shadow-xs"
              >
                <span className="text-sm">📠</span>
                <span className="font-bold text-emerald-300">
                  Stone: {displayCurrency(activeDayMachines.stone.grossTotal, valuesHidden)}
                </span>
                <span className="text-white/30">•</span>
                <span className="font-bold text-orange-300">
                  Rede: {displayCurrency(activeDayMachines.rede.grossTotal, valuesHidden)}
                </span>
                {activeDayMachines.combinedGross === 0 && latestClosedMachines && latestClosedMachines.date !== activeDayISO && !valuesHidden && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200">
                    Últ. fechado ({formatDateBR(latestClosedMachines.date).slice(0, 5)}): {formatCurrency(latestClosedMachines.combinedGross)}
                  </span>
                )}
                <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-white/15 text-white">
                  Ver Detalhes ↗
                </span>
              </button>
            </div>

            {/* Ativação Única (aparece 1 única vez se a loja já tem chave na Vercel mas ainda não gravou o Stone Code na nuvem) */}
            {syncState?.result?.needsIdentifierSetup && (
              <form
                onSubmit={handleSaveQuickAcquirerConfig}
                className="mt-2.5 p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex flex-wrap items-center gap-2 text-xs"
              >
                <span className="font-bold text-emerald-200">
                  ⚡ Ative 1 única vez a conciliação automática diária ({store?.shortName}):
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="Stone Code (9 dígitos)"
                  value={quickStoneCode}
                  onChange={e => setQuickStoneCode(e.target.value)}
                  className="px-2.5 py-1 rounded-lg bg-slate-900/80 border border-white/20 text-white text-xs font-bold w-40 focus:outline-none"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="PV Rede (opcional)"
                  value={quickRedePv}
                  onChange={e => setQuickRedePv(e.target.value)}
                  className="px-2.5 py-1 rounded-lg bg-slate-900/80 border border-white/20 text-white text-xs font-bold w-36 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingQuickCfg}
                  className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs cursor-pointer"
                >
                  {savingQuickCfg ? 'Ativando...' : 'Ativar Automático 24h'}
                </button>
              </form>
            )}
          </div>

          {/* Breakdown Mini Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1 lg:max-w-2xl">
            <div className="bg-white/5 border border-white/10 rounded-xl p-2.5">
              <div className="text-[10px] text-slate-400 font-semibold uppercase">Abertura Mês</div>
              <div className="text-xs sm:text-sm font-bold text-slate-100 mt-0.5 truncate">
                {displayCurrency(summary.openingBalance, valuesHidden)}
              </div>
            </div>
            <div className="bg-emerald-500/10 border border-emerald-400/20 rounded-xl p-2.5">
              <div className="text-[10px] text-emerald-300 font-semibold uppercase">+ Entradas</div>
              <div className="text-xs sm:text-sm font-bold text-emerald-300 mt-0.5 truncate">
                {displayCurrency(summary.totalInflows, valuesHidden)}
              </div>
            </div>
            <div className="bg-rose-500/10 border border-rose-400/20 rounded-xl p-2.5">
              <div className="text-[10px] text-rose-300 font-semibold uppercase">- Despesas Dia</div>
              <div className="text-xs sm:text-sm font-bold text-rose-300 mt-0.5 truncate">
                {displayCurrency(summary.totalOperationalOutflows, valuesHidden)}
              </div>
            </div>
            <div className="bg-amber-500/10 border border-amber-400/20 rounded-xl p-2.5">
              <div className="text-[10px] text-amber-300 font-semibold uppercase">- Funcionários</div>
              <div className="text-xs sm:text-sm font-bold text-amber-200 mt-0.5 truncate">
                {displayCurrency(summary.totalPayroll, valuesHidden)}
              </div>
            </div>
          </div>
        </div>

        {/* Optional Monthly Revenue Goal Progress */}
        {summary.revenueGoal > 0 && (
          <div className="mt-3 pt-2.5 border-t border-white/10">
            <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
              <span>🎯 Meta de Faturamento Mensal: {displayCurrency(summary.revenueGoal, valuesHidden)}</span>
              <span className="font-bold text-emerald-300">{summary.goalProgressPct.toFixed(1)}% atingida</span>
            </div>
            <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-emerald-400 transition-all duration-500"
                style={{ width: `${Math.min(100, summary.goalProgressPct)}%` }}
              />
            </div>
          </div>
        )}

        {/* Action Footer */}
        <div className="mt-3.5 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={openConfigModal}
              className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
            >
              <span>{summary.isOpened ? '⚙️ Ajustar Caixa do Mês' : '🔓 Abrir Caixa de ' + formatMonthLabel(activeMonth, true)}</span>
            </button>
            {summary.activeInflowDays > 0 && (
              <span className="text-[11px] text-slate-400">
                {summary.activeInflowDays} {summary.activeInflowDays === 1 ? 'dia lançado' : 'dias lançados'}
              </span>
            )}
            {openCreditInMonth > 0 && (
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-violet-500/20 text-violet-200 border border-violet-400/30">
                💳 Fatura Crédito aberta: {displayCurrency(openCreditInMonth, valuesHidden)} (Pós-fatura: {displayCurrency(summary.walletBalance - openCreditInMonth, valuesHidden)})
              </span>
            )}
          </div>

          {compactDashboard && onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:opacity-95 text-white text-xs font-extrabold shadow-md cursor-pointer transition flex items-center gap-1.5"
            >
              <span>📊 Abrir Administração & Lançar Dia</span>
              <span>→</span>
            </button>
          )}
        </div>
      </div>

      {/* Modal: Abrir / Ajustar Caixa do Mês */}
      {showOpenModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold text-slate-900 text-lg">
                  🏦 Caixa Individual — {store?.shortName} ({formatMonthLabel(activeMonth)})
                </h3>
                <p className="text-xs text-slate-500">
                  Saldo inicial exclusivo da unidade <strong>{store?.name}</strong> (não mistura com outras lojas).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowOpenModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveMonthConfig} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-600 uppercase">
                    Saldo Inicial de Abertura (R$)
                  </label>
                  {(prevSummary.isOpened || prevSummary.totalInflows > 0 || prevSummary.totalOutflows > 0) && (
                    <button
                      type="button"
                      onClick={() => setOpeningInput(String(Math.max(0, Math.round(prevSummary.walletBalance * 100) / 100)))}
                      className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                    >
                      Usar final de {formatMonthLabel(prevMonthKey, true)} ({formatCurrency(prevSummary.walletBalance)})
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Ex: 2500,00"
                  className="input font-bold text-lg"
                  value={openingInput}
                  onChange={e => setOpeningInput(e.target.value)}
                  autoFocus
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Conforme os dias forem alimentados, as entradas somam e as saídas/salários descontam deste saldo automaticamente.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase block mb-1">
                    Meta Mensal (Opcional)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Ex: 60000,00"
                    className="input font-semibold text-sm"
                    value={goalInput}
                    onChange={e => setGoalInput(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase block mb-1">
                    Status do Caixa
                  </label>
                  <select
                    className="input font-semibold text-sm"
                    value={statusInput}
                    onChange={e => setStatusInput(e.target.value)}
                  >
                    <option value="open">🟢 Caixa Aberto</option>
                    <option value="closed">🔒 Caixa Fechado</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 uppercase block mb-1">
                  Observações do Mês (Opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Reserva de troco + saldo conta PJ"
                  className="input text-sm"
                  value={notesInput}
                  onChange={e => setNotesInput(e.target.value)}
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowOpenModal(false)}
                  className="btn btn-ghost flex-1"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingMonth}
                  className="btn btn-primary flex-1"
                >
                  {savingMonth ? 'Salvando...' : '💾 Salvar Caixa do Mês'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* JANELA DEDICADA: VALORES CONCILIADOS POR MAQUININHA (STONE & REDE) NO DIA */}
      {showMachinesModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto animate-fade-in">
          <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden my-auto">
            {/* Header da Janela */}
            <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xl">📠</span>
                  <h3 className="font-extrabold text-base sm:text-lg">
                    Valores Conciliados por Maquininha — {store?.shortName || 'Unidade'}
                  </h3>
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  Vendas conciliadas de cada operadora até o momento para a data selecionada
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={syncState?.syncing}
                  onClick={() => triggerAcquirerAutoReconcile(storeId, 6)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/30 text-emerald-200 text-xs font-extrabold cursor-pointer transition"
                >
                  {syncState?.syncing ? '⏳ Conciliando...' : '🔄 Atualizar'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowMachinesModal(false)}
                  className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold flex items-center justify-center cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* Seletor de Data Rápido dentro da Janela */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-2xl p-3">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMachineModalDate(shiftDateISO(machineModalDate, -1))}
                    className="w-9 h-9 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 font-bold text-slate-700 cursor-pointer"
                  >
                    ◀
                  </button>
                  <input
                    type="date"
                    value={machineModalDate}
                    onChange={e => e.target.value && setMachineModalDate(e.target.value)}
                    className="input text-xs sm:text-sm font-extrabold py-1.5 px-2.5 w-auto min-h-[36px]"
                  />
                  <button
                    type="button"
                    onClick={() => setMachineModalDate(shiftDateISO(machineModalDate, 1))}
                    className="w-9 h-9 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 font-bold text-slate-700 cursor-pointer"
                  >
                    ▶
                  </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setMachineModalDate(todayISO)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                      machineModalDate === todayISO
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Hoje ({formatDateBR(todayISO).slice(0, 5)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setMachineModalDate(shiftDateISO(todayISO, -1))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                      machineModalDate === shiftDateISO(todayISO, -1)
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Ontem ({formatDateBR(shiftDateISO(todayISO, -1)).slice(0, 5)})
                  </button>
                </div>
              </div>

              {/* Aviso inteligente se estiver olhando Hoje ainda antes do fechamento das 04h da Stone */}
              {machineModalDate === todayISO && modalMachines.stone.grossTotal === 0 && latestClosedMachines && (
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 flex-wrap text-xs text-amber-950">
                  <span>
                    ℹ️ A Stone fecha o lote oficial do dia corrente na virada noturna (04:00h). O último dia fechado (<strong>{formatDateBR(latestClosedMachines.date)}</strong>) já conciliou <strong>{formatCurrency(latestClosedMachines.combinedGross)}</strong>!
                  </span>
                  <button
                    type="button"
                    onClick={() => setMachineModalDate(latestClosedMachines.date)}
                    className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs cursor-pointer shrink-0"
                  >
                    Ver {formatDateBR(latestClosedMachines.date).slice(0, 5)} →
                  </button>
                </div>
              )}

              {/* Grid Lado a Lado: STONE x REDE */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* CARD STONE */}
                <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-emerald-200/80 pb-2.5">
                    <div>
                      <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                        <span>💚 Maquininha STONE</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {modalMachines.stone.txCount > 0
                          ? `${modalMachines.stone.txCount} venda(s) conciliada(s)`
                          : 'Nenhuma venda fechada nesta data'}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-bold uppercase text-slate-400">Total Bruto</div>
                      <div className="text-lg font-black text-emerald-700">
                        {formatCurrency(modalMachines.stone.grossTotal)}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between bg-white rounded-xl px-3 py-2 border border-emerald-100">
                      <span className="font-semibold text-slate-600">💳 Crédito</span>
                      <strong className="text-slate-900">{formatCurrency(modalMachines.stone.credito)}</strong>
                    </div>
                    <div className="flex items-center justify-between bg-white rounded-xl px-3 py-2 border border-emerald-100">
                      <span className="font-semibold text-slate-600">🏧 Débito</span>
                      <strong className="text-slate-900">{formatCurrency(modalMachines.stone.debito)}</strong>
                    </div>
                    <div className="flex items-center justify-between bg-white rounded-xl px-3 py-2 border border-emerald-100">
                      <span className="font-semibold text-slate-600">🎫 Voucher</span>
                      <strong className="text-slate-900">{formatCurrency(modalMachines.stone.voucher)}</strong>
                    </div>
                    <div className="flex items-center justify-between bg-white rounded-xl px-3 py-2 border border-emerald-100">
                      <span className="font-semibold text-slate-600">⚡ PIX Máquina</span>
                      <strong className="text-slate-900">{formatCurrency(modalMachines.stone.pix)}</strong>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-emerald-200/70 flex items-center justify-between text-[11px]">
                    <span className="text-rose-600 font-bold">
                      Taxa: -{formatCurrency(modalMachines.stone.feeTotal)}
                    </span>
                    <span className="text-emerald-900 font-extrabold">
                      Líquido: {formatCurrency(modalMachines.stone.netTotal)}
                    </span>
                  </div>
                </div>

                {/* CARD REDE */}
                <div className="rounded-2xl border-2 border-orange-200 bg-orange-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-orange-200/80 pb-2.5">
                    <div>
                      <div className="text-xs font-extrabold uppercase tracking-wider text-orange-800 flex items-center gap-1.5">
                        <span>🟠 Maquininha REDE</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {modalMachines.rede.txCount > 0
                          ? `${modalMachines.rede.txCount} venda(s) conciliada(s)`
                          : syncState?.result?.redeStatus === 'sandbox_homologated'
                            ? 'Homologada • Aguardando chave Produção Rede'
                            : 'Nenhuma venda conciliada nesta data'}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-bold uppercase text-slate-400">Total Bruto</div>
                      <div className="text-lg font-black text-orange-700">
                        {formatCurrency(modalMachines.rede.grossTotal)}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between bg-white rounded-xl px-3 py-2 border border-orange-100">
                      <span className="font-semibold text-slate-600">💳 Crédito</span>
                      <strong className="text-slate-900">{formatCurrency(modalMachines.rede.credito)}</strong>
                    </div>
                    <div className="flex items-center justify-between bg-white rounded-xl px-3 py-2 border border-orange-100">
                      <span className="font-semibold text-slate-600">🏧 Débito</span>
                      <strong className="text-slate-900">{formatCurrency(modalMachines.rede.debito)}</strong>
                    </div>
                    <div className="flex items-center justify-between bg-white rounded-xl px-3 py-2 border border-orange-100">
                      <span className="font-semibold text-slate-600">🎫 Voucher</span>
                      <strong className="text-slate-900">{formatCurrency(modalMachines.rede.voucher)}</strong>
                    </div>
                    <div className="flex items-center justify-between bg-white rounded-xl px-3 py-2 border border-orange-100">
                      <span className="font-semibold text-slate-600">⚡ PIX Máquina</span>
                      <strong className="text-slate-900">{formatCurrency(modalMachines.rede.pix)}</strong>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-orange-200/70 flex items-center justify-between text-[11px]">
                    <span className="text-rose-600 font-bold">
                      Taxa: -{formatCurrency(modalMachines.rede.feeTotal)}
                    </span>
                    <span className="text-orange-950 font-extrabold">
                      Líquido: {formatCurrency(modalMachines.rede.netTotal)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Resumo Combinado das Máquinas no Dia */}
              <div className="rounded-2xl bg-slate-900 text-white p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-400">
                    Soma Total nas Maquininhas em {formatDateBR(machineModalDate)}
                  </div>
                  <div className="text-xl font-black text-emerald-400">
                    {formatCurrency(modalMachines.combinedGross)}
                  </div>
                </div>
                <div className="flex items-center gap-4 text-xs">
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Taxas Operadoras</div>
                    <div className="font-bold text-rose-400">-{formatCurrency(modalMachines.combinedFee)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Total Líquido</div>
                    <div className="font-extrabold text-white">{formatCurrency(modalMachines.combinedNet)}</div>
                  </div>
                </div>
              </div>

              {/* Atalhos para últimos dias já conciliados */}
              {recentReconciledDays.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase text-slate-400">
                    Últimos dias conciliados automaticamente:
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {recentReconciledDays.map(d => {
                      const info = getAcquirerBreakdownForDate(d.date)
                      const selected = d.date === machineModalDate
                      return (
                        <button
                          key={d.date}
                          type="button"
                          onClick={() => setMachineModalDate(d.date)}
                          className={`px-2.5 py-1 rounded-xl text-xs font-bold cursor-pointer transition border ${
                            selected
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {formatDateBR(d.date).slice(0, 5)}: {formatCurrency(info.combinedGross)}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
