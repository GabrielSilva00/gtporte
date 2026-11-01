import { useEffect, useState } from 'react'
import { CloudOff, UploadCloud } from 'lucide-react'
import { useFilaOffline } from '@/hooks/useFilaOffline'
import { aoSincronizar } from '@/lib/offline'
import { estaSemConexao } from '@/lib/sessaoOffline'
import { toast } from '@/components/Toast'

/** Faixa no topo: sem internet, ou com ações guardadas no aparelho esperando envio. */
export function BarraOffline() {
  const pendentes = useFilaOffline()
  // Também conta a rede que existe mas não responde (ver lib/sessaoOffline.ts)
  const [online, setOnline] = useState(!estaSemConexao())

  useEffect(() => {
    const on = () => setOnline(!estaSemConexao())
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    const soltar = aoSincronizar((r) => {
      if (r.enviados) toast(`${r.enviados} ação(ões) feitas sem internet foram enviadas.`)
      for (const f of r.recusados) toast(`${f.descricao}: ${f.erro}`, 'err')
    })
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
      soltar()
    }
  }, [])

  if (online && pendentes === 0) return null
  return (
    <div
      role="status"
      className={`sticky top-0 z-50 flex items-center justify-center gap-2 px-4 py-2 text-[11px] font-semibold ${online ? 'bg-amber-500 text-navy-900' : 'bg-rose-600 text-white'}`}
    >
      {online ? <UploadCloud className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
      {online
        ? `Enviando ${pendentes} ação(ões) guardadas no aparelho…`
        : `Sem internet — usando dados salvos${pendentes ? ` · ${pendentes} ação(ões) para enviar` : ''}`}
    </div>
  )
}
