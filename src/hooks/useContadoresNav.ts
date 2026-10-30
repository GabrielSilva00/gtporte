import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'

/**
 * Badges do menu: documentos pendentes, estudantes sem rota e mensagens
 * não lidas. Compartilhado entre o menu lateral e a central de mensagens
 * (mesma queryKey, uma única ida ao banco).
 */
export function useContadoresNav() {
  return useQuery({
    queryKey: ['contadores-nav'],
    queryFn: async () => {
      const [docs, semRota, solicitacoes, mensagens, conversas] = await Promise.all([
        supabase.from('documento').select('id', { count: 'exact', head: true }).eq('status', 'pendente'),
        supabase
          .from('alocacao_estudante')
          .select('id', { count: 'exact', head: true })
          .eq('ativa', true)
          .in('situacao', ['fila_espera', 'sem_rota']),
        // Pedidos de volta avulsa e de troca de rota ainda sem decisão
        Promise.all([
          supabase
            .from('solicitacao_volta')
            .select('id', { count: 'exact', head: true })
            .eq('status', 'pendente'),
          supabase
            .from('troca_rota')
            .select('id', { count: 'exact', head: true })
            .eq('status', 'pendente'),
        ]).then(([v, t]) => ({ count: (v.count ?? 0) + (t.count ?? 0) })),
        supabase
          .from('mensagem')
          .select('id', { count: 'exact', head: true })
          .eq('tipo', 'mensagem')
          .is('lida_em', null),
        // conversas do app com a secretaria cuja última fala é do estudante
        supabase.rpc('conversas_atendimento', { p_destino: 'secretaria' }),
      ])
      return {
        documentos: docs.count ?? 0,
        alocacao: semRota.count ?? 0,
        solicitacoes: solicitacoes.count ?? 0,
        mensagens: mensagens.count ?? 0,
        conversas: ((conversas.data ?? []) as { aguardando: boolean; situacao: string }[]).filter(
          (c) => c.aguardando && c.situacao !== 'encerrada',
        ).length,
      }
    },
    refetchInterval: 60_000,
  })
}
