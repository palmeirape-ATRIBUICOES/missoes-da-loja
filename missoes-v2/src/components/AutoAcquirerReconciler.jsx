import { useEffect, useRef } from 'react'
import { useAuth } from '../hooks/useAuth'

const API_ACQUIRERS_URL = 'https://missoes-da-loja.vercel.app/api/acquirers'

export async function triggerAcquirerAutoReconcile(storeId, lookbackDays = 5) {
  if (!storeId) return null
  const emit = (patch) => {
    try {
      window.__mdlAcquirerSync = { ...(window.__mdlAcquirerSync || {}), [storeId]: patch }
      window.dispatchEvent(new CustomEvent('mdl_acquirer_sync_update', { detail: { storeId, ...patch } }))
    } catch {}
  }

  emit({ syncing: true, atMs: Date.now() })
  try {
    const resp = await fetch(API_ACQUIRERS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'auto_reconcile',
        storeId,
        lookbackDays
      })
    })
    const json = await resp.json()
    emit({
      syncing: false,
      result: json,
      atMs: Date.now()
    })
    return json
  } catch (err) {
    emit({
      syncing: false,
      error: err.message || 'Falha de rede na conciliação',
      atMs: Date.now()
    })
    return null
  }
}

export default function AutoAcquirerReconciler() {
  const { storeId, isManager } = useAuth()
  const lastRunRef = useRef(0)

  useEffect(() => {
    if (!isManager || !storeId) return

    // 1) Concilia imediatamente no exato momento em que o gestor entra no sistema (ou troca de loja)
    lastRunRef.current = Date.now()
    triggerAcquirerAutoReconcile(storeId, 5)

    // 2) Se voltar para a aba/app no celular ou PC após > 2 minutos, faz refresh automático silencioso
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRunRef.current > 120000) {
        lastRunRef.current = Date.now()
        triggerAcquirerAutoReconcile(storeId, 3)
      }
    }

    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [storeId, isManager])

  return null
}
