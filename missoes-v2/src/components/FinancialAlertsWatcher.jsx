import { useState, useEffect, useMemo } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useStore } from '../hooks/useStore'
import { formatCurrency } from '../utils/constants'
import { getCreditCatMeta, localDateISO, localMonthISO, shiftDateISO } from '../utils/financeUtils'

export function playAlertChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const notes = [
      { t: 0, f: 659.25, d: 0.16 },
      { t: 0.14, f: 783.99, d: 0.16 },
      { t: 0.28, f: 1046.5, d: 0.32 }
    ]
    const now = ctx.currentTime
    notes.forEach(({ t, f, d }) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(f, now + t)
      gain.gain.setValueAtTime(0.001, now + t)
      gain.gain.linearRampToValueAtTime(0.45, now + t + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.001, now + t + d)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + t)
      osc.stop(now + t + d)
    })
  } catch {}
}

export async function dispatchDeviceNotification(title, body, tag = 'mdl-finance-alert') {
  try {
    if (!('Notification' in window)) return false
    if (Notification.permission === 'default') {
      await Notification.requestPermission()
    }
    if (Notification.permission !== 'granted') return false

    if (navigator.vibrate) {
      try { navigator.vibrate([180, 90, 180]) } catch {}
    }

    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready
      if (reg && reg.showNotification) {
        await reg.showNotification(title, {
          body,
          icon: './icon-192.png',
          badge: './icon-192.png',
          tag,
          renotify: false,
          data: { url: './#/gerente/boletos-metas' }
        })
        return true
      }
    }
    new Notification(title, { body, icon: './icon-192.png', tag })
    return true
  } catch {
    return false
  }
}

export default function FinancialAlertsWatcher() {
  const { isManager, store, storeId } = useAuth()
  const {
    financeBillsAll = [],
    financeBudgetsAll = [],
    financeCreditCardsAll = [],
    financeCreditExpensesAll = [],
    payFinanceBill
  } = useStore()
  const navigate = useNavigate()
  const location = useLocation()

  const [dismissedToday, setDismissedToday] = useState(false)
  const [payingId, setPayingId] = useState('')

  // Escuta clique em notificação vindo do Service Worker
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onMsg = (ev) => {
      if (ev.data?.type === 'OPEN_HASH') {
        navigate('/gerente/boletos-metas')
      }
    }
    navigator.serviceWorker.addEventListener('message', onMsg)
    return () => navigator.serviceWorker.removeEventListener('message', onMsg)
  }, [navigate])

  const alerts = useMemo(() => {
    if (!isManager) return []
    const today = localDateISO()
    const tomorrow = shiftDateISO(today, 1)
    const monthISO = localMonthISO()
    const todayDay = Number(today.split('-')[2])
    const list = []

    // 1) Boletos vencidos, vencendo HOJE ou amanhã
    ;(financeBillsAll || [])
      .filter(b => b.status !== 'paid' && b.dueDate)
      .forEach(b => {
        if (b.dueDate < today) {
          list.push({
            id: `bill_overdue_${b.id}`,
            severity: 'critical',
            kind: 'bill',
            bill: b,
            icon: '🚨',
            title: `Boleto em atraso: ${b.title}`,
            subtitle: `Venceu em ${b.dueDate.split('-').reverse().join('/')} • ${formatCurrency(b.amount)}`
          })
        } else if (b.dueDate === today) {
          list.push({
            id: `bill_today_${b.id}`,
            severity: 'critical',
            kind: 'bill',
            bill: b,
            icon: '🔔',
            title: `Hoje vence o boleto: ${b.title}`,
            subtitle: `Vencimento HOJE • ${formatCurrency(b.amount)}`
          })
        } else if (b.dueDate === tomorrow) {
          list.push({
            id: `bill_tomorrow_${b.id}`,
            severity: 'warning',
            kind: 'bill',
            bill: b,
            icon: '⏳',
            title: `Vence amanhã: ${b.title}`,
            subtitle: `Amanhã (${b.dueDate.split('-').reverse().join('/')}) • ${formatCurrency(b.amount)}`
          })
        }
      })

    // 2) Fatura de cartão vencendo hoje
    ;(financeCreditCardsAll || []).forEach(card => {
      if (Number(card.dueDay) === todayDay) {
        const openVal = (financeCreditExpensesAll || [])
          .filter(c => c.invoiceMonth === monthISO && c.status !== 'paid' && c.cardName === card.name)
          .reduce((s, c) => s + (Number(c.amount) || 0), 0)
        if (openVal > 0) {
          list.push({
            id: `card_due_${card.id}_${monthISO}`,
            severity: 'critical',
            kind: 'card',
            icon: '💳',
            title: `Hoje vence a fatura: ${card.name}`,
            subtitle: `Total aberto em ${monthISO}: ${formatCurrency(openVal)}`
          })
        }
      }
    })

    // 3) Metas de gastos estouradas no mês atual
    ;(financeBudgetsAll || []).forEach(b => {
      const limit = Number(b.monthlyLimit) || 0
      if (limit <= 0) return
      const spent = (financeCreditExpensesAll || [])
        .filter(c => c.invoiceMonth === monthISO && c.category === b.category)
        .reduce((s, c) => s + (Number(c.amount) || 0), 0)
      if (spent > limit) {
        const meta = getCreditCatMeta(b.category)
        list.push({
          id: `budget_over_${b.category}_${monthISO}`,
          severity: 'warning',
          kind: 'budget',
          icon: '🎯',
          title: `Meta estourada: ${meta.label}`,
          subtitle: `Gasto ${formatCurrency(spent)} de ${formatCurrency(limit)}`
        })
      }
    })

    return list
  }, [isManager, financeBillsAll, financeCreditCardsAll, financeCreditExpensesAll, financeBudgetsAll])

  // Dispara notificação nativa + sinal sonoro 1x por dia para cada alerta crítico novo
  useEffect(() => {
    if (!isManager || alerts.length === 0) return
    const today = localDateISO()
    const criticals = alerts.filter(a => a.severity === 'critical')
    if (criticals.length === 0) return

    const unseen = criticals.filter(a => {
      try {
        return !localStorage.getItem(`mdl_notif_${storeId}_${today}_${a.id}`)
      } catch {
        return false
      }
    })

    if (unseen.length === 0) return

    unseen.forEach(a => {
      try { localStorage.setItem(`mdl_notif_${storeId}_${today}_${a.id}`, '1') } catch {}
    })

    playAlertChime()
    const head = unseen[0]
    const extraCount = unseen.length - 1
    const notifTitle = `${head.icon} ${head.title}`
    const notifBody = extraCount > 0
      ? `${head.subtitle} (+${extraCount} outro(s) alerta(s) hoje em ${store?.shortName || 'sua loja'})`
      : `${head.subtitle} (${store?.shortName || 'Missões da Loja'})`

    dispatchDeviceNotification(notifTitle, notifBody, `mdl-alert-${today}-${head.id}`)
  }, [isManager, alerts, storeId, store?.shortName])

  if (!isManager || alerts.length === 0 || dismissedToday) return null
  if (location.pathname === '/gerente/boletos-metas') return null

  const topAlert = alerts[0]
  const isCritical = topAlert.severity === 'critical'

  async function handleQuickPay(bill) {
    setPayingId(bill.id)
    try {
      await payFinanceBill(bill, { deductFromCashbox: bill.scope !== 'pessoal', paymentChannel: 'pix' })
    } finally {
      setPayingId('')
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-5 pt-3">
      <div
        className={`rounded-2xl border px-4 py-3 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          isCritical
            ? 'bg-gradient-to-r from-amber-500 via-orange-600 to-rose-600 text-white border-orange-400'
            : 'bg-amber-50 text-amber-950 border-amber-300'
        }`}
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <span className="text-2xl shrink-0">{topAlert.icon}</span>
          <div className="min-w-0">
            <div className="font-extrabold text-xs sm:text-sm truncate">
              {topAlert.title}
              {alerts.length > 1 && (
                <span className={`ml-2 text-[11px] px-2 py-0.5 rounded-full font-bold ${
                  isCritical ? 'bg-white/20 text-white' : 'bg-amber-200 text-amber-900'
                }`}>
                  +{alerts.length - 1} alerta(s)
                </span>
              )}
            </div>
            <div className={`text-xs truncate ${isCritical ? 'text-orange-50' : 'text-amber-800'}`}>
              {topAlert.subtitle}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          {topAlert.kind === 'bill' && topAlert.bill && (
            <button
              type="button"
              disabled={payingId === topAlert.bill.id}
              onClick={() => handleQuickPay(topAlert.bill)}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                isCritical
                  ? 'bg-white text-rose-700 hover:bg-orange-50 shadow'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              {payingId === topAlert.bill.id ? 'Baixando...' : '✅ Já Paguei'}
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/gerente/boletos-metas')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
              isCritical ? 'bg-black/25 text-white hover:bg-black/35' : 'bg-amber-200/70 text-amber-950 hover:bg-amber-200'
            }`}
          >
            Ver Todos ({alerts.length})
          </button>
          <button
            type="button"
            onClick={() => setDismissedToday(true)}
            title="Ocultar aviso agora"
            className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center cursor-pointer ${
              isCritical ? 'text-white/80 hover:bg-white/15' : 'text-amber-800 hover:bg-amber-200/60'
            }`}
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  )
}
