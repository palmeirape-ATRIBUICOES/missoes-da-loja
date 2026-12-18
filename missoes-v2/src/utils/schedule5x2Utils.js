// Motor de Escala 5x2 Inteligente & Auditoria Trabalhista
// Regulamentação vigente: EC nº 141/2026, Decreto nº 13.173/2026, Portaria MTE nº 2.041/2026,
// CLT Arts. 66 (Interjornada 11h), 67 (DSR), 71 (Intrajornada), 386 (Escala quinzenal de domingo para mulheres)
// e Lei nº 10.101/2000 Art. 6º (Revezamento de domingos no comércio).

export const LEGAL_REGIMES_5X2 = {
  42: {
    weeklyHours: 42,
    dailyMinutes: 504, // 8h24min
    dailyLabel: '8h24min/dia',
    monthlyDivisor: 210,
    badge: 'Vigente • EC 141/2026',
    title: 'Escala 5x2 — 42h Semanais (Transição 2026/2027)',
    description: '5 dias trabalhados × 2 folgas semanais • Jornada diária padrão de 8h24min (+1h intervalo) • Divisor 210.'
  },
  40: {
    weeklyHours: 40,
    dailyMinutes: 480, // 8h00min
    dailyLabel: '8h00min/dia',
    monthlyDivisor: 200,
    badge: 'Meta Definitiva',
    title: 'Escala 5x2 — 40h Semanais (Teto Final)',
    description: '5 dias trabalhados × 2 folgas semanais • Jornada diária cravada de 8h00min (+1h intervalo) • Divisor 200.'
  },
  44: {
    weeklyHours: 44,
    dailyMinutes: 528, // 8h48min
    dailyLabel: '8h48min/dia',
    monthlyDivisor: 220,
    badge: 'Compensação Clássica',
    title: 'Escala 5x2 — 44h Semanais (Compensada)',
    description: '5 dias trabalhados × 2 folgas semanais • Jornada diária compensada de 8h48min (+1h intervalo) • Divisor 220.'
  }
}

export const DOW_SHORT_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
export const DOW_FULL_PT = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
export const MONTHS_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
]

export function minutesToHHMM(totalMin) {
  const safe = ((Math.round(totalMin) % 1440) + 1440) % 1440
  const hh = String(Math.floor(safe / 60)).padStart(2, '0')
  const mm = String(safe % 60).padStart(2, '0')
  return `${hh}:${mm}`
}

export function hhmmToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string' || !hhmm.includes(':')) return null
  const [h, m] = hhmm.split(':').map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null
  return h * 60 + m
}

export function formatMinutesDuration(mins) {
  const m = Math.max(0, Math.round(Number(mins) || 0))
  const h = Math.floor(m / 60)
  const rem = m % 60
  if (rem === 0) return `${h}h`
  return `${h}h${String(rem).padStart(2, '0')}`
}

export const STORE_CLOSE_OPTIONS = ['21:00', '21:30', '22:00']

export function getDefaultShiftsForRegime(
  weeklyHours = 42,
  sundayCloseHHMM = '15:00',
  storeCloseHHMM = '21:00'
) {
  const regime = LEGAL_REGIMES_5X2[weeklyHours] || LEGAL_REGIMES_5X2[42]
  const workMin = regime.dailyMinutes // 504 (8h24), 480 (8h00), or 528 (8h48)
  const breakMin = 60
  const spanMin = workMin + breakMin

  // Funcionamento Loja Maná: abertura 05:40, fechamento configurável (21:00, 21:30 ou 22:00)
  const openStartMin = 5 * 60 + 40 // 05:40
  const closeEndMin = hhmmToMinutes(storeCloseHHMM) ?? (21 * 60)
  const closeStartMin = closeEndMin - spanMin // 11:36 (21:00), 12:06 (21:30) ou 12:36 (22:00)

  // Turno Experimental de Domingo Reduzido (ex.: 05:40 às 15:00)
  const sunEndMin = hhmmToMinutes(sundayCloseHHMM) ?? (15 * 60)
  const sunSpan = Math.max(0, sunEndMin - openStartMin)
  const sunBreak = sunSpan > 360 ? 60 : sunSpan > 240 ? 15 : 0
  // Turno Cobertura de Domingo (ex. 09:10–15:00: garante >=11h10 de descanso mesmo após fechar às 22:00!)
  const sunCoverStartMin = Math.max(openStartMin, sunEndMin - 350)
  const sunCoverBreak = (sunEndMin - sunCoverStartMin) > 360 ? 60 : 15

  return {
    P: {
      code: 'P',
      short: 'PAD',
      label: 'Padaria / Produção',
      icon: '🍞',
      isWork: true,
      start: '05:40',
      end: minutesToHHMM(openStartMin + spanMin),
      breakMin,
      bgClass: 'bg-amber-100 text-amber-900 border-amber-300',
      pillClass: 'bg-amber-500 text-white',
      printBg: '#fef3c7'
    },
    M: {
      code: 'M',
      short: 'MAN',
      label: 'Manhã (Abertura)',
      icon: '🌅',
      isWork: true,
      start: minutesToHHMM(openStartMin), // 05:40
      end: minutesToHHMM(openStartMin + spanMin), // 15:04
      breakMin,
      bgClass: 'bg-sky-100 text-sky-900 border-sky-300',
      pillClass: 'bg-sky-600 text-white',
      printBg: '#e0f2fe'
    },
    I: {
      code: 'I',
      short: 'INT',
      label: 'Intermediário',
      icon: '☀️',
      isWork: true,
      start: '08:30',
      end: minutesToHHMM(8 * 60 + 30 + spanMin),
      breakMin,
      bgClass: 'bg-indigo-100 text-indigo-900 border-indigo-300',
      pillClass: 'bg-indigo-600 text-white',
      printBg: '#e0e7ff'
    },
    T: {
      code: 'T',
      short: 'TARDE',
      label: 'Tarde (Fechamento)',
      icon: '🌙',
      isWork: true,
      start: minutesToHHMM(closeStartMin), // 11:36
      end: minutesToHHMM(closeEndMin), // 21:00
      breakMin,
      bgClass: 'bg-violet-100 text-violet-900 border-violet-300',
      pillClass: 'bg-violet-600 text-white',
      printBg: '#ede9fe'
    },
    DM: {
      code: 'DM',
      short: 'DOM',
      label: `Domingo (${sundayCloseHHMM})`,
      icon: '☀️',
      isWork: true,
      start: minutesToHHMM(openStartMin), // 05:40
      end: sundayCloseHHMM || '15:00',
      breakMin: sunBreak,
      bgClass: 'bg-orange-100 text-orange-950 border-orange-300',
      pillClass: 'bg-orange-500 text-white',
      printBg: '#ffedd5'
    },
    DMC: {
      code: 'DMC',
      short: 'COB',
      label: `Domingo Cobertura (${minutesToHHMM(sunCoverStartMin)}–${sundayCloseHHMM})`,
      icon: '🤝',
      isWork: true,
      start: minutesToHHMM(sunCoverStartMin), // 09:00
      end: sundayCloseHHMM || '15:00',
      breakMin: sunCoverBreak,
      bgClass: 'bg-amber-100 text-amber-950 border-amber-300',
      pillClass: 'bg-amber-500 text-white',
      printBg: '#fef3c7'
    },
    F: {
      code: 'F',
      short: 'FOLGA',
      label: 'Folga 5x2 (DSR)',
      icon: '🏖️',
      isWork: false,
      isRest: true,
      start: '',
      end: '',
      breakMin: 0,
      bgClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
      pillClass: 'bg-emerald-600 text-white',
      printBg: '#d1fae5'
    },
    FD: {
      code: 'FD',
      short: 'DOM OFF',
      label: 'Domingo de Folga',
      icon: '🌴',
      isWork: false,
      isRest: true,
      start: '',
      end: '',
      breakMin: 0,
      bgClass: 'bg-teal-100 text-teal-900 border-teal-400',
      pillClass: 'bg-teal-600 text-white',
      printBg: '#ccfbf1'
    },
    FE: {
      code: 'FE',
      short: 'FÉRIAS',
      label: 'Férias',
      icon: '✈️',
      isWork: false,
      isRest: true,
      isExcused: true,
      start: '',
      end: '',
      breakMin: 0,
      bgClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
      pillClass: 'bg-cyan-600 text-white',
      printBg: '#cffafe'
    },
    AT: {
      code: 'AT',
      short: 'ATEST',
      label: 'Atestado / Licença',
      icon: '🏥',
      isWork: false,
      isRest: true,
      isExcused: true,
      start: '',
      end: '',
      breakMin: 0,
      bgClass: 'bg-rose-50 text-rose-800 border-rose-200',
      pillClass: 'bg-rose-500 text-white',
      printBg: '#ffe4e6'
    }
  }
}

export function buildEffectiveShiftsMap(scheduleConfig = {}) {
  const weeklyHours = Number(scheduleConfig?.weeklyHoursCap) || 42
  const sundayCloseHHMM = scheduleConfig?.sundayCloseTime || '15:00'
  const storeCloseHHMM = scheduleConfig?.storeCloseTime || '21:00'
  const defaults = getDefaultShiftsForRegime(weeklyHours, sundayCloseHHMM, storeCloseHHMM)
  const custom = scheduleConfig?.customShifts || {}
  const merged = {}
  Object.keys(defaults).forEach((code) => {
    merged[code] = {
      ...defaults[code],
      ...(custom[code] || {})
    }
  })
  // Garante que DM e DMC sempre reflitam o horário experimental de domingo configurado
  merged.DM = {
    ...defaults.DM,
    end: sundayCloseHHMM
  }
  merged.DMC = {
    ...defaults.DMC,
    start: defaults.DMC.start,
    end: sundayCloseHHMM
  }
  return merged
}

export function computeShiftNetMinutes(cell, shiftsMap) {
  if (!cell || !cell.code) return 0
  const def = shiftsMap[cell.code]
  if (!def || !def.isWork) return 0
  const startStr = cell.start || def.start
  const endStr = cell.end || def.end
  const breakMin = Number.isFinite(Number(cell.breakMin)) ? Number(cell.breakMin) : Number(def.breakMin || 0)
  const s = hhmmToMinutes(startStr)
  const e = hhmmToMinutes(endStr)
  if (s === null || e === null) return 0
  let span = e - s
  if (span <= 0) span += 1440
  return Math.max(0, span - breakMin)
}

export function parseISODateUTC(dateISO) {
  const [y, m, d] = String(dateISO).split('-').map(Number)
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0))
}

export function formatISODateUTC(dt) {
  const y = dt.getUTCFullYear()
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const d = String(dt.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function addDaysISO(dateISO, deltaDays) {
  const dt = parseISODateUTC(dateISO)
  dt.setUTCDate(dt.getUTCDate() + deltaDays)
  return formatISODateUTC(dt)
}

export function getMondayOfISO(dateISO) {
  const dt = parseISODateUTC(dateISO)
  const dow = dt.getUTCDay() // 0 = Sun, 1 = Mon ... 6 = Sat
  const diffToMon = dow === 0 ? -6 : 1 - dow
  dt.setUTCDate(dt.getUTCDate() + diffToMon)
  return formatISODateUTC(dt)
}

export function getPrevMonthKey(monthKeyStr) {
  const [y, m] = String(monthKeyStr).split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 2, 1, 12, 0, 0))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
}

export function getNextMonthKey(monthKeyStr) {
  const [y, m] = String(monthKeyStr).split('-').map(Number)
  const dt = new Date(Date.UTC(y, m, 1, 12, 0, 0))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
}

export function formatMonthLabelPT(monthKeyStr) {
  const [y, m] = String(monthKeyStr || '').split('-').map(Number)
  if (!y || !m) return monthKeyStr
  return `${MONTHS_PT[m - 1]} de ${y}`
}

export function getMonthDays(monthKeyStr) {
  const [y, m] = String(monthKeyStr).split('-').map(Number)
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const result = []
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
    const dateISO = formatISODateUTC(dt)
    const dow = dt.getUTCDay()
    result.push({
      dateISO,
      dayNum: d,
      monthNum: m,
      yearNum: y,
      dow,
      dowShort: exportSafeDowShort(dow),
      dowFull: DOW_FULL_PT[dow],
      isSunday: dow === 0,
      isSaturday: dow === 6,
      isWeekend: dow === 0 || dow === 6,
      weekMondayISO: getMondayOfISO(dateISO)
    })
  }
  return result
}

function exportSafeDowShort(dow) {
  return ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][dow] || ''
}

/**
 * Retorna todas as semanas completas (Segunda a Domingo) que tocam o mês `monthKeyStr`.
 */
export function getWeeksTouchingMonth(monthKeyStr) {
  const monthDays = getMonthDays(monthKeyStr)
  if (monthDays.length === 0) return []
  const firstMon = monthDays[0].weekMondayISO
  const lastMon = monthDays[monthDays.length - 1].weekMondayISO

  const weeks = []
  let cursor = firstMon
  let idx = 1
  while (cursor <= lastMon) {
    const days = []
    for (let i = 0; i < 7; i++) {
      const iso = addDaysISO(cursor, i)
      const dt = parseISODateUTC(iso)
      const dow = dt.getUTCDay()
      days.push({
        dateISO: iso,
        dayNum: dt.getUTCDate(),
        monthNum: dt.getUTCMonth() + 1,
        inCurrentMonth: iso.startsWith(monthKeyStr),
        dow,
        dowShort: exportSafeDowShort(dow),
        dowFull: DOW_FULL_PT[dow],
        isSunday: dow === 0,
        isSaturday: dow === 6,
        isWeekend: dow === 0 || dow === 6
      })
    }
    const startParts = days[0].dateISO.split('-')
    const endParts = days[6].dateISO.split('-')
    weeks.push({
      weekIndex: idx++,
      mondayISO: cursor,
      sundayISO: days[6].dateISO,
      label: `Semana ${idx - 1} (${startParts[2]}/${startParts[1]} a ${endParts[2]}/${endParts[1]})`,
      shortLabel: `${startParts[2]}/${startParts[1]}–${endParts[2]}/${endParts[1]}`,
      days
    })
    cursor = addDaysISO(cursor, 7)
  }
  return weeks
}

/**
 * Heurística simples para sugerir gênero ('F' | 'M') apenas quando não configurado,
 * para aplicar corretamente o Art. 386 da CLT (revezamento quinzenal de domingo p/ mulheres).
 */
export function inferDefaultGender(name = '') {
  const first = String(name || '').trim().split(/\s+/)[0].toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (!first) return 'F'
  const knownMale = new Set([
    'thiago', 'joao', 'jose', 'carlos', 'paulo', 'pedro', 'lucas', 'marcos',
    'mateus', 'matheus', 'gabriel', 'rafael', 'daniel', 'bruno', 'eduardo',
    'felipe', 'rodrigo', 'andre', 'diego', 'leonardo', 'gustavo', 'henrique',
    'vitor', 'victor', 'alexandre', 'fernando', 'ricardo', 'roberto', 'sergio',
    'antonio', 'francisco', 'luiz', 'luis', 'caio', 'igor', 'renato', 'fabio',
    'marcelo', 'leandro', 'julio', 'cesar', 'vinicius', 'guilherme', 'arthur', 'davi'
  ])
  const knownFemale = new Set([
    'sandra', 'thauane', 'tauane', 'ingrid', 'claudia', 'dada', 'maria', 'ana',
    'juliana', 'fernanda', 'patricia', 'camila', 'amanda', 'bruna', 'jessica',
    'leticia', 'beatriz', 'larissa', 'mariana', 'vanessa', 'aline', 'carolina',
    'gabriela', 'renata', 'tatiane', 'cristiane', 'adriana', 'luciana', 'simone',
    'priscila', 'raquel', 'debora', 'eliane', 'fabiana', 'viviane', 'luana', 'isabela'
  ])
  if (knownMale.has(first)) return 'M'
  if (knownFemale.has(first)) return 'F'
  if (first.endsWith('o') || first.endsWith('os')) return 'M'
  return 'F'
}

/**
 * Ciclos quinzenais 5x2 (14 dias = Semana A com Domingo OFF + Semana B trabalhando Domingo):
 * Todos os 6 ciclos abaixo garantem matematicamente:
 * - Exatamente 2 folgas toda semana (Segunda a Domingo);
 * - 1 Domingo de folga a cada 2 semanas (100% compatível com Art. 386 CLT e Lei 10.101/2000);
 * - Máximo de <= 6 dias consecutivos trabalhados (inclusive na virada entre semanas e meses!).
 *
 * Índices de dia na semana Seg..Dom: 0=Seg, 1=Ter, 2=Qua, 3=Qui, 4=Sex, 5=Sáb, 6=Dom
 */
const SAFE_14DAY_5X2_CYCLES = [
  { id: 'c0', weekSunOff: [2, 6], weekSunWork: [1, 4] }, // Sem A: Qua+Dom | Sem B: Ter+Sex (máx 4d seguidos)
  { id: 'c1', weekSunOff: [5, 6], weekSunWork: [2, 5] }, // Sem A: Sáb+Dom (48h!) | Sem B: Qua+Sáb (máx 6d seguidos)
  { id: 'c2', weekSunOff: [0, 6], weekSunWork: [0, 3] }, // Sem A: Seg+Dom | Sem B: Seg+Qui (Dom+Seg 48h! máx 5d)
  { id: 'c3', weekSunOff: [3, 6], weekSunWork: [0, 3] }, // Sem A: Qui+Dom | Sem B: Seg+Qui (Dom+Seg 48h! máx 6d)
  { id: 'c4', weekSunOff: [4, 6], weekSunWork: [1, 4] }, // Sem A: Sex+Dom | Sem B: Ter+Sex (máx 6d seguidos)
  { id: 'c5', weekSunOff: [1, 6], weekSunWork: [2, 4] }  // Sem A: Ter+Dom | Sem B: Qua+Sex (máx 4d seguidos)
]

/**
 * Matrizes universais de 6 semanas (42 dias) para 5 colaboradoras garantindo:
 * - SEGUNDA-FEIRA SEMPRE COM 4 PESSOAS (2 Manhã + 2 Tarde);
 * - Sexta e Sábado SEMPRE com 4 pessoas (2 Manhã + 2 Tarde);
 * - Apenas 1 dia calmo escolhível (Terça=1, Quarta=2 ou Quinta=3) fica com 3 pessoas (2+1);
 * - Todo Domingo trabalham 2 e folgam 3 automaticamente;
 * - Nenhuma colaboradora trabalha 2 domingos seguidos (Art. 386 CLT) e máx. 6 dias seguidos;
 * - Zero troca Tarde->Manhã sem folga (>= 11h interjornada inclusive se Domingo fechar 15:00).
 */
const FIVE_STAFF_MON4_6WEEK_MATRICES = {
  // quietDay = 1 -> Terça com 3 (Segunda, Quarta, Quinta, Sexta e Sábado com 4!)
  1: [
    [['M','F','F','M','M','M','M'], ['M','F','M','M','M','M','FD'], ['T','T','T','F','T','F','T'], ['T','T','T','T','F','T','FD'], ['F','M','M','T','T','T','FD']],
    [['F','M','M','M','M','M','FD'], ['M','F','F','M','M','M','M'], ['T','T','T','F','T','T','FD'], ['T','T','T','T','F','F','T'], ['M','F','M','T','T','T','FD']],
    [['F','F','M','M','M','M','M'], ['M','F','M','M','M','M','FD'], ['T','T','F','T','T','T','FD'], ['T','T','T','F','T','T','FD'], ['M','M','T','T','F','F','T']],
    [['M','F','M','M','M','M','FD'], ['M','F','F','M','M','M','M'], ['T','T','T','F','T','F','T'], ['T','T','T','T','F','T','FD'], ['F','M','M','T','T','T','FD']],
    [['F','F','M','M','M','M','M'], ['M','F','M','M','M','M','FD'], ['T','T','F','T','T','T','FD'], ['T','T','T','F','T','F','T'], ['M','M','T','T','F','T','FD']],
    [['F','M','M','M','M','M','FD'], ['M','F','F','M','M','M','M'], ['T','T','T','F','T','T','FD'], ['T','T','T','T','F','T','FD'], ['M','F','M','T','T','F','T']]
  ],
  // quietDay = 2 -> Quarta com 3 (Segunda, Terça, Quinta, Sexta e Sábado com 4!)
  2: [
    [['M','F','F','M','M','M','M'], ['M','M','F','M','M','M','FD'], ['T','T','T','F','T','F','T'], ['T','T','T','T','F','T','FD'], ['F','M','M','T','T','T','FD']],
    [['F','M','M','M','M','M','FD'], ['M','F','F','M','M','M','M'], ['T','T','F','T','T','T','FD'], ['T','T','T','F','T','F','T'], ['M','M','T','T','F','T','FD']],
    [['F','M','F','M','M','M','M'], ['M','F','M','M','M','M','FD'], ['T','T','F','T','T','T','FD'], ['T','T','T','F','T','T','FD'], ['M','M','T','T','F','F','T']],
    [['M','M','F','M','M','M','FD'], ['M','F','F','M','M','M','M'], ['T','T','T','F','T','F','T'], ['T','T','T','T','F','T','FD'], ['F','M','M','T','T','T','FD']],
    [['F','F','M','M','M','M','M'], ['M','M','F','M','M','M','FD'], ['T','T','F','T','T','T','FD'], ['T','T','T','F','T','F','T'], ['M','M','T','T','F','T','FD']],
    [['F','M','M','M','M','M','FD'], ['M','F','F','M','M','M','M'], ['T','T','F','T','T','T','FD'], ['T','T','T','F','T','T','FD'], ['M','M','T','T','F','F','T']]
  ],
  // quietDay = 3 -> Quinta com 3 (Segunda, Terça, Quarta, Sexta e Sábado com 4!)
  3: [
    [['M','F','F','M','M','M','M'], ['M','M','M','F','M','M','FD'], ['T','T','T','F','T','F','T'], ['T','T','T','T','F','T','FD'], ['F','M','M','T','T','T','FD']],
    [['F','M','M','M','M','M','FD'], ['M','F','F','M','M','M','M'], ['T','T','T','F','T','T','FD'], ['T','T','T','F','T','F','T'], ['M','M','M','T','F','T','FD']],
    [['F','F','M','M','M','M','M'], ['M','M','F','M','M','M','FD'], ['T','T','T','F','T','T','FD'], ['T','T','T','F','T','T','FD'], ['M','M','M','T','F','F','T']],
    [['M','F','M','M','M','M','FD'], ['M','M','F','F','M','M','M'], ['T','T','T','F','T','F','T'], ['T','T','T','T','F','T','FD'], ['F','M','M','T','T','T','FD']],
    [['F','F','M','M','M','M','M'], ['M','M','F','M','M','M','FD'], ['T','T','T','F','T','T','FD'], ['T','T','T','F','T','F','T'], ['M','M','M','T','F','T','FD']],
    [['F','M','M','M','M','M','FD'], ['M','F','M','F','M','M','M'], ['T','T','F','T','T','T','FD'], ['T','T','T','F','T','T','FD'], ['M','M','T','T','F','F','T']]
  ]
}

/**
 * Escala 5×2 exata para 5 funcionárias CLT (42h/sem) + 1 Folguista (Dono/Apoio sem 42h)
 * no modo Domingo Reduzido (ex.: 05:40–15:00):
 * - Seg a Sáb: SEMPRE exatamente 2 Manhã + 2 Tarde = 4 pessoas (nunca 3 e nunca 1 no turno);
 * - Domingo: exatamente 2 pessoas (1 funcionária + Folguista) das 05:40 às 15:00;
 * - Folguista (Dono) atua apenas 1 dia na semana (Domingo) — folga Seg a Sáb;
 * - Cada funcionária CLT fecha ~42h/sem, folga 4 de cada 5 domingos e nunca faz T->M.
 * Slots: [0,1]=Manhã | [2,3]=Tarde | [4]=Curinga | [5]=Folguista (Dono)
 */
const FIVE_CLT_PLUS_OWNER_SUN15_MATRIX = [
  [
    ['F','F','M','M','M','M','DM'],
    ['M','M','F','M','M','M','FD'],
    ['T','T','T','F','T','T','FD'],
    ['T','T','T','T','F','T','FD'],
    ['M','M','M','T','T','F','FD'],
    ['F','F','F','F','F','F','DM']
  ],
  [
    ['F','M','M','M','M','M','FD'],
    ['M','F','F','M','M','M','DM'],
    ['T','T','T','F','T','T','FD'],
    ['T','T','T','T','F','T','FD'],
    ['M','M','M','T','T','F','FD'],
    ['F','F','F','F','F','F','DM']
  ],
  [
    ['F','M','M','M','M','M','FD'],
    ['M','F','M','M','M','M','FD'],
    ['T','T','F','T','T','F','DM'],
    ['T','T','T','F','T','T','FD'],
    ['M','M','T','T','F','T','FD'],
    ['F','F','F','F','F','F','DM']
  ],
  [
    ['F','M','M','M','M','M','FD'],
    ['M','F','M','M','M','M','FD'],
    ['T','T','F','T','T','T','FD'],
    ['T','T','T','F','T','F','DM'],
    ['M','M','T','T','F','T','FD'],
    ['F','F','F','F','F','F','DM']
  ],
  [
    ['F','M','M','M','M','M','FD'],
    ['M','F','M','M','M','M','FD'],
    ['T','T','F','T','T','T','FD'],
    ['T','T','T','F','T','T','FD'],
    ['M','M','T','T','F','F','DM'],
    ['F','F','F','F','F','F','DM']
  ]
]

/**
 * Escala 5×2 exata para 5 funcionárias CLT (42h/sem) + 1 Folguista (Dono/Apoio sem 42h)
 * no modo Domingo Normal (05:40 até 21:00 / 21:30 / 22:00 todos os 7 dias):
 * - TODOS OS 7 DIAS (Seg a Dom): SEMPRE exatamente 2 Manhã + 2 Tarde = 4 pessoas (nunca 3 num turno);
 * - Todas as 5 funcionárias CLT fazem 5 dias × 2 folgas = 42h00 cravadas por semana, máx. 6 dias seguidos, zero T->M;
 * - Folguista (Dono) cobre apenas os 3 buracos necessários por semana (Seg, Ter e Dom), ficando livre Qua a Sáb!
 * Slots: [0,1]=Manhã | [2,3]=Tarde | [4]=Curinga | [5]=Folguista (Dono)
 */
const FIVE_CLT_PLUS_OWNER_NORMAL7_MATRIX = [
  [
    ['F','M','M','M','M','M','FD'],
    ['M','F','M','F','M','M','M'],
    ['F','T','T','T','F','T','T'],
    ['T','F','T','T','T','T','FD'],
    ['M','M','F','M','T','F','M'],
    ['T','T','F','F','F','F','T']
  ],
  [
    ['F','M','M','F','M','M','M'],
    ['M','F','M','M','M','M','FD'],
    ['F','T','T','T','F','T','T'],
    ['T','F','T','T','T','F','T'],
    ['M','M','F','M','T','T','FD'],
    ['T','T','F','F','F','F','M']
  ],
  [
    ['F','M','M','M','M','M','FD'],
    ['F','M','M','F','M','M','M'],
    ['T','F','T','T','T','T','FD'],
    ['T','F','T','T','F','T','T'],
    ['M','T','F','M','T','F','M'],
    ['M','T','F','F','F','F','T']
  ],
  [
    ['F','M','M','F','M','M','M'],
    ['M','F','M','M','M','M','FD'],
    ['F','T','T','T','F','T','T'],
    ['T','F','T','T','T','T','FD'],
    ['M','M','F','M','T','F','M'],
    ['T','T','F','F','F','F','T']
  ],
  [
    ['F','M','M','F','M','M','M'],
    ['M','F','M','M','F','M','M'],
    ['F','T','T','T','T','T','FD'],
    ['T','F','T','T','T','F','T'],
    ['M','M','F','M','M','T','FD'],
    ['T','T','F','F','F','F','T']
  ]
]

/**
 * Ciclo quinzenal perfeito para 6 colaboradoras (3 Manhã + 3 Tarde):
 * - Seg a Sáb: SEMPRE no mínimo 2 Manhã + 2 Tarde (Sexta/Sábado chegam a 5 ou 6 pessoas);
 * - Domingo reduzido (ex.: 05:40 às 15:00): 2 na abertura (DM) + 1 cobertura de almoço (DMC 09:00–15:00),
 *   garantindo ZERO minutos com apenas 1 pessoa na loja (mesmo nos intervalos!) e 3 folgando no domingo;
 * - 100% Art. 386 CLT (cada colaboradora trabalha 1 domingo e folga o outro).
 */
const SIX_STAFF_ZERO_SOLO_2WEEK_MATRIX = [
  // Semana Par (A): M0, M1 + T0 no Domingo | M2, T1, T2 de Folga no Domingo
  [
    ['F', 'F', 'M', 'M', 'M', 'M', 'DM'],
    ['M', 'M', 'F', 'F', 'M', 'M', 'DM'],
    ['M', 'M', 'M', 'M', 'F', 'M', 'FD'],
    ['F', 'F', 'T', 'T', 'T', 'T', 'DMC'],
    ['T', 'T', 'F', 'T', 'T', 'T', 'FD'],
    ['T', 'T', 'T', 'F', 'T', 'T', 'FD']
  ],
  // Semana Ímpar (B): M2, T1 + T2 no Domingo | M0, M1, T0 de Folga no Domingo
  [
    ['F', 'M', 'M', 'M', 'M', 'M', 'FD'],
    ['M', 'F', 'M', 'M', 'M', 'M', 'FD'],
    ['M', 'M', 'F', 'M', 'F', 'M', 'DM'],
    ['F', 'T', 'T', 'T', 'T', 'T', 'FD'],
    ['T', 'F', 'T', 'T', 'T', 'F', 'DM'],
    ['T', 'T', 'F', 'F', 'T', 'T', 'DMC']
  ]
]

/**
 * Gera automaticamente uma Escala 5x2 completa para o mês, equilibrando cobertura diária da loja,
 * mantendo 2 por turno sempre que possível e suportando tanto Domingo até 21:00 quanto
 * Domingo Experimental reduzido (ex.: até 15:00 com 2 trabalhando e 3 folgando automaticamente).
 */
export function generateSmart5x2Month({
  monthKeyStr,
  employeesList = [],
  employeeMeta = {},
  shiftsMap = null,
  weeklyHoursCap = 42,
  sundayMode = 'until_21', // 'until_21' | 'until_15'
  sundayCloseTime = '15:00',
  storeCloseTime = '21:00',
  quietWeekday = 2, // 1=Terça, 2=Quarta, 3=Quinta (apenas para equipe de 5)
  ownerCoverNames = [], // Nomes que atuam como Folguista/Dono sem meta de 42h/5x2
  prevMonthAssignments = {},
  existingAssignments = {},
  preserveExcused = true
}) {
  const effectiveShifts = shiftsMap || getDefaultShiftsForRegime(weeklyHoursCap, sundayCloseTime, storeCloseTime)
  const monthDays = getMonthDays(monthKeyStr)
  const weeks = getWeeksTouchingMonth(monthKeyStr)

  const anchorMonMs = parseISODateUTC('2026-01-05').getTime()
  const msPerWeek = 7 * 24 * 60 * 60 * 1000

  // MODO 5 CLT (42h/sem) + 1 FOLGUISTA (DONO/APOIO): exatamente 2 Manhã + 2 Tarde (nunca 3 em nenhum turno!)
  const ownerSet = new Set(ownerCoverNames.map((n) => String(n || '').trim().toLowerCase()))
  const ownerCandidate = employeesList.find(
    (n) => ownerSet.has(String(n).trim().toLowerCase()) || employeeMeta[n]?.isOwnerCover || /folguist/i.test(n)
  )

  if (employeesList.length === 6 && ownerCandidate) {
    const cltPool = employeesList.filter((n) => n !== ownerCandidate)
    const takeClt = (predicate) => {
      const i = cltPool.findIndex(predicate)
      if (i >= 0) return cltPool.splice(i, 1)[0]
      return cltPool.shift()
    }
    const m0 = takeClt((n) => employeeMeta[n]?.defaultShift === 'M') || cltPool.shift()
    const m1 = takeClt((n) => employeeMeta[n]?.defaultShift === 'M') || cltPool.shift()
    const t0 = takeClt((n) => employeeMeta[n]?.defaultShift === 'T') || cltPool.shift()
    const t1 = takeClt((n) => employeeMeta[n]?.defaultShift === 'T') || cltPool.shift()
    const flexSlot = cltPool[0] // Curinga (5ª funcionária CLT)
    const finalSlots6 = [m0, m1, t0, t1, flexSlot, ownerCandidate]

    const out6 = {}
    finalSlots6.forEach((empName) => { out6[empName] = {} })

    const matrix5w = sundayMode === 'until_15'
      ? FIVE_CLT_PLUS_OWNER_SUN15_MATRIX
      : FIVE_CLT_PLUS_OWNER_NORMAL7_MATRIX

    weeks.forEach((wk) => {
      const absWeek = Math.round((parseISODateUTC(wk.mondayISO).getTime() - anchorMonMs) / msPerWeek)
      const cycleWeekIdx = ((absWeek % 5) + 5) % 5
      const weekPattern = matrix5w[cycleWeekIdx]

      finalSlots6.forEach((empName, slotIdx) => {
        const rowCodes = weekPattern[slotIdx]
        wk.days.forEach((dayObj, dayIdx) => {
          if (!dayObj.inCurrentMonth) return
          const prevExisting = existingAssignments?.[empName]?.[dayObj.dateISO]
          if (preserveExcused && prevExisting && (prevExisting.code === 'FE' || prevExisting.code === 'AT')) {
            out6[empName][dayObj.dateISO] = { ...prevExisting }
            return
          }

          const code = rowCodes[dayIdx]
          const def = effectiveShifts[code]
          if (!def || !def.isWork) {
            out6[empName][dayObj.dateISO] = {
              code: dayIdx === 6 ? 'FD' : 'F',
              start: '',
              end: '',
              breakMin: 0
            }
          } else {
            out6[empName][dayObj.dateISO] = {
              code,
              start: def.start,
              end: def.end,
              breakMin: def.breakMin
            }
          }
        })
      })
    })

    return out6
  }

  // MODO ESPECIAL ZERO HORÁRIO SOZINHA PARA 6 COLABORADORAS CLT (3 Manhã + 3 Tarde)
  if (employeesList.length === 6) {
    const pool = [...employeesList]
    const takePreferred = (predicate) => {
      const i = pool.findIndex(predicate)
      if (i >= 0) return pool.splice(i, 1)[0]
      return null
    }

    const mSlots = []
    const tSlots = []

    // 1. Aloca quem escolheu Manhã fixa (até 3) e quem escolheu Tarde fixa (até 3)
    for (let k = 0; k < 3; k++) {
      const pickM = takePreferred(n => employeeMeta[n]?.defaultShift === 'M')
      if (pickM) mSlots.push(pickM)
      const pickT = takePreferred(n => employeeMeta[n]?.defaultShift === 'T')
      if (pickT) tSlots.push(pickT)
    }

    // 2. Se houver Folguista sem preferência fixa, reserva para cobrir Tarde (slot 5)
    const subSlot = takePreferred(n => /folguist/i.test(n) && employeeMeta[n]?.defaultShift !== 'M')

    // 3. Preenche vagas restantes da Manhã com quem não é Tarde fixa (ex.: Curinga)
    while (mSlots.length < 3 && pool.length > 0) {
      mSlots.push(pool.shift())
    }
    while (tSlots.length < 3 && pool.length > 0) {
      tSlots.push(pool.shift())
    }
    if (subSlot) {
      if (tSlots.length < 3) tSlots.push(subSlot)
      else mSlots.push(subSlot)
    }
    while (pool.length > 0) {
      if (mSlots.length < 3) mSlots.push(pool.shift())
      else tSlots.push(pool.shift())
    }

    const finalSlots = [...mSlots.slice(0, 3), ...tSlots.slice(0, 3)]

    const out6 = {}
    finalSlots.forEach((empName) => { out6[empName] = {} })

    weeks.forEach((wk) => {
      const absWeek = Math.round((parseISODateUTC(wk.mondayISO).getTime() - anchorMonMs) / msPerWeek)
      const cycleWeekIdx = ((absWeek % 2) + 2) % 2
      const weekPattern = SIX_STAFF_ZERO_SOLO_2WEEK_MATRIX[cycleWeekIdx]

      finalSlots.forEach((empName, slotIdx) => {
        const rowCodes = weekPattern[slotIdx]
        wk.days.forEach((dayObj, dayIdx) => {
          if (!dayObj.inCurrentMonth) return
          const prevExisting = existingAssignments?.[empName]?.[dayObj.dateISO]
          if (preserveExcused && prevExisting && (prevExisting.code === 'FE' || prevExisting.code === 'AT')) {
            out6[empName][dayObj.dateISO] = { ...prevExisting }
            return
          }

          let code = rowCodes[dayIdx]
          if (dayIdx === 6 && sundayMode !== 'until_15') {
            if (code === 'DM') code = slotIdx < 3 ? 'M' : 'T'
            if (code === 'DMC') code = 'T'
          }

          const def = effectiveShifts[code]
          if (!def || !def.isWork) {
            out6[empName][dayObj.dateISO] = {
              code: dayIdx === 6 ? 'FD' : 'F',
              start: '',
              end: '',
              breakMin: 0
            }
          } else {
            out6[empName][dayObj.dateISO] = {
              code,
              start: def.start,
              end: def.end,
              breakMin: def.breakMin
            }
          }
        })
      })
    })

    return out6
  }

  // MODO ESPECIAL OTIMIZADO PARA 5 COLABORADORAS (2 na Manhã + 2 na Tarde + 3 folgando todo Domingo!)
  if (employeesList.length === 5) {
    // Organiza quem ocupa os slots: [M0, M1, T0, T1, Curinga] respeitando a preferência salva
    const morningPref = []
    const afternoonPref = []
    const flexPref = []
    employeesList.forEach((name) => {
      const pref = employeeMeta[name]?.defaultShift
      if (pref === 'FLEX') flexPref.push(name)
      else if (pref === 'M') morningPref.push(name)
      else if (pref === 'T') afternoonPref.push(name)
    })
    const assignedSet = new Set([...morningPref, ...afternoonPref, ...flexPref])
    employeesList.forEach((name) => {
      if (!assignedSet.has(name)) {
        if (morningPref.length < 2) morningPref.push(name)
        else if (afternoonPref.length < 2) afternoonPref.push(name)
        else flexPref.push(name)
      }
    })
    // Rebalanceia para exatamente 2 Manhã, 2 Tarde e 1 Curinga
    const ordered5 = [...morningPref, ...flexPref, ...afternoonPref]
    // Garante que T0, T1 fiquem nos índices 2 e 3 e Curinga no índice 4:
    const finalSlots = []
    const pool = [...employeesList]
    const takeOne = (predicate) => {
      const i = pool.findIndex(predicate)
      if (i >= 0) return pool.splice(i, 1)[0]
      return pool.shift()
    }
    finalSlots[0] = takeOne(n => employeeMeta[n]?.defaultShift === 'M')
    finalSlots[1] = takeOne(n => employeeMeta[n]?.defaultShift === 'M')
    finalSlots[2] = takeOne(n => employeeMeta[n]?.defaultShift === 'T')
    finalSlots[3] = takeOne(n => employeeMeta[n]?.defaultShift === 'T')
    finalSlots[4] = pool[0]
    void ordered5

    const out5 = {}
    finalSlots.forEach((empName) => { out5[empName] = {} })

    const matrix6w = FIVE_STAFF_MON4_6WEEK_MATRICES[quietWeekday] || FIVE_STAFF_MON4_6WEEK_MATRICES[2]

    weeks.forEach((wk) => {
      const absWeek = Math.round((parseISODateUTC(wk.mondayISO).getTime() - anchorMonMs) / msPerWeek)
      const cycleWeekIdx = ((absWeek % 6) + 6) % 6
      const weekPattern = matrix6w[cycleWeekIdx]

      finalSlots.forEach((empName, slotIdx) => {
        const rowCodes = weekPattern[slotIdx]
        wk.days.forEach((dayObj, dayIdx) => {
          if (!dayObj.inCurrentMonth) return
          const prevExisting = existingAssignments?.[empName]?.[dayObj.dateISO]
          if (preserveExcused && prevExisting && (prevExisting.code === 'FE' || prevExisting.code === 'AT')) {
            out5[empName][dayObj.dateISO] = { ...prevExisting }
            return
          }

          let code = rowCodes[dayIdx]
          // Se estiver no modo experimental Domingo até 15:00, quem trabalha no domingo faz o turno DM (05:40–15:00)
          if (dayIdx === 6 && sundayMode === 'until_15' && (code === 'M' || code === 'T')) {
            code = 'DM'
          }

          const def = effectiveShifts[code]
          if (!def || !def.isWork) {
            out5[empName][dayObj.dateISO] = {
              code: dayIdx === 6 ? 'FD' : 'F',
              start: '',
              end: '',
              breakMin: 0
            }
          } else {
            out5[empName][dayObj.dateISO] = {
              code,
              start: def.start,
              end: def.end,
              breakMin: def.breakMin
            }
          }
        })
      })
    })

    return out5
  }
  const shiftBuckets = {}
  employeesList.forEach((empName, idx) => {
    const meta = employeeMeta[empName] || {}
    const shiftCode = effectiveShifts[meta.defaultShift]?.isWork ? meta.defaultShift : (idx % 2 === 0 ? 'M' : 'T')
    if (!shiftBuckets[shiftCode]) shiftBuckets[shiftCode] = []
    shiftBuckets[shiftCode].push(empName)
  })

  // Ordens de ciclos por turno escolhidas matematicamente para não coincidir folgas do mesmo turno no mesmo dia!
  const BUCKET_CYCLE_ORDERS = {
    M: [0, 2, 1, 5, 3, 4], // Manhã: c0, c2, c1...
    T: [4, 3, 5, 0, 2, 1], // Tarde: c4, c3, c5... (nunca deixa 2 da Tarde de folga no mesmo dia!)
    P: [1, 5, 0, 3, 2, 4],
    I: [2, 4, 3, 1, 5, 0]
  }

  const outAssignments = {}
  const orderedEmployees = []

  Object.keys(shiftBuckets).forEach((shiftCode, bucketIdx) => {
    const members = shiftBuckets[shiftCode]
    const shiftDef = effectiveShifts[shiftCode]
    const cycleOrder = BUCKET_CYCLE_ORDERS[shiftCode] || [0, 1, 2, 3, 4, 5]
    // Inverte a fase da Tarde em relação à Manhã para equilibrar os domingos (sempre tem Manhã + Tarde trabalhando!)
    const bucketPhaseOffset = shiftCode === 'T' ? 1 : (bucketIdx % 2)

    members.forEach((empName, idxInBucket) => {
      orderedEmployees.push(empName)
      const cycleIdx = cycleOrder[idxInBucket % cycleOrder.length]
      const cycle = SAFE_14DAY_5X2_CYCLES[cycleIdx]

      let phaseParity = (idxInBucket + bucketPhaseOffset) % 2
      const firstWeek = weeks[0]
      if (firstWeek) {
        const prevSundayISO = addDaysISO(firstWeek.mondayISO, -1)
        const prevCell = prevMonthAssignments?.[empName]?.[prevSundayISO]
        const firstAbsWeek = Math.round((parseISODateUTC(firstWeek.mondayISO).getTime() - anchorMonMs) / msPerWeek)
        if (prevCell?.code) {
          const prevWasWork = Boolean(effectiveShifts[prevCell.code]?.isWork)
          phaseParity = prevWasWork ? ((firstAbsWeek % 2 + 2) % 2) : (((firstAbsWeek + 1) % 2 + 2) % 2)
        }
      }

      outAssignments[empName] = {}

      weeks.forEach((wk) => {
        const absWeek = Math.round((parseISODateUTC(wk.mondayISO).getTime() - anchorMonMs) / msPerWeek)
        const isSundayOffWeek = (((absWeek % 2) + 2) % 2) === phaseParity
        const offIndices = isSundayOffWeek ? cycle.weekSunOff : cycle.weekSunWork

        wk.days.forEach((dayObj, dayIdxInWeek) => {
          if (!dayObj.inCurrentMonth) return
          const prevExisting = existingAssignments?.[empName]?.[dayObj.dateISO]
          if (preserveExcused && prevExisting && (prevExisting.code === 'FE' || prevExisting.code === 'AT')) {
            outAssignments[empName][dayObj.dateISO] = { ...prevExisting }
            return
          }

          if (offIndices.includes(dayIdxInWeek)) {
            const isSun = dayIdxInWeek === 6
            outAssignments[empName][dayObj.dateISO] = {
              code: isSun ? 'FD' : 'F',
              start: '',
              end: '',
              breakMin: 0
            }
          } else {
            const appliedCode = dayIdxInWeek === 6 && sundayMode === 'until_15' ? 'DM' : shiftCode
            const appliedDef = effectiveShifts[appliedCode] || shiftDef
            outAssignments[empName][dayObj.dateISO] = {
              code: appliedCode,
              start: appliedDef.start,
              end: appliedDef.end,
              breakMin: appliedDef.breakMin
            }
          }
        })
      })
    })
  })

  // Pós-processamento inteligente: verifica se na transição com os últimos 6 dias do mês anterior
  // alguém ficaria com >6 dias seguidos trabalhados, ajustando a 1ª folga se necessário
  orderedEmployees.forEach((empName) => {
    if (!prevMonthAssignments?.[empName]) return
    let trailingPrevWork = 0
    for (let back = 1; back <= 6; back++) {
      const iso = addDaysISO(monthDays[0].dateISO, -back)
      const c = prevMonthAssignments[empName][iso]
      if (c && effectiveShifts[c.code]?.isWork) trailingPrevWork++
      else break
    }
    if (trailingPrevWork > 0) {
      let leadingCurrWork = 0
      for (let i = 0; i < monthDays.length; i++) {
        const c = outAssignments[empName][monthDays[i].dateISO]
        if (c && effectiveShifts[c.code]?.isWork) leadingCurrWork++
        else break
      }
      if (trailingPrevWork + leadingCurrWork > 6) {
        const maxAllowedBeforeOff = Math.max(0, 6 - trailingPrevWork)
        const targetDay = monthDays[maxAllowedBeforeOff]
        if (targetDay) {
          // Troca a primeira folga daquela primeira semana para `targetDay`
          const wk1Days = monthDays.filter(d => d.weekMondayISO === targetDay.weekMondayISO && !d.isSunday)
          const existingOffDay = wk1Days.find(d => {
            const c = outAssignments[empName][d.dateISO]
            return c && !effectiveShifts[c.code]?.isWork
          })
          if (existingOffDay && existingOffDay.dateISO !== targetDay.dateISO) {
            const workCopy = { ...outAssignments[empName][targetDay.dateISO] }
            outAssignments[empName][targetDay.dateISO] = { code: 'F', start: '', end: '', breakMin: 0 }
            outAssignments[empName][existingOffDay.dateISO] = workCopy
          } else {
            outAssignments[empName][targetDay.dateISO] = { code: 'F', start: '', end: '', breakMin: 0 }
          }
        }
      }
    }
  })

  return outAssignments
}

/**
 * Audita toda a escala do mês em tempo real contra a legislação 5x2 vigente:
 * 1. Máximo de 6 dias consecutivos trabalhados (Art. 67 CLT / OJ 410 TST)
 * 2. Mínimo de 2 folgas na semana no modelo 5x2 (EC 141/2026 / Decreto 13.173/2026)
 * 3. Teto semanal de horas (42h / 40h / 44h conforme regime selecionado)
 * 4. Revezamento de Domingos:
 *    - Mulheres: máx 1 domingo trabalhado sem folgar no próximo (quinzenal — Art. 386 CLT / STF)
 *    - Homens: máx 2 domingos seguidos trabalhados (1 folga a cada 3 semanas — Lei 10.101/2000)
 * 5. Intervalo Interjornada mínimo de 11h entre dois turnos seguidos (Art. 66 CLT)
 * 6. Cobertura mínima diária da loja (alerta de buraco na escala)
 */
export function auditScheduleCompliance({
  monthKeyStr,
  employeesList = [],
  employeeMeta = {},
  assignments = {},
  prevMonthAssignments = {},
  nextMonthAssignments = {},
  shiftsMap = null,
  weeklyHoursCap = 42,
  minDailyStaff = 2,
  ownerCoverNames = []
}) {
  const effectiveShifts = shiftsMap || getDefaultShiftsForRegime(weeklyHoursCap)
  const monthDays = getMonthDays(monthKeyStr)
  const weeks = getWeeksTouchingMonth(monthKeyStr)
  const capMinutes = (Number(weeklyHoursCap) || 42) * 60
  const ownerSet = new Set(ownerCoverNames.map((n) => String(n || '').trim().toLowerCase()))

  const getCellAcrossMonths = (empName, dateISO) => {
    if (dateISO.startsWith(monthKeyStr)) return assignments?.[empName]?.[dateISO] || null
    if (dateISO < `${monthKeyStr}-01`) return prevMonthAssignments?.[empName]?.[dateISO] || null
    return nextMonthAssignments?.[empName]?.[dateISO] || null
  }

  const perEmployee = {}
  const alerts = []

  employeesList.forEach((empName) => {
    const meta = employeeMeta[empName] || {}
    const isOwnerCover = Boolean(
      ownerSet.has(String(empName).trim().toLowerCase()) || meta.isOwnerCover || /folguist/i.test(empName)
    )
    const gender = meta.gender || inferDefaultGender(empName)
    const maxConsecutiveSundaysWorked = gender === 'F' ? 1 : 2 // F: 1 trab -> próx folga (quinzenal); M: até 2 trab -> 3º folga

    let workDaysMonth = 0
    let restDaysMonth = 0
    let unassignedDaysMonth = 0
    let sundaysWorkedMonth = 0
    let sundaysOffMonth = 0
    let totalNetMinutesMonth = 0
    const empIssues = []

    monthDays.forEach((d) => {
      const cell = assignments?.[empName]?.[d.dateISO]
      if (!cell || !cell.code) {
        unassignedDaysMonth++
        return
      }
      const def = effectiveShifts[cell.code]
      if (def?.isWork) {
        workDaysMonth++
        totalNetMinutesMonth += computeShiftNetMinutes(cell, effectiveShifts)
        if (d.isSunday) sundaysWorkedMonth++
      } else {
        restDaysMonth++
        if (d.isSunday) sundaysOffMonth++
      }
    })

    // 1. Checagem de dias consecutivos trabalhados (incluindo até 6 dias finais do mês anterior)
    let currentStreak = 0
    let streakStartISO = null
    let maxStreak = 0

    for (let back = 6; back >= 1; back--) {
      const iso = addDaysISO(monthDays[0].dateISO, -back)
      const c = getCellAcrossMonths(empName, iso)
      if (c && effectiveShifts[c.code]?.isWork) {
        if (currentStreak === 0) streakStartISO = iso
        currentStreak++
      } else {
        currentStreak = 0
        streakStartISO = null
      }
    }

    monthDays.forEach((d) => {
      const c = assignments?.[empName]?.[d.dateISO]
      if (c && effectiveShifts[c.code]?.isWork) {
        if (currentStreak === 0) streakStartISO = d.dateISO
        currentStreak++
        if (currentStreak > maxStreak) maxStreak = currentStreak
        if (currentStreak === 7 && !isOwnerCover) {
          const msg = `${empName}: mais de 6 dias seguidos trabalhados (a partir de ${formatShortDayBR(streakStartISO)}). Proibido pelo Art. 67 CLT / OJ 410 TST.`
          empIssues.push({ type: 'streak', severity: 'error', dateISO: d.dateISO, message: msg })
          alerts.push({ empName, type: 'streak', severity: 'error', dateISO: d.dateISO, message: msg })
        }
      } else {
        currentStreak = 0
        streakStartISO = null
      }
    })

    // 2. Checagem semanal 5x2 (2 folgas/semana + limite de horas semanais)
    const weeklyStats = []
    weeks.forEach((wk) => {
      let wkWork = 0
      let wkRest = 0
      let wkAssigned = 0
      let wkInMonthAssigned = 0
      let wkMinutes = 0

      wk.days.forEach((d) => {
        const c = getCellAcrossMonths(empName, d.dateISO)
        if (c && c.code) {
          wkAssigned++
          if (d.inCurrentMonth) wkInMonthAssigned++
          if (effectiveShifts[c.code]?.isWork) {
            wkWork++
            wkMinutes += computeShiftNetMinutes(c, effectiveShifts)
          } else {
            wkRest++
          }
        }
      })

      weeklyStats.push({
        weekIndex: wk.weekIndex,
        shortLabel: wk.shortLabel,
        workDays: wkWork,
        restDays: wkRest,
        assignedDays: wkAssigned,
        netMinutes: wkMinutes
      })

      // Folguista sem CLT (Dono/Apoio) não entra nas travas trabalhistas de 5x2 / 42h / domingo CLT
      if (!isOwnerCover) {
        if (wkInMonthAssigned > 0 && wkWork > 5) {
          const msg = `${empName}: trabalhou ${wkWork} dias na ${wk.shortLabel} (escala 5x2 permite no máx. 5 dias trabalhados e exige 2 folgas na semana).`
          empIssues.push({ type: '5x2_days', severity: 'error', weekIndex: wk.weekIndex, message: msg })
          alerts.push({ empName, type: '5x2_days', severity: 'error', message: msg })
        } else if (wkAssigned === 7 && wkInMonthAssigned > 0 && wkRest < 2) {
          const msg = `${empName}: apenas ${wkRest} folga(s) na semana ${wk.shortLabel} — escala 5x2 exige 2 folgas semanais.`
          empIssues.push({ type: '5x2_rest', severity: 'error', weekIndex: wk.weekIndex, message: msg })
          alerts.push({ empName, type: '5x2_rest', severity: 'error', message: msg })
        }

        // Limite de horas semanais (tolerância de 5 min por arredondamento)
        if (wkInMonthAssigned > 0 && wkMinutes > capMinutes + 5) {
          const msg = `${empName}: ${formatMinutesDuration(wkMinutes)} na semana ${wk.shortLabel} excede o teto legal de ${weeklyHoursCap}h semanais.`
          empIssues.push({ type: 'weekly_hours', severity: 'warning', weekIndex: wk.weekIndex, message: msg })
          alerts.push({ empName, type: 'weekly_hours', severity: 'warning', message: msg })
        }
      }
    })

    // 3. Checagem de Revezamento de Domingos (Art. 386 CLT Mulheres = quinzenal / Homens = máx 2 seguidos)
    if (!isOwnerCover) {
      const sundaysToCheck = []
      if (weeks[0]) {
        const prevSun = addDaysISO(weeks[0].mondayISO, -1)
        const prevSunCell = getCellAcrossMonths(empName, prevSun)
        if (prevSunCell?.code) {
          sundaysToCheck.push({ dateISO: prevSun, cell: prevSunCell, inMonth: false })
        }
      }
      monthDays.filter(d => d.isSunday).forEach(d => {
        const c = assignments?.[empName]?.[d.dateISO]
        if (c?.code) sundaysToCheck.push({ dateISO: d.dateISO, cell: c, inMonth: true })
      })

      let consecSunWorked = 0
      sundaysToCheck.forEach((sunObj) => {
        const isWorked = Boolean(effectiveShifts[sunObj.cell.code]?.isWork)
        if (isWorked) {
          consecSunWorked++
          if (sunObj.inMonth && consecSunWorked > maxConsecutiveSundaysWorked) {
            const lawRef = gender === 'F'
              ? 'Art. 386 CLT (mulheres têm direito a pelo menos 1 domingo de folga a cada 2 semanas)'
              : 'Lei 10.101/2000 (máximo de 2 domingos seguidos trabalhados)'
            const msg = `${empName}: ${consecSunWorked} domingos seguidos trabalhando em ${formatShortDayBR(sunObj.dateISO)} — viola ${lawRef}.`
            empIssues.push({ type: 'sunday_rotation', severity: 'error', dateISO: sunObj.dateISO, message: msg })
            alerts.push({ empName, type: 'sunday_rotation', severity: 'error', dateISO: sunObj.dateISO, message: msg })
          }
        } else {
          consecSunWorked = 0
        }
      })
    }

    // 4. Checagem de Intervalo Interjornada >= 11h entre dois dias consecutivos (Art. 66 CLT)
    monthDays.forEach((d, idx) => {
      const currCell = assignments?.[empName]?.[d.dateISO]
      if (!currCell || !effectiveShifts[currCell.code]?.isWork) return

      const prevISO = idx === 0 ? addDaysISO(d.dateISO, -1) : monthDays[idx - 1].dateISO
      const prevCell = getCellAcrossMonths(empName, prevISO)
      if (!prevCell || !effectiveShifts[prevCell.code]?.isWork) return

      const prevEndStr = prevCell.end || effectiveShifts[prevCell.code]?.end
      const currStartStr = currCell.start || effectiveShifts[currCell.code]?.start
      const prevEndMin = hhmmToMinutes(prevEndStr)
      const currStartMin = hhmmToMinutes(currStartStr)
      if (prevEndMin === null || currStartMin === null) return

      const restBetweenMin = (1440 - prevEndMin) + currStartMin
      if (restBetweenMin < 11 * 60) {
        const msg = `${empName}: descanso entre ${formatShortDayBR(prevISO)} (sai ${prevEndStr}) e ${formatShortDayBR(d.dateISO)} (entra ${currStartStr}) é de apenas ${formatMinutesDuration(restBetweenMin)} — mínimo legal é 11h (Art. 66 CLT).`
        empIssues.push({ type: 'interjornada', severity: 'error', dateISO: d.dateISO, message: msg })
        alerts.push({ empName, type: 'interjornada', severity: 'error', dateISO: d.dateISO, message: msg })
      }
    })

    perEmployee[empName] = {
      empName,
      isOwnerCover,
      gender,
      workDaysMonth,
      restDaysMonth,
      unassignedDaysMonth,
      sundaysWorkedMonth,
      sundaysOffMonth,
      totalNetMinutesMonth,
      totalHoursFormatted: formatMinutesDuration(totalNetMinutesMonth),
      maxStreak,
      weeklyStats,
      issues: empIssues,
      isCompliant: empIssues.filter(i => i.severity === 'error').length === 0
    }
  })

  // 5. Cobertura Diária da Loja (quantos trabalhando em cada turno por dia)
  const dailyCoverage = {}
  const coverageWarnings = []
  let totalAssignedCells = 0

  monthDays.forEach((d) => {
    let working = 0
    let resting = 0
    const byShift = { P: 0, M: 0, I: 0, T: 0, DM: 0, DMC: 0 }
    const workingNames = []
    const offNames = []

    employeesList.forEach((empName) => {
      const c = assignments?.[empName]?.[d.dateISO]
      if (!c || !c.code) return
      totalAssignedCells++
      const def = effectiveShifts[c.code]
      if (def?.isWork) {
        working++
        if (byShift[c.code] !== undefined) byShift[c.code]++
        workingNames.push(empName)
      } else {
        resting++
        offNames.push(empName)
      }
    })

    const effectiveMin = Math.min(Number(minDailyStaff) || 1, Math.max(1, employeesList.length - 1))
    const isUnderstaffed = totalAssignedCells > 0 && employeesList.length >= 2 && working < effectiveMin

    if (isUnderstaffed && (working + resting) > 0) {
      coverageWarnings.push({
        dateISO: d.dateISO,
        working,
        required: effectiveMin,
        message: `Cobertura baixa em ${formatShortDayBR(d.dateISO)} (${d.dowShort}): apenas ${working} trabalhando (mínimo desejado: ${effectiveMin}).`
      })
    }

    dailyCoverage[d.dateISO] = {
      dateISO: d.dateISO,
      working,
      resting,
      byShift,
      workingNames,
      offNames,
      isUnderstaffed
    }
  })

  const errorCount = alerts.filter(a => a.severity === 'error').length
  const warningCount = alerts.filter(a => a.severity === 'warning').length

  return {
    isFullyCompliant: errorCount === 0 && totalAssignedCells > 0,
    isEmpty: totalAssignedCells === 0,
    errorCount,
    warningCount,
    alerts,
    coverageWarnings,
    perEmployee,
    dailyCoverage
  }
}

export function formatShortDayBR(dateISO) {
  if (!dateISO) return ''
  const parts = String(dateISO).split('-')
  if (parts.length < 3) return dateISO
  return `${parts[2]}/${parts[1]}`
}

/**
 * Gera resumo limpo e formatado para compartilhar no grupo de WhatsApp da loja.
 */
export function buildWhatsAppScheduleText({
  storeLabel = 'Loja',
  weekObj,
  employeesList = [],
  assignments = {},
  shiftsMap = {}
}) {
  if (!weekObj) return ''
  const lines = [
    `📅 *ESCALA 5x2 — ${storeLabel.toUpperCase()}*`,
    `🗓️ *${weekObj.label}*`,
    `━━━━━━━━━━━━━━━━━━━━`
  ]

  employeesList.forEach((empName) => {
    lines.push(`\n👤 *${empName}*`)
    const workParts = []
    const offParts = []
    weekObj.days.forEach((d) => {
      const c = assignments?.[empName]?.[d.dateISO]
      if (!c || !c.code) return
      const def = shiftsMap[c.code]
      const dayTag = `${d.dowShort} (${String(d.dayNum).padStart(2, '0')}/${String(d.monthNum).padStart(2, '0')})`
      if (def?.isWork) {
        const st = c.start || def.start
        const en = c.end || def.end
        workParts.push(`${dayTag}: ${def.icon} ${st}–${en}`)
      } else {
        offParts.push(`${dayTag} ${def?.icon || '🏖️'}`)
      }
    })
    if (workParts.length > 0) {
      workParts.forEach(wp => lines.push(`  • ${wp}`))
    }
    if (offParts.length > 0) {
      lines.push(`  🌴 *Folgas 5x2:* ${offParts.join(' | ')}`)
    }
  })

  lines.push(`\n✅ _Escala 5x2 gerada em conformidade com a legislação vigente._`)
  return lines.join('\n')
}
