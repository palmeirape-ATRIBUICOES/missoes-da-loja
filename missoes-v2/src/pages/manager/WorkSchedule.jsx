import { useState, useMemo, useEffect, useRef } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { useStore } from '../../hooks/useStore'
import { normalizePersonKey } from '../../utils/constants'
import { localDateISO } from '../../utils/financeUtils'
import {
  STORE_CLOSE_OPTIONS,
  getDefaultShiftsForRegime,
  buildEffectiveShiftsMap,
  computeShiftNetMinutes,
  formatMinutesDuration,
  hhmmToMinutes,
  getWeeksTouchingMonth,
  getMonthDays,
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
import { renderScheduleImageBlob } from '../../utils/scheduleImageExport'

export default function WorkSchedule({ onBack, readOnly = false }) {
  const { store, storeLabel, currentUser, isManager } = useAuth()
  const {
    employees,
    activeEmployees,
    contrachequeEmployees,
    workSchedulesAll,
    scheduleConfig,
    saveWorkScheduleMonth,
    saveScheduleConfig,
    loading: storeLoading,
    isForbiddenCrossStoreEmployee
  } = useStore()

  const canEdit = Boolean(isManager && !readOnly)
  const todayISO = localDateISO()
  const initialMonth = todayISO.slice(0, 7)

  const [selectedMonth, setSelectedMonth] = useState(initialMonth)
  const [selectedWeekIdx, setSelectedWeekIdx] = useState(0)
  const [showFullMonth, setShowFullMonth] = useState(false)
  const [pickerCell, setPickerCell] = useState(null) // { empName, dayObj, currentCode }
  const [showHoursModal, setShowHoursModal] = useState(false)
  const [showRosterModal, setShowRosterModal] = useState(false)
  const [renameModal, setRenameModal] = useState(null) // { currentName, draft }
  const [imageExportModal, setImageExportModal] = useState(null) // { dataUrl, blob, fileName, copied }
  const [toastMsg, setToastMsg] = useState('')
  const autoFilledMonthsRef = useRef(new Set())

  const substituteName = String(scheduleConfig?.substituteName || 'Folguista').trim() || 'Folguista'
  const substituteNorm = normalizePersonKey(substituteName)

  // Todos os colaboradores ativos da loja (sem duplicação com/sem acento), indicando padeiros/Rafael
  // e incluindo automaticamente +1 vaga "Folguista" (editável) para completar a escala de 6 pessoas
  const allStoreCandidates = useMemo(() => {
    const inactiveNorms = new Set()
    ;(employees || []).forEach((e) => {
      if (e?.active === false && e?.name) {
        const nk = normalizePersonKey(e.name)
        if (nk) {
          inactiveNorms.add(nk)
          const parts = nk.split(' ')
          if (parts.length === 1) inactiveNorms.add(`FIRST:${parts[0]}`)
        }
      }
    })

    const roleByNorm = new Map()
    ;(contrachequeEmployees || []).forEach((e) => {
      if (!e?.name) return
      const nk = normalizePersonKey(e.name)
      const roleStr = String(e.role || e.cargo || e.funcao || '').trim()
      if (nk && roleStr) {
        roleByNorm.set(nk, roleStr)
        roleByNorm.set(nk.split(' ')[0], roleStr)
      }
    })

    const list = []
    const seenFull = new Set()
    const seenSingleFirst = new Set()
    const seenAnyFirst = new Map()

    const tryCollect = (rawName, rawRole = '', isFromPayroll = false) => {
      const clean = String(rawName || '').trim().replace(/\s+/g, ' ')
      if (!clean || isForbiddenCrossStoreEmployee?.(clean)) return
      const norm = normalizePersonKey(clean)
      if (!norm || inactiveNorms.has(norm)) return
      const words = norm.split(' ')
      const firstWord = words[0]
      if (inactiveNorms.has(`FIRST:${firstWord}`)) return
      if (seenFull.has(norm) || seenSingleFirst.has(firstWord)) return
      if (words.length === 1 && seenAnyFirst.has(firstWord)) return
      if (isFromPayroll && norm === 'BOGADOS') return

      seenFull.add(norm)
      if (words.length === 1) seenSingleFirst.add(firstWord)
      seenAnyFirst.set(firstWord, clean)

      const detectedRole = rawRole || roleByNorm.get(norm) || roleByNorm.get(firstWord) || ''
      const isBakerDefault =
        /padeir|confeiteir/i.test(detectedRole) || firstWord === 'RAFAEL'

      list.push({
        name: clean,
        norm,
        firstWord,
        role: detectedRole || (firstWord === 'RAFAEL' ? 'Padeiro' : 'Atendimento'),
        excludedByDefault: isBakerDefault,
        isSubstituteSlot: false
      })
    }

    ;(activeEmployees || []).forEach((e) => tryCollect(e?.name, e?.role || e?.cargo || '', false))
    ;(contrachequeEmployees || []).forEach((e) => {
      if (e?.active === false) return
      tryCollect(e?.name, e?.role || e?.cargo || '', true)
    })

    const filtered = list.length > 1 ? list.filter((item) => item.norm !== 'BOGADOS') : list
    const regularNonBakers = filtered.filter((c) => !c.excludedByDefault)

    // Inclui "+1 Folguista" automaticamente se a equipe regular tiver entre 4 e 5 pessoas (ou se o usuário ativou)
    const subFirstWord = substituteNorm.split(' ')[0]
    const subAlreadyExists = filtered.some(
      (c) => c.norm === substituteNorm || (substituteNorm.split(' ').length === 1 && c.firstWord === subFirstWord)
    )
    const shouldIncludeSubByDefault =
      scheduleConfig?.includeSubstitute !== undefined
        ? Boolean(scheduleConfig.includeSubstitute)
        : regularNonBakers.length >= 4 && regularNonBakers.length < 6

    if (!subAlreadyExists && (shouldIncludeSubByDefault || regularNonBakers.length >= 4)) {
      filtered.push({
        name: substituteName,
        norm: substituteNorm,
        firstWord: subFirstWord,
        role: 'Folguista (Cobertura 5x2)',
        excludedByDefault: !shouldIncludeSubByDefault,
        isSubstituteSlot: true
      })
    }

    return filtered
  }, [
    employees,
    activeEmployees,
    contrachequeEmployees,
    isForbiddenCrossStoreEmployee,
    substituteName,
    substituteNorm,
    scheduleConfig?.includeSubstitute
  ])

  // Lista final das colaboradoras que entram na Escala 5x2 (5 meninas + Folguista, excluindo Padeiro)
  const rosterNames = useMemo(() => {
    const forceExcluded = new Set((scheduleConfig?.excludedRosterNorms || []).map(normalizePersonKey))
    const forceIncluded = new Set((scheduleConfig?.includedRosterNorms || []).map(normalizePersonKey))

    return allStoreCandidates
      .filter((c) => {
        if (forceExcluded.has(c.norm)) return false
        if (forceIncluded.has(c.norm)) return true
        return !c.excludedByDefault
      })
      .map((c) => c.name)
  }, [allStoreCandidates, scheduleConfig?.excludedRosterNorms, scheduleConfig?.includedRosterNorms])

  const weeklyHoursCap = Number(scheduleConfig?.weeklyHoursCap) || 42
  const storeCloseTime = STORE_CLOSE_OPTIONS.includes(scheduleConfig?.storeCloseTime)
    ? scheduleConfig.storeCloseTime
    : '21:00'
  const sundayMode = scheduleConfig?.sundayMode || 'until_21' // 'until_21' | 'until_15'
  const sundayCloseTime = scheduleConfig?.sundayCloseTime || '15:00'
  const quietWeekday = Number(scheduleConfig?.quietWeekday) || 2 // 1=Terça, 2=Quarta, 3=Quinta (apenas se tiver 5 pessoas)
  const employeeMeta = scheduleConfig?.employeeMeta || {}
  const shiftsMap = useMemo(
    () => buildEffectiveShiftsMap({ ...scheduleConfig, storeCloseTime }),
    [scheduleConfig, storeCloseTime]
  )

  const ownerCoverNames = useMemo(() => {
    const arr = []
    if (scheduleConfig?.includeSubstitute !== false) arr.push(substituteName)
    rosterNames.forEach((n) => {
      if (employeeMeta[n]?.isOwnerCover && !arr.includes(n)) arr.push(n)
    })
    return arr
  }, [scheduleConfig?.includeSubstitute, substituteName, rosterNames, employeeMeta])

  const rosterSignature = useMemo(
    () => `v6_c${storeCloseTime}_q${quietWeekday}_${sundayMode}_${sundayCloseTime}_` + rosterNames.map(normalizePersonKey).join('|'),
    [rosterNames, storeCloseTime, quietWeekday, sundayMode, sundayCloseTime]
  )

  const prevMonthKey = useMemo(() => getPrevMonthKey(selectedMonth), [selectedMonth])
  const nextMonthKey = useMemo(() => getNextMonthKey(selectedMonth), [selectedMonth])

  const scheduleByMonthMap = useMemo(() => {
    const m = {}
    ;(workSchedulesAll || []).forEach((docItem) => {
      const mk = docItem.monthKey || docItem.id
      if (mk) m[mk] = docItem
    })
    return m
  }, [workSchedulesAll])

  const currentMonthDoc = scheduleByMonthMap[selectedMonth] || { assignments: {} }
  const prevMonthDoc = scheduleByMonthMap[prevMonthKey] || { assignments: {} }
  const nextMonthDoc = scheduleByMonthMap[nextMonthKey] || { assignments: {} }

  const weeks = useMemo(() => getWeeksTouchingMonth(selectedMonth), [selectedMonth])
  const monthDays = useMemo(() => getMonthDays(selectedMonth), [selectedMonth])
  const activeWeek = weeks[selectedWeekIdx] || weeks[0] || null

  // Abre direto na semana de HOJE
  useEffect(() => {
    if (weeks.length === 0) return
    const idxToday = weeks.findIndex((w) => w.days.some((d) => d.dateISO === todayISO))
    setSelectedWeekIdx(idxToday >= 0 ? idxToday : 0)
  }, [selectedMonth, weeks.length, todayISO])

  // AUTO-PREENCHIMENTO E REORGANIZAÇÃO AUTOMÁTICA:
  // Preenche sozinho ao abrir ou reorganiza automaticamente quando a lista da equipe muda
  // (ex.: removendo o padeiro Rafael e redistribuindo perfeitamente as folgas só entre as meninas!)
  useEffect(() => {
    if (!canEdit || storeLoading || rosterNames.length === 0) return

    const monthsToEnsure = [selectedMonth]
    if (activeWeek) {
      activeWeek.days.forEach((d) => {
        const mk = d.dateISO.slice(0, 7)
        if (!monthsToEnsure.includes(mk)) monthsToEnsure.push(mk)
      })
    }
    monthsToEnsure.sort()

    let rollingPrevAssign = prevMonthDoc.assignments || {}
    monthsToEnsure.forEach((mk) => {
      const targetDoc = scheduleByMonthMap[mk] || { assignments: {} }
      const existingAssign = targetDoc.assignments || {}
      const signatureMatches = targetDoc.rosterSignature === rosterSignature
      const missingEmployees = rosterNames.filter(
        (emp) => !existingAssign[emp] || Object.keys(existingAssign[emp]).length === 0
      )

      if (signatureMatches && missingEmployees.length === 0) {
        rollingPrevAssign = existingAssign
        return
      }

      const autoKey = `${mk}_${rosterSignature}`
      if (autoFilledMonthsRef.current.has(autoKey)) return
      autoFilledMonthsRef.current.add(autoKey)

      const fullGenerated = generateSmart5x2Month({
        monthKeyStr: mk,
        employeesList: rosterNames,
        employeeMeta,
        shiftsMap,
        weeklyHoursCap,
        sundayMode,
        sundayCloseTime,
        storeCloseTime,
        quietWeekday,
        ownerCoverNames,
        prevMonthAssignments: rollingPrevAssign,
        existingAssignments: existingAssign,
        preserveExcused: true
      })

      rollingPrevAssign = fullGenerated

      saveWorkScheduleMonth(mk, {
        assignments: fullGenerated,
        rosterSignature,
        published: true
      }).catch((err) => console.error('Erro no autopreenchimento da escala:', err))
    })
  }, [
    canEdit,
    storeLoading,
    selectedMonth,
    activeWeek,
    rosterNames,
    rosterSignature,
    scheduleByMonthMap,
    prevMonthDoc.assignments,
    employeeMeta,
    shiftsMap,
    weeklyHoursCap,
    storeCloseTime,
    sundayMode,
    sundayCloseTime,
    quietWeekday,
    ownerCoverNames,
    saveWorkScheduleMonth
  ])

  function notify(msg) {
    setToastMsg(msg)
    setTimeout(() => setToastMsg(''), 3000)
  }

  const getCellForDate = (empName, dateISO) => {
    const mk = String(dateISO).slice(0, 7)
    const docTarget = scheduleByMonthMap[mk]
    return docTarget?.assignments?.[empName]?.[dateISO] || null
  }

  // Auditoria em linguagem simples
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
      minDailyStaff: Math.max(1, Math.min(2, rosterNames.length - 1)),
      ownerCoverNames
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
    ownerCoverNames
  ])

  // Botão 1-Clique: Preencher / Reorganizar Escala Automática do Mês
  async function handleFillAutomaticNow(skipConfirm = false) {
    if (!canEdit || rosterNames.length === 0) return
    if (!skipConfirm) {
      const ok = window.confirm(
        `Deseja preencher/reorganizar automaticamente a escala de ${formatMonthLabelPT(selectedMonth)}?\n\n` +
        `O sistema vai distribuir sozinho:\n` +
        `✅ 5 dias de trabalho e 2 folgas por semana para cada pessoa\n` +
        `✅ Revezamento automático de domingos\n` +
        `✅ Equipe dividida para a loja nunca ficar descoberta`
      )
      if (!ok) return
    }

    const generated = generateSmart5x2Month({
      monthKeyStr: selectedMonth,
      employeesList: rosterNames,
      employeeMeta,
      shiftsMap,
      weeklyHoursCap,
      sundayMode,
      sundayCloseTime,
      storeCloseTime,
      quietWeekday,
      ownerCoverNames,
      prevMonthAssignments: prevMonthDoc.assignments || {},
      existingAssignments: currentMonthDoc.assignments || {},
      preserveExcused: true
    })

    // Também preenche dias da semana visível que pertençam ao mês vizinho
    if (activeWeek) {
      const neighborMonths = new Set(
        activeWeek.days.map((d) => d.dateISO.slice(0, 7)).filter((mk) => mk !== selectedMonth)
      )
      for (const nmk of neighborMonths) {
        const nGen = generateSmart5x2Month({
          monthKeyStr: nmk,
          employeesList: rosterNames,
          employeeMeta,
          shiftsMap,
          weeklyHoursCap,
          sundayMode,
          sundayCloseTime,
          storeCloseTime,
          quietWeekday,
          ownerCoverNames
        })
        await saveWorkScheduleMonth(nmk, { assignments: nGen, rosterSignature, published: true })
      }
    }

    await saveWorkScheduleMonth(selectedMonth, {
      assignments: generated,
      rosterSignature,
      published: true
    })
    notify('✅ Escala reorganizada automaticamente com sucesso!')
  }

  // Detecta se os turnos regulares M / T das funcionárias CLT estão abaixo das 42h/semana
  const underHoursSummary = useMemo(() => {
    if (!activeWeek || rosterNames.length === 0) return null
    const mWeekly = computeShiftNetMinutes({ code: 'M' }, shiftsMap) * 5
    const tWeekly = computeShiftNetMinutes({ code: 'T' }, shiftsMap) * 5
    const targetMin = weeklyHoursCap * 60
    const ownerSetLower = new Set(ownerCoverNames.map(x => String(x).trim().toLowerCase()))

    let sumRegularMin = 0
    let countRegularEmp = 0
    rosterNames.forEach((emp) => {
      if (ownerSetLower.has(String(emp).trim().toLowerCase())) return // Folguista (dono) não entra na conta 42h
      let empMin = 0
      let workDays = 0
      let hasReducedSun = false
      activeWeek.days.forEach((d) => {
        const c = getCellForDate(emp, d.dateISO)
        if (c?.code && shiftsMap[c.code]?.isWork) {
          workDays++
          if (c.code === 'DMC' || c.code === 'DM') hasReducedSun = true
          empMin += computeShiftNetMinutes(c, shiftsMap)
        }
      })
      if (workDays === 5 && !hasReducedSun) {
        sumRegularMin += empMin
        countRegularEmp++
      }
    })

    const avgMin = countRegularEmp > 0 ? Math.round(sumRegularMin / countRegularEmp) : Math.min(mWeekly, tWeekly)
    const lostMinPerEmp = Math.max(0, targetMin - avgMin)
    return {
      avgMin,
      targetMin,
      lostMinPerEmp,
      isLosingHours: lostMinPerEmp >= 45 // alerta real se turnos regulares perderem >= 45min/sem
    }
  }, [activeWeek, rosterNames, scheduleByMonthMap, shiftsMap, weeklyHoursCap, ownerCoverNames])

  // Corrigir os turnos para 42h cravadas respeitando o horário de fechamento escolhido (21:00, 21:30 ou 22:00)
  async function handleFixToExact42h(targetCap = 42, nextQuietDay = quietWeekday, nextCloseTime = storeCloseTime) {
    if (!canEdit) return
    const nextCfg = {
      ...scheduleConfig,
      weeklyHoursCap: targetCap,
      storeCloseTime: nextCloseTime,
      quietWeekday: nextQuietDay,
      customShifts: {} // zera customizações e aplica horários exatos de 42h (8h24/dia)
    }
    await saveScheduleConfig(nextCfg)

    const freshShifts = buildEffectiveShiftsMap(nextCfg)
    const nextSig = `v6_c${nextCloseTime}_q${nextQuietDay}_${sundayMode}_${sundayCloseTime}_` + rosterNames.map(normalizePersonKey).join('|')
    const monthsToRebuild = [selectedMonth]
    if (activeWeek) {
      activeWeek.days.forEach((d) => {
        const mk = d.dateISO.slice(0, 7)
        if (!monthsToRebuild.includes(mk)) monthsToRebuild.push(mk)
      })
    }
    monthsToRebuild.sort()

    let rollingPrev = prevMonthDoc.assignments || {}
    for (const mk of monthsToRebuild) {
      const gen = generateSmart5x2Month({
        monthKeyStr: mk,
        employeesList: rosterNames,
        employeeMeta,
        shiftsMap: freshShifts,
        weeklyHoursCap: targetCap,
        sundayMode,
        sundayCloseTime,
        storeCloseTime: nextCloseTime,
        quietWeekday: nextQuietDay,
        ownerCoverNames,
        prevMonthAssignments: rollingPrev,
        existingAssignments: scheduleByMonthMap[mk]?.assignments || {},
        preserveExcused: true
      })
      rollingPrev = gen
      await saveWorkScheduleMonth(mk, {
        assignments: gen,
        rosterSignature: nextSig,
        published: true
      })
    }
    notify(`⚖️ Escala reconstruída para ${targetCap}h/sem (05:40 às ${nextCloseTime})!`)
  }

  async function handleChangeStoreCloseTime(newCloseTime) {
    if (!canEdit || !STORE_CLOSE_OPTIONS.includes(newCloseTime)) return
    await handleFixToExact42h(weeklyHoursCap, quietWeekday, newCloseTime)
  }

  async function handleChangeQuietWeekday(newQuietDay) {
    if (!canEdit) return
    await handleFixToExact42h(weeklyHoursCap, newQuietDay, storeCloseTime)
  }

  // Renomear o funcionário Folguista (ou apelido substituto) mantendo toda a escala intacta!
  async function handleRenameSubstitute(oldName, rawNewName) {
    if (!canEdit) return
    const cleanNew = String(rawNewName || '').trim().replace(/\s+/g, ' ')
    if (!cleanNew) return
    if (isForbiddenCrossStoreEmployee?.(cleanNew)) {
      alert(`⚠️ "${cleanNew}" pertence ao cadastro de outra loja e não pode ser usado aqui.`)
      return
    }
    const newNorm = normalizePersonKey(cleanNew)
    const oldNorm = normalizePersonKey(oldName)
    if (newNorm !== oldNorm && rosterNames.some((n) => normalizePersonKey(n) === newNorm)) {
      alert(`Já existe "${cleanNew}" nesta escala.`)
      return
    }

    const nextMeta = { ...employeeMeta }
    if (nextMeta[oldName] && cleanNew !== oldName) {
      nextMeta[cleanNew] = nextMeta[oldName]
      delete nextMeta[oldName]
    }

    const nextRosterNames = rosterNames.map((n) => (n === oldName ? cleanNew : n))
    const nextSig = `v6_c${storeCloseTime}_q${quietWeekday}_${sundayMode}_${sundayCloseTime}_` + nextRosterNames.map(normalizePersonKey).join('|')

    await saveScheduleConfig({
      ...scheduleConfig,
      substituteName: cleanNew,
      includeSubstitute: true,
      employeeMeta: {
        ...nextMeta,
        [cleanNew]: { ...(nextMeta[cleanNew] || {}), isOwnerCover: true }
      }
    })

    for (const docObj of workSchedulesAll || []) {
      const mk = docObj.monthKey || docObj.id
      if (!mk || !docObj.assignments?.[oldName]) continue
      const nextAssign = JSON.parse(JSON.stringify(docObj.assignments))
      nextAssign[cleanNew] = nextAssign[oldName]
      delete nextAssign[oldName]
      await saveWorkScheduleMonth(mk, {
        assignments: nextAssign,
        rosterSignature: nextSig,
        published: true
      })
    }

    setRenameModal(null)
    notify(`✏️ "${oldName}" renomeado(a) para "${cleanNew}"!`)
  }

  // Alternar Modo de Domingo (Normal até storeCloseTime vs Experimental até 15:00) e aplicar na hora!
  async function handleSundayModeUpdate(nextMode, nextCloseTime = sundayCloseTime) {
    if (!canEdit) return
    const nextCfg = {
      ...scheduleConfig,
      sundayMode: nextMode,
      sundayCloseTime: nextCloseTime
    }
    await saveScheduleConfig(nextCfg)

    const updatedShifts = buildEffectiveShiftsMap({ ...nextCfg, storeCloseTime })
    const nextSig = `v6_c${storeCloseTime}_q${quietWeekday}_${nextMode}_${nextCloseTime}_` + rosterNames.map(normalizePersonKey).join('|')
    const monthsToRebuild = [selectedMonth]
    if (activeWeek) {
      activeWeek.days.forEach((d) => {
        const mk = d.dateISO.slice(0, 7)
        if (!monthsToRebuild.includes(mk)) monthsToRebuild.push(mk)
      })
    }
    monthsToRebuild.sort()

    let rollingPrev = prevMonthDoc.assignments || {}
    for (const mk of monthsToRebuild) {
      const gen = generateSmart5x2Month({
        monthKeyStr: mk,
        employeesList: rosterNames,
        employeeMeta,
        shiftsMap: updatedShifts,
        weeklyHoursCap,
        sundayMode: nextMode,
        sundayCloseTime: nextCloseTime,
        storeCloseTime,
        quietWeekday,
        ownerCoverNames,
        prevMonthAssignments: rollingPrev,
        existingAssignments: scheduleByMonthMap[mk]?.assignments || {},
        preserveExcused: true
      })
      rollingPrev = gen
      await saveWorkScheduleMonth(mk, {
        assignments: gen,
        rosterSignature: nextSig,
        published: true
      })
    }

    notify(
      nextMode === 'until_15'
        ? `🧪 Domingo até ${nextCloseTime}: 2 pessoas (1 funcionária + Folguista) • você cobre só 1 dia/sem!`
        : `🕘 Domingo até ${storeCloseTime}: 2 Manhã + 2 Tarde todos os 7 dias • Folguista cobre 3 dias/sem!`
    )
  }

  // Trocar o turno fixo do funcionário (Manhã / Tarde / Curinga) em 1 clique direto na linha dele!
  async function handleChangeEmployeeDefaultShift(empName, newShiftCode) {
    if (!canEdit) return
    const nextMeta = {
      ...employeeMeta,
      [empName]: {
        ...(employeeMeta[empName] || { gender: inferDefaultGender(empName) }),
        defaultShift: newShiftCode
      }
    }
    await saveScheduleConfig({
      ...scheduleConfig,
      employeeMeta: nextMeta
    })

    if (newShiftCode === 'FLEX' || rosterNames.length === 5 || rosterNames.length === 6) {
      const rebuilt = generateSmart5x2Month({
        monthKeyStr: selectedMonth,
        employeesList: rosterNames,
        employeeMeta: nextMeta,
        shiftsMap,
        weeklyHoursCap,
        sundayMode,
        sundayCloseTime,
        storeCloseTime,
        quietWeekday,
        ownerCoverNames,
        prevMonthAssignments: prevMonthDoc.assignments || {},
        existingAssignments: currentMonthDoc.assignments || {},
        preserveExcused: true
      })
      await saveWorkScheduleMonth(selectedMonth, {
        assignments: rebuilt,
        rosterSignature,
        published: true
      })
      notify(`👍 Perfil de ${empName} atualizado e escala rebalanceada!`)
      return
    }

    const shiftDef = shiftsMap[newShiftCode]
    if (!shiftDef) return

    const nextAssignments = JSON.parse(JSON.stringify(currentMonthDoc.assignments || {}))
    if (nextAssignments[empName]) {
      Object.keys(nextAssignments[empName]).forEach((dt) => {
        const c = nextAssignments[empName][dt]
        const isSun = new Date(dt + 'T12:00:00Z').getUTCDay() === 0
        if (c && shiftsMap[c.code]?.isWork) {
          const targetCode = isSun && sundayMode === 'until_15' ? 'DM' : newShiftCode
          const targetDef = shiftsMap[targetCode] || shiftDef
          nextAssignments[empName][dt] = {
            code: targetCode,
            start: targetDef.start,
            end: targetDef.end,
            breakMin: targetDef.breakMin
          }
        }
      })
      await saveWorkScheduleMonth(selectedMonth, {
        assignments: nextAssignments,
        rosterSignature,
        published: true
      })
    }
    notify(`👍 Turno de ${empName} atualizado para ${shiftDef.label}!`)
  }

  // Trocar um único dia clicando nele
  async function handleSelectCellOption(empName, dateISO, newCode) {
    if (!canEdit) return
    const targetMonth = String(dateISO).slice(0, 7)
    const existingDoc = scheduleByMonthMap[targetMonth] || { assignments: {} }
    const nextAssignments = JSON.parse(JSON.stringify(existingDoc.assignments || {}))
    if (!nextAssignments[empName]) nextAssignments[empName] = {}

    const dtSunday = new Date(dateISO + 'T12:00:00Z').getUTCDay() === 0
    const finalCode = newCode === 'F' && dtSunday ? 'FD' : newCode
    const def = shiftsMap[finalCode]

    nextAssignments[empName][dateISO] = {
      code: finalCode,
      start: def?.isWork ? def.start : '',
      end: def?.isWork ? def.end : '',
      breakMin: def?.isWork ? def.breakMin : 0
    }

    await saveWorkScheduleMonth(targetMonth, {
      assignments: nextAssignments,
      rosterSignature: existingDoc.rosterSignature || rosterSignature,
      published: true
    })
    setPickerCell(null)
    notify('💾 Dia atualizado!')
  }

  function downloadPngBlob(blob, fileName) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
  }

  async function copyPngBlobToClipboard(blob) {
    try {
      if (navigator.clipboard?.write && typeof window.ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })])
        return true
      }
    } catch (err) {
      console.warn('Clipboard PNG copy not supported:', err)
    }
    return false
  }

  async function handleExportScheduleImage({ directDownload = false } = {}) {
    if (!activeWeek && !showFullMonth) return
    try {
      const blob = await renderScheduleImageBlob({
        storeName: store?.name || store?.shortName || storeLabel || 'Loja',
        monthLabel: formatMonthLabelPT(selectedMonth),
        weekObj: activeWeek,
        monthDays,
        showFullMonth,
        rosterNames,
        assignmentsByDateFn: getCellForDate,
        shiftsMap,
        employeeMeta,
        ownerCoverNames,
        storeCloseTime,
        sundayMode,
        sundayCloseTime,
        weeklyHoursCap
      })

      const slugStore = String(store?.shortName || storeLabel || 'loja')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
      const fileName = showFullMonth
        ? `escala-5x2-${slugStore}-${selectedMonth}.png`
        : `escala-5x2-${slugStore}-${selectedMonth}-sem${activeWeek?.weekIndex || 1}.png`

      if (directDownload) {
        downloadPngBlob(blob, fileName)
        notify('🖼️ Imagem PNG da escala baixada!')
        return
      }

      // No celular (Android/iPhone), tenta compartilhar o arquivo de imagem direto no WhatsApp nativo
      try {
        const imgFile = new File([blob], fileName, { type: 'image/png' })
        const isTouchOrMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')
        if (isTouchOrMobile && navigator.canShare && navigator.canShare({ files: [imgFile] })) {
          await navigator.share({
            files: [imgFile],
            title: `Escala 5x2 — ${store?.shortName || storeLabel}`,
            text: `${activeWeek?.label || formatMonthLabelPT(selectedMonth)}`
          })
          notify('📲 Imagem enviada!')
          return
        }
      } catch (shareErr) {
        if (shareErr?.name === 'AbortError') return
      }

      const copied = await copyPngBlobToClipboard(blob)
      const dataUrl = URL.createObjectURL(blob)
      setImageExportModal((prev) => {
        if (prev?.dataUrl) URL.revokeObjectURL(prev.dataUrl)
        return { dataUrl, blob, fileName, copied }
      })
    } catch (err) {
      console.error('Erro ao gerar imagem da escala:', err)
      notify('❌ Não foi possível gerar a imagem agora.')
    }
  }

  function handleCopyTextFallback() {
    if (!activeWeek) return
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
    notify('📋 Resumo em texto copiado!')
  }

  // Resumo pessoal quando aberto pelo Funcionário
  const mySummary = useMemo(() => {
    if (!currentUser || isManager) return null
    const empName = rosterNames.find((n) => n.toLowerCase() === currentUser.toLowerCase()) || currentUser
    const tomorrowISO = addDaysISO(todayISO, 1)
    return {
      name: empName,
      todayCell: getCellForDate(empName, todayISO),
      tomorrowCell: getCellForDate(empName, tomorrowISO),
      tomorrowISO
    }
  }, [currentUser, isManager, rosterNames, todayISO, scheduleByMonthMap])

  // Navegação simples de semana (avança/volta semanas até entre meses!)
  function goPrevWeek() {
    if (selectedWeekIdx > 0) {
      setSelectedWeekIdx(selectedWeekIdx - 1)
    } else {
      const prevMk = getPrevMonthKey(selectedMonth)
      const prevWks = getWeeksTouchingMonth(prevMk)
      setSelectedMonth(prevMk)
      setSelectedWeekIdx(Math.max(0, prevWks.length - 1))
    }
  }

  function goNextWeek() {
    if (selectedWeekIdx < weeks.length - 1) {
      setSelectedWeekIdx(selectedWeekIdx + 1)
    } else {
      setSelectedMonth(getNextMonthKey(selectedMonth))
      setSelectedWeekIdx(0)
    }
  }

  function renderSimpleShiftCard(cell, isSunday) {
    if (!cell || !cell.code || !shiftsMap[cell.code]) {
      return (
        <div className="h-16 rounded-2xl border border-dashed border-slate-200 flex items-center justify-center text-xs font-semibold text-slate-400">
          Toque p/ escolher
        </div>
      )
    }

    const def = shiftsMap[cell.code]
    if (!def.isWork) {
      const label = cell.code === 'FE' ? 'FÉRIAS' : cell.code === 'AT' ? 'ATESTADO' : 'FOLGA'
      const icon = cell.code === 'FE' ? '✈️' : cell.code === 'AT' ? '🏥' : isSunday ? '🌴' : '🏖️'
      return (
        <div className="h-16 rounded-2xl bg-emerald-100 border-2 border-emerald-300 text-emerald-900 flex flex-col items-center justify-center shadow-2xs">
          <div className="text-sm font-black flex items-center gap-1">
            <span>{icon}</span>
            <span>{label}</span>
          </div>
          <div className="text-[11px] font-semibold text-emerald-700">Descanso</div>
        </div>
      )
    }

    const colorMap = {
      M: 'bg-sky-50 border-sky-200 text-sky-950',
      T: 'bg-violet-50 border-violet-200 text-violet-950',
      DM: 'bg-orange-50 border-orange-300 text-orange-950',
      DMC: 'bg-amber-50 border-amber-300 text-amber-950',
      P: 'bg-amber-50 border-amber-200 text-amber-950',
      I: 'bg-indigo-50 border-indigo-200 text-indigo-950'
    }
    const shortTitle =
      cell.code === 'M'
        ? 'Manhã'
        : cell.code === 'T'
        ? 'Tarde'
        : cell.code === 'DM'
        ? 'Domingo'
        : cell.code === 'DMC'
        ? 'Cobertura'
        : cell.code === 'P'
        ? 'Padaria'
        : 'Interm.'

    return (
      <div
        className={`h-16 rounded-2xl border px-2 flex flex-col items-center justify-center ${
          colorMap[cell.code] || 'bg-slate-50 border-slate-200 text-slate-900'
        }`}
      >
        <div className="text-xs font-black flex items-center gap-1">
          <span>{def.icon}</span>
          <span>{shortTitle}</span>
        </div>
        <div className="text-[11px] font-bold opacity-80 mt-0.5">
          {cell.start || def.start} às {cell.end || def.end}
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-14 print:bg-white print:pb-0">
      {/* Aviso rápido de salvamento */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl text-sm font-bold print:hidden">
          {toastMsg}
        </div>
      )}

      {/* TOPO LIMPO E DIRETO */}
      <header className="bg-white border-b border-slate-200 px-4 py-3.5 sticky top-0 z-30 print:hidden">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                onClick={onBack}
                className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-lg font-bold flex items-center justify-center cursor-pointer"
              >
                ←
              </button>
            )}
            <div>
              <h1 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
                <span>📅</span>
                <span>Escala 5x2 — {store?.shortName || storeLabel}</span>
              </h1>
              <p className="text-xs text-slate-500">
                Funcionamento: <strong>05:40 às {sundayMode === 'until_15' ? `${storeCloseTime} (Dom até ${sundayCloseTime})` : storeCloseTime}</strong> • {rosterNames.length >= 6 ? 'Cobertura em dupla na loja (Manhã + Tarde + Folguista).' : '2 por turno na semana (adicione o Folguista para cobertura total).'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button
                onClick={() => handleFillAutomaticNow(false)}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm shadow-md cursor-pointer transition flex items-center gap-1.5"
              >
                <span>⚡</span>
                <span>Preencher Escala Automática</span>
              </button>
            )}

            <button
              onClick={() => handleExportScheduleImage({ directDownload: false })}
              className="px-3.5 py-2.5 rounded-xl bg-green-600 hover:bg-green-700 text-white font-extrabold text-xs sm:text-sm shadow-sm cursor-pointer transition flex items-center gap-1.5"
              title="Gerar imagem da tabela para enviar no WhatsApp"
            >
              <span>📸</span>
              <span>Enviar Imagem (WhatsApp)</span>
            </button>

            <button
              onClick={() => handleExportScheduleImage({ directDownload: true })}
              className="px-3 py-2.5 rounded-xl bg-indigo-50 text-indigo-800 hover:bg-indigo-100 border border-indigo-200 font-extrabold text-xs sm:text-sm cursor-pointer transition"
              title="Baixar imagem PNG da escala"
            >
              🖼️ Exportar Imagem
            </button>

            <button
              onClick={() => window.print()}
              className="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs sm:text-sm cursor-pointer transition"
            >
              🖨️ Imprimir
            </button>

            {canEdit && (
              <>
                <button
                  onClick={() => setShowRosterModal(true)}
                  className="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs sm:text-sm cursor-pointer transition"
                  title="Escolher quem participa desta escala"
                >
                  👥 Quem entra ({rosterNames.length})
                </button>
                <button
                  onClick={() => setShowHoursModal(true)}
                  className="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs sm:text-sm cursor-pointer transition"
                  title="Ajustar horários de entrada e saída"
                >
                  ⏰ Horários
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-6 pt-5 space-y-4">
        {/* Cabeçalho para folha impressa */}
        <div className="hidden print:block border-b-2 border-slate-900 pb-2 mb-3">
          <h1 className="text-lg font-black uppercase">
            Escala 5x2 — {store?.name || storeLabel} ({activeWeek?.label || formatMonthLabelPT(selectedMonth)})
          </h1>
        </div>

        {/* Cartão Pessoal do Funcionário (apenas quando logado como funcionário) */}
        {mySummary && (
          <div className="bg-indigo-600 text-white rounded-3xl p-5 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
            <div>
              <div className="text-xs font-bold uppercase text-indigo-200">Olá, {mySummary.name}!</div>
              <div className="text-lg font-black mt-0.5">
                {(() => {
                  const c = mySummary.todayCell
                  const def = c?.code ? shiftsMap[c.code] : null
                  if (!def) return 'Sua escala de hoje está abaixo'
                  if (!def.isWork) return '🏖️ Hoje é sua FOLGA! Bom descanso!'
                  return `Hoje você trabalha das ${c.start || def.start} às ${c.end || def.end}`
                })()}
              </div>
              <div className="text-xs text-indigo-100 mt-1">
                {(() => {
                  const c = mySummary.tomorrowCell
                  const def = c?.code ? shiftsMap[c.code] : null
                  if (!def) return ''
                  if (!def.isWork) return `Amanhã (${formatShortDayBR(mySummary.tomorrowISO)}): 🏖️ FOLGA`
                  return `Amanhã (${formatShortDayBR(mySummary.tomorrowISO)}): ${c.start || def.start} às ${c.end || def.end}`
                })()}
              </div>
            </div>
          </div>
        )}

        {/* PASSO A PASSO SUPER SIMPLES PARA O GERENTE */}
        {canEdit && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 print:hidden">
            <div className="flex items-start sm:items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center text-xl shrink-0">
                {audit.errorCount === 0 ? '✅' : '⚠️'}
              </div>
              <div>
                {audit.errorCount === 0 ? (
                  <>
                    <div className="font-black text-slate-900 text-sm sm:text-base">
                      Pronto! A escala já está montada automaticamente dentro da lei 5x2.
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      <strong>Como mexer:</strong> escolha abaixo se a pessoa é da <strong>Manhã</strong>, <strong>Tarde</strong> ou <strong>Padaria</strong>. Se quiser mudar a folga de alguém, <strong>basta clicar no dia</strong>!
                    </div>
                  </>
                ) : (
                  <>
                    <div className="font-black text-rose-700 text-sm sm:text-base">
                      Atenção: {audit.alerts[0]?.message}
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      Clique no botão ao lado se quiser que o sistema ajuste as folgas sozinho.
                    </div>
                  </>
                )}
              </div>
            </div>

            {audit.errorCount > 0 && (
              <button
                onClick={() => handleFillAutomaticNow(true)}
                className="shrink-0 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer"
              >
                ⚡ Ajustar Folgas Sozinho
              </button>
            )}
          </div>
        )}

        {/* ALERTA DE HORAS PERDIDAS (QUANDO AS FUNCIONÁRIAS TRABALHAM MENOS DE 42h/SEM) */}
        {canEdit && underHoursSummary?.isLosingHours && (
          <div className="bg-rose-50 border-2 border-rose-300 rounded-3xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:hidden">
            <div className="space-y-1">
              <div className="text-sm sm:text-base font-black text-rose-900 flex items-center gap-2">
                <span>💸</span>
                <span>
                  Atenção: suas funcionárias estão trabalhando apenas ~{formatMinutesDuration(underHoursSummary.avgMin)}/semana (você está pagando por {weeklyHoursCap}h!)
                </span>
              </div>
              <p className="text-xs text-rose-800 leading-relaxed">
                Cada funcionária está perdendo cerca de <strong>{formatMinutesDuration(underHoursSummary.lostMinPerEmp)} por semana</strong> porque os turnos atuais (<strong>{shiftsMap.M.start}–{shiftsMap.M.end}</strong> e <strong>{shiftsMap.T.start}–{shiftsMap.T.end}</strong>) descontando 1h de almoço somam menos que 8h24/dia. Para fechar <strong>42h cravadas</strong> na 5×2 com fechamento às {storeCloseTime}, os turnos devem cruzar no almoço: <strong>Manhã {getDefaultShiftsForRegime(42, sundayCloseTime, storeCloseTime).M.start}–{getDefaultShiftsForRegime(42, sundayCloseTime, storeCloseTime).M.end}</strong> e <strong>Tarde {getDefaultShiftsForRegime(42, sundayCloseTime, storeCloseTime).T.start}–{storeCloseTime}</strong>.
              </p>
            </div>
            <button
              onClick={() => handleFixToExact42h(42, quietWeekday, storeCloseTime)}
              className="shrink-0 px-5 py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs sm:text-sm shadow-lg cursor-pointer transition"
            >
              ⚖️ Ajustar p/ 42h Cravadas Agora
            </button>
          </div>
        )}

        {/* PAINEL DE FUNCIONAMENTO (21:00 / 21:30 / 22:00) & SIMULADOR DE DOMINGO */}
        {canEdit && (
          <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 space-y-4 print:hidden">
            {/* 1. Horário de Fechamento da Loja */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <div className="text-xs font-black uppercase tracking-wider text-indigo-600">
                  🕘 Horário de Fechamento da Loja — Abertura fixa às 05:40 (42h/sem)
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Escolha até que horas a loja funciona. O turno da Tarde se recalcula sozinho para fechar <strong>8h24/dia (42h/sem)</strong> sem deixar ninguém abaixo da carga!
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {STORE_CLOSE_OPTIONS.map((closeOpt) => {
                  const previewT = getDefaultShiftsForRegime(weeklyHoursCap, sundayCloseTime, closeOpt).T
                  const isActive = storeCloseTime === closeOpt
                  return (
                    <button
                      key={closeOpt}
                      onClick={() => handleChangeStoreCloseTime(closeOpt)}
                      className={`px-3.5 py-2 rounded-2xl border-2 text-left transition cursor-pointer ${
                        isActive
                          ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                          : 'border-slate-200 bg-slate-50 hover:border-indigo-300 text-slate-800'
                      }`}
                    >
                      <div className="text-xs font-black">Fecha às {closeOpt}</div>
                      <div className={`text-[10px] font-semibold ${isActive ? 'text-indigo-100' : 'text-slate-500'}`}>
                        Tarde {previewT.start}–{closeOpt}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 2. Simulador de Domingo */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-black uppercase tracking-wider text-slate-700">
                  ☀️ Regra do Domingo — Exatamente 2 pessoas por turno (nunca 3 no mesmo turno)
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  As <strong>5 funcionárias</strong> cumprem <strong>5×2 (42h/sem)</strong> e o <strong>{substituteName}</strong> (você) cobre somente os dias que faltarem:
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* OPÇÃO 1: DOMINGO NORMAL ATÉ O FECHAMENTO */}
              <div
                onClick={() => sundayMode !== 'until_21' && handleSundayModeUpdate('until_21')}
                className={`rounded-2xl border-2 p-3.5 cursor-pointer transition ${
                  sundayMode === 'until_21'
                    ? 'border-indigo-600 bg-indigo-50/60 shadow-xs'
                    : 'border-slate-200 hover:border-slate-300 bg-slate-50/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black text-sm text-slate-900">
                    🕘 Domingo Normal: 05:40 às {storeCloseTime}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                      sundayMode === 'until_21'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {sundayMode === 'until_21' ? '✓ Ativo agora' : '2M + 2T os 7 dias'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                  <strong>2 Manhã + 2 Tarde TODOS os 7 dias</strong> (nunca 3 em nenhum turno). As meninas fecham <strong>42h00 cravadas</strong> e o <strong>{substituteName} cobre 3 turnos/semana</strong> (Seg, Ter e Dom — livre Qua a Sáb).
                </p>
              </div>

              {/* OPÇÃO 2: EXPERIMENTAL DOMINGO REDUZIDO ATÉ 15:00 (EDITÁVEL) */}
              <div
                onClick={() => sundayMode !== 'until_15' && handleSundayModeUpdate('until_15')}
                className={`rounded-2xl border-2 p-3.5 cursor-pointer transition ${
                  sundayMode === 'until_15'
                    ? 'border-orange-500 bg-orange-50/60 shadow-xs'
                    : 'border-slate-200 hover:border-slate-300 bg-slate-50/40'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-black text-sm text-slate-900 flex items-center gap-1.5">
                    <span>🧪 Experimental: Domingo até</span>
                    <input
                      type="time"
                      value={sundayCloseTime}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const val = e.target.value || '15:00'
                        handleSundayModeUpdate('until_15', val)
                      }}
                      className="rounded-xl border border-orange-300 bg-white px-2 py-0.5 text-xs font-black text-orange-900"
                    />
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                      sundayMode === 'until_15'
                        ? 'bg-orange-500 text-white'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {sundayMode === 'until_15' ? '✓ Ativo agora' : '0 Alertas CLT'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                  <strong>Seg–Sáb: 2 Manhã + 2 Tarde</strong>. No Domingo: apenas <strong>2 pessoas</strong> (05:40–{sundayCloseTime}: <strong>1 funcionária + {substituteName}</strong>) e <strong>4 folgam</strong>! O {substituteName} trabalha <strong>só 1 dia/semana (Domingo)</strong>.
                </p>
              </div>
            </div>

            {rosterNames.length === 5 && (
              <div className="rounded-2xl bg-indigo-50/70 border border-indigo-200 p-3.5 text-xs text-slate-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-black text-indigo-950 flex items-center gap-1.5">
                    <span>📅</span>
                    <span>Segunda-feira protegida com 4 funcionárias (2 Manhã + 2 Tarde)!</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-600">Dia mais calmo (3 pessoas):</span>
                    {[
                      { val: 1, label: 'Terça' },
                      { val: 2, label: 'Quarta' },
                      { val: 3, label: 'Quinta' }
                    ].map((opt) => (
                      <button
                        key={opt.val}
                        onClick={() => handleChangeQuietWeekday(opt.val)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer transition ${
                          quietWeekday === opt.val
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'bg-white border border-indigo-200 text-indigo-800 hover:bg-indigo-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="leading-relaxed text-slate-600">
                  Com 5 funcionárias na 5×2 (25 diárias/sem), se <strong>Domingo tem 2</strong>, Segunda, Sexta, Sábado e 2 outros dias úteis ficam com <strong>4 pessoas (2+2)</strong> e apenas <strong>1 dia mais tranquilo da semana</strong> fica com 3 (ou contrate <strong>+1 Folguista só para o Domingo</strong> para ter 4 pessoas TODOS os 6 dias de Seg a Sáb).
                </p>
              </div>
            )}
          </div>
        )}

        {/* BARRA DE NAVEGAÇÃO DA SEMANA */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200 px-4 py-3 print:hidden">
          <div className="flex items-center gap-2">
            <button
              onClick={goPrevWeek}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-black text-slate-700 cursor-pointer"
            >
              ◀ Semana Anterior
            </button>
            <div className="px-3 text-center">
              <div className="text-sm sm:text-base font-black text-slate-900">
                {showFullMonth
                  ? `Mês de ${formatMonthLabelPT(selectedMonth)}`
                  : activeWeek
                  ? `${activeWeek.label}`
                  : formatMonthLabelPT(selectedMonth)}
              </div>
              <div className="text-[11px] font-semibold text-slate-500 capitalize">
                {formatMonthLabelPT(selectedMonth)}
              </div>
            </div>
            <button
              onClick={goNextWeek}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-black text-slate-700 cursor-pointer"
            >
              Próxima Semana ▶
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setSelectedMonth(initialMonth)
                setShowFullMonth(false)
              }}
              className="px-3 py-2 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-extrabold cursor-pointer"
            >
              📍 Ir para Hoje
            </button>
            <button
              onClick={() => setShowFullMonth(!showFullMonth)}
              className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
            >
              {showFullMonth ? '🗓️ Voltar para Semana' : '📊 Ver Mês Inteiro'}
            </button>
          </div>
        </div>

        {/* TABELA PRINCIPAL DA SEMANA — GRANDE, LIMPA E FÁCIL */}
        {rosterNames.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-2">
            <div className="text-3xl">👥</div>
            <div className="font-black text-slate-800">Nenhum funcionário cadastrado nesta loja ainda</div>
            <div className="text-xs text-slate-500">Cadastre sua equipe na aba Equipe e volte aqui que a escala será montada sozinha!</div>
          </div>
        ) : !showFullMonth && activeWeek ? (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden print:rounded-none print:border-slate-400">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[860px]">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200">
                    <th className="sticky left-0 z-20 bg-slate-100 px-4 py-3.5 text-left text-xs font-black uppercase text-slate-600 w-[220px] border-r border-slate-200">
                      Funcionário & Turno
                    </th>
                    {activeWeek.days.map((d) => {
                      const isToday = d.dateISO === todayISO
                      return (
                        <th
                          key={d.dateISO}
                          className={`px-2 py-3 text-center border-r border-slate-200/80 ${
                            isToday
                              ? 'bg-indigo-600 text-white'
                              : d.isSunday
                              ? 'bg-amber-50 text-amber-950'
                              : 'text-slate-700'
                          }`}
                        >
                          <div className="text-xs font-black uppercase">{d.dowFull}</div>
                          <div className={`text-xs font-bold mt-0.5 ${isToday ? 'text-indigo-100' : 'opacity-75'}`}>
                            {String(d.dayNum).padStart(2, '0')}/{String(d.monthNum).padStart(2, '0')}
                            {isToday ? ' • HOJE' : ''}
                          </div>
                        </th>
                      )
                    })}
                    <th className="px-3 py-3 text-center text-xs font-black uppercase text-slate-600 w-[150px] bg-slate-100">
                      Carga da Semana
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-200">
                  {rosterNames.map((empName, idx) => {
                    const isOwnerCoverRow =
                      ownerCoverNames.some((o) => normalizePersonKey(o) === normalizePersonKey(empName)) ||
                      Boolean(employeeMeta[empName]?.isOwnerCover)

                    // Identifica se a funcionária faz Manhã fixa, Tarde fixa ou Curinga (Manhã/Tarde)
                    const codesInWeek = new Set()
                    activeWeek.days.forEach((d) => {
                      const c = getCellForDate(empName, d.dateISO)
                      if (c?.code === 'M' || c?.code === 'T') codesInWeek.add(c.code)
                    })
                    const autoRoleCode =
                      codesInWeek.size > 1
                        ? 'FLEX'
                        : codesInWeek.has('T')
                        ? 'T'
                        : codesInWeek.has('M')
                        ? 'M'
                        : idx < 2
                        ? 'M'
                        : idx < 4
                        ? 'T'
                        : 'FLEX'

                    const savedShift = employeeMeta[empName]?.defaultShift || autoRoleCode
                    const isMe = !isManager && currentUser && empName.toLowerCase() === currentUser.toLowerCase()

                    let workCount = 0
                    let offCount = 0
                    let weekNetMinutes = 0
                    activeWeek.days.forEach((d) => {
                      const c = getCellForDate(empName, d.dateISO)
                      if (c?.code) {
                        if (shiftsMap[c.code]?.isWork) {
                          workCount++
                          weekNetMinutes += computeShiftNetMinutes(c, shiftsMap)
                        } else {
                          offCount++
                        }
                      }
                    })
                    const ok5x2 =
                      isOwnerCoverRow ||
                      (workCount <= 5 &&
                        (workCount + offCount < 7 || offCount >= 2) &&
                        weekNetMinutes <= weeklyHoursCap * 60 + 5)

                    return (
                      <tr key={empName} className={isMe ? 'bg-indigo-50/40' : isOwnerCoverRow ? 'bg-amber-50/25' : 'hover:bg-slate-50/60'}>
                        {/* Nome + Escolha Simples do Turno Padrão */}
                        <td className="sticky left-0 z-10 bg-white px-4 py-3 border-r border-slate-200">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-black text-sm text-slate-900 truncate">{empName}</span>
                            {canEdit && (isOwnerCoverRow || normalizePersonKey(empName) === substituteNorm) && (
                              <button
                                onClick={() => setRenameModal({ currentName: empName, draft: empName })}
                                className="px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-black cursor-pointer shrink-0"
                                title="Alterar nome do Folguista"
                              >
                                ✏️ Renomear
                              </button>
                            )}
                          </div>
                          {isOwnerCoverRow ? (
                            <div className="mt-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-extrabold text-amber-900">
                              👔 Dono / Cobertura (sem 42h)
                            </div>
                          ) : canEdit ? (
                            <select
                              value={savedShift}
                              onChange={(e) => handleChangeEmployeeDefaultShift(empName, e.target.value)}
                              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 cursor-pointer hover:border-indigo-300"
                            >
                              <option value="M">🌅 Fixa Manhã ({shiftsMap.M.start}–{shiftsMap.M.end})</option>
                              <option value="T">🌙 Fixa Tarde ({shiftsMap.T.start}–{shiftsMap.T.end})</option>
                              <option value="FLEX">🔄 Curinga (cobre Manhã/Tarde)</option>
                              <option value="I">☀️ Intermediário ({shiftsMap.I.start})</option>
                            </select>
                          ) : (
                            <div className="text-xs text-slate-500 mt-0.5">
                              {savedShift === 'FLEX'
                                ? '🔄 Cobertura Manhã / Tarde'
                                : `${shiftsMap[savedShift]?.icon || ''} ${shiftsMap[savedShift]?.label || ''}`}
                            </div>
                          )}
                        </td>

                        {/* 7 Dias de Segunda a Domingo */}
                        {activeWeek.days.map((d) => {
                          const cell = getCellForDate(empName, d.dateISO)
                          return (
                            <td
                              key={d.dateISO}
                              onClick={() => {
                                if (!canEdit) return
                                setPickerCell({
                                  empName,
                                  dayObj: d,
                                  currentCode: cell?.code || (savedShift === 'FLEX' ? 'M' : savedShift)
                                })
                              }}
                              className={`p-1.5 border-r border-slate-200/70 select-none ${
                                canEdit ? 'cursor-pointer hover:brightness-95 transition' : ''
                              } ${d.isSunday ? 'bg-amber-50/20' : ''}`}
                            >
                              {renderSimpleShiftCard(cell, d.isSunday)}
                            </td>
                          )
                        })}

                        {/* CARGA HORÁRIA TRABALHADA DA SEMANA + FOLGAS */}
                        <td className="px-3 py-3 text-center bg-slate-50/80">
                          <div className="text-base font-black text-slate-900 tracking-tight">
                            ⏱️ {formatMinutesDuration(weekNetMinutes)}
                          </div>
                          <div className="text-[10px] font-semibold text-slate-500 mb-1">
                            {isOwnerCoverRow ? 'sem carga CLT' : `limite ${weeklyHoursCap}h/sem`}
                          </div>
                          <div
                            className={`inline-block px-2 py-0.5 rounded-lg text-[11px] font-black ${
                              isOwnerCoverRow
                                ? 'bg-amber-100 text-amber-900'
                                : ok5x2
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {isOwnerCoverRow
                              ? `Cobertura • ${workCount} dia${workCount === 1 ? '' : 's'}`
                              : `${workCount} trab • ${offCount} folga${offCount === 1 ? '' : 's'}`}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>

                {/* RESUMO DE QUEM ESTÁ NA LOJA EM CADA DIA */}
                <tfoot>
                  <tr className="bg-slate-900 text-white">
                    <td className="sticky left-0 z-10 bg-slate-900 px-4 py-3 text-xs font-black uppercase text-indigo-200 border-r border-slate-700">
                      👥 Pessoas Trabalhando
                    </td>
                    {activeWeek.days.map((d) => {
                      let working = 0
                      let off = 0
                      let mCount = 0
                      let tCount = 0
                      let dmCount = 0
                      let shiftAlert = ''
                      rosterNames.forEach((emp) => {
                        const c = getCellForDate(emp, d.dateISO)
                        if (!c?.code) return
                        if (shiftsMap[c.code]?.isWork) {
                          working++
                          if (c.code === 'M') mCount++
                          if (c.code === 'T') tCount++
                          if (c.code === 'DM' || c.code === 'DMC') dmCount++
                        } else {
                          off++
                        }
                      })

                      if (mCount > 2 || tCount > 2) {
                        shiftAlert = '(3 no mesmo turno!)'
                      } else if (!d.isSunday && (mCount !== 2 || tCount !== 2)) {
                        shiftAlert = '(fora de 2+2)'
                      } else if (d.isSunday && sundayMode === 'until_15' && working !== 2) {
                        shiftAlert = '(ideal 2 no Dom)'
                      } else if (d.isSunday && sundayMode !== 'until_15' && (mCount !== 2 || tCount !== 2)) {
                        shiftAlert = '(fora de 2+2)'
                      }

                      return (
                        <td
                          key={d.dateISO}
                          className={`px-2 py-3 text-center border-r border-slate-800 ${
                            shiftAlert ? 'bg-amber-950/70' : ''
                          }`}
                        >
                          <div className={`text-xs font-black ${shiftAlert ? 'text-amber-300' : 'text-emerald-300'}`}>
                            {working} na loja {shiftAlert ? '⚠️' : '✅'}
                          </div>
                          <div className="text-[10px] font-bold text-slate-300 mt-0.5">
                            {dmCount > 0
                              ? `☀️ ${dmCount} até ${sundayCloseTime}`
                              : `🌅 ${mCount} Manhã • 🌙 ${tCount} Tarde`}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {shiftAlert || `(${off} de folga)`}
                          </div>
                        </td>
                      )
                    })}
                    <td className="px-3 py-3 text-center text-xs font-bold text-emerald-300">
                      Escala 5x2
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        ) : (
          /* VISÃO DO MÊS INTEIRO (RESUMIDA E FÁCIL) */
          <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200">
                    <th className="sticky left-0 z-20 bg-slate-100 px-3 py-3 text-left font-black text-slate-700 min-w-[150px] border-r border-slate-200">
                      Funcionário
                    </th>
                    {monthDays.map((d) => (
                      <th
                        key={d.dateISO}
                        className={`px-1 py-2 text-center min-w-[36px] border-r border-slate-200 ${
                          d.isSunday ? 'bg-amber-100 text-amber-950' : 'text-slate-600'
                        }`}
                      >
                        <div className="text-[9px] font-bold uppercase">{d.dowShort}</div>
                        <div className="font-black">{String(d.dayNum).padStart(2, '0')}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {rosterNames.map((empName) => (
                    <tr key={empName}>
                      <td className="sticky left-0 z-10 bg-white px-3 py-2.5 font-black text-slate-900 border-r border-slate-200">
                        {empName}
                      </td>
                      {monthDays.map((d) => {
                        const c = currentMonthDoc.assignments?.[empName]?.[d.dateISO]
                        const def = c?.code ? shiftsMap[c.code] : null
                        const isWork = def?.isWork
                        return (
                          <td
                            key={d.dateISO}
                            onClick={() => {
                              if (!canEdit) return
                              setPickerCell({ empName, dayObj: d, currentCode: c?.code || 'M' })
                            }}
                            className={`p-0.5 text-center border-r border-slate-100 ${canEdit ? 'cursor-pointer' : ''}`}
                          >
                            {def ? (
                              <div
                                className={`h-8 rounded-lg flex items-center justify-center font-black text-[10px] ${
                                  isWork
                                    ? 'bg-sky-50 text-sky-900 border border-sky-200'
                                    : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                                }`}
                              >
                                {isWork ? def.icon : '🏖️'}
                              </div>
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* JANELINHA SUPER SIMPLES AO CLICAR EM UM DIA (4 BOTÕES GRANDES!) */}
      {pickerCell && canEdit && (
        <div
          onClick={() => setPickerCell(null)}
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-sm w-full p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-bold uppercase text-indigo-600">
                  {pickerCell.dayObj.dowFull} • {formatShortDayBR(pickerCell.dayObj.dateISO)}
                </div>
                <h3 className="text-lg font-black text-slate-900">{pickerCell.empName}</h3>
              </div>
              <button
                onClick={() => setPickerCell(null)}
                className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 font-bold text-slate-600 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <button
                onClick={() => handleSelectCellOption(pickerCell.empName, pickerCell.dayObj.dateISO, 'F')}
                className="w-full py-3.5 px-4 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-black text-sm flex items-center justify-between shadow cursor-pointer transition"
              >
                <span>🏖️ DAR FOLGA NESTE DIA</span>
                <span className="text-xs font-semibold opacity-90">Descanso</span>
              </button>

              {pickerCell.dayObj.isSunday && (
                <button
                  onClick={() => handleSelectCellOption(pickerCell.empName, pickerCell.dayObj.dateISO, 'DM')}
                  className="w-full py-3 px-4 rounded-2xl bg-orange-50 hover:bg-orange-100 border border-orange-300 text-orange-950 font-black text-sm flex items-center justify-between cursor-pointer transition"
                >
                  <span>☀️ Domingo Reduzido</span>
                  <span className="text-xs font-bold text-orange-700">
                    {shiftsMap.DM.start} às {shiftsMap.DM.end}
                  </span>
                </button>
              )}

              <button
                onClick={() => handleSelectCellOption(pickerCell.empName, pickerCell.dayObj.dateISO, 'M')}
                className="w-full py-3 px-4 rounded-2xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-950 font-black text-sm flex items-center justify-between cursor-pointer transition"
              >
                <span>🌅 Trabalhar de Manhã</span>
                <span className="text-xs font-bold text-sky-700">
                  {shiftsMap.M.start} às {shiftsMap.M.end}
                </span>
              </button>

              <button
                onClick={() => handleSelectCellOption(pickerCell.empName, pickerCell.dayObj.dateISO, 'T')}
                className="w-full py-3 px-4 rounded-2xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-950 font-black text-sm flex items-center justify-between cursor-pointer transition"
              >
                <span>🌙 Trabalhar à Tarde / Fechamento</span>
                <span className="text-xs font-bold text-violet-700">
                  {shiftsMap.T.start} às {shiftsMap.T.end}
                </span>
              </button>

              <button
                onClick={() => handleSelectCellOption(pickerCell.empName, pickerCell.dayObj.dateISO, 'P')}
                className="w-full py-3 px-4 rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-950 font-black text-sm flex items-center justify-between cursor-pointer transition"
              >
                <span>🍞 Trabalhar na Padaria</span>
                <span className="text-xs font-bold text-amber-700">
                  {shiftsMap.P.start} às {shiftsMap.P.end}
                </span>
              </button>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={() => handleSelectCellOption(pickerCell.empName, pickerCell.dayObj.dateISO, 'FE')}
                  className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  ✈️ Férias
                </button>
                <button
                  onClick={() => handleSelectCellOption(pickerCell.empName, pickerCell.dayObj.dateISO, 'AT')}
                  className="py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs cursor-pointer"
                >
                  🏥 Atestado
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL SIMPLES PARA ESCOLHER QUEM ENTRA NA ESCALA 5x2 */}
      {showRosterModal && canEdit && (
        <div
          onClick={() => setShowRosterModal(false)}
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-black text-slate-900">👥 Quem participa da Escala 5x2</h3>
                <p className="text-xs text-slate-500">
                  Marque apenas quem entra nesta escala (padeiros ficam de fora por padrão).
                </p>
              </div>
              <button
                onClick={() => setShowRosterModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-600 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden max-h-80 overflow-y-auto">
              {allStoreCandidates.map((cand) => {
                const isChecked = rosterNames.includes(cand.name)
                return (
                  <label
                    key={cand.norm}
                    className="flex items-center justify-between px-4 py-3 bg-white hover:bg-slate-50 cursor-pointer"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-black text-sm text-slate-900">{cand.name}</span>
                        {cand.isSubstituteSlot && (
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.preventDefault()
                              ev.stopPropagation()
                              setShowRosterModal(false)
                              setRenameModal({ currentName: cand.name, draft: cand.name })
                            }}
                            className="px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-black cursor-pointer"
                          >
                            ✏️ Renomear
                          </button>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {cand.isSubstituteSlot
                          ? '🆕 Vaga de Folguista (você pode renomear quando quiser)'
                          : cand.excludedByDefault
                          ? '🍞 Padeiro (fora desta escala)'
                          : '🛍️ Equipe da Loja'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={async (e) => {
                        const checked = e.target.checked
                        const prevEx = new Set((scheduleConfig?.excludedRosterNorms || []).map(normalizePersonKey))
                        const prevIn = new Set((scheduleConfig?.includedRosterNorms || []).map(normalizePersonKey))
                        if (checked) {
                          prevEx.delete(cand.norm)
                          if (cand.excludedByDefault) prevIn.add(cand.norm)
                        } else {
                          prevIn.delete(cand.norm)
                          prevEx.add(cand.norm)
                        }
                        await saveScheduleConfig({
                          ...scheduleConfig,
                          ...(cand.isSubstituteSlot ? { includeSubstitute: checked } : {}),
                          excludedRosterNorms: Array.from(prevEx),
                          includedRosterNorms: Array.from(prevIn)
                        })
                        notify(checked ? `➕ ${cand.name} incluído(a) e escala reorganizada!` : `➖ ${cand.name} retirado(a) e escala reorganizada!`)
                      }}
                      className="w-5 h-5 accent-emerald-600 cursor-pointer"
                    />
                  </label>
                )
              })}
            </div>

            <div className="flex justify-end">
              <button
                onClick={() => setShowRosterModal(false)}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE PREVIEW & ENVIO DE IMAGEM DA ESCALA NO WHATSAPP */}
      {imageExportModal && (
        <div
          onClick={() => {
            if (imageExportModal.dataUrl) URL.revokeObjectURL(imageExportModal.dataUrl)
            setImageExportModal(null)
          }}
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 print:hidden overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-4xl w-full p-5 sm:p-6 shadow-2xl space-y-4 my-6"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-black text-slate-900">📸 Imagem da Escala Pronta para Enviar</h3>
                <p className="text-xs text-slate-500">
                  Visual idêntico ao mural de impressão — cole direto no WhatsApp ou baixe o PNG abaixo.
                </p>
              </div>
              <button
                onClick={() => {
                  if (imageExportModal.dataUrl) URL.revokeObjectURL(imageExportModal.dataUrl)
                  setImageExportModal(null)
                }}
                className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 font-bold text-slate-600 cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>

            {imageExportModal.copied && (
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs sm:text-sm font-bold text-emerald-900 flex items-center gap-2">
                <span>✅</span>
                <span>
                  Imagem copiada! Agora abra a conversa no WhatsApp e aperte <strong>Ctrl + V</strong> (ou clique em <strong>Baixar PNG</strong> abaixo).
                </span>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-slate-100 p-2 max-h-[60vh] overflow-auto">
              <img
                src={imageExportModal.dataUrl}
                alt="Prévia da Escala 5x2"
                className="w-full h-auto rounded-xl shadow-sm bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                onClick={handleCopyTextFallback}
                className="px-3 py-2 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                📝 Copiar em Texto
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={async () => {
                    const ok = await copyPngBlobToClipboard(imageExportModal.blob)
                    setImageExportModal((prev) => (prev ? { ...prev, copied: ok } : prev))
                    notify(ok ? '📋 Imagem copiada! Cole no WhatsApp com Ctrl+V.' : '⚠️ Use o botão Baixar Imagem (.png).')
                  }}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black cursor-pointer"
                >
                  📋 Copiar Imagem
                </button>

                <button
                  onClick={() => {
                    downloadPngBlob(imageExportModal.blob, imageExportModal.fileName)
                    notify('🖼️ PNG baixado com sucesso!')
                  }}
                  className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer shadow"
                >
                  ⬇️ Baixar Imagem (.png)
                </button>

                <button
                  onClick={async () => {
                    try {
                      const imgFile = new File([imageExportModal.blob], imageExportModal.fileName, { type: 'image/png' })
                      if (navigator.canShare && navigator.canShare({ files: [imgFile] })) {
                        await navigator.share({
                          files: [imgFile],
                          title: `Escala 5x2 — ${store?.shortName || storeLabel}`
                        })
                        return
                      }
                    } catch {}
                    await copyPngBlobToClipboard(imageExportModal.blob)
                    window.open('https://web.whatsapp.com/', '_blank', 'noopener,noreferrer')
                  }}
                  className="px-4 py-2.5 rounded-xl bg-green-600 hover:bg-green-700 text-white text-xs font-black cursor-pointer shadow"
                >
                  📲 Abrir WhatsApp Web
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL SIMPLES PARA RENOMEAR O FOLGUISTA */}
      {renameModal && canEdit && (
        <div
          onClick={() => setRenameModal(null)}
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 print:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-slate-900">✏️ Renomear Colaborador</h3>
              <button
                onClick={() => setRenameModal(null)}
                className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-600 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1.5">
                Novo nome na escala (ex.: Maria, Ana...):
              </label>
              <input
                type="text"
                autoFocus
                value={renameModal.draft}
                onChange={(e) => setRenameModal((prev) => ({ ...prev, draft: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleRenameSubstitute(renameModal.currentName, renameModal.draft)
                }}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-slate-900"
                placeholder="Digite o nome..."
              />
              <p className="text-[11px] text-slate-500 mt-1.5">
                Os dias e folgas já preenchidos serão transferidos automaticamente para o novo nome.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setRenameModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={() => handleRenameSubstitute(renameModal.currentName, renameModal.draft)}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer"
              >
                Salvar Nome
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL SIMPLES PARA AJUSTAR OS HORÁRIOS DE ENTRADA E SAÍDA DA LOJA */}
      {showHoursModal && canEdit && (
        <SimpleHoursModal
          shiftsMap={shiftsMap}
          weeklyHoursCap={weeklyHoursCap}
          storeCloseTime={storeCloseTime}
          sundayCloseTime={sundayCloseTime}
          onClose={() => setShowHoursModal(false)}
          onSave={async (customShifts) => {
            const nextCfg = {
              ...scheduleConfig,
              customShifts
            }
            await saveScheduleConfig(nextCfg)

            // Atualiza imediatamente as células existentes dos turnos no mês visível para a carga horária refletir na hora!
            const updatedShifts = buildEffectiveShiftsMap(nextCfg)
            const monthsToUpdate = [selectedMonth]
            if (activeWeek) {
              activeWeek.days.forEach((d) => {
                const mk = d.dateISO.slice(0, 7)
                if (!monthsToUpdate.includes(mk)) monthsToUpdate.push(mk)
              })
            }
            for (const mk of monthsToUpdate) {
              const docObj = scheduleByMonthMap[mk]
              if (!docObj?.assignments) continue
              const nextAssign = JSON.parse(JSON.stringify(docObj.assignments))
              Object.keys(nextAssign).forEach((emp) => {
                Object.keys(nextAssign[emp] || {}).forEach((dt) => {
                  const cell = nextAssign[emp][dt]
                  if (cell?.code && updatedShifts[cell.code]?.isWork && cell.code !== 'DM' && cell.code !== 'DMC') {
                    cell.start = updatedShifts[cell.code].start
                    cell.end = updatedShifts[cell.code].end
                    cell.breakMin = updatedShifts[cell.code].breakMin
                  }
                })
              })
              await saveWorkScheduleMonth(mk, {
                assignments: nextAssign,
                rosterSignature: docObj.rosterSignature || rosterSignature,
                published: true
              })
            }

            setShowHoursModal(false)
            notify('⏰ Horários dos turnos aplicados na tabela!')
          }}
        />
      )}
    </div>
  )
}

function SimpleHoursModal({ shiftsMap, weeklyHoursCap = 42, storeCloseTime = '21:00', sundayCloseTime = '15:00', onClose, onSave }) {
  const [form, setForm] = useState({
    M: { start: shiftsMap.M.start, end: shiftsMap.M.end, breakMin: shiftsMap.M.breakMin ?? 60 },
    T: { start: shiftsMap.T.start, end: shiftsMap.T.end, breakMin: shiftsMap.T.breakMin ?? 60 },
    P: { start: shiftsMap.P.start, end: shiftsMap.P.end, breakMin: shiftsMap.P.breakMin ?? 60 },
    I: { start: shiftsMap.I.start, end: shiftsMap.I.end, breakMin: shiftsMap.I.breakMin ?? 60 }
  })

  const items = [
    { code: 'M', title: '🌅 Turno da Manhã' },
    { code: 'T', title: '🌙 Turno da Tarde / Fechamento' },
    { code: 'P', title: '🍞 Turno da Padaria' },
    { code: 'I', title: '☀️ Turno Intermediário' }
  ]

  function calcWeeklyPreview(entry) {
    const s = hhmmToMinutes(entry.start)
    const e = hhmmToMinutes(entry.end)
    if (s === null || e === null) return 0
    let span = e - s
    if (span <= 0) span += 1440
    const dailyNet = Math.max(0, span - (Number(entry.breakMin) || 0))
    return dailyNet * 5
  }

  function applyExactRegime(cap) {
    const defaults = getDefaultShiftsForRegime(cap, sundayCloseTime, storeCloseTime)
    setForm({
      M: { start: defaults.M.start, end: defaults.M.end, breakMin: defaults.M.breakMin },
      T: { start: defaults.T.start, end: defaults.T.end, breakMin: defaults.T.breakMin },
      P: { start: defaults.P.start, end: defaults.P.end, breakMin: defaults.P.breakMin },
      I: { start: defaults.I.start, end: defaults.I.end, breakMin: defaults.I.breakMin }
    })
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 my-8"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-black text-slate-900">⏰ Horários de Entrada, Almoço e Saída</h3>
            <p className="text-xs text-slate-500">
              Para fechar {weeklyHoursCap}h semanais em 5 dias, cada turno precisa de 8h24 trabalhadas + intervalo.
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-600 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Botão 1-Clique para não perder nenhuma hora */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => applyExactRegime(42)}
            className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer"
          >
            ⚖️ Preencher 42h Exatas (Fecha {storeCloseTime})
          </button>
          <button
            type="button"
            onClick={() => applyExactRegime(40)}
            className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
          >
            🎯 Meta 40h (8h/dia)
          </button>
        </div>

        <div className="space-y-3">
          {items.map((it) => {
            const wkMin = calcWeeklyPreview(form[it.code])
            const under = wkMin < weeklyHoursCap * 60 - 15
            const over = wkMin > weeklyHoursCap * 60 + 5
            return (
              <div key={it.code} className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-800">{it.title}</span>
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-black ${
                      over
                        ? 'bg-rose-100 text-rose-700'
                        : under
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    = {formatMinutesDuration(wkMin)}/sem
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500">Entra às</label>
                    <input
                      type="time"
                      value={form[it.code].start}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          [it.code]: { ...prev[it.code], start: e.target.value }
                        }))
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500">Sai às</label>
                    <input
                      type="time"
                      value={form[it.code].end}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          [it.code]: { ...prev[it.code], end: e.target.value }
                        }))
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500">Almoço (min)</label>
                    <input
                      type="number"
                      min="0"
                      max="120"
                      value={form[it.code].breakMin}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          [it.code]: { ...prev[it.code], breakMin: Number(e.target.value) || 0 }
                        }))
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-bold"
                    />
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
          >
            Cancelar
          </button>
          <button
            onClick={() => onSave(form)}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer"
          >
            Salvar e Aplicar na Escala
          </button>
        </div>
      </div>
    </div>
  )
}
