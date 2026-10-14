import { supabase } from './supabase'
import type { Alocacao } from './types'

/**
 * Desde a 0022 o estudante pode ter uma alocação por dia da semana, e uma
 * alocação com dia_semana nulo vale para todos os dias. As funções do banco
 * (confirmar_presenca, cancelar_presenca, motorista_da_alocacao) escolhem a
 * alocação de uma data assim:
 *
 *   where (dia_semana = dow(data) or dia_semana is null)
 *   order by dia_semana nulls last limit 1
 *
 * O manifesto precisa usar exatamente a mesma regra. Se listar outra
 * alocação do mesmo estudante, a presença é gravada numa linha e a tela lê
 * outra — o clique em "Ida" não aparece na tabela.
 */

/** Dia da semana de uma data YYYY-MM-DD, no mesmo padrão do `extract(dow)` do Postgres. */
export function diaDaSemana(data: string): number {
  const [ano, mes, dia] = data.split('-').map(Number)
  return new Date(ano, mes - 1, dia).getDay()
}

type AlocacaoDia = Pick<Alocacao, 'estudante_id' | 'rota_id' | 'dia_semana'>

/**
 * De todas as alocações ativas que valem para o dia, fica uma por estudante
 * (a específica do dia vence a genérica) e, dessas, só as da rota pedida.
 */
export function alocacoesDoDia<T extends AlocacaoDia>(
  candidatas: T[],
  rotaId: string,
  dow: number,
): T[] {
  const porEstudante = new Map<string, T>()
  for (const a of candidatas) {
    if (a.dia_semana != null && a.dia_semana !== dow) continue
    const atual = porEstudante.get(a.estudante_id)
    if (!atual || (atual.dia_semana == null && a.dia_semana != null)) {
      porEstudante.set(a.estudante_id, a)
    }
  }
  return [...porEstudante.values()].filter((a) => a.rota_id === rotaId)
}

/**
 * Busca as alocações que formam o manifesto de uma rota numa data.
 * `select` é o select do PostgREST para as linhas da rota (com os embeds).
 */
export async function buscarAlocacoesDoManifesto<T extends AlocacaoDia & { id: string }>(
  rotaId: string,
  data: string,
  select: string,
): Promise<T[]> {
  const dow = diaDaSemana(data)

  const { data: daRota, error } = await supabase
    .from('alocacao_estudante')
    .select(select)
    .eq('rota_id', rotaId)
    .eq('ativa', true)
    .eq('situacao', 'alocado')
    .or(`dia_semana.eq.${dow},dia_semana.is.null`)
  if (error) throw error
  const linhas = (daRota ?? []) as unknown as T[]

  // Quem está aqui pela alocação genérica pode ter, só neste dia, uma
  // alocação específica em outra rota — e aí é aquela que vale.
  const genericos = linhas.filter((a) => a.dia_semana == null).map((a) => a.estudante_id)
  let especificas: AlocacaoDia[] = []
  if (genericos.length > 0) {
    const { data: outras, error: erro } = await supabase
      .from('alocacao_estudante')
      .select('estudante_id, rota_id, dia_semana')
      .eq('ativa', true)
      .eq('situacao', 'alocado')
      .eq('dia_semana', dow)
      .in('estudante_id', genericos)
    if (erro) throw erro
    especificas = (outras ?? []) as AlocacaoDia[]
  }

  const escolhidas = new Set(
    alocacoesDoDia<AlocacaoDia>([...linhas, ...especificas], rotaId, dow).map(
      (a) => `${a.estudante_id}:${a.dia_semana ?? ''}`,
    ),
  )
  return linhas.filter((a) => escolhidas.has(`${a.estudante_id}:${a.dia_semana ?? ''}`))
}
