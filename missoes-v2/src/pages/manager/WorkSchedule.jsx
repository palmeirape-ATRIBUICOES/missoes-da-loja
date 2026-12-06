import { useState, useMemo, useEffect } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { useStore } from '../../hooks/useStore'
import { localDateISO } from '../../utils/financeUtils'
import {
  LEGAL_REGIMES_5X2,
  buildEffectiveShiftsMap,
  computeShiftNetMinutes,
  formatMinutesDuration,
  getMonthDays,
  getWeeksTouchingMonth,
  getPrevMonthKey,
  getNextMonthKey,
  formatMonthLabelPT,
  inferDefaultGender,
  generateSmart5x2Month,
  auditScheduleCompliance,
  buildWhatsAppScheduleText,
  formatShortDayBR,
  addDaysISO
} from '../../utils/schedule5x2Utils'

export default function WorkSchedule({ onBack, readOnly = false }) {
  const { store, storeLabel, currentUser, isManager } = useAuth()
  const {
    activeEmployees,
    contrachequeEmployees,
    workSchedulesAll,
    scheduleConfig,
    saveWorkScheduleMonth,
    saveScheduleConfig,
    isForbiddenCrossStoreEmployee
  } = useStore()

  const canEdit = Boolean(isManager && !readOnly)
  const todayISO = localDateISO()
  const initialMonth = todayISO.slice(0, 7)

  const [selectedMonth, setSelectedMonth] = useState(initialMonth)
  const [viewMode, setViewMode] = useState('week') // 'week' | 'month'
  const [selectedWeekIdx, setSelectedWeekIdx] = useState(0)
  const [activeBrush, setActiveBrush] = useState('M') // Shift code or 'EDIT' or 'CLEAR'
  const [saveStatus, setSaveStatus] = useState('idle') // 'idle' | 'saving' | 'saved'
  const [showRulesGuide, setShowRulesGuide] = useState(false)
  const [showConfigModal, setShowConfigModal] = useState(false)
  const [editingCell, setEditingCell] = useState(null) // { empName, dateISO, code, start, end, breakMin, note }
  const [copiedToast, setCopiedToast] = useState('')

  // Consolida colaboradores ativos da loja (isolados contra mistura entre lojas)
  const rosterNames = useMemo(() => {
    const mapLower = new Map()
    ;(activeEmployees || []).forEach((e) => {
      const n = String(e?.name || '').trim()
      if (!n || isForbiddenCrossStoreEmployee?.(n)) return
      if (!mapLower.has(n.toLowerCase())) mapLower.set(n.toLowerCase(), n)
    })
    ;(contrachequeEmployees || []).forEach((e) => {
      if (e?.active === false) return
      const n = String(e?.name || '').trim()
      if (!n || isForbiddenCrossStoreEmployee?.(n)) return
      if (!mapLower.has(n.toLowerCase())) mapLower.set(n.toLowerCase(), n)
    })
    ;(scheduleConfig?.extraRosterNames || []).forEach((rawName) => {
      const n = String(rawName || '').trim()
      if (!n || isForbiddenCrossStoreEmployee?.(n)) return
      if (!mapLower.has(n.toLowerCase())) mapLower.set(n.toLowerCase(), n)
    })
    const hiddenSet = new Set((scheduleConfig?.hiddenRosterNames || []).map(x => String(x).toLowerCase()))
    return Array.from(mapLower.values()).filter(n => !hiddenSet.has(n.toLowerCase()))
  }, [activeEmployees, contrachequeEmployees, scheduleConfig, isForbiddenCrossStoreEmployee])

  const weeklyHoursCap = Number(scheduleConfig?.weeklyHoursCap) || 42
  const minDailyStaff = Number(scheduleConfig?.minDailyStaff) || Math.max(1, Math.min(3, rosterNames.length - 1))
  const employeeMeta = scheduleConfig?.employeeMeta || {}
  const shiftsMap = useMemo(() => buildEffectiveShiftsMap(scheduleConfig), [scheduleConfig])

  // Documentos de escala do mês atual, anterior e próximo (para semanas que cruzam a virada do mês)
  const prevMonthKey = useMemo(() => getPrevMonthKey(selectedMonth), [selectedMonth])
  const nextMonthKey = useMemo(() => getNextMonthKey(selectedMonth), [selectedMonth])

  const scheduleByMonthMap = useMemo(() => {
    const m = {}
    ;(workSchedulesAll || []).forEach(docItem => {
      const mk = docItem.monthKey || docItem.id
      if (mk) m[mk] = docItem
    })
    return m
  }, [workSchedulesAll])

  const currentMonthDoc = scheduleByMonthMap[selectedMonth] || { assignments: {}, notes: '' }
  const prevMonthDoc = scheduleByMonthMap[prevMonthKey] || { assignments: {} }
  const nextMonthDoc = scheduleByMonthMap[nextMonthKey] || { assignments: {} }

  const monthDays = useMemo(() => getMonthDays(selectedMonth), [selectedMonth])
  const weeks = useMemo(() => getWeeksTouchingMonth(selectedMonth), [selectedMonth])

  // Seleciona automaticamente a semana atual quando estiver no mês corrente
  useEffect(() => {
    if (weeks.length === 0) return
    const idxWithToday = weeks.findIndex(w => w.days.some(d => d.dateISO === todayISO))
    if (idxWithToday >= 0) {
      setSelectedWeekIdx(idxWithToday)
    } else {
      setSelectedWeekIdx(0)
    }
  }, [selectedMonth, weeks.length, todayISO])

  const activeWeek = weeks[selectedWeekIdx] || weeks[0] || null

  const getCellForDate = (empName, dateISO) => {
    const mk = String(dateISO).slice(0, 7)
    const docTarget = scheduleByMonthMap[mk]
    return docTarget?.assignments?.[empName]?.[dateISO] || null
  }

  // Auditoria Trabalhista 5x2 em tempo real
  const audit = useMemo(() => {
    return auditScheduleCompliance({
      monthKeyStr: selectedMonth,
      employeesList: rosterNames,
      employeeMeta,
      assignments: currentMonthDoc.assignments || {},
      prevMonthAssignments: prevMonthDoc.assignments || {},
      nextMonthAssignments: nextMonthDoc.assignments || {},
      shiftsMap,
      weeklyHoursCap,
      minDailyStaff
    })
  }, [
    selectedMonth,
    rosterNames,
    employeeMeta,
    currentMonthDoc.assignments,
    prevMonthDoc.assignments,
    nextMonthDoc.assignments,
    shiftsMap,
    weeklyHoursCap,
    minDailyStaff
  ])

  // Resumo individual para visão do Funcionário
  const myEmployeeSummary = useMemo(() => {
    if (!currentUser || isManager) return null
    const matchedName = rosterNames.find(n => n.toLowerCase() === String(currentUser).toLowerCase()) || currentUser
    const tomorrowISO = addDaysISO(todayISO, 1)
    const todayCell = getCellForDate(matchedName, todayISO)
    const tomorrowCell = getCellForDate(matchedName, tomorrowISO)

    const upcomingOffs = []
    for (let i = 0; i < 14; i++) {
      const iso = addDaysISO(todayISO, i)
      const c = getCellForDate(matchedName, iso)
      if (c && shiftsMap[c.code] && !shiftsMap[c.code].isWork) {
        upcomingOffs.push({ dateISO: iso, code: c.code })
      }
    }

    return {
      name: matchedName,
      todayCell,
      tomorrowCell,
      tomorrowISO,
      upcomingOffs: upcomingOffs.slice(0, 4)
    }
  }, [currentUser, isManager, rosterNames, todayISO, scheduleByMonthMap, shiftsMap])

  function flashSaved() {
    setSaveStatus('saved')
    setTimeout(() => {
      setSaveStatus(prev => (prev === 'saved' ? 'idle' : prev))
    }, 2200)
  }

  function showMiniToast(msg) {
    setCopiedToast(msg)
    setTimeout(() => setCopiedToast(''), 3000)
  }

  async function persistCellChange(empName, dateISO, newCellValue) {
    if (!canEdit) return
    const targetMonth = String(dateISO).slice(0, 7)
    const existingMonthDoc = scheduleByMonthMap[targetMonth] || { assignments: {}, notes: '' }
    const nextAssignments = JSON.parse(JSON.stringify(existingMonthDoc.assignments || {}))
    if (!nextAssignments[empName]) nextAssignments[empName] = {}

    if (!newCellValue || !newCellValue.code) {
      delete nextAssignments[empName][dateISO]
    } else {
      nextAssignments[empName][dateISO] = newCellValue
    }

    setSaveStatus('saving')
    try {
      await saveWorkScheduleMonth(targetMonth, {
        assignments: nextAssignments,
        notes: existingMonthDoc.notes || '',
        published: true
      })
      flashSaved()
    } catch (err) {
      console.error('Erro ao salvar célula da escala:', err)
      setSaveStatus('idle')
    }
  }

  function handleCellClick(empName, dayObj) {
    const existing = getCellForDate(empName, dayObj.dateISO)
    if (!canEdit) return

    if (activeBrush === 'EDIT') {
      const fallbackCode = existing?.code || employeeMeta[empName]?.defaultShift || 'M'
      const def = shiftsMap[fallbackCode] || shiftsMap.M
      setEditingCell({
        empName,
        dateISO: dayObj.dateISO,
        dowFull: dayObj.dowFull,
        code: existing?.code || fallbackCode,
        start: existing?.start ?? def.start ?? '',
        end: existing?.end ?? def.end ?? '',
        breakMin: existing?.breakMin ?? def.breakMin ?? 60,
        note: existing?.note || ''
      })
      return
    }

    if (activeBrush === 'CLEAR') {
      persistCellChange(empName, dayObj.dateISO, null)
      return
    }

    // Se clicar em Domingo com pincel de Folga comum ('F'), usa automaticamente 'FD' (Domingo de Folga)
    let codeToApply = activeBrush
    if (dayObj.isSunday && activeBrush === 'F') codeToApply = 'FD'
    if (!dayObj.isSunday && activeBrush === 'FD') codeToApply = 'F'

    const shiftDef = shiftsMap[codeToApply]
    if (!shiftDef) return

    // Se já estiver exatamente com o mesmo código sem edição customizada, alterna para Folga / Trabalho rápido
    if (existing?.code === codeToApply) {
      const toggleCode = shiftDef.isWork ? (dayObj.isSunday ? 'FD' : 'F') : (employeeMeta[empName]?.defaultShift || 'M')
      const toggleDef = shiftsMap[toggleCode]
      persistCellChange(empName, dayObj.dateISO, {
        code: toggleCode,
        start: toggleDef.isWork ? toggleDef.start : '',
        end: toggleDef.isWork ? toggleDef.end : '',
        breakMin: toggleDef.isWork ? toggleDef.breakMin : 0,
        note: existing?.note || ''
      })
      return
    }

    persistCellChange(empName, dayObj.dateISO, {
      code: codeToApply,
      start: shiftDef.isWork ? shiftDef.start : '',
      end: shiftDef.isWork ? shiftDef.end : '',
      breakMin: shiftDef.isWork ? shiftDef.breakMin : 0,
      note: existing?.note || ''
    })
  }

  async function handleAutoGenerateMonth() {
    if (!canEdit || rosterNames.length === 0) return
    const hasExisting = Object.keys(currentMonthDoc.assignments || {}).some(
      k => Object.keys(currentMonthDoc.assignments[k] || {}).length > 0
    )
    if (hasExisting) {
      const ok = window.confirm(
        `Gerar nova Escala 5x2 inteligente para ${formatMonthLabelPT(selectedMonth)}?\n\n` +
        `• Todos os colaboradores terão 5 dias de trabalho e 2 folgas semanais;\n` +
        `• Revezamento automático de domingos (1 sim / 1 não);\n` +
        `• Zero sequências maiores que 6 dias seguidos;\n` +
        `• Férias e Atestados já lançados serão preservados.`
      )
      if (!ok) return
    }

    setSaveStatus('saving')
    try {
      const generated = generateSmart5x2Month({
        monthKeyStr: selectedMonth,
        employeesList: rosterNames,
        employeeMeta,
        shiftsMap,
        weeklyHoursCap,
        prevMonthAssignments: prevMonthDoc.assignments || {},
        existingAssignments: currentMonthDoc.assignments || {},
        preserveExcused: true
      })
      await saveWorkScheduleMonth(selectedMonth, {
        assignments: generated,
        notes: currentMonthDoc.notes || '',
        published: true
      })
      flashSaved()
      showMiniToast('✨ Escala 5x2 do mês gerada sem conflitos trabalhistas!')
    } catch (err) {
      console.error('Erro ao gerar escala automática:', err)
      setSaveStatus('idle')
    }
  }

  async function handleRegimeChange(newCap) {
    if (!canEdit) return
    const numericCap = Number(newCap)
    if (!LEGAL_REGIMES_5X2[numericCap]) return
    setSaveStatus('saving')
    try {
      // Atualiza o teto semanal e recalcula horários padrão se não foram customizados manualmente
      const freshDefaults = buildEffectiveShiftsMap({ weeklyHoursCap: numericCap })
      const updatedAssignments = JSON.parse(JSON.stringify(currentMonthDoc.assignments || {}))
      Object.keys(updatedAssignments).forEach((emp) => {
        Object.keys(updatedAssignments[emp] || {}).forEach((dt) => {
          const cell = updatedAssignments[emp][dt]
          if (cell && freshDefaults[cell.code]?.isWork && !cell.customHours) {
            cell.start = freshDefaults[cell.code].start
            cell.end = freshDefaults[cell.code].end
            cell.breakMin = freshDefaults[cell.code].breakMin
          }
        })
      })

      await saveScheduleConfig({
        ...scheduleConfig,
        weeklyHoursCap: numericCap,
        customShifts: {} // adota os horários exatos do novo regime (8h24 / 8h00 / 8h48)
      })
      if (Object.keys(updatedAssignments).length > 0) {
        await saveWorkScheduleMonth(selectedMonth, {
          assignments: updatedAssignments,
          notes: currentMonthDoc.notes || '',
          published: true
        })
      }
      flashSaved()
      showMiniToast(`⚖️ Regime ajustado para ${numericCap}h semanais (${LEGAL_REGIMES_5X2[numericCap].dailyLabel})!`)
    } catch (err) {
      console.error(err)
      setSaveStatus('idle')
    }
  }

  function handleShareWhatsApp() {
    if (!activeWeek) return
    // Monta mapa combinado das células da semana ativa (mesmo se cruzar virada de mês)
    const combinedWeekAssignments = {}
    rosterNames.forEach((emp) => {
      combinedWeekAssignments[emp] = {}
      activeWeek.days.forEach((d) => {
        const c = getCellForDate(emp, d.dateISO)
        if (c) combinedWeekAssignments[emp][d.dateISO] = c
      })
    })
    const text = buildWhatsAppScheduleText({
      storeLabel: store?.shortName || storeLabel || 'Loja',
      weekObj: activeWeek,
      employeesList: rosterNames,
      assignments: combinedWeekAssignments,
      shiftsMap
    })
    navigator.clipboard?.writeText(text).catch(() => {})
    const encoded = encodeURIComponent(text)
    window.open(`https://wa.me/?text=${encoded}`, '_blank', 'noopener,noreferrer')
    showMiniToast('📲 Resumo da semana copiado e aberto no WhatsApp!')
  }

  const regimeInfo = LEGAL_REGIMES_5X2[weeklyHoursCap] || LEGAL_REGIMES_5X2[42]

  return (
    <div className="min-h-screen bg-slate-50 pb-16 print:bg-white print:pb-0">
      {/* Toast flutuante */}
      {copiedToast && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-2xl text-sm font-semibold flex items-center gap-2 animate-fade-in print:hidden">
          <span>{copiedToast}</span>
        </div>
      )}

      <div className="max-w-[1400px] mx-auto px-3 sm:px-6 pt-4 space-y-4">
        {/* CABEÇALHO EXECUTIVO DA ESCALA 5x2 */}
        <div
          className="rounded-3xl p-5 sm:p-6 text-white shadow-xl relative overflow-hidden print:hidden"
          style={{ background: 'linear-gradient(135deg, #1e1b4b 0%, #312e81 55%, #1d4ed8 100%)' }}
        >
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                {onBack && (
                  <button
                    onClick={onBack}
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition cursor-pointer"
                  >
                    ← Voltar
                  </button>
                )}
                <span className="px-3 py-1 rounded-full bg-indigo-400/25 border border-indigo-300/30 text-xs font-bold tracking-wide uppercase">
                  🏪 {store?.shortName || storeLabel}
                </span>
                <span className="px-3 py-1 rounded-full bg-emerald-400/20 border border-emerald-300/30 text-emerald-200 text-xs font-bold">
                  ⚖️ {regimeInfo.badge} • {weeklyHoursCap}h/sem ({regimeInfo.dailyLabel})
                </span>
                {saveStatus === 'saving' && (
                  <span className="px-2.5 py-1 rounded-full bg-amber-400/20 text-amber-200 text-xs font-semibold animate-pulse">
                    ⏳ Salvando...
                  </span>
                )}
                {saveStatus === 'saved' && (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-500/30 text-emerald-100 text-xs font-semibold">
                    💾 Salvo automaticamente
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-black tracking-tight flex items-center gap-2.5">
                <span>📅</span>
                <span>{canEdit ? 'Escala 5x2 Inteligente' : 'Minha Escala 5x2'}</span>
              </h1>
              <p className="text-indigo-200 text-xs sm:text-sm max-w-2xl">
                {regimeInfo.description}
              </p>
            </div>

            {/* Controles de Mês e Ações Rápidas */}
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Seletor de Mês */}
              <div className="flex items-center bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-1">
                <button
                  onClick={() => setSelectedMonth(getPrevMonthKey(selectedMonth))}
                  className="px-3 py-1.5 rounded-xl hover:bg-white/15 text-sm font-bold cursor-pointer transition"
                  title="Mês anterior"
                >
                  ◀
                </button>
                <span className="px-3 text-sm font-extrabold min-w-[148px] text-center capitalize">
                  {formatMonthLabelPT(selectedMonth)}
                </span>
                <button
                  onClick={() => setSelectedMonth(getNextMonthKey(selectedMonth))}
                  className="px-3 py-1.5 rounded-xl hover:bg-white/15 text-sm font-bold cursor-pointer transition"
                  title="Próximo mês"
                >
                  ▶
                </button>
              </div>

              {/* Alternador Semana / Mês */}
              <div className="flex items-center bg-white/10 border border-white/15 rounded-2xl p-1 text-xs font-bold">
                <button
                  onClick={() => setViewMode('week')}
                  className={`px-3 py-2 rounded-xl transition cursor-pointer ${
                    viewMode === 'week' ? 'bg-white text-indigo-950 shadow' : 'text-indigo-100 hover:bg-white/10'
                  }`}
                >
                  🗓️ Semana
                </button>
                <button
                  onClick={() => setViewMode('month')}
                  className={`px-3 py-2 rounded-xl transition cursor-pointer ${
                    viewMode === 'month' ? 'bg-white text-indigo-950 shadow' : 'text-indigo-100 hover:bg-white/10'
                  }`}
                >
                  📊 Mês Inteiro
                </button>
              </div>

              {canEdit && (
                <>
                  <button
                    onClick={handleAutoGenerateMonth}
                    className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-400 to-teal-500 hover:from-emerald-300 hover:to-teal-400 text-slate-950 font-black text-xs sm:text-sm shadow-lg transition cursor-pointer flex items-center gap-1.5"
                  >
                    <span>🪄</span>
                    <span>Gerar 5x2 Automática</span>
                  </button>

                  <button
                    onClick={() => setShowConfigModal(true)}
                    className="px-3.5 py-2.5 rounded-2xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs sm:text-sm border border-white/20 transition cursor-pointer flex items-center gap-1.5"
                  >
                    <span>⚙️</span>
                    <span>Turnos & Equipe</span>
                  </button>
                </>
              )}

              <button
                onClick={handleShareWhatsApp}
                className="px-3.5 py-2.5 rounded-2xl bg-green-500/90 hover:bg-green-500 text-white font-bold text-xs sm:text-sm shadow transition cursor-pointer flex items-center gap-1.5"
              >
                <span>📲</span>
                <span>WhatsApp</span>
              </button>

              <button
                onClick={() => window.print()}
                className="px-3.5 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs sm:text-sm border border-white/15 transition cursor-pointer flex items-center gap-1.5"
              >
                <span>🖨️</span>
                <span>Imprimir</span>
              </button>
            </div>
          </div>

          {/* Barra de Regime da Lei 5x2 (apenas Gerente) */}
          {canEdit && (
            <div className="mt-4 pt-3.5 border-t border-white/15 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-indigo-200 uppercase tracking-wider">
                  Regime Semanal:
                </span>
                {[42, 40, 44].map((cap) => {
                  const active = weeklyHoursCap === cap
                  return (
                    <button
                      key={cap}
                      onClick={() => handleRegimeChange(cap)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
                        active
                          ? 'bg-white text-indigo-950 border-white shadow-sm'
                          : 'bg-white/5 text-indigo-100 border-white/15 hover:bg-white/15'
                      }`}
                    >
                      {cap}h/sem ({LEGAL_REGIMES_5X2[cap].dailyLabel})
                      {cap === 42 ? ' • Vigente 2026' : cap === 40 ? ' • Meta 40h' : ''}
                    </button>
                  )
                })}
              </div>

              <button
                onClick={() => setShowRulesGuide(!showRulesGuide)}
                className="text-xs font-bold text-indigo-200 hover:text-white underline cursor-pointer"
              >
                {showRulesGuide ? '▲ Ocultar resumo da Lei 5x2' : '📜 Ver regras oficiais da Escala 5x2'}
              </button>
            </div>
          )}
        </div>

        {/* CABEÇALHO EXCLUSIVO DE IMPRESSÃO (MURAL A4) */}
        <div className="hidden print:block border-b-2 border-slate-900 pb-3 mb-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl font-black text-slate-900 uppercase">
                Escala de Trabalho 5x2 — {store?.name || storeLabel}
              </h1>
              <p className="text-xs text-slate-600">
                Competência: {formatMonthLabelPT(selectedMonth)} {viewMode === 'week' && activeWeek ? `• ${activeWeek.label}` : ''} • Regime {weeklyHoursCap}h semanais ({regimeInfo.dailyLabel} + 1h intervalo)
              </p>
            </div>
            <div className="text-right text-xs text-slate-500">
              Impresso em {new Date().toLocaleDateString('pt-BR')}
            </div>
          </div>
        </div>

        {/* GUIA RÁPIDO DA REGULAMENTAÇÃO 5x2 */}
        {showRulesGuide && (
          <div className="bg-white rounded-2xl border border-indigo-100 shadow-sm p-4 sm:p-5 grid grid-cols-1 md:grid-cols-4 gap-3 print:hidden">
            <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-100">
              <div className="font-black text-indigo-950 text-sm mb-1">1️⃣ 5 Dias × 2 Folgas (DSR)</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Cada colaborador trabalha no máximo <strong>5 dias na semana</strong> e tem direito a <strong>2 folgas semanais</strong> (preferencialmente seguidas ou revezadas para manter a padaria aberta 7 dias).
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-100">
              <div className="font-black text-emerald-950 text-sm mb-1">2️⃣ Transição 42h → 40h</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Pela regulamentação de 2026, o limite cai para <strong>42h semanais</strong> (5 × 8h24min, divisor 210) a partir de 16/12/2026 e chega a <strong>40h semanais</strong> (5 × 8h00, divisor 200) em dez/2027, sem redução salarial.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-100">
              <div className="font-black text-amber-950 text-sm mb-1">3️⃣ Domingos (Art. 386 CLT)</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                No comércio/panificação, <strong>mulheres</strong> devem folgar ao menos <strong>1 domingo a cada 2 semanas</strong> (quinzenal). Para <strong>homens</strong>, ao menos 1 domingo a cada 3 semanas.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-100">
              <div className="font-black text-rose-950 text-sm mb-1">4️⃣ Trava de 6 Dias & 11h</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                É proibido trabalhar <strong>mais de 6 dias consecutivos</strong> sem folga (OJ 410 TST) e o descanso entre o fim de um turno e o início do dia seguinte deve ter no mínimo <strong>11 horas</strong> (Art. 66 CLT).
              </p>
            </div>
          </div>
        )}

        {/* DESTAQUE PESSOAL DO FUNCIONÁRIO (QUANDO LOGADO COMO COLABORADOR) */}
        {myEmployeeSummary && (
          <div className="bg-white rounded-3xl border border-indigo-100 shadow-sm p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 print:hidden">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white font-black text-lg flex items-center justify-center shadow">
                {String(myEmployeeSummary.name).slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                  Resumo da Sua Escala • {myEmployeeSummary.name}
                </div>
                <div className="text-base sm:text-lg font-black text-slate-900 mt-0.5">
                  {(() => {
                    const tc = myEmployeeSummary.todayCell
                    const def = tc ? shiftsMap[tc.code] : null
                    if (!def) return 'Hoje: Escala ainda não preenchida'
                    if (!def.isWork) return `Hoje (${formatShortDayBR(todayISO)}): ${def.icon} ${def.label} — Bom descanso!`
                    return `Hoje (${formatShortDayBR(todayISO)}): ${def.icon} ${def.label} (${tc.start || def.start} às ${tc.end || def.end})`
                  })()}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {(() => {
                    const tmc = myEmployeeSummary.tomorrowCell
                    const def = tmc ? shiftsMap[tmc.code] : null
                    if (!def) return `Amanhã (${formatShortDayBR(myEmployeeSummary.tomorrowISO)}): a definir`
                    if (!def.isWork) return `Amanhã (${formatShortDayBR(myEmployeeSummary.tomorrowISO)}): ${def.icon} ${def.label}`
                    return `Amanhã (${formatShortDayBR(myEmployeeSummary.tomorrowISO)}): ${def.icon} ${def.label} (${tmc.start || def.start} às ${tmc.end || def.end})`
                  })()}
                </div>
              </div>
            </div>

            {myEmployeeSummary.upcomingOffs.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-500">Próximas folgas:</span>
                {myEmployeeSummary.upcomingOffs.map((off) => (
                  <span
                    key={off.dateISO}
                    className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold"
                  >
                    {off.code === 'FD' ? '🌴 Dom ' : '🏖️ '}
                    {formatShortDayBR(off.dateISO)}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SEMÁFORO DA AUDITORIA LEGAL (VISÍVEL AO GERENTE) */}
        {canEdit && (
          <div
            className={`rounded-2xl border p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 print:hidden ${
              audit.isEmpty
                ? 'bg-amber-50/80 border-amber-200 text-amber-950'
                : audit.errorCount === 0
                ? 'bg-emerald-50/90 border-emerald-200 text-emerald-950'
                : 'bg-rose-50/90 border-rose-200 text-rose-950'
            }`}
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-black text-sm sm:text-base">
                {audit.isEmpty ? (
                  <>
                    <span>🪄</span>
                    <span>Escala de {formatMonthLabelPT(selectedMonth)} ainda em branco</span>
                  </>
                ) : audit.errorCount === 0 ? (
                  <>
                    <span>✅</span>
                    <span>100% em Conformidade com a Regulamentação 5x2!</span>
                  </>
                ) : (
                  <>
                    <span>🚨</span>
                    <span>{audit.errorCount} ponto(s) de atenção trabalhista encontrado(s)</span>
                  </>
                )}
              </div>

              {audit.isEmpty ? (
                <p className="text-xs opacity-85">
                  Clique em <strong>“🪄 Gerar 5x2 Automática”</strong> no topo para montar todo o mês respeitando 2 folgas semanais, domingos quinzenais e cobertura diária da loja, ou pinte manualmente na grade abaixo.
                </p>
              ) : audit.errorCount === 0 && audit.warningCount === 0 && audit.coverageWarnings.length === 0 ? (
                <p className="text-xs opacity-85">
                  Todos os colaboradores estão com 2 folgas semanais garantidas, revezamento legal de domingos, descanso interjornada ≥ 11h e no máximo 6 dias seguidos.
                </p>
              ) : (
                <ul className="text-xs space-y-1 mt-1.5 max-h-36 overflow-y-auto pr-2">
                  {audit.alerts.slice(0, 8).map((al, i) => (
                    <li key={i} className="flex items-start gap-1.5 font-medium">
                      <span>{al.severity === 'error' ? '⛔' : '⚠️'}</span>
                      <span>{al.message}</span>
                    </li>
                  ))}
                  {audit.coverageWarnings.slice(0, 4).map((cw, i) => (
                    <li key={`cov_${i}`} className="flex items-start gap-1.5 font-medium text-amber-800">
                      <span>🏪</span>
                      <span>{cw.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {audit.errorCount > 0 && (
              <button
                onClick={handleAutoGenerateMonth}
                className="shrink-0 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow cursor-pointer transition"
              >
                🪄 Corrigir Escala Automaticamente
              </button>
            )}
          </div>
        )}

        {/* BARRA DE PINCEL INTERATIVO (CLIQUE E PINTE) */}
        {canEdit && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3 sm:p-4 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <span>🎨</span>
                <span>Pincel Rápido — Selecione um turno ou folga abaixo e clique nos quadros da grade:</span>
              </span>
              <span className="text-[11px] text-slate-400 font-medium">
                Dica: clicar novamente no mesmo turno alterna rápido para Folga!
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {['P', 'M', 'I', 'T', 'F', 'FD', 'FE', 'AT'].map((code) => {
                const def = shiftsMap[code]
                if (!def) return null
                const isSelected = activeBrush === code
                return (
                  <button
                    key={code}
                    onClick={() => setActiveBrush(code)}
                    className={`px-3 py-2 rounded-xl border text-xs font-extrabold transition cursor-pointer flex items-center gap-1.5 ${
                      isSelected
                        ? `${def.pillClass} border-transparent shadow-md scale-[1.03]`
                        : `${def.bgClass} hover:opacity-90`
                    }`}
                  >
                    <span>{def.icon}</span>
                    <span>{def.label}</span>
                    {def.isWork && (
                      <span className={`text-[10px] font-semibold ${isSelected ? 'text-white/90' : 'opacity-75'}`}>
                        ({def.start}–{def.end})
                      </span>
                    )}
                  </button>
                )
              })}

              <div className="h-6 w-px bg-slate-200 mx-1 hidden sm:block" />

              <button
                onClick={() => setActiveBrush('EDIT')}
                className={`px-3 py-2 rounded-xl border text-xs font-extrabold transition cursor-pointer flex items-center gap-1.5 ${
                  activeBrush === 'EDIT'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-md'
                    : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                }`}
              >
                <span>✏️</span>
                <span>Horário Personalizado / Obs</span>
              </button>

              <button
                onClick={() => setActiveBrush('CLEAR')}
                className={`px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                  activeBrush === 'CLEAR'
                    ? 'bg-red-600 text-white border-red-600 shadow-md'
                    : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span>🧽</span>
                <span>Limpar</span>
              </button>
            </div>
          </div>
        )}

        {/* SELETOR DE SEMANAS (QUANDO EM VISÃO SEMANAL) */}
        {viewMode === 'week' && weeks.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 print:hidden">
            {weeks.map((wk, idx) => {
              const isSelected = idx === selectedWeekIdx
              const hasToday = wk.days.some(d => d.dateISO === todayISO)
              return (
                <button
                  key={wk.mondayISO}
                  onClick={() => setSelectedWeekIdx(idx)}
                  className={`shrink-0 px-4 py-2.5 rounded-2xl border text-xs font-extrabold transition cursor-pointer flex items-center gap-2 ${
                    isSelected
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                  }`}
                >
                  <span>Semana {wk.weekIndex}</span>
                  <span className={isSelected ? 'text-indigo-100 font-semibold' : 'text-slate-400 font-semibold'}>
                    ({wk.shortLabel})
                  </span>
                  {hasToday && (
                    <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black uppercase ${
                      isSelected ? 'bg-white text-indigo-700' : 'bg-indigo-100 text-indigo-700'
                    }`}>
                      Hoje
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}

        {/* GRADE VISUAL DA ESCALA 5x2 */}
        {rosterNames.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3">
            <div className="text-4xl">👥</div>
            <h3 className="text-lg font-black text-slate-800">Nenhum colaborador ativo encontrado nesta loja</h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Cadastre os colaboradores na aba Equipe ou adicione nomes diretamente nas configurações da escala.
            </p>
            {canEdit && (
              <button
                onClick={() => setShowConfigModal(true)}
                className="px-5 py-2.5 rounded-2xl bg-indigo-600 text-white font-bold text-sm cursor-pointer"
              >
                ➕ Adicionar Colaboradores na Escala
              </button>
            )}
          </div>
        ) : viewMode === 'week' && activeWeek ? (
          /* ================= VISÃO SEMANAL DETALHADA (SEGUNDA A DOMINGO) ================= */
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden print:border-slate-400 print:rounded-none">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[920px]">
                <thead>
                  <tr className="bg-slate-100/90 border-b border-slate-200 text-left">
                    <th className="sticky left-0 z-20 bg-slate-100 px-4 py-3.5 text-xs font-black uppercase tracking-wider text-slate-700 w-[210px] border-r border-slate-200">
                      Colaborador ({rosterNames.length})
                    </th>
                    {activeWeek.days.map((d) => {
                      const isToday = d.dateISO === todayISO
                      return (
                        <th
                          key={d.dateISO}
                          className={`px-2.5 py-3 text-center border-r border-slate-200/80 ${
                            isToday
                              ? 'bg-indigo-50 text-indigo-950'
                              : d.isSunday
                              ? 'bg-amber-50/70 text-amber-950'
                              : 'text-slate-700'
                          } ${!d.inCurrentMonth ? 'opacity-65' : ''}`}
                        >
                          <div className="text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-1">
                            <span>{d.dowShort}</span>
                            {d.isSunday && <span>☀️</span>}
                            {isToday && (
                              <span className="px-1.5 py-0.2 rounded bg-indigo-600 text-white text-[9px] print:hidden">
                                HOJE
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-black mt-0.5">
                            {String(d.dayNum).padStart(2, '0')}/{String(d.monthNum).padStart(2, '0')}
                          </div>
                        </th>
                      )
                    })}
                    <th className="px-3 py-3 text-center text-xs font-black uppercase tracking-wider text-slate-700 w-[135px] bg-slate-100">
                      Balanço 5x2
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-200">
                  {rosterNames.map((empName) => {
                    const meta = employeeMeta[empName] || {}
                    const gender = meta.gender || inferDefaultGender(empName)
                    const empAudit = audit.perEmployee[empName]
                    const isMe = !isManager && currentUser && empName.toLowerCase() === currentUser.toLowerCase()

                    // Soma semanal ao vivo
                    let wkWork = 0
                    let wkRest = 0
                    let wkNetMin = 0
                    activeWeek.days.forEach((d) => {
                      const c = getCellForDate(empName, d.dateISO)
                      if (c && c.code) {
                        if (shiftsMap[c.code]?.isWork) {
                          wkWork++
                          wkNetMin += computeShiftNetMinutes(c, shiftsMap)
                        } else {
                          wkRest++
                        }
                      }
                    })

                    const weekBalanced = wkWork <= 5 && (wkWork + wkRest < 7 || wkRest >= 2)

                    return (
                      <tr
                        key={empName}
                        className={`transition ${
                          isMe ? 'bg-indigo-50/40 ring-2 ring-inset ring-indigo-400' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        {/* Coluna Fixa do Colaborador */}
                        <td className="sticky left-0 z-10 bg-white px-4 py-3 border-r border-slate-200">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`w-9 h-9 rounded-xl font-black text-xs flex items-center justify-center shrink-0 ${
                                isMe
                                  ? 'bg-indigo-600 text-white'
                                  : empAudit?.isCompliant === false
                                  ? 'bg-rose-100 text-rose-700 border border-rose-300'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {empName.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="font-extrabold text-sm text-slate-900 truncate flex items-center gap-1">
                                <span>{empName}</span>
                                {isMe && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-600 text-white font-bold">
                                    Você
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                                <span>{meta.sector || 'Loja'}</span>
                                <span>•</span>
                                <span title={gender === 'F' ? 'Regra Art. 386 CLT (Domingo quinzenal)' : 'Regra Geral Comércio'}>
                                  {gender === 'F' ? '♀ Dom 15d' : '♂ Geral'}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 7 Dias da Semana */}
                        {activeWeek.days.map((d) => {
                          const cell = getCellForDate(empName, d.dateISO)
                          const def = cell?.code ? shiftsMap[cell.code] : null
                          const hasDayIssue = empAudit?.issues?.some(iss => iss.dateISO === d.dateISO)

                          return (
                            <td
                              key={d.dateISO}
                              onClick={() => handleCellClick(empName, d)}
                              onContextMenu={(e) => {
                                if (!canEdit) return
                                e.preventDefault()
                                const fallbackCode = cell?.code || meta.defaultShift || 'M'
                                const fDef = shiftsMap[fallbackCode] || shiftsMap.M
                                setEditingCell({
                                  empName,
                                  dateISO: d.dateISO,
                                  dowFull: d.dowFull,
                                  code: fallbackCode,
                                  start: cell?.start ?? fDef.start ?? '',
                                  end: cell?.end ?? fDef.end ?? '',
                                  breakMin: cell?.breakMin ?? fDef.breakMin ?? 60,
                                  note: cell?.note || ''
                                })
                              }}
                              title={canEdit ? 'Clique para aplicar o pincel (ou botão direito para editar horário exato)' : ''}
                              className={`p-1.5 border-r border-slate-200/80 align-middle select-none ${
                                canEdit ? 'cursor-pointer' : ''
                              } ${d.isSunday ? 'bg-amber-50/25' : ''} ${!d.inCurrentMonth ? 'opacity-65' : ''}`}
                            >
                              {def ? (
                                <div
                                  className={`rounded-xl border px-2 py-2 text-center transition relative ${def.bgClass} ${
                                    hasDayIssue ? 'ring-2 ring-rose-500' : ''
                                  } ${canEdit ? 'hover:brightness-95' : ''}`}
                                >
                                  {hasDayIssue && (
                                    <span
                                      className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] flex items-center justify-center font-black shadow"
                                      title="Alerta trabalhista neste dia"
                                    >
                                      !
                                    </span>
                                  )}
                                  <div className="text-xs font-black flex items-center justify-center gap-1">
                                    <span>{def.icon}</span>
                                    <span>{def.short}</span>
                                  </div>
                                  {def.isWork ? (
                                    <div className="text-[11px] font-bold opacity-90 mt-0.5 tracking-tight">
                                      {cell.start || def.start}–{cell.end || def.end}
                                    </div>
                                  ) : (
                                    <div className="text-[10px] font-semibold opacity-80 mt-0.5">
                                      Descanso
                                    </div>
                                  )}
                                  {cell.note && (
                                    <div className="text-[10px] italic truncate mt-0.5 opacity-80" title={cell.note}>
                                      💬 {cell.note}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div
                                  className={`h-[54px] rounded-xl border border-dashed border-slate-200 flex items-center justify-center text-slate-300 text-xs font-semibold ${
                                    canEdit ? 'hover:border-indigo-300 hover:text-indigo-400 hover:bg-indigo-50/30' : ''
                                  }`}
                                >
                                  {canEdit ? '+ Definir' : '—'}
                                </div>
                              )}
                            </td>
                          )
                        })}

                        {/* Coluna de Resumo Semanal 5x2 */}
                        <td className="px-3 py-2.5 text-center bg-slate-50/80">
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-black ${
                                wkWork === 0 && wkRest === 0
                                  ? 'bg-slate-200 text-slate-600'
                                  : weekBalanced
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {wkWork}×{wkRest} ({wkRest} folga{wkRest === 1 ? '' : 's'})
                            </span>
                            <span className="text-[11px] font-bold text-slate-600">
                              {formatMinutesDuration(wkNetMin)} / {weeklyHoursCap}h
                            </span>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>

                {/* RODAPÉ: TERMÔMETRO DE COBERTURA DIÁRIA DA LOJA */}
                <tfoot>
                  <tr className="bg-slate-900 text-white">
                    <td className="sticky left-0 z-10 bg-slate-900 px-4 py-3 border-r border-slate-700">
                      <div className="text-xs font-black uppercase tracking-wider text-indigo-300">
                        🏪 Cobertura Diária
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Mínimo ideal: {minDailyStaff} na loja
                      </div>
                    </td>
                    {activeWeek.days.map((d) => {
                      let working = 0
                      let resting = 0
                      const byS = { P: 0, M: 0, I: 0, T: 0 }
                      rosterNames.forEach((emp) => {
                        const c = getCellForDate(emp, d.dateISO)
                        if (!c?.code) return
                        if (shiftsMap[c.code]?.isWork) {
                          working++
                          if (byS[c.code] !== undefined) byS[c.code]++
                        } else {
                          resting++
                        }
                      })
                      const hasAny = working + resting > 0
                      const low = hasAny && rosterNames.length >= 2 && working < minDailyStaff

                      return (
                        <td
                          key={d.dateISO}
                          className={`px-2 py-2.5 text-center border-r border-slate-800 ${
                            low ? 'bg-rose-950/90' : ''
                          }`}
                        >
                          {!hasAny ? (
                            <span className="text-xs text-slate-500">—</span>
                          ) : (
                            <div className="space-y-0.5">
                              <div
                                className={`text-xs font-black ${
                                  low ? 'text-rose-300' : 'text-emerald-300'
                                }`}
                              >
                                👥 {working} trab • 🏖️ {resting}
                              </div>
                              <div className="text-[10px] text-slate-300 flex items-center justify-center gap-1.5 flex-wrap">
                                {byS.P > 0 && <span>🍞{byS.P}</span>}
                                {byS.M > 0 && <span>🌅{byS.M}</span>}
                                {byS.I > 0 && <span>☀️{byS.I}</span>}
                                {byS.T > 0 && <span>🌙{byS.T}</span>}
                              </div>
                            </div>
                          )}
                        </td>
                      )
                    })}
                    <td className="px-3 py-2.5 text-center text-[11px] font-bold text-slate-300">
                      Domingos 50/50
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        ) : (
          /* ================= VISÃO MENSAL COMPLETA (1 A 30/31) ================= */
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden print:border-slate-400">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200">
                    <th className="sticky left-0 z-20 bg-slate-100 px-3 py-3 text-left font-black text-slate-700 min-w-[165px] border-r border-slate-200">
                      Colaborador
                    </th>
                    {monthDays.map((d) => {
                      const isToday = d.dateISO === todayISO
                      return (
                        <th
                          key={d.dateISO}
                          className={`px-1 py-2 text-center min-w-[38px] border-r border-slate-200/70 ${
                            isToday
                              ? 'bg-indigo-600 text-white'
                              : d.isSunday
                              ? 'bg-amber-100/90 text-amber-950'
                              : d.isSaturday
                              ? 'bg-slate-200/60 text-slate-700'
                              : 'text-slate-600'
                          }`}
                        >
                          <div className="text-[9px] uppercase font-bold opacity-80">{d.dowShort.slice(0, 3)}</div>
                          <div className="text-xs font-black">{String(d.dayNum).padStart(2, '0')}</div>
                        </th>
                      )
                    })}
                    <th className="px-3 py-2 text-center font-black text-slate-700 min-w-[110px] bg-slate-100">
                      Mês (Trab/Folga)
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-200">
                  {rosterNames.map((empName) => {
                    const empAudit = audit.perEmployee[empName]
                    const isMe = !isManager && currentUser && empName.toLowerCase() === currentUser.toLowerCase()
                    return (
                      <tr key={empName} className={isMe ? 'bg-indigo-50/40' : 'hover:bg-slate-50'}>
                        <td className="sticky left-0 z-10 bg-white px-3 py-2.5 font-extrabold text-slate-900 border-r border-slate-200 whitespace-nowrap">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate max-w-[125px]">{empName}</span>
                            {empAudit && !audit.isEmpty && (
                              <span title={empAudit.isCompliant ? '100% dentro da Lei 5x2' : `${empAudit.issues.length} alerta(s)`}>
                                {empAudit.isCompliant ? '✅' : '⚠️'}
                              </span>
                            )}
                          </div>
                        </td>

                        {monthDays.map((d) => {
                          const cell = currentMonthDoc.assignments?.[empName]?.[d.dateISO]
                          const def = cell?.code ? shiftsMap[cell.code] : null
                          const hasIssue = empAudit?.issues?.some(i => i.dateISO === d.dateISO)
                          return (
                            <td
                              key={d.dateISO}
                              onClick={() => handleCellClick(empName, d)}
                              title={
                                def
                                  ? `${empName} • ${d.dowFull} ${formatShortDayBR(d.dateISO)}: ${def.label} ${
                                      def.isWork ? `(${cell.start || def.start}–${cell.end || def.end})` : ''
                                    }`
                                  : `${empName} • ${formatShortDayBR(d.dateISO)}`
                              }
                              className={`p-0.5 text-center border-r border-slate-100 select-none ${
                                canEdit ? 'cursor-pointer' : ''
                              } ${d.isSunday ? 'bg-amber-50/30' : ''}`}
                            >
                              {def ? (
                                <div
                                  className={`h-8 rounded-lg border text-[10px] font-black flex flex-col items-center justify-center leading-none ${
                                    def.bgClass
                                  } ${hasIssue ? 'ring-2 ring-rose-500' : ''}`}
                                >
                                  <span>{def.icon}</span>
                                  <span className="text-[8px] mt-0.5">{def.code}</span>
                                </div>
                              ) : (
                                <div className="h-8 rounded-lg border border-dashed border-slate-100 flex items-center justify-center text-slate-300 text-[10px]">
                                  ·
                                </div>
                              )}
                            </td>
                          )
                        })}

                        <td className="px-2.5 py-2 text-center bg-slate-50 whitespace-nowrap">
                          {empAudit ? (
                            <div className="text-[11px] font-bold text-slate-700">
                              <span className="text-indigo-700">{empAudit.workDaysMonth}d</span>
                              {' / '}
                              <span className="text-emerald-700">{empAudit.restDaysMonth}f</span>
                              <div className="text-[10px] text-slate-500">
                                🌴 {empAudit.sundaysOffMonth} dom off • {empAudit.totalHoursFormatted}
                              </div>
                            </div>
                          ) : '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>

                <tfoot>
                  <tr className="bg-slate-900 text-white text-[10px] font-bold">
                    <td className="sticky left-0 z-10 bg-slate-900 px-3 py-2 border-r border-slate-700">
                      👥 Na Loja / Dia
                    </td>
                    {monthDays.map((d) => {
                      const cov = audit.dailyCoverage[d.dateISO]
                      return (
                        <td
                          key={d.dateISO}
                          className={`py-2 text-center border-r border-slate-800 ${
                            cov?.isUnderstaffed ? 'bg-rose-900 text-rose-200' : 'text-emerald-300'
                          }`}
                        >
                          {cov ? cov.working : 0}
                        </td>
                      )
                    })}
                    <td className="px-2 py-2 text-center text-slate-300">
                      Mín: {minDailyStaff}/dia
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {/* LEGENDA DE TURNOS (TAMBÉM APARECE NA IMPRESSÃO A4) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-black text-slate-700 uppercase">Legenda:</span>
            {['P', 'M', 'I', 'T', 'F', 'FD', 'FE', 'AT'].map((code) => {
              const def = shiftsMap[code]
              if (!def) return null
              return (
                <span key={code} className="inline-flex items-center gap-1 font-semibold text-slate-700">
                  <span>{def.icon}</span>
                  <strong>{def.short}:</strong>
                  <span>{def.label}</span>
                  {def.isWork && <span className="text-slate-500">({def.start}–{def.end})</span>}
                </span>
              )
            })}
          </div>
          <div className="text-[11px] text-slate-400 font-medium">
            Intervalo intrajornada padrão: 1h de refeição • Descanso interjornada mínimo: 11h
          </div>
        </div>
      </div>

      {/* MODAL DE EDIÇÃO INDIVIDUAL DE HORÁRIO / OBSERVAÇÃO DA CÉLULA */}
      {editingCell && canEdit && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  ✏️ Ajustar Dia — {editingCell.empName}
                </h3>
                <p className="text-xs text-slate-500">
                  {editingCell.dowFull}, {formatShortDayBR(editingCell.dateISO)}
                </p>
              </div>
              <button
                onClick={() => setEditingCell(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Tipo de Turno / Folga</label>
                <select
                  value={editingCell.code}
                  onChange={(e) => {
                    const nextCode = e.target.value
                    const def = shiftsMap[nextCode]
                    setEditingCell(prev => ({
                      ...prev,
                      code: nextCode,
                      start: def?.isWork ? def.start : '',
                      end: def?.isWork ? def.end : '',
                      breakMin: def?.isWork ? def.breakMin : 0
                    }))
                  }}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-bold text-slate-800"
                >
                  {Object.values(shiftsMap).map(def => (
                    <option key={def.code} value={def.code}>
                      {def.icon} {def.label}
                    </option>
                  ))}
                </select>
              </div>

              {shiftsMap[editingCell.code]?.isWork && (
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Entrada</label>
                    <input
                      type="time"
                      value={editingCell.start}
                      onChange={(e) => setEditingCell(prev => ({ ...prev, start: e.target.value }))}
                      className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Saída</label>
                    <input
                      type="time"
                      value={editingCell.end}
                      onChange={(e) => setEditingCell(prev => ({ ...prev, end: e.target.value }))}
                      className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Almoço (min)</label>
                    <input
                      type="number"
                      min="0"
                      max="180"
                      value={editingCell.breakMin}
                      onChange={(e) => setEditingCell(prev => ({ ...prev, breakMin: Number(e.target.value) || 0 }))}
                      className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm font-bold"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Observação (opcional)</label>
                <input
                  type="text"
                  placeholder="Ex.: Troca de turno, cobertura de evento..."
                  value={editingCell.note}
                  onChange={(e) => setEditingCell(prev => ({ ...prev, note: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                onClick={() => {
                  persistCellChange(editingCell.empName, editingCell.dateISO, null)
                  setEditingCell(null)
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
              >
                🗑️ Limpar dia
              </button>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setEditingCell(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => {
                    persistCellChange(editingCell.empName, editingCell.dateISO, {
                      code: editingCell.code,
                      start: editingCell.start,
                      end: editingCell.end,
                      breakMin: Number(editingCell.breakMin) || 0,
                      note: editingCell.note.trim(),
                      customHours: true
                    })
                    setEditingCell(null)
                  }}
                  className="px-5 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white shadow cursor-pointer"
                >
                  Salvar Dia
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIGURAÇÃO DE TURNOS, COBERTURA MÍNIMA & PERFIL DOS COLABORADORES */}
      {showConfigModal && canEdit && (
        <ScheduleConfigModal
          rosterNames={rosterNames}
          scheduleConfig={scheduleConfig}
          shiftsMap={shiftsMap}
          minDailyStaff={minDailyStaff}
          isForbiddenCrossStoreEmployee={isForbiddenCrossStoreEmployee}
          onClose={() => setShowConfigModal(false)}
          onSave={async (nextCfg) => {
            setSaveStatus('saving')
            await saveScheduleConfig(nextCfg)
            flashSaved()
            setShowConfigModal(false)
            showMiniToast('⚙️ Configurações de turnos e equipe salvas!')
          }}
        />
      )}
    </div>
  )
}

function ScheduleConfigModal({
  rosterNames,
  scheduleConfig,
  shiftsMap,
  minDailyStaff,
  isForbiddenCrossStoreEmployee,
  onClose,
  onSave
}) {
  const [minStaff, setMinStaff] = useState(minDailyStaff)
  const [customShifts, setCustomShifts] = useState(() => {
    const base = {}
    ;['P', 'M', 'I', 'T'].forEach((c) => {
      base[c] = {
        start: shiftsMap[c]?.start || '06:30',
        end: shiftsMap[c]?.end || '15:54',
        breakMin: shiftsMap[c]?.breakMin ?? 60
      }
    })
    return base
  })
  const [empMeta, setEmpMeta] = useState(() => {
    const copy = { ...(scheduleConfig?.employeeMeta || {}) }
    rosterNames.forEach((name, idx) => {
      if (!copy[name]) {
        copy[name] = {
          gender: inferDefaultGender(name),
          defaultShift: idx % 2 === 0 ? 'M' : 'T',
          sector: 'Atendimento'
        }
      }
    })
    return copy
  })
  const [extraNames, setExtraNames] = useState(scheduleConfig?.extraRosterNames || [])
  const [newExtraName, setNewExtraName] = useState('')

  function handleAddExtra() {
    const trimmed = newExtraName.trim()
    if (!trimmed) return
    if (isForbiddenCrossStoreEmployee?.(trimmed)) {
      alert('Este nome pertence ao cadastro de outra loja e não pode ser misturado.')
      return
    }
    if (!extraNames.some(n => n.toLowerCase() === trimmed.toLowerCase()) &&
        !rosterNames.some(n => n.toLowerCase() === trimmed.toLowerCase())) {
      setExtraNames(prev => [...prev, trimmed])
      setEmpMeta(prev => ({
        ...prev,
        [trimmed]: { gender: inferDefaultGender(trimmed), defaultShift: 'M', sector: 'Atendimento' }
      }))
    }
    setNewExtraName('')
  }

  const allDisplayNames = Array.from(new Set([...rosterNames, ...extraNames]))

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl space-y-5 my-8 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-xl font-black text-slate-900">⚙️ Configurar Turnos & Equipe da Escala 5x2</h3>
            <p className="text-xs text-slate-500">
              Ajuste os horários padrão de cada turno e o perfil de domingo (Art. 386 CLT) de cada colaborador.
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Cobertura Mínima */}
        <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-black text-slate-800">🏪 Cobertura Mínima Diária da Loja</div>
            <div className="text-xs text-slate-500">
              O sistema avisa caso algum dia fique com menos colaboradores trabalhando do que este número.
            </div>
          </div>
          <input
            type="number"
            min="1"
            max="30"
            value={minStaff}
            onChange={(e) => setMinStaff(Math.max(1, Number(e.target.value) || 1))}
            className="w-24 rounded-xl border border-slate-300 bg-white px-3 py-2 text-center text-sm font-black"
          />
        </div>

        {/* Horários Padrão dos 4 Turnos */}
        <div className="space-y-2.5">
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-600">
            ⏰ Horários Padrão dos Turnos
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {['P', 'M', 'I', 'T'].map((code) => {
              const def = shiftsMap[code]
              const val = customShifts[code]
              return (
                <div key={code} className="rounded-2xl border border-slate-200 p-3.5 space-y-2">
                  <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                    <span>{def.icon}</span>
                    <span>{def.label}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">Entrada</label>
                      <input
                        type="time"
                        value={val.start}
                        onChange={(e) =>
                          setCustomShifts(prev => ({
                            ...prev,
                            [code]: { ...prev[code], start: e.target.value }
                          }))
                        }
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">Saída</label>
                      <input
                        type="time"
                        value={val.end}
                        onChange={(e) =>
                          setCustomShifts(prev => ({
                            ...prev,
                            [code]: { ...prev[code], end: e.target.value }
                          }))
                        }
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">Intervalo (m)</label>
                      <input
                        type="number"
                        value={val.breakMin}
                        onChange={(e) =>
                          setCustomShifts(prev => ({
                            ...prev,
                            [code]: { ...prev[code], breakMin: Number(e.target.value) || 0 }
                          }))
                        }
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-bold"
                      />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Perfil por Colaborador */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-600">
              👥 Turno Fixo & Regra de Domingo por Colaborador
            </h4>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                placeholder="Adicionar colaborador extra..."
                value={newExtraName}
                onChange={(e) => setNewExtraName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddExtra()}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
              />
              <button
                onClick={handleAddExtra}
                className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
              >
                + Incluir
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
            {allDisplayNames.map((name) => {
              const m = empMeta[name] || { gender: inferDefaultGender(name), defaultShift: 'M', sector: 'Atendimento' }
              const isExtra = extraNames.includes(name)
              return (
                <div key={name} className="p-3 flex flex-wrap items-center justify-between gap-2 bg-white">
                  <div className="font-extrabold text-sm text-slate-900 min-w-[130px] flex items-center gap-1.5">
                    <span>{name}</span>
                    {isExtra && (
                      <button
                        onClick={() => setExtraNames(prev => prev.filter(x => x !== name))}
                        className="text-[10px] text-rose-500 hover:underline cursor-pointer"
                        title="Remover nome extra"
                      >
                        (remover)
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={m.sector || 'Atendimento'}
                      onChange={(e) =>
                        setEmpMeta(prev => ({
                          ...prev,
                          [name]: { ...m, sector: e.target.value }
                        }))
                      }
                      className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <option value="Atendimento">🛍️ Atendimento / Balcão</option>
                      <option value="Caixa">💳 Caixa</option>
                      <option value="Padaria">🍞 Padaria / Produção</option>
                      <option value="Cozinha">🥐 Cozinha / Confeitaria</option>
                      <option value="Gerência">⭐ Apoio / Gerência</option>
                    </select>

                    <select
                      value={m.defaultShift || 'M'}
                      onChange={(e) =>
                        setEmpMeta(prev => ({
                          ...prev,
                          [name]: { ...m, defaultShift: e.target.value }
                        }))
                      }
                      className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
                    >
                      <option value="P">🍞 Padaria ({customShifts.P.start})</option>
                      <option value="M">🌅 Abertura ({customShifts.M.start})</option>
                      <option value="I">☀️ Interm. ({customShifts.I.start})</option>
                      <option value="T">🌙 Fechamento ({customShifts.T.start})</option>
                    </select>

                    <select
                      value={m.gender || 'F'}
                      onChange={(e) =>
                        setEmpMeta(prev => ({
                          ...prev,
                          [name]: { ...m, gender: e.target.value }
                        }))
                      }
                      className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
                    >
                      <option value="F">♀ Feminino (Dom. 15/15d - Art. 386)</option>
                      <option value="M">♂ Masculino (Dom. até 2x1)</option>
                    </select>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
          >
            Cancelar
          </button>
          <button
            onClick={() =>
              onSave({
                ...scheduleConfig,
                minDailyStaff: minStaff,
                customShifts,
                employeeMeta: empMeta,
                extraRosterNames: extraNames
              })
            }
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow cursor-pointer"
          >
            💾 Salvar Configurações
          </button>
        </div>
      </div>
    </div>
  )
}
