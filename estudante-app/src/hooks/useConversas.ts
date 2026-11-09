import { useCallback, useEffect, useState } from 'react'
import { erroMsg, supabase } from '@/lib/supabase'
import { sessaoGuardada } from '@/hooks/useAuth'
import { semTravessao } from '@/lib/semTravessao'
import { aoSincronizar, comCache, executarOuEnfileirar } from '@/lib/offline'

export type TipoConversa = 'direta' | 'grupo'
export type DestinoConversa = 'secretaria' | 'motorista'
export type SituacaoConversa = 'bot' | 'humano' | 'encerrada'

export interface Conversa {
  id: string
  tipo: TipoConversa
  destino: DestinoConversa | null
  situacao: SituacaoConversa
  titulo: string
  subtitulo: string | null
  /** Motivo escolhido ao abrir a conversa direta. */
  assunto: string | null
  rota_id: string | null
  ultima_em: string
  ultima_msg: string | null
  participantes: number
}

export interface MensagemConversa {
  id: string
  autor_id: string | null
  autor_nome: string | null
  /** perfil.tipo de quem escreveu: estudante, motorista, admin, operador. */
  autor_tipo: string | null
  eh_bot: boolean
  corpo: string
  criado_em: string
  /** Escrita sem internet: está no aparelho esperando envio. */
  pendente?: boolean
}

export interface MotivoConversa {
  id: string
  destino: DestinoConversa
  titulo: string
  descricao: string | null
}

/**
 * Conversas do estudante: os grupos das rotas em que ele viaja e as
 * conversas diretas com a secretaria ou com o motorista. Nao ha chatbot:
 * toda conversa direta comeca com um motivo e fala direto com a pessoa.
 */
export function useConversas() {
  const [conversas, setConversas] = useState<Conversa[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    // Garante o grupo das rotas antes de listar: o aluno entra no grupo
    // assim que passa a viajar na rota (e o cadastro esta validado).
    await supabase.rpc('garantir_grupos_das_rotas')
    const { data } = await comCache<Conversa[]>('minhas_conversas', () =>
      supabase.rpc('minhas_conversas'),
    )
    setConversas(semTravessao(data ?? []))
    setLoading(false)
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const abrirDireta = useCallback(
    async (destino: DestinoConversa, motivoId: string, mensagem: string) => {
      const { data, error } = await supabase.rpc('abrir_conversa_direta', {
        p_destino: destino,
        p_motivo_id: motivoId,
        p_mensagem: mensagem.trim(),
      })
      if (error) throw new Error(erroMsg(error))
      const { data: lista } = await supabase.rpc('minhas_conversas')
      const todas = semTravessao((lista as Conversa[]) ?? [])
      setConversas(todas)
      return todas.find((c) => c.id === (data as string)) ?? null
    },
    [],
  )

  const diretas = conversas.filter((c) => c.tipo === 'direta')
  const grupos = conversas.filter((c) => c.tipo === 'grupo')

  return { conversas, diretas, grupos, loading, refresh, abrirDireta }
}

/** Motivos de contato cadastrados pela secretaria, por destino. */
export function useMotivos() {
  const [motivos, setMotivos] = useState<MotivoConversa[]>([])

  useEffect(() => {
    let vivo = true
    supabase
      .from('motivo_conversa')
      .select('id,destino,titulo,descricao')
      .eq('ativo', true)
      .order('ordem')
      .order('titulo')
      .then(({ data }) => {
        if (vivo) setMotivos((data as MotivoConversa[]) ?? [])
      })
    return () => {
      vivo = false
    }
  }, [])

  return motivos
}

/**
 * Mensagens de uma conversa, com envio. Mensagem nova chega pelo
 * Realtime; a consulta a cada 30s cobre o caso de a conexao cair.
 */
export function useMensagensConversa(conversaId: string | null) {
  const [msgs, setMsgs] = useState<MensagemConversa[]>([])
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [meuId, setMeuId] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!conversaId) {
      setMsgs([])
      setLoading(false)
      return
    }
    // Sem internet e com o token vencido, getSession volta vazio: vale a sessão guardada
    const {
      data: { session },
    } = await supabase.auth.getSession()
    setMeuId(session?.user.id ?? sessaoGuardada()?.user.id ?? null)

    // Pela funcao, e nao por embed em `perfil`: a policy
    // perfil_select_proprio deixa o estudante ver apenas o proprio
    // perfil, entao o nome dos outros participantes vinha vazio.
    const { data, error } = await comCache<MensagemConversa[]>(`conversa:${conversaId}`, () =>
      supabase.rpc('mensagens_da_conversa', { p_conversa_id: conversaId }),
    )
    if (error) {
      setErro(erroMsg(error))
      setMsgs([])
    } else {
      setErro(null)
      // Mantem na tela as mensagens ainda na fila do aparelho.
      setMsgs((atual) => [...(data ?? []), ...atual.filter((m) => m.pendente)])
    }
    setLoading(false)
  }, [conversaId])

  useEffect(() => {
    refresh()
  }, [refresh])

  useEffect(() => {
    if (!conversaId) return
    // O payload do Realtime nao traz o nome do autor: recarrega pela funcao.
    const canal = supabase
      .channel(`conversa:${conversaId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'conversa_mensagem',
          filter: `conversa_id=eq.${conversaId}`,
        },
        () => refresh(),
      )
      .subscribe()
    const t = setInterval(refresh, 30000)
    // A fila do aparelho foi enviada: as mensagens provisorias viram as do servidor.
    const soltar = aoSincronizar(() => {
      setMsgs((atual) => atual.filter((m) => !m.pendente))
      refresh()
    })
    return () => {
      clearInterval(t)
      soltar()
      supabase.removeChannel(canal)
    }
  }, [conversaId, refresh])

  const enviar = useCallback(
    async (corpo: string) => {
      if (!conversaId || !corpo.trim()) return
      const r = await executarOuEnfileirar(
        'enviar_mensagem_conversa',
        { p_conversa_id: conversaId, p_corpo: corpo.trim() },
        'Mensagem na conversa',
      )
      if (r === 'na-fila') {
        setMsgs((atual) => [
          ...atual,
          {
            id: `local-${Date.now()}`,
            autor_id: meuId,
            autor_nome: null,
            autor_tipo: 'estudante',
            eh_bot: false,
            corpo: corpo.trim(),
            criado_em: new Date().toISOString(),
            pendente: true,
          },
        ])
        return r
      }
      setMsgs((atual) => atual.filter((m) => !m.pendente))
      await refresh()
      return r
    },
    [conversaId, refresh, meuId],
  )

  const encerrar = useCallback(async () => {
    if (!conversaId) return
    const { error } = await supabase.rpc('encerrar_conversa', { p_conversa_id: conversaId })
    if (error) throw new Error(erroMsg(error))
  }, [conversaId])

  return { msgs, loading, erro, meuId, enviar, encerrar, refresh }
}
