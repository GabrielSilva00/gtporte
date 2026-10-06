import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useOcupacaoRotas } from '../hooks/useCadastros'
import { mensagemErro, supabase } from '../lib/supabase'
import { badgeSolicitacaoVolta, hoje, horaCurta } from '../lib/format'
import { Avatar } from '../components/ui/Avatar'
import { Badge } from '../components/ui/Badge'
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina'
import { NumeroAnimado } from '../components/ui/Numero'
import { StatusTrecho } from '../components/ui/StatusTrecho'
import { HorarioRota } from '../components/ui/HorarioRota'
import {
  IconeAlerta,
  IconeCheck,
  IconeEstudante,
  IconeFechar,
  IconeRelogio,
  IconeVeiculo,
} from '../components/icons'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { CarregandoTabela, ErroCarregamento, Vazio } from '../components/ui/Estados'
import {
  ROTULO_PERFIL_USO,
  type Alocacao,
  type Presenca as PresencaTipo,
  type SolicitacaoVolta,
} from '../lib/types'

type Trecho = 'ida' | 'volta'

interface AlvoCancelamento {
  estudanteId: string
  nome: string
  trecho: Trecho
}

/**
 * RF13 / RF14 — manifesto diário de embarque.
 * RN04: ida e volta são independentes.
 * RN05/RN16/RN17 são validadas pela função confirmar_presenca() no banco;
 * o cancelamento exige motivo e é gravado por cancelar_presenca().
 */
export default function Presenca() {
  const { data: rotas } = useOcupacaoRotas()
  const qc = useQueryClient()
  const toast = useToast()

  const [rotaId, setRotaId] = useState('')
  const [data, setData] = useState(hoje())
  const [alvo, setAlvo] = useState<AlvoCancelamento | null>(null)
  const [motivo, setMotivo] = useState('')

  useEffect(() => {
    if (!rotaId && rotas && rotas.length > 0) setRotaId(rotas[0].rota_id)
  }, [rotas, rotaId])

  const rotaSelecionada = rotas?.find((r) => r.rota_id === rotaId)

  const { data: manifesto, isLoading, error } = useQuery({
    queryKey: ['manifesto', rotaId, data],
    enabled: !!rotaId,
    queryFn: async () => {
      const { data: alocacoes, error: err } = await supabase
        .from('alocacao_estudante')
        .select('*, estudante:estudante_id (id, nome, prontuario, curso, perfil_uso)')
        .eq('rota_id', rotaId)
        .eq('ativa', true)
        .eq('situacao', 'alocado')
      if (err) throw err

      const ids = (alocacoes as unknown as Alocacao[]).map((a) => a.id)
      let presencas: PresencaTipo[] = []
      if (ids.length > 0) {
        const { data: p, error: erroP } = await supabase
          .from('presenca')
          .select('*')
          .eq('data', data)
          .in('alocacao_id', ids)
        if (erroP) throw erroP
        presencas = p as PresencaTipo[]
      }

      // Solicitações de volta avulsa do dia (migration 0012) — o balcão
      // precisa enxergar quem está aguardando decisão do motorista.
      let solicitacoes: SolicitacaoVolta[] = []
      if (ids.length > 0) {
        const { data: s, error: erroS } = await supabase
          .from('solicitacao_volta')
          .select('*')
          .eq('data', data)
          .in('alocacao_id', ids)
        if (erroS) throw erroS
        solicitacoes = s as SolicitacaoVolta[]
      }

      const porAlocacao = new Map(presencas.map((p) => [p.alocacao_id, p]))
      const solicitacaoPor = new Map(solicitacoes.map((s) => [s.alocacao_id, s]))
      return (alocacoes as unknown as Alocacao[])
        .map((a) => ({
          alocacao: a,
          presenca: porAlocacao.get(a.id) ?? null,
          solicitacao: solicitacaoPor.get(a.id) ?? null,
        }))
        .sort((x, y) => (x.alocacao.estudante?.nome ?? '').localeCompare(y.alocacao.estudante?.nome ?? ''))
    },
  })

  const confirmar = useMutation({
    mutationFn: async ({ estudanteId, trecho }: { estudanteId: string; trecho: Trecho }) => {
      const { data: r, error: err } = await supabase.rpc('confirmar_presenca', {
        p_estudante_id: estudanteId,
        p_trecho: trecho,
        p_data: data,
      })
      if (err) throw err
      return r as { mensagem: string }
    },
    onSuccess: (r) => {
      toast.sucesso(r.mensagem)
      qc.invalidateQueries({ queryKey: ['manifesto'] })
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  const cancelar = useMutation({
    mutationFn: async () => {
      if (!alvo) throw new Error('Nenhum trecho selecionado.')
      const { data: r, error: err } = await supabase.rpc('cancelar_presenca', {
        p_estudante_id: alvo.estudanteId,
        p_trecho: alvo.trecho,
        p_motivo: motivo.trim(),
        p_data: data,
      })
      if (err) throw err
      return r as { mensagem: string }
    },
    onSuccess: (r) => {
      toast.sucesso(r.mensagem)
      qc.invalidateQueries({ queryKey: ['manifesto'] })
      fecharCancelamento()
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  function abrirCancelamento(estudanteId: string, nome: string, trecho: Trecho) {
    setAlvo({ estudanteId, nome, trecho })
    setMotivo('')
  }

  function fecharCancelamento() {
    setAlvo(null)
    setMotivo('')
  }

  const kpis = useMemo(() => {
    const linhas = manifesto ?? []
    const ida = linhas.filter((l) => l.presenca?.confirmou_ida).length
    const volta = linhas.filter((l) => l.presenca?.confirmou_volta).length
    const cancelados = linhas.filter(
      (l) => l.presenca?.cancelou_ida || l.presenca?.cancelou_volta,
    ).length
    const aguardando = linhas.filter((l) => l.solicitacao?.status === 'pendente').length
    const capacidade = rotaSelecionada?.capacidade_maxima ?? 0
    return [
      { rotulo: 'Alocados', valor: linhas.length, tom: 'bg-primary/10 text-primary', Icone: IconeEstudante },
      { rotulo: 'Confirmaram ida', valor: ida, tom: 'bg-bg-success text-success', Icone: IconeCheck },
      { rotulo: 'Confirmaram volta', valor: volta, tom: 'bg-bg-accent text-accent', Icone: IconeCheck },
      { rotulo: 'Cancelamentos', valor: cancelados, tom: 'bg-bg-danger text-danger', Icone: IconeFechar },
      { rotulo: 'Voltas a decidir', valor: aguardando, tom: 'bg-bg-warn text-warn', Icone: IconeRelogio },
      {
        rotulo: 'Vagas remanescentes',
        valor: Math.max(0, capacidade - volta),
        tom: 'bg-tint text-muted',
        Icone: IconeVeiculo,
      },
    ]
  }, [manifesto, rotaSelecionada])

  return (
    <div>
      <CabecalhoPagina
        secao="Operação"
        titulo="Presença"
        descricao="Manifesto diário de embarque. As confirmações de ida e de volta são independentes."
        acoes={
          <>
            <input
              type="date"
              value={data}
              onChange={(e) => setData(e.target.value)}
              className="field w-auto py-2 text-[12.5px]"
            />
            <select
              value={rotaId}
              onChange={(e) => setRotaId(e.target.value)}
              className="field w-auto py-2 text-[12.5px]"
            >
              {rotas?.map((r) => (
                <option key={r.rota_id} value={r.rota_id}>
                  {r.codigo} · {r.nome}
                </option>
              ))}
            </select>
          </>
        }
      />

      {rotaSelecionada && (
        <div className="mb-3.5 flex animate-entrada flex-wrap items-center gap-x-4 gap-y-2 rounded-card border border-line bg-panel px-4 py-2.5 text-[12px] text-muted">
          <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono font-semibold text-primary">
            {rotaSelecionada.codigo}
          </span>
          <span className="font-medium text-ink">{rotaSelecionada.nome}</span>
          <HorarioRota partida={rotaSelecionada.horario_partida} retorno={rotaSelecionada.horario_retorno} />
          <span>Motorista: {rotaSelecionada.motorista}</span>
        </div>
      )}

      <div className="escalonado mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map(({ rotulo, valor, tom, Icone }) => (
          <div key={rotulo} className="card p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11.5px] text-muted">{rotulo}</div>
              <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${tom}`}>
                <Icone size={14} />
              </span>
            </div>
            <div className="mt-1.5 font-mono text-[24px] font-semibold">
              <NumeroAnimado valor={valor} />
            </div>
          </div>
        ))}
      </div>

      {error && <ErroCarregamento mensagem={mensagemErro(error)} />}
      {isLoading && <CarregandoTabela linhas={8} />}

      {manifesto && manifesto.length === 0 && (
        <Vazio
          titulo="Nenhum estudante alocado nesta rota"
          descricao="Execute a distribuição automática para popular o manifesto."
        />
      )}

      {manifesto && manifesto.length > 0 && (
        <div className="card animate-entrada overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-edge">
                <th className="th w-12">#</th>
                <th className="th">Estudante</th>
                <th className="th text-center">Ida</th>
                <th className="th text-center">Volta</th>
                <th className="th">Registro</th>
                <th className="th text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {manifesto.map(({ alocacao, presenca, solicitacao }, i) => {
                const est = alocacao.estudante
                const nome = est?.nome ?? '—'
                const perfilUso = est?.perfil_uso ?? 'ida_volta'
                const cancelamento =
                  presenca?.motivo_cancelamento_ida ?? presenca?.motivo_cancelamento_volta ?? null

                return (
                  <tr key={alocacao.id} className="border-b border-line last:border-0 hover:bg-panel">
                    <td className="td font-mono text-soft">
                      {String(i + 1).padStart(2, '0')}
                    </td>
                    <td className="td">
                      <div className="flex items-center gap-2.5">
                        <Avatar nome={nome} tamanho={30} />
                        <div className="min-w-0">
                          <div className="font-medium">{nome}</div>
                          <div className="font-mono text-[11px] text-soft">
                            Prontuário {est?.prontuario ?? '—'} · {ROTULO_PERFIL_USO[perfilUso]}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="td text-center">
                      <StatusTrecho
                        confirmado={presenca?.confirmou_ida}
                        cancelado={presenca?.cancelou_ida}
                        motivo={presenca?.motivo_cancelamento_ida}
                        naoSeAplica={perfilUso === 'somente_volta'}
                        hora={presenca?.hora_ida ? horaCurta(presenca.hora_ida) : undefined}
                      />
                    </td>
                    <td className="td text-center">
                      <StatusTrecho
                        confirmado={presenca?.confirmou_volta}
                        cancelado={presenca?.cancelou_volta}
                        motivo={presenca?.motivo_cancelamento_volta}
                        naoSeAplica={perfilUso === 'somente_ida'}
                        hora={presenca?.hora_volta ? horaCurta(presenca.hora_volta) : undefined}
                      />
                      {solicitacao && solicitacao.status !== 'cancelada' && (
                        <div className="mt-1 flex justify-center">
                          <Badge estilo={badgeSolicitacaoVolta(solicitacao.status)} />
                        </div>
                      )}
                    </td>
                    <td className="td text-[12px] text-muted">
                      <span className="font-mono">
                        {presenca?.hora_ida || presenca?.hora_volta
                          ? `${horaCurta(presenca.hora_ida)} · ${horaCurta(presenca.hora_volta)}`
                          : '—'}
                      </span>
                      {cancelamento && (
                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-danger">
                          <IconeAlerta size={11} />
                          Cancelado: {cancelamento}
                        </div>
                      )}
                      {solicitacao && solicitacao.status !== 'cancelada' && (
                        <div className="mt-1 max-w-[280px] text-[11px] leading-relaxed">
                          <span className="text-soft">Volta avulsa: </span>
                          {solicitacao.justificativa}
                          {solicitacao.motivo_recusa && (
                            <div className="mt-0.5 text-danger">
                              Recusada: {solicitacao.motivo_recusa}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="td">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {(['ida', 'volta'] as Trecho[]).map((trecho) => {
                          const naoUsa =
                            trecho === 'ida' ? perfilUso === 'somente_volta' : perfilUso === 'somente_ida'
                          const confirmou = trecho === 'ida' ? presenca?.confirmou_ida : presenca?.confirmou_volta
                          const rotulo = trecho === 'ida' ? 'Ida' : 'Volta'
                          if (naoUsa) return null
                          return confirmou ? (
                            <button
                              key={trecho}
                              onClick={() => abrirCancelamento(alocacao.estudante_id, nome, trecho)}
                              title={`Cancelar a presença de ${trecho}`}
                              className="btn rounded-md border border-danger/30 px-2.5 py-1 text-[11.5px] text-danger hover:bg-bg-danger"
                            >
                              <IconeFechar size={12} />
                              Cancelar {trecho}
                            </button>
                          ) : (
                            <button
                              key={trecho}
                              onClick={() =>
                                confirmar.mutate({ estudanteId: alocacao.estudante_id, trecho })
                              }
                              disabled={confirmar.isPending}
                              title={`Confirmar a presença de ${trecho}`}
                              className="btn rounded-md border border-success/35 bg-bg-success px-2.5 py-1 text-[11.5px] text-success hover:border-success hover:bg-success hover:text-white"
                            >
                              <IconeCheck size={12} />
                              {rotulo}
                            </button>
                          )
                        })}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        aberto={!!alvo}
        titulo={`Cancelar presença de ${alvo?.trecho ?? ''}`}
        descricao={alvo ? `${alvo.nome} · ${data}` : undefined}
        largura={480}
        onFechar={fecharCancelamento}
        rodape={
          <>
            <button onClick={fecharCancelamento} className="btn-ghost">
              Voltar
            </button>
            <button
              onClick={() => cancelar.mutate()}
              disabled={!motivo.trim() || cancelar.isPending}
              className="btn-danger"
            >
              {cancelar.isPending ? 'Cancelando…' : 'Confirmar cancelamento'}
            </button>
          </>
        }
      >
        <label>
          <span className="field-label">Motivo do cancelamento</span>
          <textarea
            rows={3}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ex.: estudante avisou que não vai embarcar hoje"
            className="field resize-none"
          />
          <span className="mt-1 block text-[11.5px] text-muted">
            O motivo é obrigatório e fica registrado no log administrativo (RN12). O assento
            volta a ficar disponível para a rota.
          </span>
        </label>
      </Modal>
    </div>
  )
}
