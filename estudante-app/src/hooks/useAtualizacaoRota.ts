import { useEffect, useId } from 'react'
import { supabase } from '@/lib/supabase'

/** Reconsulta a rota do estudante quando o motorista muda a situação da viagem. */
export function useAtualizacaoRota(rotaId: string | null, atualizar: () => Promise<void>) {
  const canalId = useId()
  useEffect(() => {
    if (!rotaId) return

    const canal = supabase
      .channel(`situacao-rota:${rotaId}:${canalId}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'rota',
        filter: `id=eq.${rotaId}`,
      }, () => { void atualizar() })
      .subscribe(status => {
        if (status === 'SUBSCRIBED') void atualizar()
      })

    return () => { void supabase.removeChannel(canal) }
  }, [rotaId, canalId, atualizar])
}
