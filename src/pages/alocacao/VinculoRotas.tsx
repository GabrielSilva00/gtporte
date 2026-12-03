import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { mensagemErro, supabase } from '../../lib/supabase'
import { DIAS_SEMANA, hora } from '../../lib/format'
import { Avatar } from '../../components/ui/Avatar'
import { Modal } from '../../components/ui/Modal'
import { CarregandoTabela } from '../../components/ui/Estados'
import { useToast } from '../../components/ui/Toast'
import { IconeAlerta } from '../../components/icons'
import {
  ROTULO_PERFIL_USO,
  type Alocacao,
  type Estudante,
  type OcupacaoRota,
  type PerfilUso,
} from '../../lib/types'

export type EstudanteSelecionado = Pick<Estudante, 'id' | 'nome' | 'prontuario' | 'curso'>

interface Aula {
  inicio: string
  fim: string
}

interface RotaLocal {
  id: string
  cidade_origem_id: string
  cidade_destino_id: string
  universidades: string[]
}

interface Props {
  estudante: EstudanteSelecionado | null
  /** Rotas não inativas, com horário e capacidade. */
  rotas: OcupacaoRota[]
  /** Todas as alocações ativas: dão as vagas de cada rota em cada dia. */
  alocacoes: Alocacao[]
  onFechar: () => void
  onSalvo: () => void
}

/**
 * Grade do estudante, dia a dia, com a rota de cada dia ao lado. O mesmo
 * estudante pode ir numa rota na segunda e noutra na terça (0022); aqui a
 * secretaria escolhe à mão e o banco grava como ajuste manual (0032).
 */
export function VinculoRotas({ estudante, rotas, alocacoes, onFechar, onSalvo }: Props) {
  const toast = useToast()
  const id = estudante?.id ?? null

  const { data, isLoading } = useQuery({
    queryKey: ['vinculo-rotas', id],
    enabled: !!id,
    queryFn: async () => {
      const [grade, est, rot] = await Promise.all([
        supabase
          .from('grade_horaria')
          .select('dia_semana, hora_inicio, hora_fim')
          .eq('estudante_id', id!),
        supabase
          .from('estudante')
          .select(
            'cidade_id, universidade_id, perfil_uso, status_documental, universidade:universidade_id (nome), cidade:cidade_id (nome)',
          )
          .eq('id', id!)
          .single(),
        supabase
          .from('rota')
          .select('id, cidade_origem_id, cidade_destino_id, rota_universidade (universidade_id)'),
      ])
      const erro = grade.error ?? est.error ?? rot.error
      if (erro) throw erro

      // Uma linha por dia, do início da primeira aula ao fim da última — a
      // mesma conta que a distribuição automática faz.
      const aulas = new Map<number, Aula>()
      for (const g of grade.data ?? []) {
        const atual = aulas.get(g.dia_semana)
        aulas.set(g.dia_semana, {
          inicio: !atual || g.hora_inicio < atual.inicio ? g.hora_inicio : atual.inicio,
          fim: !atual || g.hora_fim > atual.fim ? g.hora_fim : atual.fim,
        })
      }

      const e = est.data as unknown as {
        cidade_id: string
        universidade_id: string
        perfil_uso: PerfilUso
        status_documental: string
        universidade: { nome: string } | null
        cidade: { nome: string } | null
      }

      const rotasLocais = new Map<string, RotaLocal>(
        (
          (rot.data ?? []) as unknown as {
            id: string
            cidade_origem_id: string
            cidade_destino_id: string
            rota_universidade: { universidade_id: string }[]
          }[]
        ).map((r) => [
          r.id,
          {
            id: r.id,
            cidade_origem_id: r.cidade_origem_id,
            cidade_destino_id: r.cidade_destino_id,
            universidades: r.rota_universidade.map((u) => u.universidade_id),
          },
        ]),
      )

      return { aulas, estudante: e, rotasLocais }
    },
  })

  /** Rota atual de cada dia: a específica do dia vence a de "todos os dias". */
  const atuais = useMemo(() => {
    const mapa = new Map<number, Alocacao>()
    if (!id) return mapa
    const minhas = alocacoes.filter((a) => a.estudante_id === id)
    for (const d of DIAS_SEMANA) {
      const doDia =
        minhas.find((a) => a.dia_semana === d.numero) ?? minhas.find((a) => a.dia_semana == null)
      if (doDia) mapa.set(d.numero, doDia)
    }
    return mapa
  }, [alocacoes, id])

  const inicial = useMemo(() => {
    const valores: Record<number, string> = {}
    for (const d of DIAS_SEMANA) {
      const a = atuais.get(d.numero)
      valores[d.numero] = a?.situacao === 'alocado' && a.rota_id ? a.rota_id : ''
    }
    return valores
  }, [atuais])

  const [escolhas, setEscolhas] = useState<Record<number, string>>(inicial)
  useEffect(() => setEscolhas(inicial), [inicial])

  /** Estudantes distintos de cada rota em cada dia, sem contar este. */
  const ocupados = useMemo(() => {
    const mapa = new Map<string, Set<string>>()
    for (const a of alocacoes) {
      if (!a.rota_id || a.situacao !== 'alocado' || a.estudante_id === id) continue
      const dias = a.dia_semana == null ? DIAS_SEMANA.map((d) => d.numero) : [a.dia_semana]
      for (const d of dias) {
        const chave = `${a.rota_id}:${d}`
        const s = mapa.get(chave) ?? new Set<string>()
        s.add(a.estudante_id)
        mapa.set(chave, s)
      }
    }
    return mapa
  }, [alocacoes, id])

  function vagas(rota: OcupacaoRota, dia: number) {
    return rota.capacidade_maxima - (ocupados.get(`${rota.rota_id}:${dia}`)?.size ?? 0)
  }

  /** Mesma regra da distribuição (0030): cidade, universidade e horário do dia. */
  function compativel(rota: OcupacaoRota, aula: Aula | undefined) {
    if (!data || !aula) return false
    const r = data.rotasLocais.get(rota.rota_id)
    const e = data.estudante
    if (!r) return false
    if (e.cidade_id !== r.cidade_origem_id && e.cidade_id !== r.cidade_destino_id) return false
    if (r.universidades.length > 0 && !r.universidades.includes(e.universidade_id)) return false
    const ida = e.perfil_uso !== 'somente_volta'
    const volta = e.perfil_uso !== 'somente_ida'
    if (ida && rota.horario_partida > aula.inicio) return false
    if (volta && rota.horario_retorno < aula.fim) return false
    return true
  }

  const alterados = DIAS_SEMANA.filter((d) => (escolhas[d.numero] ?? '') !== inicial[d.numero])

  const salvar = useMutation({
    mutationFn: async () => {
      const p_rotas: Record<string, string | null> = {}
      for (const d of alterados) p_rotas[String(d.numero)] = escolhas[d.numero] || null
      const { error } = await supabase.rpc('definir_rotas_estudante', {
        p_estudante_id: id,
        p_rotas,
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.sucesso('Rotas do estudante atualizadas.')
      onSalvo()
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  const tirarDeTodas = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('mover_alocacao_manual', {
        p_estudante_id: id,
        p_rota_destino_id: null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.sucesso('Estudante retirado das rotas e enviado para a fila de espera.')
      onSalvo()
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  const salvando = salvar.isPending || tirarDeTodas.isPending
  const diasComAula = DIAS_SEMANA.filter((d) => data?.aulas.has(d.numero))
  const temRota = [...atuais.values()].some((a) => a.situacao === 'alocado' && a.rota_id)

  /** Aplica a mesma rota a todos os dias com aula (onde houver vaga). */
  function aplicarATodos(rotaId: string) {
    setEscolhas((atual) => {
      const novo = { ...atual }
      const rota = rotas.find((r) => r.rota_id === rotaId)
      for (const d of diasComAula) {
        if (!rotaId || (rota && vagas(rota, d.numero) > 0)) novo[d.numero] = rotaId
      }
      return novo
    })
  }

  return (
    <Modal
      aberto={!!estudante}
      titulo={estudante?.nome ?? 'Estudante'}
      descricao={
        estudante
          ? `Prontuário ${estudante.prontuario ?? '-'} · ${estudante.curso ?? 'curso não informado'}`
          : undefined
      }
      largura={860}
      onFechar={onFechar}
      rodape={
        <>
          {temRota && (
            <button
              onClick={() => tirarDeTodas.mutate()}
              disabled={salvando}
              className="btn-danger mr-auto"
            >
              Tirar de todas as rotas
            </button>
          )}
          <button onClick={onFechar} className="btn-ghost">
            Cancelar
          </button>
          <button
            onClick={() => salvar.mutate()}
            disabled={alterados.length === 0 || salvando}
            className="btn-primary"
          >
            {salvar.isPending
              ? 'Salvando…'
              : alterados.length > 1
                ? `Salvar ${alterados.length} dias`
                : 'Salvar'}
          </button>
        </>
      }
    >
      {estudante && (
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center gap-3 rounded-btn border border-line bg-panel px-3.5 py-3">
            <Avatar nome={estudante.nome} tamanho={38} />
            <div className="min-w-0 flex-1 text-[12px] text-muted">
              <div className="text-[13px] font-medium text-ink">{estudante.nome}</div>
              {data && (
                <div className="mt-0.5">
                  {[
                    data.estudante.cidade?.nome,
                    data.estudante.universidade?.nome,
                    ROTULO_PERFIL_USO[data.estudante.perfil_uso],
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>
            {diasComAula.length > 1 && (
              <label className="flex items-center gap-2 text-[12px] text-muted">
                Mesma rota em todos os dias
                <select
                  value=""
                  onChange={(e) => aplicarATodos(e.target.value)}
                  className="field w-[170px] py-1.5 text-[12.5px]"
                >
                  <option value="" disabled>
                    Escolher…
                  </option>
                  {rotas.map((r) => (
                    <option key={r.rota_id} value={r.rota_id}>
                      {r.codigo} · {hora(r.horario_partida)}→{hora(r.horario_retorno)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {data?.estudante.status_documental !== undefined &&
            data.estudante.status_documental !== 'aprovado' && (
              <div className="flex gap-2 rounded-btn bg-bg-warn px-3.5 py-2.5 text-[12px] text-fg-warn">
                <span className="mt-px shrink-0">
                  <IconeAlerta size={14} />
                </span>
                Documentação ainda não aprovada: a distribuição automática não inclui este estudante,
                mas o vínculo manual vale.
              </div>
            )}

          {isLoading ? (
            <CarregandoTabela linhas={5} />
          ) : (
            <div className="overflow-hidden rounded-[10px] border border-line">
              <div className="hidden grid-cols-[96px_130px_1fr_120px] gap-3 border-b border-line bg-panel px-3.5 py-2 text-[10.5px] uppercase tracking-wide text-soft sm:grid">
                <span>Dia</span>
                <span>Aulas</span>
                <span>Rota do dia</span>
                <span className="text-right">Situação</span>
              </div>
              {DIAS_SEMANA.map((d) => {
                const aula = data?.aulas.get(d.numero)
                const atual = atuais.get(d.numero)
                const valor = escolhas[d.numero] ?? ''
                const mudou = valor !== inicial[d.numero]
                const compativeis = rotas.filter((r) => compativel(r, aula))
                const outras = rotas.filter((r) => !compativel(r, aula))
                const escolhida = rotas.find((r) => r.rota_id === valor)
                const fora = !!escolhida && !!aula && !compativel(escolhida, aula)

                const opcao = (r: OcupacaoRota) => {
                  const livres = vagas(r, d.numero)
                  return (
                    <option key={r.rota_id} value={r.rota_id} disabled={livres <= 0 && r.rota_id !== valor}>
                      {r.codigo} · {hora(r.horario_partida)}→{hora(r.horario_retorno)} ·{' '}
                      {livres > 0 ? `${livres} vaga(s)` : 'sem vaga'}
                    </option>
                  )
                }

                return (
                  <div
                    key={d.numero}
                    className={`grid grid-cols-1 items-center gap-1.5 border-b border-line px-3.5 py-2.5 last:border-b-0 sm:grid-cols-[96px_130px_1fr_120px] sm:gap-3 ${
                      mudou ? 'bg-primary/[0.05]' : ''
                    } ${aula ? '' : 'opacity-70'}`}
                  >
                    <span className="text-[12.5px] font-medium">{d.rotulo}</span>
                    <span className="font-mono text-[12px] text-muted">
                      {aula ? `${hora(aula.inicio)}–${hora(aula.fim)}` : 'sem aula'}
                    </span>
                    <div>
                      <select
                        value={valor}
                        disabled={salvando}
                        onChange={(e) => setEscolhas((s) => ({ ...s, [d.numero]: e.target.value }))}
                        className="field py-2 text-[12.5px]"
                        aria-label={`Rota de ${d.rotulo}`}
                      >
                        <option value="">
                          {inicial[d.numero]
                            ? 'Desvincular rota deste dia'
                            : aula || atual
                              ? 'Automático (a distribuição decide)'
                              : 'Não usa transporte'}
                        </option>
                        {valor && !escolhida && <option value={valor} disabled>Rota vinculada indisponível</option>}
                        {aula && compativeis.length > 0 && (
                          <optgroup label="Compatíveis com a aula">{compativeis.map(opcao)}</optgroup>
                        )}
                        <optgroup label={aula && compativeis.length > 0 ? 'Outras rotas' : 'Rotas'}>
                          {(aula ? outras : rotas).map(opcao)}
                        </optgroup>
                      </select>
                      {mudou && !valor && inicial[d.numero] && (
                        <span className="mt-1 block text-[11px] text-muted">
                          Ao salvar, o vínculo deste dia será encerrado.
                        </span>
                      )}
                      {fora && (
                        <span className="mt-1 block text-[11px] text-warn">
                          Fora da cidade, da universidade ou do horário desta aula.
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] sm:text-right">
                      <Situacao alocacao={atual} mudou={mudou} />
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

function Situacao({ alocacao, mudou }: { alocacao?: Alocacao; mudou: boolean }) {
  if (mudou) {
    return <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">alterado</span>
  }
  if (!alocacao) return <span className="text-soft">—</span>
  if (alocacao.situacao === 'alocado' && alocacao.rota_id) {
    return (
      <span
        className={`rounded-full px-2 py-0.5 font-medium ${
          alocacao.origem === 'manual' ? 'bg-bg-accent text-accent' : 'bg-bg-success text-success'
        }`}
      >
        {alocacao.origem === 'manual' ? 'manual' : 'automática'}
      </span>
    )
  }
  return (
    <span
      className={`rounded-full px-2 py-0.5 font-medium ${
        alocacao.situacao === 'sem_rota' ? 'bg-bg-danger text-danger' : 'bg-bg-warn text-fg-warn'
      }`}
    >
      {alocacao.situacao === 'sem_rota' ? 'sem rota' : 'fila de espera'}
    </span>
  )
}
