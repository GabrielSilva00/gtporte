import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../auth/AuthProvider'
import { mensagemErro, supabase } from '../lib/supabase'
import { dataHoraBR } from '../lib/format'
import { Avatar } from '../components/ui/Avatar'
import { Badge } from '../components/ui/Badge'
import { CarregandoTabela, ErroCarregamento, Vazio } from '../components/ui/Estados'
import { useToast } from '../components/ui/Toast'
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina'
import { Tabs } from '../components/ui/Tabs'
import { JanelaDetalhe } from '../components/ui/JanelaDetalhe'
import { IconeBusca, IconeChevron, IconeEnviar, IconeFechar } from '../components/icons'
import {
  ROTULO_MOTIVO_MENSAGEM,
  ROTULO_TIPO_PERFIL,
  type Mensagem,
  type MensagemModelo,
  type StatusMensagem,
  type TipoMensagem,
} from '../lib/types'

const BADGE_STATUS: Record<StatusMensagem, { rotulo: string; bg: string; fg: string }> = {
  aberta: { rotulo: 'Aberta', bg: 'rgb(var(--c-bg-warn))', fg: 'rgb(var(--c-fg-warn))' },
  respondida: { rotulo: 'Respondida', bg: 'rgb(var(--c-bg-success))', fg: 'rgb(var(--c-success))' },
  encerrada: { rotulo: 'Encerrada', bg: 'rgb(var(--c-tint))', fg: 'rgb(var(--c-muted))' },
}

const SELECT_MENSAGEM = `
  *,
  remetente:remetente_id (id, nome, tipo),
  destinatario:destinatario_id (id, nome, tipo)
`

/**
 * Canal único de comunicação: a mesma tabela atende a caixa de entrada
 * (tipo = 'mensagem') e as solicitações (tipo = 'solicitacao'). O que muda
 * entre as duas telas é apenas o filtro.
 */
export default function Mensagens({
  tipo = 'mensagem',
  embutida = false,
}: {
  tipo?: TipoMensagem
  /** Dentro da central de mensagens: sem título próprio. */
  embutida?: boolean
}) {
  const { perfil } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()

  const [filtro, setFiltro] = useState<'' | StatusMensagem>('')
  const [selecionadaId, setSelecionadaId] = useState<string | null>(null)
  const [resposta, setResposta] = useState('')
  const [busca, setBusca] = useState('')

  const solicitacoes = tipo === 'solicitacao'

  const {
    data: mensagens,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['mensagens', tipo],
    queryFn: async () => {
      // Fecha o que passou das 24h para a lista mostrar o status real.
      await supabase.rpc('encerrar_mensagens_vencidas')
      const { data, error: err } = await supabase
        .from('mensagem')
        .select(SELECT_MENSAGEM)
        .eq('tipo', tipo)
        .is('responde_a', null)
        .order('criado_em', { ascending: false })
      if (err) throw err
      return data as unknown as Mensagem[]
    },
  })

  const { data: modelos } = useQuery({
    queryKey: ['mensagem-modelos'],
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('mensagem_modelo')
        .select('*')
        .order('titulo')
      if (err) throw err
      return data as MensagemModelo[]
    },
    staleTime: 5 * 60_000,
  })

  const selecionada = useMemo(
    () => mensagens?.find((m) => m.id === selecionadaId) ?? null,
    [mensagens, selecionadaId],
  )

  // Fio da conversa da mensagem aberta
  const { data: respostas } = useQuery({
    queryKey: ['mensagem-thread', selecionadaId],
    enabled: !!selecionadaId,
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('mensagem')
        .select(SELECT_MENSAGEM)
        .eq('responde_a', selecionadaId!)
        .order('criado_em')
      if (err) throw err
      return data as unknown as Mensagem[]
    },
  })

  const filtradas = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return (mensagens ?? []).filter(
      (m) =>
        (!filtro || m.status === filtro) &&
        (!termo ||
          (m.remetente?.nome ?? '').toLowerCase().includes(termo) ||
          m.assunto.toLowerCase().includes(termo)),
    )
  }, [mensagens, filtro, busca])

  const contagem = useMemo(() => {
    const c = { aberta: 0, respondida: 0, encerrada: 0 }
    ;(mensagens ?? []).forEach((m) => (c[m.status] += 1))
    return c
  }, [mensagens])

  // A primeira leitura marca a mensagem como lida — sem isso o badge do menu
  // nunca zeraria.
  const marcarLida = useMutation({
    mutationFn: async (id: string) => {
      const { error: err } = await supabase
        .from('mensagem')
        .update({ lida_em: new Date().toISOString() })
        .eq('id', id)
      if (err) throw err
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['mensagens'] })
      qc.invalidateQueries({ queryKey: ['contadores-nav'] })
      qc.invalidateQueries({ queryKey: ['mensagens-recentes'] })
    },
  })

  useEffect(() => {
    if (selecionada && !selecionada.lida_em) marcarLida.mutate(selecionada.id)
    // marcarLida é estável entre renders do react-query; disparar por id basta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selecionadaId])

  const responder = useMutation({
    mutationFn: async () => {
      if (!selecionada || !perfil) throw new Error('Selecione uma mensagem.')

      const { error: err } = await supabase.from('mensagem').insert({
        remetente_id: perfil.id,
        destinatario_id: selecionada.remetente_id,
        responde_a: selecionada.id,
        tipo: selecionada.tipo,
        assunto: `Re: ${selecionada.assunto}`,
        corpo: resposta.trim(),
      })
      if (err) throw err

      const { error: erroStatus } = await supabase
        .from('mensagem')
        .update({ status: 'respondida' })
        .eq('id', selecionada.id)
      if (erroStatus) throw erroStatus
    },
    onSuccess: () => {
      setResposta('')
      qc.invalidateQueries({ queryKey: ['mensagens'] })
      qc.invalidateQueries({ queryKey: ['mensagem-thread'] })
      qc.invalidateQueries({ queryKey: ['contadores-nav'] })
      qc.invalidateQueries({ queryKey: ['mensagens-recentes'] })
      toast.sucesso('Resposta enviada.')
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  const mudarStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: StatusMensagem }) => {
      const { error: err } = await supabase.from('mensagem').update({ status }).eq('id', id)
      if (err) throw err
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['mensagens'] })
      qc.invalidateQueries({ queryKey: ['contadores-nav'] })
      toast.sucesso('Situação atualizada.')
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  const nomeItem = solicitacoes ? 'solicitação' : 'mensagem'

  return (
    <div>
      {!embutida && (
        <CabecalhoPagina
          secao="Comunicação"
          titulo="Solicitações"
          descricao="Pedidos abertos por estudantes e motoristas aguardando análise do setor."
        />
      )}

      {/* Filtros */}
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Tabs
          variante="pilulas"
          abas={[
            { chave: '' as const, rotulo: 'Todas', contador: mensagens?.length },
            { chave: 'aberta' as const, rotulo: 'Abertas', contador: contagem.aberta },
            { chave: 'respondida' as const, rotulo: 'Respondidas', contador: contagem.respondida },
            { chave: 'encerrada' as const, rotulo: 'Encerradas', contador: contagem.encerrada },
          ]}
          ativa={filtro}
          onMudar={setFiltro}
        />
        <label className="flex w-full items-center gap-2 rounded-btn border border-edge bg-surface px-3 py-2 transition-all focus-within:border-primary/40 focus-within:ring-[3px] focus-within:ring-primary/10 md:w-[260px]">
          <span className="text-soft">
            <IconeBusca size={14} />
          </span>
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome ou assunto…"
            className="flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-soft"
          />
        </label>
      </div>

      {error && <ErroCarregamento mensagem={mensagemErro(error)} />}
      {isLoading && <CarregandoTabela linhas={6} />}

      {mensagens && filtradas.length === 0 && (
        <Vazio
          titulo={solicitacoes ? 'Nenhuma solicitação' : 'Nenhuma mensagem'}
          descricao={
            filtro || busca
              ? 'Nenhum registro encontrado. Ajuste o filtro ou a busca.'
              : 'Estudantes e motoristas escrevem pelo painel deles e as mensagens chegam aqui.'
          }
        />
      )}

      {filtradas.length > 0 && (
        <div>
          {/* Lista: clicar abre a mensagem numa janela própria */}
          <div className="card h-fit divide-y divide-line overflow-hidden">
            {filtradas.map((m) => {
              const ativa = m.id === selecionadaId
              return (
                <button
                  key={m.id}
                  onClick={() => setSelecionadaId(m.id)}
                  className={`group relative flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors ${
                    ativa ? 'bg-primary/[0.07]' : 'hover:bg-tint'
                  }`}
                >
                  {ativa && <span className="absolute inset-y-0 left-0 w-[3px] bg-primary" />}
                  <Avatar nome={m.remetente?.nome ?? '?'} tamanho={34} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={`truncate text-[13px] ${!m.lida_em ? 'font-semibold' : 'font-medium'}`}
                      >
                        {m.remetente?.nome ?? 'Remetente removido'}
                      </span>
                      <span className="shrink-0 font-mono text-[10.5px] text-soft">
                        {dataHoraBR(m.criado_em)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      {!m.lida_em && (
                        <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-accent" />
                      )}
                      <span className="truncate text-[12.5px] text-muted">
                        {m.motivo ? ROTULO_MOTIVO_MENSAGEM[m.motivo] : m.assunto}
                      </span>
                    </div>
                  </div>
                  <div className="hidden shrink-0 sm:block">
                    <Badge estilo={BADGE_STATUS[m.status]} />
                  </div>
                  <span className="shrink-0 -rotate-90 text-soft transition-transform duration-200 group-hover:translate-y-0.5">
                    <IconeChevron size={13} />
                  </span>
                </button>
              )
            })}
          </div>

          {/* Leitura e resposta: janela só com a mensagem clicada */}
          <JanelaDetalhe
            aberto={!!selecionada}
            onFechar={() => setSelecionadaId(null)}
            rotulo={selecionada?.assunto ?? nomeItem}
          >
            {selecionada && (
              <>
                <div className="flex items-start gap-3 border-b border-line bg-panel px-5 py-4">
                  <Avatar nome={selecionada.remetente?.nome ?? '?'} tamanho={40} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold">{selecionada.assunto}</div>
                    <div className="mt-0.5 text-[12px] text-muted">
                      {selecionada.remetente?.nome ?? 'Remetente removido'}
                      {selecionada.remetente?.tipo && (
                        <> · {ROTULO_TIPO_PERFIL[selecionada.remetente.tipo]}</>
                      )}{' '}
                      · {dataHoraBR(selecionada.criado_em)}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Badge estilo={BADGE_STATUS[selecionada.status]} />
                      {selecionada.status !== 'encerrada' && (
                        <button
                          onClick={() =>
                            mudarStatus.mutate({ id: selecionada.id, status: 'encerrada' })
                          }
                          disabled={mudarStatus.isPending}
                          className="btn-ghost px-2.5 py-1 text-[11.5px]"
                        >
                          Encerrar
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={() => setSelecionadaId(null)}
                    title={`Fechar ${nomeItem}`}
                    aria-label={`Fechar ${nomeItem}`}
                    className="rounded-lg p-1.5 text-soft transition-colors hover:bg-tint hover:text-ink"
                  >
                    <IconeFechar size={16} />
                  </button>
                </div>

                <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
                  <div className="max-w-[90%] self-start rounded-2xl rounded-tl-sm bg-tint px-4 py-3">
                    <div className="whitespace-pre-wrap text-[13px] leading-relaxed">
                      {selecionada.corpo}
                    </div>
                  </div>

                  {(respostas ?? []).map((r) => {
                    // Tudo que não veio de quem abriu a mensagem é resposta do setor.
                    const minha = r.remetente_id !== selecionada.remetente_id
                    return (
                      <div
                        key={r.id}
                        className={`max-w-[90%] animate-entrada rounded-2xl px-4 py-3 ${
                          minha
                            ? 'self-end rounded-tr-sm bg-primary text-primary-fg'
                            : 'self-start rounded-tl-sm bg-tint'
                        }`}
                      >
                        <div
                          className={`mb-1 flex items-baseline justify-between gap-3 text-[11px] ${
                            minha ? 'text-primary-fg/75' : 'text-muted'
                          }`}
                        >
                          <span className="font-medium">{r.remetente?.nome ?? '—'}</span>
                          <span className="font-mono text-[10px]">{dataHoraBR(r.criado_em)}</span>
                        </div>
                        <div className="whitespace-pre-wrap text-[12.5px] leading-relaxed">
                          {r.corpo}
                        </div>
                      </div>
                    )
                  })}
                </div>

                <div className="border-t border-line bg-panel px-5 py-4">
                  {(modelos ?? []).length > 0 && (
                    <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 text-[11px] text-soft">Respostas prontas:</span>
                      {(modelos ?? []).map((m) => (
                        <button
                          key={m.id}
                          onClick={() => setResposta(m.corpo)}
                          title={m.assunto}
                          className="rounded-full border border-edge bg-surface px-2.5 py-1 text-[11.5px] text-muted transition-colors hover:border-primary/40 hover:text-primary"
                        >
                          {m.titulo}
                        </button>
                      ))}
                    </div>
                  )}

                  <textarea
                    rows={3}
                    value={resposta}
                    onChange={(e) => setResposta(e.target.value)}
                    placeholder="Escreva a resposta…"
                    className="field resize-none"
                  />
                  <div className="mt-2.5 flex justify-end gap-2">
                    <button onClick={() => setSelecionadaId(null)} className="btn-ghost">
                      Fechar
                    </button>
                    <button
                      onClick={() => responder.mutate()}
                      disabled={!resposta.trim() || responder.isPending}
                      className="btn-primary"
                    >
                      <IconeEnviar size={14} />
                      {responder.isPending ? 'Enviando…' : 'Responder'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </JanelaDetalhe>
        </div>
      )}
    </div>
  )
}
