import { useCallback, useEffect, useRef, useState } from 'react'
import { useAtualizacaoRota, type SituacaoOperacional } from '@/hooks/useAtualizacaoRota'
import { supabase } from '@/lib/supabase'
import { comCache } from '@/lib/offline'

export interface RotaDoDia {
  dia_semana: number
  alocacao_id: string | null
  situacao: 'alocado' | 'fila_espera' | 'sem_rota' | null
  motivo: string | null
  rota_id: string | null
  codigo: string | null
  nome: string | null
  horario_partida: string | null
  horario_retorno: string | null
  situacao_operacional: SituacaoOperacional | null
  origem: string | null
  destino: string | null
  motorista: string | null
  motorista_telefone: string | null
  veiculo: string | null
  hora_inicio_aula: string | null
  hora_fim_aula: string | null
  eh_hoje: boolean
}

export const NOME_DIA: Record<number, string> = {
  1: 'Segunda',
  2: 'Terça',
  3: 'Quarta',
  4: 'Quinta',
  5: 'Sexta',
  6: 'Sábado',
}

/**
 * As rotas do estudante ao longo da semana. Desde a migration 0022 a
 * alocacao e por dia: cada dia pode cair em uma rota diferente, conforme
 * o horario de aula daquele dia.
 */
export function useRotasSemana(liberado: boolean) {
  const [dias, setDias] = useState<RotaDoDia[]>([])
  const [loading, setLoading] = useState(true)

  const consultaAtual = useRef(0)

  const refresh = useCallback(async () => {
    const consulta = ++consultaAtual.current
    const { data } = await comCache<RotaDoDia[]>('minhas_rotas_semana', () =>
      supabase.rpc('minhas_rotas_semana'),
    )
    if (consulta !== consultaAtual.current) return
    const diaLocal = new Date().toLocaleDateString('en-US', { weekday: 'short', timeZone: 'America/Sao_Paulo' })
    const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(diaLocal)
    setDias((data ?? []).map(rota => ({ ...rota, eh_hoje: rota.dia_semana === dia })))
    setLoading(false)
  }, [])

  useEffect(() => {
    if (liberado) void refresh()
  }, [liberado, refresh])

  const hoje = dias.find((d) => d.eh_hoje) ?? null
  const aplicarSituacao = useCallback((id: string, situacao: SituacaoOperacional) => {
    consultaAtual.current++
    setDias(atuais => atuais.map(dia => dia.rota_id === id
      ? { ...dia, situacao_operacional: situacao }
      : dia))
  }, [])
  useAtualizacaoRota(liberado ? hoje?.rota_id ?? null : null, refresh, aplicarSituacao, false)
  const comAula = dias.filter((d) => d.hora_inicio_aula !== null)
  const comRota = dias.filter((d) => d.rota_id !== null)

  return { dias, hoje, comAula, comRota, loading, refresh }
}
