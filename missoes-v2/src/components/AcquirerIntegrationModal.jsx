import { useState, useEffect } from 'react'
import toast from 'react-hot-toast'
import { formatCurrency } from '../utils/constants'
import { formatDateBR, parseMoneyInput } from '../utils/financeUtils'
import { compressImageFileToDataUrl } from '../utils/productImageSearch'

const API_ACQUIRERS_URL = 'https://missoes-da-loja.vercel.app/api/acquirers'

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100
}

function classifyCsvModality(text = '') {
  const s = String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  if (/\bpix\b/.test(s)) return 'pix'
  if (/voucher|beneficio|refeicao|alimentacao|alelo|sodexo|pluxee|ticket|\bvr\b|\bben\b/.test(s)) return 'voucher'
  if (/debit|debito|maestro|electron/.test(s)) return 'debito'
  return 'credito'
}

function normalizeCsvDate(raw = '', fallbackDate = '') {
  const s = String(raw).trim()
  const br = s.match(/(\d{2})\/(\d{2})\/(\d{4})/)
  if (br) return `${br[3]}-${br[2]}-${br[1]}`
  const iso = s.match(/(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  return fallbackDate
}

// Parser Universal de Planilhas CSV exportadas do Portal Rede (meu.userede.com.br) e Portal Stone (conta.stone.com.br)
export function parseAcquirerCsvReport(csvText = '', fallbackDate = '') {
  const lines = String(csvText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)

  if (lines.length < 2) return []

  // Localiza a linha real de cabeçalho (alguns relatórios da Rede trazem linhas de título no topo)
  let headerIdx = 0
  for (let i = 0; i < Math.min(lines.length, 12); i++) {
    const low = lines[i].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    if ((low.includes('data') || low.includes('venda')) && (low.includes('valor') || low.includes('bruto') || low.includes('modalidade') || low.includes('produto'))) {
      headerIdx = i
      break
    }
  }

  const headerLine = lines[headerIdx]
  const sep = (headerLine.match(/;/g) || []).length >= (headerLine.match(/,/g) || []).length ? ';' : ','

  const splitRow = (row) => {
    const out = []
    let cur = ''
    let inQuotes = false
    for (let i = 0; i < row.length; i++) {
      const ch = row[i]
      if (ch === '"') {
        inQuotes = !inQuotes
      } else if (ch === sep && !inQuotes) {
        out.push(cur.trim())
        cur = ''
      } else {
        cur += ch
      }
    }
    out.push(cur.trim())
    return out
  }

  const headers = splitRow(headerLine).map(h =>
    h.replace(/^"|"$/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  )

  const findCol = (patterns) => headers.findIndex(h => patterns.some(rx => rx.test(h)))

  const colDate = findCol([/^data\s*(da\s*venda|de\s*venda|transacao|hora)?$/, /data.*venda/, /^data$/])
  const colModality = findCol([/modalidade/, /tipo.*(produto|captura|pagamento|transacao)/, /^produto$/, /forma.*pagamento/])
  const colBrand = findCol([/bandeira/, /arranjo/])
  const colStatus = findCol([/^status/, /situacao/, /estado/])
  const colGross = findCol([/valor.*bruto/, /valor.*venda/, /valor.*original/, /^valor$/])
  const colNet = findCol([/valor.*liquido/])
  const colFee = findCol([/desconto|taxa|mdr|tarifa/])

  if (colGross === -1 && colNet === -1) return []

  const byDate = {}
  for (let r = headerIdx + 1; r < lines.length; r++) {
    const cols = splitRow(lines[r])
    if (cols.length < 2) continue

    if (colStatus >= 0) {
      const st = String(cols[colStatus] || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      if (/cancel|negad|recusad|estorn|desfeit|rejeit/.test(st)) continue
    }

    const gross = colGross >= 0 ? parseMoneyInput(cols[colGross]) : 0
    const netRaw = colNet >= 0 ? parseMoneyInput(cols[colNet]) : 0
    const feeRaw = colFee >= 0 ? Math.abs(parseMoneyInput(cols[colFee])) : 0

    const finalGross = gross > 0 ? gross : netRaw
    if (finalGross <= 0) continue

    const finalNet = netRaw > 0 ? netRaw : Math.max(0, round2(finalGross - feeRaw))
    const finalFee = round2(Math.max(0, finalGross - finalNet))

    const dt = colDate >= 0 ? normalizeCsvDate(cols[colDate], fallbackDate) : fallbackDate
    if (!dt) continue

    const modStr = `${colModality >= 0 ? cols[colModality] : ''} ${colBrand >= 0 ? cols[colBrand] : ''}`
    const bucket = classifyCsvModality(modStr)

    if (!byDate[dt]) {
      byDate[dt] = {
        date: dt,
        gross: { credito: 0, debito: 0, voucher: 0, pix: 0 },
        net: { credito: 0, debito: 0, voucher: 0, pix: 0 },
        grossTotal: 0,
        feeTotal: 0,
        netTotal: 0,
        txCount: 0
      }
    }

    byDate[dt].gross[bucket] = round2(byDate[dt].gross[bucket] + finalGross)
    byDate[dt].net[bucket] = round2(byDate[dt].net[bucket] + finalNet)
    byDate[dt].grossTotal = round2(byDate[dt].grossTotal + finalGross)
    byDate[dt].feeTotal = round2(byDate[dt].feeTotal + finalFee)
    byDate[dt].netTotal = round2(byDate[dt].netTotal + finalNet)
    byDate[dt].txCount += 1
  }

  return Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date))
}

export default function AcquirerIntegrationModal({
  isOpen,
  onClose,
  storeId,
  storeName,
  selectedDate,
  onApplyImportedDays
}) {
  const storageKey = `mdl_acquirer_cfg_${storeId}`

  const [tab, setTab] = useState('stone_api') // 'stone_api' | 'rede_api' | 'instant_import'
  const [redePv, setRedePv] = useState('')
  const [stoneCode, setStoneCode] = useState('')
  const [stoneSecretKey, setStoneSecretKey] = useState('')
  const [serverHasStoneKey, setServerHasStoneKey] = useState(true)
  const [valueMode, setValueMode] = useState('gross') // 'gross' (Valor Bruto) | 'net' (Valor Líquido já sem taxa)
  const [mergeMode, setMergeMode] = useState('add') // 'add' (Somar às outras maquininhas) | 'replace' (Substituir dia)

  const [redeHealth, setRedeHealth] = useState(null)
  const [testingRede, setTestingRede] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [readingPhoto, setReadingPhoto] = useState(false)
  const [previewDays, setPreviewDays] = useState([])
  const [previewSource, setPreviewSource] = useState('')
  const [infoBanner, setInfoBanner] = useState('')
  const [copiedEmail, setCopiedEmail] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}')
      if (saved.redePv) setRedePv(saved.redePv)
      if (saved.stoneCode) setStoneCode(saved.stoneCode)
      if (saved.stoneSecretKey) setStoneSecretKey(saved.stoneSecretKey)
      if (saved.valueMode) setValueMode(saved.valueMode)
    } catch {}
    checkServerRedeStatus()
  }, [isOpen, storageKey])

  function saveLocalConfig(next = {}) {
    try {
      const cur = JSON.parse(localStorage.getItem(storageKey) || '{}')
      localStorage.setItem(storageKey, JSON.stringify({ ...cur, redePv, stoneCode, stoneSecretKey, valueMode, ...next }))
    } catch {}
  }

  async function checkServerRedeStatus() {
    setTestingRede(true)
    try {
      const [r1, rCfg] = await Promise.all([
        fetch(`${API_ACQUIRERS_URL}?testRede=1&storeId=${encodeURIComponent(storeId)}&_t=${Date.now()}`),
        fetch(API_ACQUIRERS_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'get_config', storeId })
        })
      ])
      const j1 = await r1.json()
      const jCfg = await rCfg.json()
      setRedeHealth(j1)
      if (typeof jCfg.hasStoneCredentials === 'boolean') {
        setServerHasStoneKey(jCfg.hasStoneCredentials)
      }
      if (jCfg?.config) {
        if (jCfg.config.stoneCode) setStoneCode(jCfg.config.stoneCode)
        if (jCfg.config.redePv) setRedePv(jCfg.config.redePv)
        if (jCfg.config.valueMode) setValueMode(jCfg.config.valueMode)
      }
    } catch {
      setRedeHealth(null)
    } finally {
      setTestingRede(false)
    }
  }

  async function persistCloudIdentifiers(nextStoneCode, nextRedePv, nextMode = valueMode) {
    try {
      await fetch(API_ACQUIRERS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_config',
          storeId,
          stoneCode: nextStoneCode ?? stoneCode,
          redePv: nextRedePv ?? redePv,
          valueMode: nextMode
        })
      })
    } catch {}
  }

  async function handleSyncRede() {
    const cleanPv = redePv.replace(/\D/g, '')
    if (!cleanPv) {
      toast.error(`Digite o Número PV (Filiação da maquininha Rede) da unidade ${storeName}.`)
      return
    }
    saveLocalConfig({ redePv: cleanPv })
    persistCloudIdentifiers(stoneCode, cleanPv, valueMode)
    setSyncing(true)
    setInfoBanner('')
    try {
      const r = await fetch(API_ACQUIRERS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sync_rede',
          storeId,
          pv: cleanPv,
          startDate: selectedDate,
          endDate: selectedDate
        })
      })
      const j = await r.json()
      if (!j.ok) {
        if (j.needsProductionUpgrade) {
          setInfoBanner(j.message)
          toast('Chave de Sandbox validada! Falta apenas a Rede liberar Produção para o seu PV.', { icon: '🔑' })
          return
        }
        throw new Error(j.error || 'Não foi possível consultar a Rede.')
      }
      if (!j.days || j.days.length === 0) {
        toast('Nenhuma venda encontrada na Rede para esta data.', { icon: 'ℹ️' })
        return
      }
      setPreviewDays(j.days)
      setPreviewSource(`API Oficial Rede (PV ${cleanPv})`)
      toast.success(`${j.totalTransactions} venda(s) carregadas da Rede!`)
    } catch (err) {
      toast.error(err.message || 'Erro ao sincronizar com a Rede.')
    } finally {
      setSyncing(false)
    }
  }

  async function handleSyncStone() {
    const cleanStone = stoneCode.replace(/\D/g, '')
    if (!cleanStone) {
      toast.error(`Digite os 9 dígitos do Stone Code da unidade ${storeName}.`)
      return
    }
    if (!serverHasStoneKey && !stoneSecretKey.trim()) {
      toast.error('Informe a Chave de Conciliação Stone (sk_...).')
      return
    }
    saveLocalConfig({ stoneCode: cleanStone, stoneSecretKey: stoneSecretKey.trim() })
    persistCloudIdentifiers(cleanStone, redePv, valueMode)
    setSyncing(true)
    try {
      const r = await fetch(API_ACQUIRERS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sync_stone',
          storeId,
          stoneCode: cleanStone,
          stoneSecretKey: stoneSecretKey.trim(),
          startDate: selectedDate,
          endDate: selectedDate
        })
      })
      const j = await r.json()
      if (!j.ok) throw new Error(j.error || 'Erro ao consultar Stone.')
      if (!j.days || j.days.length === 0) {
        toast(j.note || 'Nenhuma venda fechada na conciliação Stone para esta data.', { icon: 'ℹ️', duration: 4500 })
        return
      }
      setPreviewDays(j.days)
      setPreviewSource(`API Conciliação Stone (${cleanStone})`)
      toast.success(`${j.totalTransactions} venda(s) carregadas da Stone!`)
    } catch (err) {
      toast.error(err.message || 'Erro na API Stone.')
    } finally {
      setSyncing(false)
    }
  }

  async function handleCsvUpload(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    try {
      const buffer = await file.arrayBuffer()
      let text = new TextDecoder('utf-8').decode(buffer)
      if (text.includes('\uFFFD')) {
        text = new TextDecoder('iso-8859-1').decode(buffer)
      }
      const days = parseAcquirerCsvReport(text, selectedDate)
      if (days.length === 0) {
        toast.error('Não identifiquei colunas de vendas neste arquivo. Exporte em formato .CSV no portal da Rede ou da Stone.')
        return
      }
      setPreviewDays(days)
      setPreviewSource(`Relatório CSV (${file.name})`)
      toast.success(`${days.length} dia(s) lidos da planilha com sucesso!`)
    } catch (err) {
      toast.error('Erro ao ler planilha: ' + (err.message || ''))
    }
  }

  async function handleSlipPhotoUpload(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setReadingPhoto(true)
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 1100, 0.84)
      const r = await fetch(API_ACQUIRERS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'parse_slip',
          imageBase64: dataUrl,
          mimeType: 'image/jpeg'
        })
      })
      const j = await r.json()
      if (!j.ok) throw new Error(j.error || 'Não consegui ler a foto.')
      const grossSum = round2(j.credito + j.debito + j.voucher + j.pix)
      if (grossSum <= 0) {
        toast.error('Não identifiquei valores na foto. Tire de perto focando nos totais da filipeta.')
        return
      }
      const netFactor = j.feeTotal > 0 && grossSum > j.feeTotal ? (grossSum - j.feeTotal) / grossSum : 1
      setPreviewDays([
        {
          date: j.date || selectedDate,
          gross: { credito: j.credito, debito: j.debito, voucher: j.voucher, pix: j.pix },
          net: {
            credito: round2(j.credito * netFactor),
            debito: round2(j.debito * netFactor),
            voucher: round2(j.voucher * netFactor),
            pix: round2(j.pix * netFactor)
          },
          grossTotal: grossSum,
          feeTotal: j.feeTotal || 0,
          netTotal: round2(grossSum - (j.feeTotal || 0)),
          txCount: 1
        }
      ])
      setPreviewSource(`Foto ${j.acquirer} (${j.summary || 'Fechamento'})`)
      toast.success(`Valores extraídos da ${j.acquirer}! Confira abaixo e clique em Lançar no Caixa.`)
    } catch (err) {
      toast.error(err.message || 'Falha ao ler foto da filipeta.')
    } finally {
      setReadingPhoto(false)
    }
  }

  async function handleConfirmApply() {
    if (previewDays.length === 0) return
    saveLocalConfig({ valueMode })
    await onApplyImportedDays({
      days: previewDays,
      valueMode,
      mergeMode,
      sourceLabel: previewSource
    })
    setPreviewDays([])
    onClose()
  }

  async function handleRequestRedeOptIn() {
    const cleanPv = redePv.replace(/\D/g, '')
    if (!cleanPv) {
      toast.error(`Informe o Número PV da Rede da unidade ${storeName}.`)
      return
    }
    setSyncing(true)
    try {
      const r = await fetch(API_ACQUIRERS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'rede_optin',
          storeId,
          pv: cleanPv
        })
      })
      const j = await r.json()
      if (!j.ok) {
        setInfoBanner(j.message || j.error || 'Aguardando chaves de Produção da Rede.')
        toast(j.message || j.error || 'Aguardando chaves de Produção.', { icon: '🔑', duration: 5000 })
        return
      }
      setInfoBanner(j.message)
      toast.success(j.message, { duration: 6000 })
    } catch (err) {
      toast.error(err.message || 'Erro ao solicitar Opt-in.')
    } finally {
      setSyncing(false)
    }
  }

  function copyRedeProductionEmail() {
    const emailBody = [
      'Olá, Silmara / Equipe Rede! (Ref. Atend: 01077355 | CRM: 0581297)',
      '',
      'Já concluí os testes das APIs em ambiente de Sandbox e envio abaixo todos os dados solicitados na 2ª Etapa para liberação das Credenciais de Produção:',
      '',
      '• Nome da Empresa/Organização: MANA PANIFICADORA',
      '• CNPJ da Empresa/Organização: 31.269.546/0001-76',
      `• Nº PV Rede do Estabelecimento: ${redePv || '100836682'}`,
      '• E-mail da Empresa/Organização: thiagopalmeira@live.com',
      '• Telefone da Empresa/Organização: (21) 96442-2488',
      '• Segmento da Empresa/Organização: Estabelecimento Comercial Próprio / Varejo Alimentício (conciliação em sistema próprio)',
      '• Seu nome: Thiago Palmeira',
      '• Seu e-mail: thiagopalmeira@live.com',
      '• API(s) que deseja acessar: API Gestão de Acessos e API Gestão de Vendas',
      '• E-mail utilizado no login do Portal do Desenvolvedor: thiagopalmeira@live.com',
      '',
      'Aguardo as credenciais de produção para realizar o Opt-in no portal. Muito obrigado!'
    ].join('\n')
    navigator.clipboard?.writeText(emailBody)
    setCopiedEmail(true)
    toast.success('Resposta completa copiada! Basta responder o e-mail da Silmara.')
    setTimeout(() => setCopiedEmail(false), 3000)
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden my-auto">
        {/* Cabeçalho */}
        <div className="bg-gradient-to-r from-orange-600 via-amber-600 to-emerald-600 text-white px-5 py-4 flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-extrabold text-base sm:text-lg">
                💳 Integração Maquininhas Stone & Rede
              </h3>
              <span className="text-[11px] font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-black/25">
                🔒 Unidade: {storeName}
              </span>
            </div>
            <p className="text-xs text-white/90 mt-0.5">
              Puxe vendas via API Oficial, Foto da Filipeta de Fechamento ou Planilha CSV (soma Stone + Rede automaticamente!)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/20 hover:bg-white/30 text-white font-bold flex items-center justify-center cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {/* Abas */}
          <div className="grid grid-cols-3 gap-2 bg-slate-100 p-1 rounded-2xl">
            <button
              type="button"
              onClick={() => setTab('rede_api')}
              className={`py-2 px-2 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                tab === 'rede_api' ? 'bg-orange-600 text-white shadow-xs' : 'text-slate-700 hover:bg-white'
              }`}
            >
              🟠 API Rede Itaú
            </button>
            <button
              type="button"
              onClick={() => setTab('instant_import')}
              className={`py-2 px-2 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                tab === 'instant_import' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-700 hover:bg-white'
              }`}
            >
              📸 Foto Filipeta / CSV
            </button>
            <button
              type="button"
              onClick={() => setTab('stone_api')}
              className={`py-2 px-2 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                tab === 'stone_api' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-700 hover:bg-white'
              }`}
            >
              💚 API Stone
            </button>
          </div>

          {/* ABA 1: API REDE */}
          {tab === 'rede_api' && (
            <div className="space-y-3.5">
              <div className="p-3.5 rounded-2xl bg-orange-50 border border-orange-200 flex items-center justify-between gap-3 flex-wrap">
                <div className="text-xs text-orange-950 space-y-0.5">
                  <div className="font-extrabold flex items-center gap-1.5">
                    <span>Status Servidor Rede ("Missoes da Loja"):</span>
                    {testingRede ? (
                      <span className="text-slate-500">Verificando...</span>
                    ) : redeHealth?.ok ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold">
                        ✅ Conectado ({redeHealth.environment === 'production' ? 'Produção Real' : 'Homologado Sandbox'})
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                        Aguardando chave na Vercel
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-orange-800">
                    Escopo OAuth2 ativo: <code className="font-mono bg-white/80 px-1 rounded">merchant-statement (Gestão de Vendas)</code>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={checkServerRedeStatus}
                  className="px-3 py-1.5 rounded-xl bg-white border border-orange-300 text-orange-800 text-xs font-bold cursor-pointer"
                >
                  🔄 Testar Conexão
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-7">
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Nº PV (Filiação Rede) exclusivo de {storeName} *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Ex: 123456789 (aparece no topo do comprovante Rede)"
                    value={redePv}
                    onChange={e => setRedePv(e.target.value)}
                    className="input text-sm font-extrabold"
                  />
                </div>
                <div className="sm:col-span-5">
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={handleSyncRede}
                    className="w-full py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-extrabold text-xs sm:text-sm shadow cursor-pointer transition"
                  >
                    {syncing ? '⏳ Buscando na Rede...' : `⚡ Puxar Vendas (${formatDateBR(selectedDate).slice(0, 5)})`}
                  </button>
                </div>
              </div>

              {redeHealth?.environment === 'production' && (
                <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 space-y-2">
                  <div className="font-extrabold">
                    🔓 Etapa Única de Opt-in (Exigida pela Rede na 1ª vez em Produção):
                  </div>
                  <p className="text-indigo-900">
                    Clique abaixo para enviar o pedido de Opt-in para o PV <strong>{redePv || '100836682'}</strong>. Depois (em até 1h), entre no Portal Rede → <em>Ícone da Loja → Minha Rede → PV {redePv || '100836682'} → Conciliação → Compartilhar</em>.
                  </p>
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={handleRequestRedeOptIn}
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs cursor-pointer"
                  >
                    🔓 Enviar Solicitação de Opt-in ao PV {redePv || '100836682'}
                  </button>
                </div>
              )}

              {redeHealth?.environment === 'sandbox' && (
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2">
                  <div className="font-extrabold">
                    📬 Resposta pronta para o atendimento da Silmara (Atend: 01077355):
                  </div>
                  <p className="text-amber-900">
                    A Rede pediu os 9 itens cadastrais + incluir a <strong>API Gestão de Acessos</strong> junto com a <strong>API Gestão de Vendas</strong>. Clique abaixo para copiar a resposta 100% preenchida e responda o e-mail dela!
                  </p>
                  {infoBanner && (
                    <div className="p-2.5 rounded-xl bg-white border border-amber-300 text-amber-900 font-semibold">
                      {infoBanner}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={copyRedeProductionEmail}
                    className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs cursor-pointer"
                  >
                    {copiedEmail ? '✅ Resposta Copiada!' : '📋 Copiar Resposta Preenchida para a Rede'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ABA 2: FOTO FILIPETA OU PLANILHA CSV (STONE & REDE IMEDIATO) */}
          {tab === 'instant_import' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Card Foto Filipeta */}
                <label className="p-4 rounded-2xl border-2 border-dashed border-indigo-300 bg-indigo-50/60 hover:bg-indigo-50 cursor-pointer flex flex-col items-center text-center gap-2 transition">
                  <span className="text-3xl">{readingPhoto ? '⏳' : '📸'}</span>
                  <div className="font-extrabold text-sm text-indigo-950">
                    {readingPhoto ? 'Lendo Filipeta com IA...' : 'Foto da Filipeta / Print do App'}
                  </div>
                  <p className="text-[11px] text-indigo-800">
                    Tire foto do papelzinho de <strong>Fechamento da Stone ou Rede</strong> (ou print da tela do app no celular)
                  </p>
                  <span className="mt-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">
                    Enviar Foto / Tirar Agora
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={readingPhoto}
                    onChange={handleSlipPhotoUpload}
                    className="hidden"
                  />
                </label>

                {/* Card Planilha CSV */}
                <label className="p-4 rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/60 hover:bg-emerald-50 cursor-pointer flex flex-col items-center text-center gap-2 transition">
                  <span className="text-3xl">📊</span>
                  <div className="font-extrabold text-sm text-emerald-950">
                    Planilha CSV Stone ou Rede
                  </div>
                  <p className="text-[11px] text-emerald-800">
                    Baixe o relatório de vendas em <strong>.CSV</strong> no portal <em>meu.userede.com.br</em> ou <em>conta.stone.com.br</em> (importa 1 dia ou o mês todo!)
                  </p>
                  <span className="mt-1 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold">
                    Selecionar Arquivo .CSV
                  </span>
                  <input
                    type="file"
                    accept=".csv,.txt,text/csv"
                    onChange={handleCsvUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          )}

          {/* ABA 3: API STONE */}
          {tab === 'stone_api' && (
            <div className="space-y-3.5">
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1">
                <div className="font-extrabold flex items-center gap-2 flex-wrap">
                  <span>💚 API Oficial de Conciliação Stone v2</span>
                  {serverHasStoneKey && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-200 text-emerald-900 text-[11px] font-extrabold">
                      ✅ Chave Produção Ativa ("missoes")
                    </span>
                  )}
                </div>
                <p className="text-emerald-800">
                  Sua chave oficial da Stone já está salva na nuvem! Basta informar o <strong>Stone Code (9 dígitos)</strong> da unidade <strong>{storeName}</strong> abaixo e clicar em Puxar Vendas.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Stone Code exclusivo de {storeName} *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="9 dígitos (ex: 123456789)"
                    value={stoneCode}
                    onChange={e => setStoneCode(e.target.value)}
                    className="input text-sm font-extrabold"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Chave Extra desta Loja (opcional se tiver outro login)
                  </label>
                  <input
                    type="password"
                    placeholder={serverHasStoneKey ? 'Usando chave "missoes" da Vercel ✓' : 'sk_...'}
                    value={stoneSecretKey}
                    onChange={e => setStoneSecretKey(e.target.value)}
                    className="input text-sm font-mono"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={syncing}
                onClick={handleSyncStone}
                className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm shadow cursor-pointer transition"
              >
                {syncing ? '⏳ Consultando Conciliação Stone...' : `⚡ Puxar Vendas Stone (${formatDateBR(selectedDate).slice(0, 5)})`}
              </button>
            </div>
          )}

          {/* PRÉVIA DOS VALORES ENCONTRADOS ANTES DE GRAVAR NO CAIXA */}
          {previewDays.length > 0 && (
            <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="text-[11px] uppercase font-bold text-emerald-400">
                    ✅ Pronto para Lançar em {storeName} • {previewSource}
                  </div>
                  <div className="text-sm font-extrabold">
                    {previewDays.length} dia(s) identificado(s)
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <select
                    value={valueMode}
                    onChange={e => setValueMode(e.target.value)}
                    className="rounded-lg bg-slate-800 border border-slate-700 text-white text-xs font-bold px-2.5 py-1.5"
                  >
                    <option value="gross">Lançar Valor Bruto</option>
                    <option value="net">Lançar Valor Líquido (já sem taxa)</option>
                  </select>
                  <select
                    value={mergeMode}
                    onChange={e => setMergeMode(e.target.value)}
                    className="rounded-lg bg-slate-800 border border-slate-700 text-white text-xs font-bold px-2.5 py-1.5"
                  >
                    <option value="add">Somar ao que já tem no dia</option>
                    <option value="replace">Substituir cartões do dia</option>
                  </select>
                </div>
              </div>

              <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                {previewDays.map(d => {
                  const bucket = valueMode === 'net' ? d.net : d.gross
                  const total = valueMode === 'net' ? d.netTotal : d.grossTotal
                  return (
                    <div key={d.date} className="p-2.5 rounded-xl bg-slate-800/90 border border-slate-700 text-xs space-y-1">
                      <div className="flex items-center justify-between font-extrabold">
                        <span>📅 {formatDateBR(d.date)}</span>
                        <span className="text-emerald-400">{formatCurrency(total)}</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] text-slate-300">
                        <span>💳 Créd: <strong>{formatCurrency(bucket.credito)}</strong></span>
                        <span>🏧 Déb: <strong>{formatCurrency(bucket.debito)}</strong></span>
                        <span>🎫 Vouch: <strong>{formatCurrency(bucket.voucher)}</strong></span>
                        <span>⚡ Pix: <strong>{formatCurrency(bucket.pix)}</strong></span>
                      </div>
                      {d.feeTotal > 0 && (
                        <div className="text-[10px] text-amber-300">
                          Taxa descontada pela maquininha: -{formatCurrency(d.feeTotal)} (Líquido: {formatCurrency(d.netTotal)})
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              <button
                type="button"
                onClick={handleConfirmApply}
                className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm cursor-pointer transition"
              >
                🚀 Gravar Automaticamente no Caixa de {storeName}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
