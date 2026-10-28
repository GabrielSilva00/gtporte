import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useOcupacaoRotas } from '../hooks/useCadastros'
import { mensagemErro, supabase } from '../lib/supabase'
import { DIAS_SEMANA, hora, percentual } from '../lib/format'
import { Avatar } from '../components/ui/Avatar'
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina'
import { HorarioRota } from '../components/ui/HorarioRota'
import { NumeroAnimado } from '../components/ui/Numero'
import { Modal } from '../components/ui/Modal'
import { ProgressBar } from '../components/ui/ProgressBar'
import { useToast } from '../components/ui/Toast'
import { CarregandoCards, ErroCarregamento } from '../components/ui/Estados'
import { IconeAlerta, IconeCheck, IconeChevron, IconeRecarregar, IconeRelogio } from '../components/icons'
import type {
  Alocacao as AlocacaoTipo,
  OcupacaoRota,
  ResultadoDistribuicao,
} from '../lib/types'

/**
 * RF09 (distribuição automática) e RF10 (ajuste manual).
 * A regra de negócio inteira roda no Postgres — ver executar_distribuicao()
 * e mover_alocacao_manual() em supabase/migrations/.
 */
export default function Alocacao() {
  const { data: ocupacoes, isLoading: carregandoRotas } = useOcupacaoRotas()
  const qc = useQueryClient()
  const toast = useToast()

  const [resultado, setResultado] = useState<ResultadoDistribuicao | null>(null)
  const [abertas, setAbertas] = useState<Set<string>>(new Set())
  const [selecionado, setSelecionado] = useState<AlocacaoTipo | null>(null)
  const [rotaDestino, setRotaDestino] = useState('')

  const { data: alocacoes, isLoading, error } = useQuery({
    queryKey: ['alocacoes-painel'],
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('alocacao_estudante')
        .select(
          '*, estudante:estudante_id (id, nome, prontuario, curso, perfil_uso), rota:rota_id (id, codigo, nome)',
        )
        .eq('ativa', true)
      if (err) throw err
      return data as unknown as AlocacaoTipo[]
    },
  })

  // Horário de aulas por estudante — exibido junto do nome na listagem
  const { data: grades } = useQuery({
    queryKey: ['grades-resumo'],
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('grade_horaria')
        .select('estudante_id, hora_inicio, hora_fim')
      if (err) throw err
      // A grade tem uma linha por dia; o intervalo que importa para a rota
      // é o mais cedo até o mais tarde da semana, igual ao motor do banco.
      const faixa = new Map<string, { inicio: string; fim: string }>()
      data.forEach((g) => {
        const atual = faixa.get(g.estudante_id)
        faixa.set(g.estudante_id, {
          inicio: !atual || g.hora_inicio < atual.inicio ? g.hora_inicio : atual.inicio,
          fim: !atual || g.hora_fim > atual.fim ? g.hora_fim : atual.fim,
        })
      })
      return new Map(
        [...faixa].map(([id, f]) => [id, `${hora(f.inicio)}–${hora(f.fim)}`] as const),
      )
    },
  })

  function invalidar() {
    qc.invalidateQueries({ queryKey: ['alocacoes-painel'] })
    qc.invalidateQueries({ queryKey: ['alocacoes-ativas'] })
    qc.invalidateQueries({ queryKey: ['ocupacao-rotas'] })
    qc.invalidateQueries({ queryKey: ['contadores-nav'] })
    qc.invalidateQueries({ queryKey: ['dashboard-totais'] })
    qc.invalidateQueries({ queryKey: ['notificacoes'] })
    qc.invalidateQueries({ queryKey: ['rotas'] })
  }

  const executar = useMutation({
    mutationFn: async () => {
      const { data, error: err } = await supabase.rpc('executar_distribuicao')
      if (err) throw err
      return data as ResultadoDistribuicao
    },
    onSuccess: (r) => {
      setResultado(r)
      // A função do banco já devolveu os dois formatos ao longo do projeto:
      // objetos {tipo, texto} e strings puras. Aceitamos os dois.
      ;(r.mensagens ?? []).forEach((m) => {
        if (typeof m === 'string') toast.alerta(m)
        else toast.notificar(m.tipo, m.texto)
      })
      toast.sucesso(`Distribuição concluída: ${r.alocados} estudante(s) alocado(s).`)
      invalidar()
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  const mover = useMutation({
    mutationFn: async ({ estudanteId, rotaId }: { estudanteId: string; rotaId: string | null }) => {
      const { error: err } = await supabase.rpc('mover_alocacao_manual', {
        p_estudante_id: estudanteId,
        p_rota_destino_id: rotaId,
      })
      if (err) throw err
    },
    onSuccess: (_dados, variaveis) => {
      toast.sucesso(
        variaveis.rotaId
          ? 'Estudante movido para a rota selecionada.'
          : 'Estudante removido da rota e enviado para a fila de espera.',
      )
      fecharCartao()
      invalidar()
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  const { porRota, fila, semRota, diasPor } = useMemo(() => {
    const porRota = new Map<string, AlocacaoTipo[]>()
    const fila: AlocacaoTipo[] = []
    const semRota: AlocacaoTipo[] = []
    // Desde a 0022 a distribuição cria uma alocação por dia da semana: o
    // mesmo estudante aparece uma vez por grupo, com os dias reunidos.
    const diasPor = new Map<string, (number | null)[]>()

    ;(alocacoes ?? []).forEach((a) => {
      const grupo =
        a.rota_id && a.situacao === 'alocado' ? a.rota_id : a.situacao === 'sem_rota' ? 'sem' : 'fila'
      const chave = `${grupo}:${a.estudante_id}`
      const dias = diasPor.get(chave)
      if (dias) {
        dias.push(a.dia_semana ?? null)
        return
      }
      diasPor.set(chave, [a.dia_semana ?? null])

      if (grupo === 'sem') semRota.push(a)
      else if (grupo === 'fila') fila.push(a)
      else {
        const lista = porRota.get(grupo) ?? []
        lista.push(a)
        porRota.set(grupo, lista)
      }
    })

    const porNome = (x: AlocacaoTipo, y: AlocacaoTipo) =>
      (x.estudante?.nome ?? '').localeCompare(y.estudante?.nome ?? '')
    porRota.forEach((lista) => lista.sort(porNome))
    fila.sort(porNome)
    semRota.sort(porNome)

    return { porRota, fila, semRota, diasPor }
  }, [alocacoes])

  /** "Seg, Qua, Sex" — ou nada quando a alocação vale para todos os dias. */
  function diasDe(grupo: string, estudanteId: string): string {
    const dias = diasPor.get(`${grupo}:${estudanteId}`) ?? []
    if (dias.length === 0 || dias.includes(null)) return ''
    return DIAS_SEMANA.filter((d) => dias.includes(d.numero))
      .map((d) => d.curto)
      .join(', ')
  }

  const rotasAtivas = useMemo(
    () => (ocupacoes ?? []).filter((o) => o.status !== 'inativa'),
    [ocupacoes],
  )

  function alternarRota(id: string) {
    setAbertas((atual) => {
      const proxima = new Set(atual)
      if (proxima.has(id)) proxima.delete(id)
      else proxima.add(id)
      return proxima
    })
  }

  function abrirCartao(a: AlocacaoTipo) {
    setSelecionado(a)
    setRotaDestino('')
  }

  function fecharCartao() {
    setSelecionado(null)
    setRotaDestino('')
  }

  const totais = useMemo(() => {
    // Estudantes distintos: quem usa duas rotas em dias diferentes conta uma vez
    const alocados = new Set<string>()
    porRota.forEach((lista) => lista.forEach((a) => alocados.add(a.estudante_id)))
    return { alocado: alocados.size, fila: fila.length, semRota: semRota.length }
  }, [porRota, fila, semRota])

  const totalGeral = totais.alocado + totais.fila + totais.semRota
  const indicadores = [
    {
      valor: totais.alocado,
      rotulo: 'alocados com sucesso',
      classe: 'bg-bg-success text-success',
      barra: 'bg-success',
      Icone: IconeCheck,
    },
    {
      valor: totais.fila,
      rotulo: 'na fila de espera',
      classe: 'bg-bg-warn text-warn',
      barra: 'bg-warn',
      Icone: IconeRelogio,
    },
    {
      valor: totais.semRota,
      rotulo: 'sem rota compatível',
      classe: 'bg-bg-danger text-danger',
      barra: 'bg-danger',
      Icone: IconeAlerta,
    },
  ]

  /** Vagas restantes por rota — usado para bloquear destinos lotados (RN03). */
  const vagas = useMemo(() => {
    const mapa = new Map<string, number>()
    rotasAtivas.forEach((o) => {
      mapa.set(o.rota_id, o.capacidade_maxima - (porRota.get(o.rota_id)?.length ?? 0))
    })
    return mapa
  }, [rotasAtivas, porRota])

  const rotaAtualDoSelecionado = selecionado?.rota_id ?? null

  return (
    <div>
      <CabecalhoPagina
        secao="Operação"
        titulo="Alocação"
        descricao="Distribui estudantes nas rotas compatíveis com sua grade respeitando a capacidade dos veículos."
        acoes={
          <button
            onClick={() => executar.mutate()}
            disabled={executar.isPending}
            className="btn-primary px-[18px] py-2.5"
          >
            <span className={executar.isPending ? 'animate-spin' : ''}>
              <IconeRecarregar size={15} />
            </span>
            {executar.isPending ? 'Processando…' : 'Executar alocação'}
          </button>
        }
      />

      {resultado && (
        <div className="mb-4 flex animate-entrada items-center gap-2 rounded-card border border-success/25 bg-bg-success px-4 py-2.5 font-mono text-[11.5px] text-success">
          <IconeCheck size={14} />
          Última execução: {resultado.duracao_ms} ms · limite RNF03: 10.000 ms
        </div>
      )}

      <div className="escalonado mb-5 grid grid-cols-1 gap-3 md:grid-cols-3">
        {indicadores.map(({ valor, rotulo, classe, barra, Icone }) => (
          <div key={rotulo} className="card card-interativo overflow-hidden p-4">
            <div className="flex items-center gap-3">
              <div className={`flex h-10 w-10 items-center justify-center rounded-[10px] ${classe}`}>
                <Icone size={18} />
              </div>
              <div>
                <div className="text-[24px] font-semibold leading-tight tracking-[-0.02em]">
                  {executar.isPending ? '…' : <NumeroAnimado valor={valor} />}
                </div>
                <div className="text-[11.5px] text-muted">{rotulo}</div>
              </div>
            </div>
            <div className="mt-3 h-1 overflow-hidden rounded-full bg-tint">
              <div
                className={`h-full origin-left animate-crescer rounded-full transition-[width] duration-500 ${barra}`}
                style={{ width: `${percentual(valor, totalGeral)}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      {error && <ErroCarregamento mensagem={mensagemErro(error)} />}
      {(isLoading || carregandoRotas) && <CarregandoCards itens={4} altura={78} />}

      {/* ---------------- Rotas ---------------- */}
      {ocupacoes && (
        <div className="card mb-3.5 animate-entrada p-[18px]">
          <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-[15px] font-semibold">Rotas</div>
            <div className="flex items-center gap-3 text-[11.5px] text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-[7px] w-[7px] rounded-full bg-success" /> partida
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-[7px] w-[7px] rounded-full border-[1.5px] border-accent" /> retorno
              </span>
              <span className="hidden sm:inline">· clique para ver os estudantes</span>
            </div>
          </div>

          <div className="escalonado flex flex-col gap-2">
            {rotasAtivas.map((o) => (
              <CartaoRota
                key={o.rota_id}
                rota={o}
                alocados={porRota.get(o.rota_id) ?? []}
                aberta={abertas.has(o.rota_id)}
                grades={grades}
                onAlternar={() => alternarRota(o.rota_id)}
                onSelecionar={abrirCartao}
                dias={(id) => diasDe(o.rota_id, id)}
              />
            ))}

            {rotasAtivas.length === 0 && (
              <div className="py-8 text-center text-[12.5px] text-muted">
                Nenhuma rota ativa cadastrada.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------------- Pendências ---------------- */}
      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
        <ListaPendencia
          titulo="Fila de espera"
          descricao="Há rota compatível com a grade, mas o veículo está sem vaga."
          tom="warn"
          itens={fila}
          onSelecionar={abrirCartao}
          dias={(id) => diasDe('fila', id)}
        />
        <ListaPendencia
          titulo="Sem rota compatível"
          descricao="Nenhuma rota atende a universidade e o horário de aulas."
          tom="danger"
          itens={semRota}
          onSelecionar={abrirCartao}
          dias={(id) => diasDe('sem', id)}
        />
      </div>

      {/* ---------------- Cartão de ações do estudante ---------------- */}
      <Modal
        aberto={!!selecionado}
        titulo={selecionado?.estudante?.nome ?? 'Estudante'}
        descricao={
          selecionado
            ? `Prontuário ${selecionado.estudante?.prontuario ?? '-'} · ${
                selecionado.estudante?.curso ?? 'curso não informado'
              }`
            : undefined
        }
        largura={520}
        onFechar={fecharCartao}
        rodape={
          <>
            {rotaAtualDoSelecionado && (
              <button
                onClick={() =>
                  selecionado &&
                  mover.mutate({ estudanteId: selecionado.estudante_id, rotaId: null })
                }
                disabled={mover.isPending}
                className="btn-danger mr-auto"
              >
                Remover da rota
              </button>
            )}
            <button onClick={fecharCartao} className="btn-ghost">
              Cancelar
            </button>
            <button
              onClick={() =>
                selecionado &&
                mover.mutate({ estudanteId: selecionado.estudante_id, rotaId: rotaDestino })
              }
              disabled={!rotaDestino || mover.isPending}
              className="btn-primary"
            >
              {mover.isPending ? 'Salvando…' : rotaAtualDoSelecionado ? 'Trocar de rota' : 'Alocar na rota'}
            </button>
          </>
        }
      >
        {selecionado && (
          <div className="flex flex-col gap-3.5">
            <div className="flex items-center gap-3 rounded-btn border border-line bg-panel px-3.5 py-3">
              <Avatar nome={selecionado.estudante?.nome ?? '?'} tamanho={38} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium">{selecionado.estudante?.nome}</div>
                <div className="mt-0.5 font-mono text-[11.5px] text-muted">
                  {grades?.get(selecionado.estudante_id) ?? 'sem grade horária'}
                </div>
              </div>
              <div className="shrink-0 text-right text-[11.5px]">
                <div className="text-soft">Situação atual</div>
                <div
                  className={`mt-0.5 inline-block rounded-full px-2 py-0.5 font-medium ${
                    selecionado.rota
                      ? 'bg-primary/10 text-primary'
                      : selecionado.situacao === 'sem_rota'
                        ? 'bg-bg-danger text-danger'
                        : 'bg-bg-warn text-fg-warn'
                  }`}
                >
                  {selecionado.rota
                    ? selecionado.rota.codigo
                    : selecionado.situacao === 'sem_rota'
                      ? 'Sem rota'
                      : 'Fila de espera'}
                </div>
              </div>
            </div>

            {selecionado.motivo && (
              <div className="flex gap-2 rounded-btn bg-bg-warn px-3.5 py-2.5 text-[12px] text-fg-warn">
                <span className="mt-px shrink-0">
                  <IconeAlerta size={14} />
                </span>
                {selecionado.motivo}
              </div>
            )}

            <label>
              <span className="field-label">
                {rotaAtualDoSelecionado ? 'Nova rota' : 'Rota de destino'}
              </span>
              <select
                value={rotaDestino}
                onChange={(e) => setRotaDestino(e.target.value)}
                className="field"
              >
                <option value="">Selecione…</option>
                {rotasAtivas
                  .filter((o) => o.rota_id !== rotaAtualDoSelecionado)
                  .map((o) => {
                    const livres = vagas.get(o.rota_id) ?? 0
                    return (
                      <option key={o.rota_id} value={o.rota_id} disabled={livres <= 0}>
                        {o.codigo} · {o.nome} · {livres > 0 ? `${livres} vaga(s)` : 'sem vaga'}
                      </option>
                    )
                  })}
              </select>
              <span className="mt-1 block text-[11.5px] text-muted">
                O ajuste é marcado como manual e a próxima distribuição automática o preserva
                (RN10).
              </span>
            </label>
          </div>
        )}
      </Modal>
    </div>
  )
}

/** Card de rota que expande para baixo com os estudantes alocados. */
function CartaoRota({
  rota,
  alocados,
  aberta,
  grades,
  onAlternar,
  onSelecionar,
  dias,
}: {
  rota: OcupacaoRota
  alocados: AlocacaoTipo[]
  aberta: boolean
  grades?: Map<string, string>
  onAlternar: () => void
  onSelecionar: (a: AlocacaoTipo) => void
  /** Dias em que o estudante usa este grupo (vazio = todos). */
  dias: (estudanteId: string) => string
}) {
  const pct = percentual(alocados.length, rota.capacidade_maxima)
  const restam = rota.capacidade_maxima - alocados.length

  const corRestam = restam <= 0 ? 'text-danger' : pct >= 80 ? 'text-warn' : 'text-success'

  return (
    <div
      className={`overflow-hidden rounded-[11px] border transition-all duration-200 ${
        aberta
          ? 'border-primary/30 bg-panel shadow-card'
          : 'border-line hover:border-edge hover:bg-panel'
      }`}
    >
      <button
        onClick={onAlternar}
        aria-expanded={aberta}
        className="flex w-full items-center gap-3.5 px-3.5 py-3 text-left"
      >
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-all duration-200 ${
            aberta ? 'rotate-0 bg-primary text-primary-fg' : '-rotate-90 bg-tint text-muted'
          }`}
        >
          <IconeChevron size={13} />
        </span>

        <div className="shrink-0 rounded-md bg-primary/10 px-2 py-1 font-mono text-[12px] font-semibold text-primary">
          {rota.codigo}
        </div>

        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium">{rota.nome}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-soft">
            <HorarioRota partida={rota.horario_partida} retorno={rota.horario_retorno} />
            <span className="truncate">{rota.motorista}</span>
          </div>
        </div>

        {alocados.length > 0 && (
          <div className="hidden shrink-0 -space-x-2 lg:flex">
            {alocados.slice(0, 4).map((a) => (
              <span key={a.id} className="rounded-full ring-2 ring-surface">
                <Avatar nome={a.estudante?.nome ?? '?'} tamanho={24} />
              </span>
            ))}
            {alocados.length > 4 && (
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-tint font-mono text-[9.5px] text-muted ring-2 ring-surface">
                +{alocados.length - 4}
              </span>
            )}
          </div>
        )}

        <div className="hidden w-[90px] shrink-0 sm:block">
          <ProgressBar percentual={pct} altura={5} />
        </div>

        <div className="w-[86px] shrink-0 text-right">
          <div className="font-mono text-[13px] font-semibold">
            {alocados.length}
            <span className="text-muted">/{rota.capacidade_maxima}</span>
          </div>
          <div className={`text-[10.5px] ${corRestam}`}>
            {restam > 0 ? `restam ${restam}` : 'sem vaga'}
          </div>
        </div>
      </button>

      {aberta && (
        <div className="animate-entrada border-t border-line px-3.5 py-3">
          {alocados.length === 0 ? (
            <div className="py-4 text-center text-[12px] text-muted">
              Nenhum estudante alocado nesta rota.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
              {alocados.map((a) => (
                <LinhaEstudante
                  key={a.id}
                  alocacao={a}
                  detalhe={[
                    a.estudante?.curso ?? '—',
                    grades?.get(a.estudante_id) ?? 'sem grade',
                    dias(a.estudante_id),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  onSelecionar={onSelecionar}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** Fila de espera / sem rota compatível, listadas abaixo das rotas. */
const TOM = {
  warn: { texto: 'text-warn', fundo: 'bg-bg-warn', faixa: 'bg-warn', Icone: IconeRelogio },
  danger: { texto: 'text-danger', fundo: 'bg-bg-danger', faixa: 'bg-danger', Icone: IconeAlerta },
} as const

function ListaPendencia({
  titulo,
  descricao,
  tom,
  itens,
  onSelecionar,
  dias,
}: {
  titulo: string
  descricao: string
  tom: keyof typeof TOM
  itens: AlocacaoTipo[]
  onSelecionar: (a: AlocacaoTipo) => void
  dias: (estudanteId: string) => string
}) {
  const { texto, fundo, faixa, Icone } = TOM[tom]
  return (
    <div className="card animate-entrada p-[18px]">
      <div className="mb-3 flex items-start gap-3">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${fundo} ${texto}`}>
          <Icone size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[14.5px] font-semibold">{titulo}</div>
          <p className="mt-0.5 text-[11.5px] text-muted">{descricao}</p>
        </div>
        <div className={`rounded-full px-2.5 py-0.5 font-mono text-[12.5px] font-semibold ${fundo} ${texto}`}>
          {itens.length}
        </div>
      </div>

      <div className="flex max-h-[320px] flex-col gap-1.5 overflow-y-auto">
        {itens.map((a) => (
          <LinhaEstudante
            key={a.id}
            alocacao={a}
            detalhe={[a.motivo ?? 'Aguardando vaga', dias(a.estudante_id)].filter(Boolean).join(' · ')}
            faixa={faixa}
            onSelecionar={onSelecionar}
          />
        ))}
        {itens.length === 0 && (
          <div className="flex flex-col items-center gap-1.5 py-6 text-center text-[11.5px] text-muted">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-bg-success text-success">
              <IconeCheck size={14} />
            </span>
            Nenhuma pendência.
          </div>
        )}
      </div>
    </div>
  )
}

function LinhaEstudante({
  alocacao,
  detalhe,
  faixa,
  onSelecionar,
}: {
  alocacao: AlocacaoTipo
  detalhe: string
  /** Classe de cor da faixa lateral; sem ela, a cor indica a origem da alocação. */
  faixa?: string
  onSelecionar: (a: AlocacaoTipo) => void
}) {
  const manual = alocacao.origem === 'manual'

  return (
    <button
      onClick={() => onSelecionar(alocacao)}
      className="group flex items-center gap-2.5 rounded-field border border-edge bg-surface px-2.5 py-2 text-left transition-all duration-150 hover:-translate-y-px hover:border-primary/40 hover:shadow-card"
      title="Abrir opções de alocação"
    >
      <span
        className={`h-[26px] w-1 shrink-0 rounded-full ${faixa ?? (manual ? 'bg-accent' : 'bg-primary')}`}
      />
      <Avatar nome={alocacao.estudante?.nome ?? '?'} tamanho={26} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12px] font-medium">{alocacao.estudante?.nome ?? '—'}</div>
        <div className="truncate text-[10.5px] text-soft">{detalhe}</div>
      </div>
      {manual && (
        <span className="shrink-0 rounded-full bg-bg-accent px-1.5 py-px text-[9.5px] font-medium uppercase tracking-wide text-accent">
          manual
        </span>
      )}
      <span className="shrink-0 text-soft opacity-0 transition-opacity group-hover:opacity-100">
        <span className="inline-block -rotate-90">
          <IconeChevron size={12} />
        </span>
      </span>
    </button>
  )
}
