import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react'
import { db } from '../config/firebase'
import {
  doc, getDoc, setDoc, deleteDoc, collection, onSnapshot,
  query, orderBy, limit, serverTimestamp, runTransaction, getDocs, writeBatch
} from 'firebase/firestore'
import { useAuth } from './useAuth'
import { weekKey, monthKey, normalizeWeekKeyLoose, nowHuman, STORE_MAP, normalizePersonKey, digitsOnly } from '../utils/constants'
import { localDateISO, shiftMonthISO, splitInstallmentAmounts } from '../utils/financeUtils'

const StoreContext = createContext(null)

export function StoreProvider({ children }) {
  const { storeId: authStoreId, currentUser, isManager } = useAuth()

  // Extract storeId from hash if client route (e.g. #/cliente/loja_principal/...)
  const hash = window.location.hash
  let storeId = authStoreId
  if (hash.includes('/cliente/')) {
    const parts = hash.split('/')
    const found = parts[2]
    if (found) {
      storeId = found.split('?')[0]
    }
  }

  const [currentWeekKey, setCurrentWeekKey] = useState(weekKey())
  const [rawEmployees, setEmployees] = useState([])
  const [products, setProducts] = useState([])
  const [globalsAll, setGlobalsAll] = useState([])
  const [globalTemplates, setGlobalTemplates] = useState([])
  const [tasksAll, setTasksAll] = useState([])
  const [scoresDoc, setScoresDoc] = useState({})
  const [listsAll, setListsAll] = useState([])
  const [feedbackAll, setFeedbackAll] = useState([])
  const [pdvSales, setPdvSales] = useState([])
  const [labelConfig, setLabelConfig] = useState({})
  const [rawContrachequesAll, setContrachequesAll] = useState([])
  const [rawContrachequeEmployees, setContrachequeEmployees] = useState([])
  const [customersAll, setCustomersAll] = useState([])
  const [deliverySlotsAll, setDeliverySlotsAll] = useState([])
  const [customerOrdersAll, setCustomerOrdersAll] = useState([])
  const [bakeryOrdersAll, setBakeryOrdersAll] = useState([])
  const [shoppingListsAll, setShoppingListsAll] = useState([])
  const [financeMonthsAll, setFinanceMonthsAll] = useState([])
  const [financeDaysAll, setFinanceDaysAll] = useState([])
  const [rawFinancePayrollAll, setFinancePayrollAll] = useState([])
  const [financeCreditCardsAll, setFinanceCreditCardsAll] = useState([])
  const [financeCreditExpensesAll, setFinanceCreditExpensesAll] = useState([])
  const [financeBillsAll, setFinanceBillsAll] = useState([])
  const [financeBudgetsAll, setFinanceBudgetsAll] = useState([])
  const [whatsappLogsAll, setWhatsappLogsAll] = useState([])
  const [workSchedulesAll, setWorkSchedulesAll] = useState([])
  const [scheduleConfig, setScheduleConfig] = useState({})
  const [otherStoreRegistry, setOtherStoreRegistry] = useState({ names: [], cpfs: [] })
  const [loading, setLoading] = useState(true)
  // Refs
  const cfgRef = (name) => doc(db, 'stores', storeId, 'config', name)
  const stateRef = (name) => doc(db, 'stores', storeId, 'state', name)
  const colRef = (name) => collection(db, 'stores', storeId, name)

  // Trigger high-urgency notifications for manager
  const triggerUrgentNotification = useCallback((customerName) => {
    // 1. Play alert sound (synthesized with Web Audio API for 100% offline support)
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext
      if (AudioContextClass) {
        const ctx = new AudioContextClass()
        const playBeep = (time, freq, duration) => {
          const osc = ctx.createOscillator()
          const gain = ctx.createGain()
          osc.type = 'sine'
          osc.frequency.setValueAtTime(freq, time)
          gain.gain.setValueAtTime(0, time)
          gain.gain.linearRampToValueAtTime(0.8, time + 0.05)
          gain.gain.exponentialRampToValueAtTime(0.001, time + duration)
          osc.connect(gain)
          gain.connect(ctx.destination)
          osc.start(time)
          osc.stop(time + duration)
        }
        const now = ctx.currentTime
        // Alarm chime
        playBeep(now, 587.33, 0.25)
        playBeep(now + 0.15, 698.46, 0.25)
        playBeep(now + 0.3, 880.00, 0.45)
      }
    } catch (e) {
      console.warn('Audio context alert failed:', e)
    }

    // 2. Show native browser/PWA notification if permission is granted
    if ('Notification' in window && Notification.permission === 'granted') {
      const title = 'Aprovação Pendente! ⏳'
      const body = `O cliente ${customerName} acabou de se cadastrar e está aguardando aprovação.`
      if (navigator.serviceWorker && navigator.serviceWorker.ready) {
        navigator.serviceWorker.ready.then(reg => {
          reg.showNotification(title, {
            body,
            icon: '/android-chrome-192x192.png',
            badge: '/android-chrome-192x192.png',
            vibrate: [300, 100, 300, 100, 400],
            tag: 'customer-pending-approval',
            requireInteraction: true,
            renotify: true
          }).catch(err => {
            console.warn('Service worker showNotification failed:', err)
            new Notification(title, { body, requireInteraction: true, tag: 'customer-pending-approval', renotify: true })
          })
        })
      } else {
        new Notification(title, { body, requireInteraction: true, tag: 'customer-pending-approval', renotify: true })
      }
    }
  }, [])

  // Subscribe to all collections
  useEffect(() => {
    if (!storeId) return
    let cancelled = false
    const unsubs = []

    // Immediately clear ALL store-scoped state on store change to prevent any cross-store mix
    setEmployees([])
    setProducts([])
    setGlobalsAll([])
    setGlobalTemplates([])
    setTasksAll([])
    setScoresDoc({})
    setListsAll([])
    setFeedbackAll([])
    setPdvSales([])
    setLabelConfig({})
    setContrachequesAll([])
    setContrachequeEmployees([])
    setCustomersAll([])
    setDeliverySlotsAll([])
    setCustomerOrdersAll([])
    setBakeryOrdersAll([])
    setShoppingListsAll([])
    setFinanceMonthsAll([])
    setFinanceDaysAll([])
    setFinancePayrollAll([])
    setFinanceCreditCardsAll([])
    setFinanceCreditExpensesAll([])
    setWorkSchedulesAll([])
    setScheduleConfig({})

    // Cross-store employee isolation between Bogados and other stores
    const conflictingStoreIds = storeId === 'loja_bogados'
      ? Object.values(STORE_MAP).map(s => s.id).filter(id => id !== 'loja_bogados')
      : ['loja_bogados']

    const crossSources = {}
    const recomputeCrossRegistry = () => {
      if (cancelled) return
      const names = new Set()
      const cpfs = new Set()
      conflictingStoreIds.forEach(otherId => {
        ;(STORE_MAP[otherId]?.employeesLegacy || []).forEach(n => {
          const nk = normalizePersonKey(n)
          if (nk && nk !== 'BOGADOS') names.add(nk)
        })
      })
      Object.values(crossSources).forEach(arr => {
        ;(arr || []).forEach(item => {
          const nk = normalizePersonKey(item.name)
          if (nk) names.add(nk)
          const ck = digitsOnly(item.cpf)
          if (ck.length >= 11) cpfs.add(ck)
        })
      })
      setOtherStoreRegistry({
        names: Array.from(names),
        cpfs: Array.from(cpfs)
      })
    }
    recomputeCrossRegistry()

    conflictingStoreIds.forEach(otherId => {
      unsubs.push(onSnapshot(doc(db, 'stores', otherId, 'config', 'employees'), (snap) => {
        if (cancelled) return
        const raw = snap.exists() ? snap.data().list : []
        crossSources[`${otherId}_emp`] = Array.isArray(raw) ? raw : []
        recomputeCrossRegistry()
      }, () => {}))

      unsubs.push(onSnapshot(collection(db, 'stores', otherId, 'state/contracheque_employees/items'), (qs) => {
        if (cancelled) return
        crossSources[`${otherId}_ccemp`] = qs.docs.map(d => d.data() || {})
        recomputeCrossRegistry()
      }, () => {}))
    })

    // Employees
    unsubs.push(onSnapshot(cfgRef('employees'), (snap) => {
      if (cancelled) return
      const raw = snap.exists() ? snap.data().list : []
      setEmployees(Array.isArray(raw) ? raw.filter(e => e?.name) : [])
    }))

    // Products
    unsubs.push(onSnapshot(cfgRef('products'), (snap) => {
      const raw = snap.exists() ? snap.data().items : []
      setProducts(Array.isArray(raw) ? raw.filter(p => p?.name) : [])
    }))

    // Global Templates
    unsubs.push(onSnapshot(cfgRef('globalTemplates'), (snap) => {
      const raw = snap.exists() ? snap.data().templates : []
      setGlobalTemplates(Array.isArray(raw) ? raw : [])
    }))

    // Labels config
    unsubs.push(onSnapshot(cfgRef('labels'), (snap) => {
      setLabelConfig(snap.exists() ? snap.data() : {})
    }))

    // Work Schedule 5x2 settings (store-isolated)
    unsubs.push(onSnapshot(cfgRef('schedule_settings'), (snap) => {
      if (cancelled) return
      setScheduleConfig(snap.exists() ? snap.data() : {})
    }, (err) => console.warn('schedule_settings snapshot error:', err)))

    // Work Schedules 5x2 monthly documents (store-isolated, visible to manager & employees)
    const schedQ = query(colRef('state/work_schedules/items'))
    unsubs.push(onSnapshot(schedQ, (qs) => {
      if (cancelled) return
      const docs = qs.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(d => !d.storeId || d.storeId === storeId)
      docs.sort((a, b) => String(b.monthKey || b.id).localeCompare(String(a.monthKey || a.id)))
      setWorkSchedulesAll(docs)
    }, (err) => console.warn('work_schedules snapshot error:', err)))

    // Globals
    const globalsQ = query(colRef('globals'), orderBy('createdAt', 'desc'), limit(300))
    unsubs.push(onSnapshot(globalsQ, (qs) => {
      setGlobalsAll(qs.docs.map(d => {
        const o = d.data() || {}
        return { id: d.id, ...o, createdAtMs: o.createdAt?.toMillis?.() || 0 }
      }))
    }))

    // Tasks
    const tasksQ = query(colRef('tasks'), orderBy('createdAt', 'desc'), limit(300))
    unsubs.push(onSnapshot(tasksQ, (qs) => {
      setTasksAll(qs.docs.map(d => ({ id: d.id, ...d.data() })))
    }))

    // Scores
    unsubs.push(onSnapshot(stateRef('scores'), (snap) => {
      setScoresDoc(snap.exists() ? snap.data() : {})
    }))

    // Lists
    const listsQ = query(colRef('lists'), orderBy('createdAt', 'desc'), limit(200))
    unsubs.push(onSnapshot(listsQ, (qs) => {
      setListsAll(qs.docs.map(d => ({ id: d.id, ...d.data() })))
    }))

    // Feedback
    const fbQ = query(colRef('feedback'), orderBy('createdAt', 'desc'), limit(200))
    unsubs.push(onSnapshot(fbQ, (qs) => {
      setFeedbackAll(qs.docs.map(d => ({ id: d.id, ...d.data() })))
    }))

    // PDV Sales (strictly isolated per storeId)
    const salesQ = query(colRef('pdv_sales'), orderBy('createdAt', 'desc'), limit(500))
    unsubs.push(onSnapshot(salesQ, (qs) => {
      if (cancelled) return
      const docs = qs.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(d => !d.storeId || d.storeId === storeId)
      setPdvSales(docs)
    }))

    // Contracheques
    const ccQ = query(colRef('state/contracheques/items'), orderBy('createdAt', 'desc'))
    unsubs.push(onSnapshot(ccQ, (qs) => {
      if (cancelled) return
      setContrachequesAll(qs.docs.map(d => ({ id: d.id, ...d.data() })))
    }))

    // Contracheque Employees
    const ccEmpQ = query(colRef('state/contracheque_employees/items'), orderBy('name', 'asc'))
    unsubs.push(onSnapshot(ccEmpQ, (qs) => {
      if (cancelled) return
      setContrachequeEmployees(qs.docs.map(d => ({ id: d.id, ...d.data() })))
    }))

    // Customers
    let isInitialCustomersLoad = true
    const custQ = query(colRef('state/customers/items'), orderBy('createdAt', 'desc'))
    unsubs.push(onSnapshot(custQ, (qs) => {
      const items = qs.docs.map(d => ({ id: d.id, ...d.data() }))
      setCustomersAll(items)
      
      if (isManager && !isInitialCustomersLoad) {
        qs.docChanges().forEach(change => {
          if (change.type === 'added') {
            const data = change.doc.data()
            if (data.status === 'pending') {
              triggerUrgentNotification(data.name || 'Cliente')
            }
          }
        })
      }
      isInitialCustomersLoad = false
    }))

    // Delivery slots
    const slotsQ = query(colRef('state/delivery_slots/items'), orderBy('date', 'asc'), orderBy('timeStart', 'asc'))
    unsubs.push(onSnapshot(slotsQ, (qs) => {
      setDeliverySlotsAll(qs.docs.map(d => ({ id: d.id, ...d.data() })))
    }))

    // Customer orders
    const ordersQ = query(colRef('state/customer_orders/items'), orderBy('createdAt', 'desc'))
    unsubs.push(onSnapshot(ordersQ, (qs) => {
      setCustomerOrdersAll(qs.docs.map(d => ({ id: d.id, ...d.data() })))
    }))

    // Bakery orders
    const bakeryQ = query(colRef('bakery_orders'), orderBy('createdAt', 'desc'), limit(150))
    unsubs.push(onSnapshot(bakeryQ, (qs) => {
      setBakeryOrdersAll(qs.docs.map(d => ({ id: d.id, ...d.data() })))
    }))

    // Shopping lists
    const shoppingQ = query(colRef('shopping_lists'))
    unsubs.push(onSnapshot(shoppingQ, (qs) => {
      const docs = qs.docs.map(d => ({ id: d.id, ...d.data() }))
      docs.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
      setShoppingListsAll(docs)
    }, (err) => {
      console.warn('shopping_lists snapshot error:', err)
    }))

    // Admin Finance (Manager only — strictly isolated per individual storeId)
    if (isManager) {
      const finMonthsQ = query(colRef('state/finance_months/items'))
      unsubs.push(onSnapshot(finMonthsQ, (qs) => {
        if (cancelled) return
        const docs = qs.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(d => !d.storeId || d.storeId === storeId)
        docs.sort((a, b) => String(b.monthKey || b.id).localeCompare(String(a.monthKey || a.id)))
        setFinanceMonthsAll(docs)
      }, (err) => console.warn('finance_months snapshot error:', err)))

      const finDaysQ = query(colRef('state/finance_days/items'))
      unsubs.push(onSnapshot(finDaysQ, (qs) => {
        if (cancelled) return
        const docs = qs.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(d => !d.storeId || d.storeId === storeId)
        docs.sort((a, b) => String(b.date || b.id).localeCompare(String(a.date || a.id)))
        setFinanceDaysAll(docs)
      }, (err) => console.warn('finance_days snapshot error:', err)))

      const finPayrollQ = query(colRef('state/finance_payroll/items'))
      unsubs.push(onSnapshot(finPayrollQ, (qs) => {
        if (cancelled) return
        const docs = qs.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(d => !d.storeId || d.storeId === storeId)
        docs.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || ((b.updatedAtMs || 0) - (a.updatedAtMs || 0)))
        setFinancePayrollAll(docs)
      }, (err) => console.warn('finance_payroll snapshot error:', err)))

      const finCardsQ = query(colRef('state/finance_credit_cards/items'))
      unsubs.push(onSnapshot(finCardsQ, (qs) => {
        if (cancelled) return
        const docs = qs.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(d => !d.storeId || d.storeId === storeId)
        docs.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
        setFinanceCreditCardsAll(docs)
      }, (err) => console.warn('finance_credit_cards snapshot error:', err)))

      const finCreditExpQ = query(colRef('state/finance_credit_expenses/items'))
      unsubs.push(onSnapshot(finCreditExpQ, (qs) => {
        if (cancelled) return
        const docs = qs.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(d => !d.storeId || d.storeId === storeId)
        docs.sort((a, b) => String(b.purchaseDate || '').localeCompare(String(a.purchaseDate || '')) || ((b.updatedAtMs || 0) - (a.updatedAtMs || 0)))
        setFinanceCreditExpensesAll(docs)
      }, (err) => console.warn('finance_credit_expenses snapshot error:', err)))

      const waLogsQ = query(colRef('state/whatsapp_logs/items'))
      unsubs.push(onSnapshot(waLogsQ, (qs) => {
        if (cancelled) return
        const docs = qs.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(d => !d.storeId || d.storeId === storeId)
        docs.sort((a, b) => ((b.updatedAtMs || 0) - (a.updatedAtMs || 0)))
        setWhatsappLogsAll(docs)
      }, (err) => console.warn('whatsapp_logs snapshot error:', err)))

      const billsQ = query(colRef('state/finance_bills/items'))
      unsubs.push(onSnapshot(billsQ, (qs) => {
        if (cancelled) return
        const docs = qs.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(d => !d.storeId || d.storeId === storeId)
        docs.sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')))
        setFinanceBillsAll(docs)
      }, (err) => console.warn('finance_bills snapshot error:', err)))

      const budgetsQ = query(colRef('state/finance_budgets/items'))
      unsubs.push(onSnapshot(budgetsQ, (qs) => {
        if (cancelled) return
        const docs = qs.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(d => !d.storeId || d.storeId === storeId)
        setFinanceBudgetsAll(docs)
      }, (err) => console.warn('finance_budgets snapshot error:', err)))
    } else {
      setFinanceMonthsAll([])
      setFinanceDaysAll([])
      setFinancePayrollAll([])
      setFinanceCreditCardsAll([])
      setFinanceCreditExpensesAll([])
      setFinanceBillsAll([])
      setFinanceBudgetsAll([])
      setWhatsappLogsAll([])
    }

    setLoading(false)
    return () => {
      cancelled = true
      unsubs.forEach(u => u())
    }
  }, [storeId, isManager])

  const forbiddenNamesSet = useMemo(() => new Set(otherStoreRegistry.names || []), [otherStoreRegistry])
  const forbiddenCpfsSet = useMemo(() => new Set(otherStoreRegistry.cpfs || []), [otherStoreRegistry])

  const isForbiddenCrossStoreEmployee = useCallback((name, cpf = '') => {
    const nk = normalizePersonKey(name)
    const ck = digitsOnly(cpf)
    if (ck.length >= 11 && forbiddenCpfsSet.has(ck)) return true
    if (nk && forbiddenNamesSet.has(nk)) return true
    return false
  }, [forbiddenNamesSet, forbiddenCpfsSet])

  const employees = useMemo(
    () => rawEmployees.filter(e => (!e.storeId || e.storeId === storeId) && !isForbiddenCrossStoreEmployee(e.name, e.cpf)),
    [rawEmployees, storeId, isForbiddenCrossStoreEmployee]
  )
  const contrachequeEmployees = useMemo(
    () => rawContrachequeEmployees.filter(e => (!e.storeId || e.storeId === storeId) && !isForbiddenCrossStoreEmployee(e.name, e.cpf)),
    [rawContrachequeEmployees, storeId, isForbiddenCrossStoreEmployee]
  )
  const contrachequesAll = useMemo(
    () => rawContrachequesAll.filter(cc => (!cc.storeId || cc.storeId === storeId) && !isForbiddenCrossStoreEmployee(cc.employee, cc.cpf)),
    [rawContrachequesAll, storeId, isForbiddenCrossStoreEmployee]
  )
  const financePayrollAll = useMemo(
    () => rawFinancePayrollAll.filter(p => (!p.storeId || p.storeId === storeId) && !isForbiddenCrossStoreEmployee(p.employeeName)),
    [rawFinancePayrollAll, storeId, isForbiddenCrossStoreEmployee]
  )

  // Computed
  const wk = normalizeWeekKeyLoose(currentWeekKey)
  const globalsWeek = globalsAll.filter(g => normalizeWeekKeyLoose(g.weekKey) === wk)
  const globalsOpen = globalsWeek.filter(g => g.status === 'open')
  const globalsReview = globalsWeek.filter(g => g.status === 'review' || g.status === 'completed')
  const activeEmployees = employees.filter(e => e.active)
  const activeNames = activeEmployees.map(e => e.name)

  function getMonthPoints(user) {
    const mk = monthKey()
    return Number(scoresDoc?.monthScores?.[mk]?.[user] || 0)
  }

  // ===== CRUD Operations =====
  async function saveProduct(product) {
    const existing = products.findIndex(p => p.id === product.id)
    let next
    if (existing >= 0) {
      next = products.map(p => p.id === product.id ? { ...p, ...product, updatedAt: nowHuman() } : p)
    } else {
      next = [...products, { ...product, id: 'p_' + Date.now().toString(36), createdAt: nowHuman() }]
    }
    await setDoc(cfgRef('products'), { items: next, updatedAt: serverTimestamp() }, { merge: false })
  }

  async function deleteProduct(id) {
    const next = products.filter(p => p.id !== id)
    await setDoc(cfgRef('products'), { items: next, updatedAt: serverTimestamp() }, { merge: false })
  }

  async function savePdvSale(sale) {
    const ref = doc(colRef('pdv_sales'))
    await setDoc(ref, {
      ...sale,
      storeId,
      createdAt: serverTimestamp(),
      createdAtHuman: nowHuman()
    })
  }

  async function updateGlobal(globalId, data) {
    await setDoc(doc(db, 'stores', storeId, 'globals', globalId), data, { merge: true })
  }

  async function deleteGlobalDoc(globalId) {
    const gDoc = globalsAll.find(x => x.id === globalId)
    if (gDoc?.templateId) {
      const tpl = globalTemplates.find(t => t.id === gDoc.templateId)
      if (tpl) {
        const cancelled = Array.isArray(tpl.cancelledWeeks) ? [...tpl.cancelledWeeks] : []
        if (!cancelled.includes(wk)) cancelled.push(wk)
        const next = globalTemplates.map(t =>
          t.id === tpl.id ? { ...t, cancelledWeeks: cancelled } : t
        )
        await setDoc(cfgRef('globalTemplates'), { templates: next, updatedAt: serverTimestamp() }, { merge: false })
      }
    }
    await deleteDoc(doc(db, 'stores', storeId, 'globals', globalId))
  }

  async function publishGlobal(tpl, isAuto = false) {
    const docId = isAuto ? `auto_${wk}_${tpl.id}` : undefined
    const docRef = docId ? doc(db, 'stores', storeId, 'globals', docId) : doc(colRef('globals'))

    if (isAuto) {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(docRef)
        if (snap.exists()) return
        tx.set(docRef, {
          weekKey: currentWeekKey, status: 'open', name: tpl.name,
          items: tpl.items || [], templateId: tpl.id || '',
          createdAt: serverTimestamp(), createdAtHuman: nowHuman(),
          createdBy: 'Sistema Automático', isAuto: true
        })
      })
    } else {
      await setDoc(docRef, {
        weekKey: currentWeekKey, status: 'open', name: tpl.name,
        items: tpl.items || [], templateId: tpl.id || '',
        createdAt: serverTimestamp(), createdAtHuman: nowHuman(),
        createdBy: currentUser
      })
    }
  }

  async function saveEmployees(list) {
    const blocked = (list || []).find(e => isForbiddenCrossStoreEmployee(e?.name, e?.cpf))
    if (blocked) {
      throw new Error(`O funcionário "${blocked.name}" pertence a outra loja e não pode ser vinculado a esta unidade.`)
    }
    const cleanList = (list || []).map(e => ({ ...e, storeId }))
    await setDoc(cfgRef('employees'), { list: cleanList, storeId, updatedAt: serverTimestamp() }, { merge: false })
  }

  async function saveLabelConfig(config) {
    await setDoc(cfgRef('labels'), { ...config, updatedAt: serverTimestamp() }, { merge: false })
  }

  async function saveContrachequeDoc(cc) {
    if (isForbiddenCrossStoreEmployee(cc?.employee, cc?.cpf)) {
      throw new Error(`O funcionário "${cc.employee}" pertence a outra loja e não pode ter contracheque gerado nesta unidade.`)
    }
    const ref = cc.id ? doc(db, 'stores', storeId, 'state/contracheques/items', cc.id) : doc(colRef('state/contracheques/items'))
    await setDoc(ref, {
      ...cc,
      storeId,
      updatedAt: serverTimestamp()
    }, { merge: true })
  }

  async function deleteContrachequeDoc(id) {
    await deleteDoc(doc(db, 'stores', storeId, 'state/contracheques/items', id))
  }

  async function saveContrachequeEmployee(emp) {
    if (isForbiddenCrossStoreEmployee(emp?.name, emp?.cpf)) {
      throw new Error(`O funcionário "${emp.name}" pertence a outra loja e não pode ser cadastrado nesta unidade.`)
    }
    const ref = emp.id ? doc(db, 'stores', storeId, 'state/contracheque_employees/items', emp.id) : doc(colRef('state/contracheque_employees/items'))
    await setDoc(ref, {
      ...emp,
      storeId,
      updatedAt: serverTimestamp()
    }, { merge: true })
  }

  async function deleteContrachequeEmployee(id) {
    await deleteDoc(doc(db, 'stores', storeId, 'state/contracheque_employees/items', id))
  }

  async function saveCustomer(c) {
    const ref = doc(db, 'stores', storeId, 'state/customers/items', c.id)
    await setDoc(ref, {
      ...c,
      updatedAt: serverTimestamp()
    }, { merge: true })
  }

  async function deleteCustomer(id) {
    await deleteDoc(doc(db, 'stores', storeId, 'state/customers/items', id))
  }

  async function saveDeliverySlot(s) {
    const ref = s.id ? doc(db, 'stores', storeId, 'state/delivery_slots/items', s.id) : doc(colRef('state/delivery_slots/items'))
    const finalId = s.id || ref.id
    await setDoc(ref, {
      ...s,
      id: finalId,
      updatedAt: serverTimestamp()
    }, { merge: true })
  }

  async function deleteDeliverySlot(id) {
    await deleteDoc(doc(db, 'stores', storeId, 'state/delivery_slots/items', id))
  }

  async function saveCustomerOrder(o) {
    const ref = o.id ? doc(db, 'stores', storeId, 'state/customer_orders/items', o.id) : doc(colRef('state/customer_orders/items'))
    const finalId = o.id || ref.id
    await setDoc(ref, {
      ...o,
      id: finalId,
      updatedAt: serverTimestamp()
    }, { merge: true })
  }

  async function deleteCustomerOrder(id) {
    await deleteDoc(doc(db, 'stores', storeId, 'state/customer_orders/items', id))
  }

  async function saveMultipleProducts(itemsToSave) {
    let next = [...products]
    itemsToSave.forEach(product => {
      const existingIndex = next.findIndex(p => p.id === product.id)
      if (existingIndex >= 0) {
        next = next.map(p => p.id === product.id ? { ...p, ...product, updatedAt: nowHuman() } : p)
      } else {
        const newId = product.id || 'p_' + Math.random().toString(36).substring(2, 9)
        next.push({ ...product, id: newId, createdAt: nowHuman() })
      }
    })
    await setDoc(cfgRef('products'), { items: next, updatedAt: serverTimestamp() }, { merge: false })
  }

  async function updateProductsStock(cartItems, isRefund = false) {
    const next = products.map(p => {
      const cartItem = cartItems.find(item => item.id === p.id)
      if (cartItem) {
        const currentStock = Number(p.stock) || 0
        const delta = Number(cartItem.quantity) || 0
        const nextStock = isRefund ? (currentStock + delta) : Math.max(0, currentStock - delta)
        return { ...p, stock: nextStock }
      }
      return p
    })
    await setDoc(cfgRef('products'), { items: next, updatedAt: serverTimestamp() }, { merge: false })
  }

  async function saveBakeryOrder(order) {
    const ref = order.id ? doc(db, 'stores', storeId, 'bakery_orders', order.id) : doc(colRef('bakery_orders'))
    const newId = order.id || ref.id
    await setDoc(ref, {
      ...order,
      id: newId,
      updatedAt: serverTimestamp(),
      ...(order.id ? {} : { createdAt: serverTimestamp(), createdAtHuman: nowHuman() })
    }, { merge: true })
  }

  async function deleteBakeryOrder(id) {
    await deleteDoc(doc(db, 'stores', storeId, 'bakery_orders', id))
  }

  async function saveShoppingList(list) {
    const listId = list.id || ('shop_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
    const ref = doc(db, 'stores', storeId, 'shopping_lists', listId)

    const now = Date.now()
    const cleanData = JSON.parse(JSON.stringify({
      title: list.title || 'Nova Lista',
      category: list.category || 'Geral',
      notes: list.notes || '',
      items: (list.items || []).map(i => ({
        id: i.id || ('item_' + Math.random().toString(36).slice(2, 6)),
        name: i.name || '',
        qty: i.qty || '1 un',
        bought: !!i.bought,
        ...(i.productId ? { productId: i.productId } : {})
      })),
      status: list.status || 'pending',
      updatedAtMs: now,
      updatedBy: currentUser || 'Usuário',
      createdAtHuman: list.createdAtHuman || nowHuman(),
      createdBy: list.createdBy || currentUser || 'Usuário',
      id: listId
    }))

    await setDoc(ref, {
      ...cleanData,
      updatedAt: serverTimestamp(),
      ...(list.id ? {} : { createdAt: serverTimestamp() })
    }, { merge: true })

    return listId
  }

  async function deleteShoppingList(id) {
    await deleteDoc(doc(db, 'stores', storeId, 'shopping_lists', id))
  }

  // ===== Admin Finance CRUD (100% isolated per storeId) =====
  async function saveFinanceMonth(monthData) {
    if (!storeId) throw new Error('Loja não identificada')
    const mk = String(monthData.monthKey || monthData.id || '').trim()
    if (!mk) throw new Error('Mês inválido')
    const ref = doc(db, 'stores', storeId, 'state/finance_months/items', mk)
    const clean = JSON.parse(JSON.stringify({
      id: mk,
      storeId,
      monthKey: mk,
      openingBalance: Number(monthData.openingBalance) || 0,
      revenueGoal: Number(monthData.revenueGoal) || 0,
      status: monthData.status || 'open',
      notes: String(monthData.notes || '').trim(),
      openedBy: monthData.openedBy || currentUser || 'GERENTE',
      openedAtHuman: monthData.openedAtHuman || nowHuman(),
      updatedBy: currentUser || 'GERENTE',
      updatedAtMs: Date.now()
    }))
    await setDoc(ref, {
      ...clean,
      updatedAt: serverTimestamp()
    }, { merge: true })
    return mk
  }

  async function deleteFinanceMonth(mk) {
    await deleteDoc(doc(db, 'stores', storeId, 'state/finance_months/items', mk))
  }

  async function saveFinanceDay(dayData) {
    if (!storeId) throw new Error('Loja não identificada')
    const dateStr = String(dayData.date || dayData.id || '').trim()
    if (!dateStr) throw new Error('Data inválida')
    const mk = dateStr.slice(0, 7)
    const ref = doc(db, 'stores', storeId, 'state/finance_days/items', dateStr)

    const inf = dayData.inflows || {}
    const inflows = {
      credito: Math.max(0, Number(inf.credito) || 0),
      debito: Math.max(0, Number(inf.debito) || 0),
      voucher: Math.max(0, Number(inf.voucher) || 0),
      pix: Math.max(0, Number(inf.pix) || 0),
      dinheiro: Math.max(0, Number(inf.dinheiro) || 0)
    }

    const extraInflows = (dayData.extraInflows || []).map(item => ({
      id: item.id || ('in_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
      name: String(item.name || 'Entrada Avulsa').trim(),
      amount: Math.max(0, Number(item.amount) || 0),
      notes: String(item.notes || '').trim()
    })).filter(i => i.amount > 0)

    const outflows = (dayData.outflows || []).map(item => ({
      id: item.id || ('out_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
      category: item.category || 'outros',
      name: String(item.name || 'Despesa').trim(),
      amount: Math.max(0, Number(item.amount) || 0),
      paymentMethod: item.paymentMethod || 'dinheiro',
      notes: String(item.notes || '').trim()
    })).filter(o => o.amount > 0)

    const baseInflowSum = inflows.credito + inflows.debito + inflows.voucher + inflows.pix + inflows.dinheiro
    const extraInflowSum = extraInflows.reduce((acc, x) => acc + x.amount, 0)
    const totalInflows = Math.round((baseInflowSum + extraInflowSum) * 100) / 100
    const totalOutflows = Math.round(outflows.reduce((acc, x) => acc + x.amount, 0) * 100) / 100
    const netDay = Math.round((totalInflows - totalOutflows) * 100) / 100

    const existingDay = (financeDaysAll || []).find(d => d.date === dateStr) || null
    const preservedAutoAcquirers = dayData.autoAcquirers !== undefined
      ? dayData.autoAcquirers
      : (existingDay?.autoAcquirers || undefined)

    const clean = JSON.parse(JSON.stringify({
      id: dateStr,
      storeId,
      date: dateStr,
      monthKey: mk,
      inflows,
      extraInflows,
      outflows,
      ...(preservedAutoAcquirers ? { autoAcquirers: preservedAutoAcquirers } : {}),
      totalInflows,
      totalOutflows,
      netDay,
      notes: String(dayData.notes || '').trim(),
      updatedBy: currentUser || 'GERENTE',
      updatedAtHuman: nowHuman(),
      updatedAtMs: Date.now()
    }))

    await setDoc(ref, {
      ...clean,
      updatedAt: serverTimestamp()
    }, { merge: false })
    return dateStr
  }

  async function deleteFinanceDay(dateStr) {
    await deleteDoc(doc(db, 'stores', storeId, 'state/finance_days/items', dateStr))
  }

  async function saveFinancePayroll(payData) {
    if (isForbiddenCrossStoreEmployee(payData?.employeeName)) {
      throw new Error(`O funcionário "${payData.employeeName}" pertence a outra loja e não pode ser lançado no caixa desta unidade.`)
    }
    const payId = payData.id || ('pay_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
    const dateStr = String(payData.date || '').trim()
    if (!dateStr) throw new Error('Data do pagamento obrigatória')
    const mk = dateStr.slice(0, 7)
    const ref = doc(db, 'stores', storeId, 'state/finance_payroll/items', payId)

    const clean = JSON.parse(JSON.stringify({
      id: payId,
      storeId,
      date: dateStr,
      monthKey: mk,
      referenceMonth: String(payData.referenceMonth || mk).trim(),
      employeeName: String(payData.employeeName || '').trim(),
      paymentType: payData.paymentType || 'salario',
      amount: Math.max(0, Number(payData.amount) || 0),
      paymentMethod: payData.paymentMethod || 'dinheiro',
      notes: String(payData.notes || '').trim(),
      contrachequeId: String(payData.contrachequeId || '').trim(),
      updatedBy: currentUser || 'GERENTE',
      createdAtHuman: payData.createdAtHuman || nowHuman(),
      updatedAtMs: Date.now()
    }))

    await setDoc(ref, {
      ...clean,
      updatedAt: serverTimestamp(),
      ...(payData.id ? {} : { createdAt: serverTimestamp() })
    }, { merge: true })
    return payId
  }

  async function deleteFinancePayroll(id) {
    await deleteDoc(doc(db, 'stores', storeId, 'state/finance_payroll/items', id))
  }

  // ===== Credit Card Management CRUD (100% isolated per storeId) =====
  async function saveCreditCardConfig(cardData) {
    if (!storeId) throw new Error('Loja não identificada')
    const cardId = cardData.id || ('card_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
    const ref = doc(db, 'stores', storeId, 'state/finance_credit_cards/items', cardId)
    const clean = JSON.parse(JSON.stringify({
      id: cardId,
      storeId,
      name: String(cardData.name || '').trim(),
      closingDay: cardData.closingDay ? Number(cardData.closingDay) : '',
      dueDay: cardData.dueDay ? Number(cardData.dueDay) : '',
      limitAmount: Math.max(0, Number(cardData.limitAmount) || 0),
      updatedBy: currentUser || 'GERENTE',
      updatedAtMs: Date.now()
    }))
    await setDoc(ref, { ...clean, updatedAt: serverTimestamp() }, { merge: true })
    return cardId
  }

  async function deleteCreditCardConfig(id) {
    await deleteDoc(doc(db, 'stores', storeId, 'state/finance_credit_cards/items', id))
  }

  async function saveCreditCardExpense(expData) {
    if (!storeId) throw new Error('Loja não identificada')

    // Single item edit mode
    if (expData.id) {
      const ref = doc(db, 'stores', storeId, 'state/finance_credit_expenses/items', expData.id)
      const clean = JSON.parse(JSON.stringify({
        id: expData.id,
        storeId,
        purchaseGroupId: expData.purchaseGroupId || expData.id,
        purchaseDate: String(expData.purchaseDate || '').trim(),
        invoiceMonth: String(expData.invoiceMonth || '').trim(),
        cardName: String(expData.cardName || 'Cartão Principal').trim(),
        category: expData.category || 'outros',
        scope: expData.scope || 'loja',
        description: String(expData.description || 'Compra no Crédito').trim(),
        amount: Math.max(0, Number(expData.amount) || 0),
        totalPurchaseAmount: Math.max(0, Number(expData.totalPurchaseAmount ?? expData.amount) || 0),
        installmentIndex: Number(expData.installmentIndex) || 1,
        installmentCount: Number(expData.installmentCount) || 1,
        status: expData.status || 'open',
        paidAtDate: String(expData.paidAtDate || ''),
        notes: String(expData.notes || '').trim(),
        updatedBy: currentUser || 'GERENTE',
        updatedAtMs: Date.now()
      }))
      await setDoc(ref, { ...clean, updatedAt: serverTimestamp() }, { merge: true })
      return [expData.id]
    }

    // New purchase (1x or N installments atomically written across monthly invoices)
    const count = Math.max(1, Math.min(48, parseInt(expData.installmentCount, 10) || 1))
    const totalVal = Math.max(0, Number(expData.totalPurchaseAmount ?? expData.amount) || 0)
    const firstInvoiceMonth = String(expData.invoiceMonth || String(expData.purchaseDate || '').slice(0, 7)).trim()
    const amounts = splitInstallmentAmounts(totalVal, count)
    const groupId = 'ccgrp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)
    const batch = writeBatch(db)
    const createdIds = []
    const nowMs = Date.now()
    const human = nowHuman()

    amounts.forEach((instAmt, idx) => {
      const itemId = `${groupId}_${String(idx + 1).padStart(2, '0')}`
      const targetMonth = shiftMonthISO(firstInvoiceMonth, idx)
      const ref = doc(db, 'stores', storeId, 'state/finance_credit_expenses/items', itemId)
      const clean = JSON.parse(JSON.stringify({
        id: itemId,
        storeId,
        purchaseGroupId: groupId,
        purchaseDate: String(expData.purchaseDate || '').trim(),
        invoiceMonth: targetMonth,
        cardName: String(expData.cardName || 'Cartão Principal').trim(),
        category: expData.category || 'outros',
        scope: expData.scope || 'loja',
        description: String(expData.description || 'Compra no Crédito').trim(),
        amount: instAmt,
        totalPurchaseAmount: totalVal,
        installmentIndex: idx + 1,
        installmentCount: count,
        status: expData.status || 'open',
        paidAtDate: '',
        notes: String(expData.notes || '').trim(),
        updatedBy: currentUser || 'GERENTE',
        createdAtHuman: human,
        updatedAtMs: nowMs + idx
      }))
      batch.set(ref, {
        ...clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      })
      createdIds.push(itemId)
    })

    await batch.commit()
    return createdIds
  }

  async function deleteCreditCardExpense(itemOrId, deleteAllInstallments = false) {
    if (!storeId) return
    const targetId = typeof itemOrId === 'string' ? itemOrId : itemOrId?.id
    const groupId = typeof itemOrId === 'object' ? itemOrId?.purchaseGroupId : null

    if (deleteAllInstallments && groupId) {
      const siblings = financeCreditExpensesAll.filter(x => x.purchaseGroupId === groupId)
      if (siblings.length > 1) {
        const batch = writeBatch(db)
        siblings.forEach(s => {
          batch.delete(doc(db, 'stores', storeId, 'state/finance_credit_expenses/items', s.id))
        })
        await batch.commit()
        return
      }
    }
    if (targetId) {
      await deleteDoc(doc(db, 'stores', storeId, 'state/finance_credit_expenses/items', targetId))
    }
  }

  async function settleCreditCardInvoice({
    invoiceMonth,
    cardName = '',
    paymentDate,
    deductFromStoreCashbox = true,
    paymentChannel = 'pix'
  }) {
    if (!storeId) throw new Error('Loja não identificada')
    const targetItems = financeCreditExpensesAll.filter(x => {
      if (x.invoiceMonth !== invoiceMonth) return false
      if (x.status === 'paid') return false
      if (cardName && cardName !== 'ALL' && x.cardName !== cardName) return false
      return true
    })
    if (targetItems.length === 0) return { count: 0, total: 0 }

    const totalToPay = Math.round(targetItems.reduce((s, x) => s + (Number(x.amount) || 0), 0) * 100) / 100
    const batch = writeBatch(db)
    const nowMs = Date.now()

    targetItems.forEach(item => {
      const ref = doc(db, 'stores', storeId, 'state/finance_credit_expenses/items', item.id)
      batch.set(ref, {
        status: 'paid',
        paidAtDate: paymentDate,
        updatedBy: currentUser || 'GERENTE',
        updatedAtMs: nowMs,
        updatedAt: serverTimestamp()
      }, { merge: true })
    })

    await batch.commit()

    // Optionally launch the consolidated invoice payment into that day's Store Cashbox outflows
    if (deductFromStoreCashbox && totalToPay > 0 && paymentDate) {
      const existingDay = financeDaysAll.find(d => d.date === paymentDate)
      const labelCard = cardName && cardName !== 'ALL' ? cardName : 'Cartões'
      const newOutflow = {
        id: 'out_cc_' + Date.now().toString(36),
        category: 'boletos',
        name: `Fatura Cartão (${labelCard}) - Ref. ${invoiceMonth}`,
        amount: totalToPay,
        paymentMethod: paymentChannel || 'pix',
        notes: `${targetItems.length} lançamentos contabilizados`
      }
      await saveFinanceDay({
        date: paymentDate,
        inflows: existingDay?.inflows || { credito: 0, debito: 0, voucher: 0, pix: 0, dinheiro: 0 },
        extraInflows: existingDay?.extraInflows || [],
        outflows: [...(existingDay?.outflows || []), newOutflow],
        notes: existingDay?.notes || ''
      })
    }

    return { count: targetItems.length, total: totalToPay }
  }

  async function saveWhatsappLog(logData) {
    if (!storeId) return null
    const logId = logData.id || ('walog_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
    const ref = doc(db, 'stores', storeId, 'state/whatsapp_logs/items', logId)
    const clean = JSON.parse(JSON.stringify({
      id: logId,
      storeId,
      sender: logData.sender || currentUser || 'App Voz',
      transcription: String(logData.transcription || ''),
      summaryLines: Array.isArray(logData.summaryLines) ? logData.summaryLines : [],
      undoRecords: Array.isArray(logData.undoRecords) ? logData.undoRecords : [],
      undone: Boolean(logData.undone),
      createdAtHuman: logData.createdAtHuman || nowHuman(),
      updatedAtMs: Date.now()
    }))
    await setDoc(ref, { ...clean, updatedAt: serverTimestamp() }, { merge: true })
    return logId
  }

  async function undoWhatsappLog(logItem) {
    if (!storeId || !logItem || logItem.undone) return
    for (const rec of (logItem.undoRecords || [])) {
      if (rec.type === 'credit_card' && Array.isArray(rec.itemIds)) {
        const batch = writeBatch(db)
        rec.itemIds.forEach(id => {
          batch.delete(doc(db, 'stores', rec.storeId || storeId, 'state/finance_credit_expenses/items', id))
        })
        await batch.commit()
      } else if (rec.type === 'finance_day' && rec.date) {
        if (!rec.prevSnapshot?.existed) {
          await deleteFinanceDay(rec.date)
        } else {
          await saveFinanceDay({
            date: rec.date,
            inflows: rec.prevSnapshot.inflows,
            extraInflows: rec.prevSnapshot.extraInflows || [],
            outflows: rec.prevSnapshot.outflows || [],
            notes: rec.prevSnapshot.notes || ''
          })
        }
      }
    }
    await setDoc(doc(db, 'stores', storeId, 'state/whatsapp_logs/items', logItem.id), {
      undone: true,
      undoneAtHuman: nowHuman(),
      updatedAtMs: Date.now(),
      updatedAt: serverTimestamp()
    }, { merge: true })
  }

  async function saveFinanceBill(billData) {
    if (!storeId) throw new Error('Loja não identificada')
    const billId = billData.id || ('bill_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))
    const ref = doc(db, 'stores', storeId, 'state/finance_bills/items', billId)
    const clean = JSON.parse(JSON.stringify({
      id: billId,
      storeId,
      title: String(billData.title || 'Boleto / Conta').trim(),
      amount: Math.max(0, Number(billData.amount) || 0),
      dueDate: String(billData.dueDate || '').trim(),
      category: billData.category || 'boletos',
      scope: billData.scope || 'loja',
      status: billData.status || 'pending',
      paidAtDate: String(billData.paidAtDate || ''),
      recurringMonthly: Boolean(billData.recurringMonthly),
      notes: String(billData.notes || '').trim(),
      updatedBy: currentUser || 'GERENTE',
      createdAtHuman: billData.createdAtHuman || nowHuman(),
      updatedAtMs: Date.now()
    }))
    await setDoc(ref, { ...clean, updatedAt: serverTimestamp() }, { merge: true })
    return billId
  }

  async function deleteFinanceBill(id) {
    if (!storeId || !id) return
    await deleteDoc(doc(db, 'stores', storeId, 'state/finance_bills/items', id))
  }

  async function payFinanceBill(bill, { paymentDate, deductFromCashbox = true, paymentChannel = 'pix' } = {}) {
    if (!storeId || !bill?.id) return
    const pDate = paymentDate || localDateISO()
    await setDoc(doc(db, 'stores', storeId, 'state/finance_bills/items', bill.id), {
      status: 'paid',
      paidAtDate: pDate,
      updatedBy: currentUser || 'GERENTE',
      updatedAtMs: Date.now(),
      updatedAt: serverTimestamp()
    }, { merge: true })

    // Se for recorrente mensal, já cria o boleto do próximo mês automaticamente!
    if (bill.recurringMonthly && /^\d{4}-\d{2}-\d{2}$/.test(bill.dueDate || '')) {
      const nextMonth = shiftMonthISO(bill.dueDate.slice(0, 7), 1)
      const dayPart = bill.dueDate.slice(8, 10)
      await saveFinanceBill({
        title: bill.title,
        amount: bill.amount,
        dueDate: `${nextMonth}-${dayPart}`,
        category: bill.category || 'boletos',
        scope: bill.scope || 'loja',
        status: 'pending',
        recurringMonthly: true,
        notes: bill.notes || ''
      })
    }

    if (deductFromCashbox && bill.scope !== 'pessoal' && Number(bill.amount) > 0 && pDate) {
      const existingDay = financeDaysAll.find(d => d.date === pDate)
      const newOutflow = {
        id: 'out_bill_' + Date.now().toString(36),
        category: bill.category || 'boletos',
        name: `${bill.title}`,
        amount: Number(bill.amount),
        paymentMethod: paymentChannel || 'pix',
        notes: `Baixa de vencimento (${bill.dueDate})`
      }
      await saveFinanceDay({
        date: pDate,
        inflows: existingDay?.inflows || { credito: 0, debito: 0, voucher: 0, pix: 0, dinheiro: 0 },
        extraInflows: existingDay?.extraInflows || [],
        outflows: [...(existingDay?.outflows || []), newOutflow],
        notes: existingDay?.notes || ''
      })
    }
  }

  async function saveFinanceBudget(budgetData) {
    if (!storeId || !budgetData?.category) return
    const docId = String(budgetData.category).trim()
    const ref = doc(db, 'stores', storeId, 'state/finance_budgets/items', docId)
    const clean = JSON.parse(JSON.stringify({
      id: docId,
      storeId,
      category: docId,
      monthlyLimit: Math.max(0, Number(budgetData.monthlyLimit) || 0),
      updatedBy: currentUser || 'GERENTE',
      updatedAtMs: Date.now()
    }))
    await setDoc(ref, { ...clean, updatedAt: serverTimestamp() }, { merge: true })
    return docId
  }

  async function deleteFinanceBudget(categoryKey) {
    if (!storeId || !categoryKey) return
    await deleteDoc(doc(db, 'stores', storeId, 'state/finance_budgets/items', categoryKey))
  }

  async function incrementEmployeePoints(user, amount) {
    const ref = stateRef('scores')
    const snap = await getDoc(ref)
    const data = snap.exists() ? snap.data() : { monthScores: {} }
    const mk = monthKey()
    if (!data.monthScores) data.monthScores = {}
    if (!data.monthScores[mk]) data.monthScores[mk] = {}
    const current = Number(data.monthScores[mk][user] || 0)
    data.monthScores[mk][user] = current + amount
    await setDoc(ref, data, { merge: true })
  }

  async function saveScheduleConfig(configData) {
    if (!storeId || !configData) return
    const clean = JSON.parse(JSON.stringify({
      ...configData,
      storeId,
      updatedBy: currentUser || 'GERENTE',
      updatedAtMs: Date.now()
    }))
    await setDoc(cfgRef('schedule_settings'), { ...clean, updatedAt: serverTimestamp() }, { merge: true })
  }

  async function saveWorkScheduleMonth(monthKeyStr, scheduleData) {
    if (!storeId || !monthKeyStr) return
    const docId = String(monthKeyStr).trim()
    const ref = doc(db, 'stores', storeId, 'state/work_schedules/items', docId)
    const clean = JSON.parse(JSON.stringify({
      id: docId,
      monthKey: docId,
      storeId,
      assignments: scheduleData?.assignments || {},
      rosterSignature: scheduleData?.rosterSignature || '',
      notes: scheduleData?.notes || '',
      published: scheduleData?.published !== false,
      updatedBy: currentUser || 'GERENTE',
      updatedAtMs: Date.now()
    }))
    // Replace assignments cleanly while preserving metadata
    await setDoc(ref, { ...clean, updatedAt: serverTimestamp() })
    return docId
  }

  return (
    <StoreContext.Provider value={{
      currentWeekKey, setCurrentWeekKey,
      employees, activeEmployees, activeNames, products,
      globalsAll, globalsWeek, globalsOpen, globalsReview, globalTemplates,
      tasksAll, scoresDoc, listsAll, feedbackAll,
      pdvSales, labelConfig, loading,
      contrachequesAll, contrachequeEmployees,
      customersAll, deliverySlotsAll, customerOrdersAll,
      getMonthPoints,
      saveProduct, deleteProduct, savePdvSale,
      updateGlobal, deleteGlobalDoc, publishGlobal,
      saveEmployees, saveLabelConfig,
      saveContrachequeDoc, deleteContrachequeDoc,
      saveContrachequeEmployee, deleteContrachequeEmployee,
      saveCustomer, deleteCustomer,
      saveDeliverySlot, deleteDeliverySlot,
      saveCustomerOrder, deleteCustomerOrder,
      saveMultipleProducts, updateProductsStock,
      bakeryOrdersAll, saveBakeryOrder, deleteBakeryOrder, incrementEmployeePoints,
      shoppingListsAll, saveShoppingList, deleteShoppingList,
      financeMonthsAll, saveFinanceMonth, deleteFinanceMonth,
      financeDaysAll, saveFinanceDay, deleteFinanceDay,
      financePayrollAll, saveFinancePayroll, deleteFinancePayroll,
      financeCreditCardsAll, saveCreditCardConfig, deleteCreditCardConfig,
      financeCreditExpensesAll, saveCreditCardExpense, deleteCreditCardExpense, settleCreditCardInvoice,
      financeBillsAll, saveFinanceBill, deleteFinanceBill, payFinanceBill,
      financeBudgetsAll, saveFinanceBudget, deleteFinanceBudget,
      whatsappLogsAll, saveWhatsappLog, undoWhatsappLog,
      workSchedulesAll, scheduleConfig, saveWorkScheduleMonth, saveScheduleConfig,
      isForbiddenCrossStoreEmployee,
      cfgRef, stateRef, colRef
    }}>
      {children}
    </StoreContext.Provider>
  )
}

export function useStore() {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside StoreProvider')
  return ctx
}
