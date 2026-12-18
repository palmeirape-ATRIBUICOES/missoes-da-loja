// Gerador de Imagem PNG em Alta Resolução (2x Retina) da Escala 5x2
// Sem dependências externas — compatível com Tailwind v4 (oklch), Desktop e Celular offline.

import { computeShiftNetMinutes, formatMinutesDuration } from './schedule5x2Utils'

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

const CELL_STYLES = {
  M: { fill: '#f0f9ff', stroke: '#bae6fd', titleColor: '#082f49', subColor: '#0369a1', title: '🌅 Manhã' },
  T: { fill: '#f5f3ff', stroke: '#ddd6fe', titleColor: '#2e1065', subColor: '#6d28d9', title: '🌙 Tarde' },
  DM: { fill: '#fff7ed', stroke: '#fdba74', titleColor: '#431407', subColor: '#c2410c', title: '☀️ Domingo' },
  DMC: { fill: '#fefce8', stroke: '#fcd34d', titleColor: '#451a03', subColor: '#b45309', title: '🤝 Cobertura' },
  P: { fill: '#fffbeb', stroke: '#fde68a', titleColor: '#451a03', subColor: '#b45309', title: '🍞 Padaria' },
  I: { fill: '#eef2ff', stroke: '#c7d2fe', titleColor: '#1e1b4b', subColor: '#4338ca', title: '☀️ Interm.' },
  F: { fill: '#d1fae5', stroke: '#6ee7b7', titleColor: '#064e3b', subColor: '#047857', title: '🏖️ FOLGA', sub: 'Descanso' },
  FD: { fill: '#ccfbf1', stroke: '#5eead4', titleColor: '#134e4a', subColor: '#0f766e', title: '🌴 FOLGA', sub: 'Domingo' },
  FE: { fill: '#ecfeff', stroke: '#a5f3fc', titleColor: '#164e63', subColor: '#0e7490', title: '✈️ FÉRIAS', sub: 'Descanso' },
  AT: { fill: '#fff1f2', stroke: '#fecdd3', titleColor: '#881337', subColor: '#be123c', title: '🏥 ATESTADO', sub: 'Licença' }
}

/**
 * Renderiza a grade semanal (ou mensal se fullMonth=true) como Blob PNG 2x nítido.
 */
export async function renderScheduleImageBlob({
  storeName = 'Padaria Maná de Deus',
  monthLabel = '',
  weekObj,
  monthDays = [],
  showFullMonth = false,
  rosterNames = [],
  assignmentsByDateFn,
  shiftsMap = {},
  employeeMeta = {},
  ownerCoverNames = [],
  storeCloseTime = '21:00',
  sundayMode = 'until_21',
  sundayCloseTime = '15:00',
  weeklyHoursCap = 42
}) {
  if (document?.fonts?.ready) {
    try {
      await document.fonts.ready
    } catch {}
  }

  const normalizeKey = (s) =>
    String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase()
  const ownerSet = new Set(ownerCoverNames.map(normalizeKey))

  if (showFullMonth && monthDays.length > 0) {
    return renderMonthGridImageBlob({
      storeName,
      monthLabel,
      monthDays,
      rosterNames,
      assignmentsByDateFn,
      shiftsMap,
      employeeMeta,
      ownerSet,
      storeCloseTime,
      sundayMode,
      sundayCloseTime
    })
  }

  if (!weekObj || !Array.isArray(weekObj.days)) {
    throw new Error('Semana ativa indisponível para gerar imagem.')
  }

  const scale = 2
  const pad = 28
  const colNameW = 210
  const colDayW = 132
  const colLoadW = 148
  const tableW = colNameW + 7 * colDayW + colLoadW
  const width = tableW + pad * 2

  const headerBandH = 88
  const theadH = 54
  const rowH = 86
  const tfootH = 66
  const legendH = 38

  const rowsCount = Math.max(1, rosterNames.length)
  const height = pad + headerBandH + 14 + theadH + rowsCount * rowH + tfootH + 12 + legendH + pad

  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)

  const FONT = 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif'

  // Fundo limpo estilo impressão
  ctx.fillStyle = '#f8fafc'
  ctx.fillRect(0, 0, width, height)

  // Faixa de cabeçalho executivo
  const hx = pad
  const hy = pad
  drawRoundedRect(ctx, hx, hy, tableW, headerBandH, 16)
  ctx.fillStyle = '#1e1b4b'
  ctx.fill()

  ctx.fillStyle = '#ffffff'
  ctx.font = `900 22px ${FONT}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillText(`📅 ESCALA 5x2 — ${String(storeName).toUpperCase()}`, hx + 22, hy + 18)

  ctx.fillStyle = '#c7d2fe'
  ctx.font = `700 14px ${FONT}`
  ctx.fillText(`${weekObj.label}  •  ${monthLabel}`, hx + 22, hy + 50)

  // Pill de horário de funcionamento à direita
  const hoursBadgeText =
    sundayMode === 'until_15'
      ? `Seg–Sáb 05:40 às ${storeCloseTime}  •  Dom até ${sundayCloseTime}`
      : `Funcionamento: 05:40 às ${storeCloseTime} (Dom a Dom)`
  ctx.font = `800 12px ${FONT}`
  const badgeW = ctx.measureText(hoursBadgeText).width + 28
  drawRoundedRect(ctx, hx + tableW - badgeW - 20, hy + 24, badgeW, 38, 12)
  ctx.fillStyle = 'rgba(255,255,255,0.14)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.28)'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(hoursBadgeText, hx + tableW - badgeW / 2 - 20, hy + 43)

  // Container da Tabela
  const ty = hy + headerBandH + 14
  const totalTableH = theadH + rowsCount * rowH + tfootH
  ctx.save()
  drawRoundedRect(ctx, hx, ty, tableW, totalTableH, 16)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.clip()

  // Cabeçalho da Tabela (Thead)
  ctx.fillStyle = '#f1f5f9'
  ctx.fillRect(hx, ty, tableW, theadH)

  ctx.fillStyle = '#475569'
  ctx.font = `900 11px ${FONT}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText('FUNCIONÁRIO & TURNO', hx + 16, ty + theadH / 2)

  weekObj.days.forEach((d, i) => {
    const dx = hx + colNameW + i * colDayW
    if (d.isSunday) {
      ctx.fillStyle = '#fef3c7'
      ctx.fillRect(dx, ty, colDayW, theadH)
    }
    ctx.strokeStyle = '#e2e8f0'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(dx, ty)
    ctx.lineTo(dx, ty + theadH)
    ctx.stroke()

    ctx.fillStyle = d.isSunday ? '#78350f' : '#1e293b'
    ctx.font = `900 12px ${FONT}`
    ctx.textAlign = 'center'
    ctx.fillText(String(d.dowFull).toUpperCase(), dx + colDayW / 2, ty + 19)

    ctx.fillStyle = d.isSunday ? '#92400e' : '#64748b'
    ctx.font = `700 11px ${FONT}`
    ctx.fillText(
      `${String(d.dayNum).padStart(2, '0')}/${String(d.monthNum).padStart(2, '0')}`,
      dx + colDayW / 2,
      ty + 37
    )
  })

  const loadX = hx + colNameW + 7 * colDayW
  ctx.strokeStyle = '#e2e8f0'
  ctx.beginPath()
  ctx.moveTo(loadX, ty)
  ctx.lineTo(loadX, ty + theadH)
  ctx.stroke()
  ctx.fillStyle = '#475569'
  ctx.font = `900 11px ${FONT}`
  ctx.textAlign = 'center'
  ctx.fillText('CARGA SEMANAL', loadX + colLoadW / 2, ty + theadH / 2)

  // Linha divisória abaixo do thead
  ctx.strokeStyle = '#cbd5e1'
  ctx.beginPath()
  ctx.moveTo(hx, ty + theadH)
  ctx.lineTo(hx + tableW, ty + theadH)
  ctx.stroke()

  // Linhas dos colaboradores
  rosterNames.forEach((empName, rIdx) => {
    const ry = ty + theadH + rIdx * rowH
    const isOwnerCoverRow =
      ownerSet.has(normalizeKey(empName)) || Boolean(employeeMeta[empName]?.isOwnerCover)

    if (isOwnerCoverRow) {
      ctx.fillStyle = '#fffbeb'
      ctx.fillRect(hx, ry, tableW, rowH)
    } else if (rIdx % 2 === 1) {
      ctx.fillStyle = '#fafbfc'
      ctx.fillRect(hx, ry, tableW, rowH)
    }

    // Subtítulo do perfil
    const codesInWeek = new Set()
    let workCount = 0
    let offCount = 0
    let weekNetMinutes = 0
    weekObj.days.forEach((d) => {
      const c = assignmentsByDateFn(empName, d.dateISO)
      if (c?.code) {
        if (c.code === 'M' || c.code === 'T') codesInWeek.add(c.code)
        if (shiftsMap[c.code]?.isWork) {
          workCount++
          weekNetMinutes += computeShiftNetMinutes(c, shiftsMap)
        } else {
          offCount++
        }
      }
    })
    const autoRole =
      codesInWeek.size > 1 ? 'FLEX' : codesInWeek.has('T') ? 'T' : codesInWeek.has('M') ? 'M' : 'FLEX'
    const roleCode = employeeMeta[empName]?.defaultShift || autoRole
    const roleText = isOwnerCoverRow
      ? '👔 Dono / Cobertura'
      : roleCode === 'FLEX'
      ? '🔄 Curinga (Manhã/Tarde)'
      : roleCode === 'T'
      ? `🌙 Fixa Tarde (${shiftsMap.T?.start || ''})`
      : roleCode === 'P'
      ? '🍞 Padaria'
      : `🌅 Fixa Manhã (${shiftsMap.M?.start || ''})`

    ctx.fillStyle = '#0f172a'
    ctx.font = `900 14px ${FONT}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(empName, hx + 16, ry + 31, colNameW - 26)

    ctx.fillStyle = isOwnerCoverRow ? '#92400e' : '#64748b'
    ctx.font = `700 11px ${FONT}`
    ctx.fillText(roleText, hx + 16, ry + 54, colNameW - 26)

    // 7 células de dias
    weekObj.days.forEach((d, dIdx) => {
      const cx = hx + colNameW + dIdx * colDayW
      if (d.isSunday && !isOwnerCoverRow) {
        ctx.fillStyle = 'rgba(254, 243, 199, 0.25)'
        ctx.fillRect(cx, ry, colDayW, rowH)
      }
      ctx.strokeStyle = '#e2e8f0'
      ctx.beginPath()
      ctx.moveTo(cx, ry)
      ctx.lineTo(cx, ry + rowH)
      ctx.stroke()

      const cell = assignmentsByDateFn(empName, d.dateISO)
      const def = cell?.code ? shiftsMap[cell.code] : null
      const style = (cell?.code && CELL_STYLES[cell.code]) || null

      const cardX = cx + 6
      const cardY = ry + 10
      const cardW = colDayW - 12
      const cardH = rowH - 20

      if (def && style) {
        drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 12)
        ctx.fillStyle = style.fill
        ctx.fill()
        ctx.strokeStyle = style.stroke
        ctx.lineWidth = def.isWork ? 1.2 : 1.8
        ctx.stroke()

        ctx.fillStyle = style.titleColor
        ctx.font = `900 12px ${FONT}`
        ctx.textAlign = 'center'
        ctx.fillText(style.title, cx + colDayW / 2, cardY + 23)

        ctx.fillStyle = style.subColor
        ctx.font = `700 11px ${FONT}`
        const subLine = def.isWork
          ? `${cell.start || def.start} às ${cell.end || def.end}`
          : style.sub || 'Descanso'
        ctx.fillText(subLine, cx + colDayW / 2, cardY + 45)
      } else {
        drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 12)
        ctx.strokeStyle = '#cbd5e1'
        ctx.setLineDash([4, 3])
        ctx.stroke()
        ctx.setLineDash([])
        ctx.fillStyle = '#94a3b8'
        ctx.font = `600 11px ${FONT}`
        ctx.textAlign = 'center'
        ctx.fillText('—', cx + colDayW / 2, cardY + cardH / 2)
      }
    })

    // Coluna Carga da Semana
    ctx.strokeStyle = '#e2e8f0'
    ctx.beginPath()
    ctx.moveTo(loadX, ry)
    ctx.lineTo(loadX, ry + rowH)
    ctx.stroke()

    ctx.fillStyle = '#0f172a'
    ctx.font = `900 15px ${FONT}`
    ctx.textAlign = 'center'
    ctx.fillText(`⏱️ ${formatMinutesDuration(weekNetMinutes)}`, loadX + colLoadW / 2, ry + 26)

    const pillText = isOwnerCoverRow
      ? `Cobertura • ${workCount}d`
      : `${workCount} trab • ${offCount} folga${offCount === 1 ? '' : 's'}`
    drawRoundedRect(ctx, loadX + 12, ry + 45, colLoadW - 24, 24, 8)
    ctx.fillStyle = isOwnerCoverRow ? '#fef3c7' : '#d1fae5'
    ctx.fill()
    ctx.fillStyle = isOwnerCoverRow ? '#92400e' : '#065f46'
    ctx.font = `800 11px ${FONT}`
    ctx.fillText(pillText, loadX + colLoadW / 2, ry + 57)

    // Linha horizontal separadora
    ctx.strokeStyle = '#e2e8f0'
    ctx.beginPath()
    ctx.moveTo(hx, ry + rowH)
    ctx.lineTo(hx + tableW, ry + rowH)
    ctx.stroke()
  })

  // Rodapé escuro (Pessoas Trabalhando)
  const fy = ty + theadH + rowsCount * rowH
  ctx.fillStyle = '#0f172a'
  ctx.fillRect(hx, fy, tableW, tfootH)

  ctx.fillStyle = '#c7d2fe'
  ctx.font = `900 12px ${FONT}`
  ctx.textAlign = 'left'
  ctx.fillText('👥 PESSOAS NA LOJA', hx + 16, fy + tfootH / 2)

  weekObj.days.forEach((d, dIdx) => {
    const dx = hx + colNameW + dIdx * colDayW
    let working = 0
    let off = 0
    let mCount = 0
    let tCount = 0
    let dmCount = 0
    rosterNames.forEach((emp) => {
      const c = assignmentsByDateFn(emp, d.dateISO)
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

    ctx.strokeStyle = '#1e293b'
    ctx.beginPath()
    ctx.moveTo(dx, fy)
    ctx.lineTo(dx, fy + tfootH)
    ctx.stroke()

    ctx.fillStyle = '#6ee7b7'
    ctx.font = `900 12px ${FONT}`
    ctx.textAlign = 'center'
    ctx.fillText(`${working} trabalhando`, dx + colDayW / 2, fy + 20)

    ctx.fillStyle = '#cbd5e1'
    ctx.font = `700 10px ${FONT}`
    const breakdown =
      dmCount > 0 ? `☀️ ${dmCount} até ${sundayCloseTime}` : `🌅 ${mCount} Manhã • 🌙 ${tCount} Tarde`
    ctx.fillText(breakdown, dx + colDayW / 2, fy + 38)

    ctx.fillStyle = '#94a3b8'
    ctx.font = `600 10px ${FONT}`
    ctx.fillText(`(${off} folga${off === 1 ? '' : 's'})`, dx + colDayW / 2, fy + 53)
  })

  ctx.strokeStyle = '#1e293b'
  ctx.beginPath()
  ctx.moveTo(loadX, fy)
  ctx.lineTo(loadX, fy + tfootH)
  ctx.stroke()
  ctx.fillStyle = '#6ee7b7'
  ctx.font = `800 11px ${FONT}`
  ctx.textAlign = 'center'
  ctx.fillText(`Teto CLT: ${weeklyHoursCap}h`, loadX + colLoadW / 2, fy + tfootH / 2)

  ctx.restore()

  // Borda externa da tabela
  drawRoundedRect(ctx, hx, ty, tableW, totalTableH, 16)
  ctx.strokeStyle = '#cbd5e1'
  ctx.lineWidth = 1.5
  ctx.stroke()

  // Rodapé informativo
  const ly = ty + totalTableH + 14
  ctx.fillStyle = '#475569'
  ctx.font = `700 11px ${FONT}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(
    `🌅 Manhã: ${shiftsMap.M?.start}–${shiftsMap.M?.end}   •   🌙 Tarde: ${shiftsMap.T?.start}–${shiftsMap.T?.end}   •   🏖️ Folga 5x2`,
    hx + 6,
    ly + 14
  )
  ctx.fillStyle = '#94a3b8'
  ctx.textAlign = 'right'
  ctx.fillText(`Gerado em ${new Date().toLocaleDateString('pt-BR')}`, hx + tableW - 6, ly + 14)

  return canvasToPngBlob(canvas)
}

function renderMonthGridImageBlob({
  storeName,
  monthLabel,
  monthDays,
  rosterNames,
  assignmentsByDateFn,
  shiftsMap,
  employeeMeta,
  ownerSet,
  storeCloseTime,
  sundayMode,
  sundayCloseTime
}) {
  const normalizeKey = (s) =>
    String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase()

  const scale = 2
  const pad = 24
  const colNameW = 160
  const colDayW = 36
  const tableW = colNameW + monthDays.length * colDayW
  const width = tableW + pad * 2
  const headerH = 74
  const theadH = 44
  const rowH = 42
  const height = pad + headerH + 12 + theadH + Math.max(1, rosterNames.length) * rowH + pad

  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)

  const FONT = 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif'
  ctx.fillStyle = '#f8fafc'
  ctx.fillRect(0, 0, width, height)

  drawRoundedRect(ctx, pad, pad, tableW, headerH, 14)
  ctx.fillStyle = '#1e1b4b'
  ctx.fill()

  ctx.fillStyle = '#ffffff'
  ctx.font = `900 18px ${FONT}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(`📅 ESCALA MENSAL 5x2 — ${String(storeName).toUpperCase()} (${monthLabel})`, pad + 18, pad + 26)

  ctx.fillStyle = '#c7d2fe'
  ctx.font = `700 12px ${FONT}`
  ctx.fillText(
    sundayMode === 'until_15'
      ? `Seg–Sáb 05:40 às ${storeCloseTime} • Domingo até ${sundayCloseTime}`
      : `Funcionamento 05:40 às ${storeCloseTime} (Dom a Dom)`,
    pad + 18,
    pad + 50
  )

  const ty = pad + headerH + 12
  const totalH = theadH + Math.max(1, rosterNames.length) * rowH
  ctx.save()
  drawRoundedRect(ctx, pad, ty, tableW, totalH, 14)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.clip()

  ctx.fillStyle = '#f1f5f9'
  ctx.fillRect(pad, ty, tableW, theadH)
  ctx.fillStyle = '#334155'
  ctx.font = `900 11px ${FONT}`
  ctx.textAlign = 'left'
  ctx.fillText('FUNCIONÁRIO', pad + 12, ty + theadH / 2)

  monthDays.forEach((d, idx) => {
    const dx = pad + colNameW + idx * colDayW
    if (d.isSunday) {
      ctx.fillStyle = '#fef3c7'
      ctx.fillRect(dx, ty, colDayW, theadH)
    }
    ctx.strokeStyle = '#e2e8f0'
    ctx.beginPath()
    ctx.moveTo(dx, ty)
    ctx.lineTo(dx, ty + theadH)
    ctx.stroke()

    ctx.fillStyle = d.isSunday ? '#92400e' : '#64748b'
    ctx.font = `800 9px ${FONT}`
    ctx.textAlign = 'center'
    ctx.fillText(String(d.dowShort).toUpperCase(), dx + colDayW / 2, ty + 14)

    ctx.fillStyle = d.isSunday ? '#78350f' : '#0f172a'
    ctx.font = `900 11px ${FONT}`
    ctx.fillText(String(d.dayNum).padStart(2, '0'), dx + colDayW / 2, ty + 30)
  })

  rosterNames.forEach((empName, rIdx) => {
    const ry = ty + theadH + rIdx * rowH
    const isOwner = ownerSet.has(normalizeKey(empName)) || Boolean(employeeMeta[empName]?.isOwnerCover)
    if (isOwner) {
      ctx.fillStyle = '#fffbeb'
      ctx.fillRect(pad, ry, tableW, rowH)
    } else if (rIdx % 2 === 1) {
      ctx.fillStyle = '#f8fafc'
      ctx.fillRect(pad, ry, tableW, rowH)
    }

    ctx.strokeStyle = '#e2e8f0'
    ctx.beginPath()
    ctx.moveTo(pad, ry)
    ctx.lineTo(pad + tableW, ry)
    ctx.stroke()

    ctx.fillStyle = '#0f172a'
    ctx.font = `900 12px ${FONT}`
    ctx.textAlign = 'left'
    ctx.fillText(empName, pad + 12, ry + rowH / 2, colNameW - 18)

    monthDays.forEach((d, cIdx) => {
      const dx = pad + colNameW + cIdx * colDayW
      ctx.strokeStyle = '#f1f5f9'
      ctx.beginPath()
      ctx.moveTo(dx, ry)
      ctx.lineTo(dx, ry + rowH)
      ctx.stroke()

      const c = assignmentsByDateFn(empName, d.dateISO)
      const def = c?.code ? shiftsMap[c.code] : null
      if (!def) return
      const isWork = def.isWork
      drawRoundedRect(ctx, dx + 3, ry + 5, colDayW - 6, rowH - 10, 6)
      ctx.fillStyle = isWork ? (c.code === 'T' ? '#ede9fe' : c.code === 'DM' ? '#ffedd5' : '#e0f2fe') : '#d1fae5'
      ctx.fill()
      ctx.fillStyle = isWork ? '#1e293b' : '#065f46'
      ctx.font = `900 10px ${FONT}`
      ctx.textAlign = 'center'
      ctx.fillText(isWork ? (c.code === 'T' ? 'T' : c.code === 'DM' ? 'D' : 'M') : 'F', dx + colDayW / 2, ry + rowH / 2)
    })
  })

  ctx.restore()
  drawRoundedRect(ctx, pad, ty, tableW, totalH, 14)
  ctx.strokeStyle = '#cbd5e1'
  ctx.lineWidth = 1.5
  ctx.stroke()

  return canvasToPngBlob(canvas)
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Falha ao gerar imagem PNG da escala.'))
    }, 'image/png', 1.0)
  })
}
