import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { mensagemErro, supabase } from '../lib/supabase'
import { dataBR, dataHoraBR } from '../lib/format'
import { Avatar } from '../components/ui/Avatar'
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina'
import { CarregandoTabela, ErroCarregamento, Vazio } from '../components/ui/Estados'
import { FiltroLista } from '../components/ui/FiltroLista'
import { Modal } from '../components/ui/Modal'
import { Tabs } from '../components/ui/Tabs'
import { useToast } from '../components/ui/Toast'

type Tipo = 'volta' | 'troca'
type Status = 'pendente' | 'aprovada' | 'recusada' | 'cancelada'

interface Pedido {
  id: string
  tipo: Tipo
  estudante: string
  prontuario: string | null
  /** Rota do pedido: a da volta avulsa ou a de destino da troca. */
  rota: string
  rotaOrigem: string | null
  data: string
  trecho: string | null
  justificativa: string | null
  status: Status
  motivo_recusa: string | null
  criado_em: string
}

const ROTULO_STATUS: Record<Status, { texto: string; classe: string }> = {
  pendente: { texto: 'Pendente', classe: 'bg-bg-warn text-fg-warn' },
  aprovada: { texto: 'Aprovada', classe: 'bg-bg-success text-success' },
  recusada: { texto: 'Recusada', classe: 'bg-bg-danger text-danger' },
  cancelada: { texto: 'Cancelada', classe: 'bg-tint text-muted' },
}

const rotuloRota = (r: { codigo: string; nome: string } | null) => (r ? `${r.codigo} · ${r.nome}` : '—')

/**
 * Pedidos dos estudantes que dependem de decisão: volta avulsa (voltar num
 * dia em que não está alocado na volta) e troca de rota no dia. O motorista
 * da rota decide pelo app; a secretaria acompanha tudo aqui e também pode
 * decidir.
 */
export default function Solicitacoes() {
  const qc = useQueryClient()
  const toast = useToast()
  const [tipo, setTipo] = useState<Tipo>('volta')
  const [situacao, setSituacao] = useState<'pendente' | 'todas'>('pendente')
  const [busca, setBusca] = useState('')
  const [recusando, setRecusando] = useState<Pedido | null>(null)
  const [motivo, setMotivo] = useState('')

  const { data, isLoading, error } = useQuery({
    queryKey: ['solicitacoes-painel'],
    queryFn: async () => {
      const [voltas, trocas] = await Promise.all([
        supabase
          .from('solicitacao_volta')
          .select(
            'id, data, justificativa, status, motivo_recusa, criado_em, rota:rota_id (codigo, nome), alocacao:alocacao_id (estudante:estudante_id (nome, prontuario))',
          )
          .order('criado_em', { ascending: false })
          .limit(300),
        supabase
          .from('troca_rota')
          .select(
            'id, data, trecho, justificativa, status, motivo_recusa, criado_em, estudante:estudante_id (nome, prontuario), origem:rota_origem_id (codigo, nome), destino:rota_destino_id (codigo, nome)',
          )
          .order('criado_em', { ascending: false })
          .limit(300),
      ])
      if (voltas.error) throw voltas.error
      if (trocas.error) throw trocas.error

      type R = { codigo: string; nome: string } | null
      const lista: Pedido[] = [
        ...(voltas.data as unknown as {
          id: string
          data: string
          justificativa: string
          status: Status
          motivo_recusa: string | null
          criado_em: string
          rota: R
          alocacao: { estudante: { nome: string; prontuario: string | null } | null } | null
        }[]).map((v) => ({
          id: v.id,
          tipo: 'volta' as const,
          estudante: v.alocacao?.estudante?.nome ?? 'Estudante removido',
          prontuario: v.alocacao?.estudante?.prontuario ?? null,
          rota: rotuloRota(v.rota),
          rotaOrigem: null,
          data: v.data,
          trecho: 'volta',
          justificativa: v.justificativa,
          status: v.status,
          motivo_recusa: v.motivo_recusa,
          criado_em: v.criado_em,
        })),
        ...(trocas.data as unknown as {
          id: string
          data: string
          trecho: string
          justificativa: string | null
          status: Status
          motivo_recusa: string | null
          criado_em: string
          estudante: { nome: string; prontuario: string | null } | null
          origem: R
          destino: R
        }[]).map((t) => ({
          id: t.id,
          tipo: 'troca' as const,
          estudante: t.estudante?.nome ?? 'Estudante removido',
          prontuario: t.estudante?.prontuario ?? null,
          rota: rotuloRota(t.destino),
          rotaOrigem: t.origem ? rotuloRota(t.origem) : null,
          data: t.data,
          trecho: t.trecho,
          justificativa: t.justificativa,
          status: t.status,
          motivo_recusa: t.motivo_recusa,
          criado_em: t.criado_em,
        })),
      ]
      return lista
    },
    refetchInterval: 60_000,
  })

  const pendentes = (t: Tipo) => (data ?? []).filter((p) => p.tipo === t && p.status === 'pendente').length

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return (data ?? []).filter(
      (p) =>
        p.tipo === tipo &&
        (situacao === 'todas' || p.status === 'pendente') &&
        (!termo || `${p.estudante} ${p.prontuario ?? ''} ${p.rota}`.toLowerCase().includes(termo)),
    )
  }, [data, tipo, situacao, busca])

  const decidir = useMutation({
    mutationFn: async ({ p, aprovar, motivo }: { p: Pedido; aprovar: boolean; motivo?: string }) => {
      const { error: err } =
        p.tipo === 'volta'
          ? await supabase.rpc('decidir_solicitacao_volta', {
              p_solicitacao_id: p.id,
              p_aprovar: aprovar,
              p_motivo: motivo ?? null,
            })
          : await supabase.rpc('decidir_troca_rota', {
              p_id: p.id,
              p_aprovar: aprovar,
              p_motivo_recusa: motivo ?? null,
            })
      if (err) throw err
    },
    onSuccess: (_d, v) => {
      toast.sucesso(v.aprovar ? 'Pedido aprovado.' : 'Pedido recusado.')
      setRecusando(null)
      setMotivo('')
      qc.invalidateQueries({ queryKey: ['solicitacoes-painel'] })
      qc.invalidateQueries({ queryKey: ['contadores-nav'] })
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  return (
    <div>
      <CabecalhoPagina
        secao="Comunicação"
        titulo="Solicitações"
        descricao="Pedidos dos estudantes para voltar em outra rota ou trocar de rota no dia. O motorista da rota decide pelo app; aqui você acompanha e também pode decidir."
        className="mb-4"
      />

      <Tabs
        variante="pilulas"
        abas={[
          { chave: 'volta', rotulo: 'Volta avulsa', contador: pendentes('volta') || undefined },
          { chave: 'troca', rotulo: 'Troca de rota', contador: pendentes('troca') || undefined },
        ]}
        ativa={tipo}
        onMudar={setTipo}
        className="mb-3"
      />

      <FiltroLista
        busca={busca}
        onBusca={setBusca}
        placeholder="Buscar estudante, prontuário ou rota"
        total={lista.length}
        className="mb-3"
      >
        <select
          value={situacao}
          onChange={(e) => setSituacao(e.target.value as 'pendente' | 'todas')}
          className="rounded-btn border border-edge bg-surface px-3 py-2 text-[12.5px]"
          aria-label="Situação do pedido"
        >
          <option value="pendente">Só pendentes</option>
          <option value="todas">Todas, inclusive decididas</option>
        </select>
      </FiltroLista>

      {error && <ErroCarregamento mensagem={mensagemErro(error)} />}
      {isLoading ? (
        <CarregandoTabela linhas={5} />
      ) : lista.length === 0 ? (
        <Vazio
          titulo={situacao === 'pendente' ? 'Nenhum pedido pendente' : 'Nenhum pedido'}
          descricao={
            tipo === 'volta'
              ? 'Quando um estudante pedir para voltar numa rota em que não está alocado, o pedido aparece aqui.'
              : 'Quando um estudante pedir para trocar de rota no dia, o pedido aparece aqui.'
          }
        />
      ) : (
        <div className="card divide-y divide-line overflow-hidden">
          {lista.map((p) => {
            const st = ROTULO_STATUS[p.status] ?? ROTULO_STATUS.pendente
            return (
              <div key={p.id} className="flex flex-wrap items-start gap-3 px-4 py-3.5">
                <Avatar nome={p.estudante} tamanho={34} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-medium">{p.estudante}</span>
                    {p.prontuario && (
                      <span className="font-mono text-[11px] text-soft">{p.prontuario}</span>
                    )}
                    <span className={`rounded-full px-2 py-px text-[10.5px] font-medium ${st.classe}`}>
                      {st.texto}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-muted">
                    {p.tipo === 'troca' && p.rotaOrigem ? `${p.rotaOrigem} → ` : ''}
                    <b className="font-medium text-ink">{p.rota}</b> · {dataBR(p.data)}
                    {p.tipo === 'troca' && p.trecho ? ` · ${p.trecho}` : ''}
                  </div>
                  {p.justificativa && (
                    <div className="mt-1 text-[12.5px]">“{p.justificativa}”</div>
                  )}
                  {p.motivo_recusa && (
                    <div className="mt-1 text-[12px] text-danger">Recusa: {p.motivo_recusa}</div>
                  )}
                  <div className="mt-1 font-mono text-[10.5px] text-soft">
                    pedido em {dataHoraBR(p.criado_em)}
                  </div>
                </div>
                {p.status === 'pendente' && (
                  <div className="flex shrink-0 gap-2">
                    <button
                      onClick={() => setRecusando(p)}
                      className="rounded-btn border border-danger px-3 py-1.5 text-[12px] text-danger hover:bg-bg-danger"
                    >
                      Recusar
                    </button>
                    <button
                      onClick={() => decidir.mutate({ p, aprovar: true })}
                      disabled={decidir.isPending}
                      className="btn-success px-3 py-1.5 text-[12px]"
                    >
                      Aprovar
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <Modal
        aberto={!!recusando}
        titulo="Recusar pedido"
        descricao={recusando ? `${recusando.estudante} · ${recusando.rota}` : undefined}
        largura={480}
        onFechar={() => setRecusando(null)}
        rodape={
          <>
            <button onClick={() => setRecusando(null)} className="btn-ghost">
              Cancelar
            </button>
            <button
              onClick={() => recusando && decidir.mutate({ p: recusando, aprovar: false, motivo: motivo.trim() })}
              disabled={!motivo.trim() || decidir.isPending}
              className="btn-danger"
            >
              Recusar
            </button>
          </>
        }
      >
        <label>
          <span className="field-label">Motivo (o estudante vê esta resposta)</span>
          <textarea
            rows={3}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            className="field resize-none"
            placeholder="Ex.: ônibus sem vaga na volta de hoje"
          />
        </label>
      </Modal>
    </div>
  )
}
