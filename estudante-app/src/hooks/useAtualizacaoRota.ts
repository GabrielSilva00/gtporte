import { useEffect, useId } from 'react'
import { supabase } from '@/lib/supabase'

export type SituacaoOperacional = 'aguardando' | 'em_rota' | 'concluida'

export function useAtualizacaoRota(
  rotaId: string | null,
  atualizar: () => Promise<void>,
  aplicarSituacao: (id: string, situacao: SituacaoOperacional) => void,
  consultarPeriodicamente = true,
) {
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
      }, ({ new: rota }) => {
        const situacao = rota.situacao_operacional
        if (rota.id === rotaId && (situacao === 'aguardando' || situacao === 'em_rota' || situacao === 'concluida')) {
          aplicarSituacao(rotaId, situacao)
        } else {
          void atualizar()
        }
      })
      .subscribe(status => {
        if (status === 'SUBSCRIBED') void atualizar()
      })

    // Ao trocar do app do motorista para o do estudante, o sistema pode ter
    // suspendido o WebSocket. Busque o estado atual ao voltar à tela.
    const atualizarVisivel = () => {
      if (!document.hidden) void atualizar()
    }
    document.addEventListener('visibilitychange', atualizarVisivel)
    window.addEventListener('focus', atualizarVisivel)
    const intervalo = consultarPeriodicamente ? window.setInterval(atualizarVisivel, 10_000) : undefined

    return () => {
      document.removeEventListener('visibilitychange', atualizarVisivel)
      window.removeEventListener('focus', atualizarVisivel)
      window.clearInterval(intervalo)
      void supabase.removeChannel(canal)
    }
  }, [rotaId, canalId, atualizar, aplicarSituacao, consultarPeriodicamente])
}
