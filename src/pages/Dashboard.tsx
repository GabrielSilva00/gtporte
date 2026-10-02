import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useOcupacaoPorData, useOcupacaoRotas } from '../hooks/useCadastros'
import { supabase, mensagemErro } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import {
  badgeSituacaoOperacional,
  corOcupacao,
  dataBR,
  dataExtenso,
  dataHoraBR,
  numero,
  percentual,
} from '../lib/format'
import { Avatar } from '../components/ui/Avatar'
import { Badge } from '../components/ui/Badge'
import { Tabs } from '../components/ui/Tabs'
import { ProgressBar } from '../components/ui/ProgressBar'
import { HorarioRota } from '../components/ui/HorarioRota'
import { NumeroAnimado } from '../components/ui/Numero'
import { CarregandoCards, ErroCarregamento } from '../components/ui/Estados'
import {
  IconeAlerta,
  IconeAlocacao,
  IconeChave,
  IconeDocumento,
  IconeEstudante,
  IconeMensagem,
  IconeOnibus,
  IconeRelogio,
  IconeRota,
  IconeSeta,
  IconeVeiculo,
} from '../components/icons'
import { type Mensagem } from '../lib/types'

export default function Dashboard() {
  const navegar = useNavigate()
  const { perfil } = useAuth()
  // Estado ao vivo das rotas: alimenta os indicadores e a lista de operação.
  const { data: ocupacoes, isLoading, error } = useOcupacaoRotas()

  // Recorte por data, exclusivo do card "Ocupação do dia".
  const [diaOcupacao, setDiaOcupacao] = useState<'hoje' | 'ontem'>('hoje')
  const dataOcupacao = useMemo(() => dataRelativa(diaOcupacao), [diaOcupacao])
  const { data: ocupacaoDoDia, isLoading: carregandoDia } = useOcupacaoPorData(dataOcupacao)

  const { data: totais } = useQuery({
    queryKey: ['dashboard-totais'],
    queryFn: async () => {
      const [ativos, novos, docsPendentes, docs24h, emManutencao, pendencias] = await Promise.all([
        supabase
          .from('estudante')
          .select('id', { count: 'exact', head: true })
          .eq('ativo', true)
          .eq('status_documental', 'aprovado'),
        supabase
          .from('estudante')
          .select('id', { count: 'exact', head: true })
          .gte('criado_em', new Date(Date.now() - 30 * 864e5).toISOString()),
        supabase.from('documento').select('id', { count: 'exact', head: true }).eq('status', 'pendente'),
        supabase
          .from('documento')
          .select('id', { count: 'exact', head: true })
          .neq('status', 'pendente')
          .gte('revisado_em', new Date(Date.now() - 864e5).toISOString()),
        supabase.from('veiculo').select('placa').eq('status', 'manutencao'),
        supabase
          .from('alocacao_estudante')
          .select('id', { count: 'exact', head: true })
          .eq('ativa', true)
          .in('situacao', ['fila_espera', 'sem_rota']),
      ])
      return {
        estudantesAtivos: ativos.count ?? 0,
        novosNoMes: novos.count ?? 0,
        docsPendentes: docsPendentes.count ?? 0,
        docsRevisados24h: docs24h.count ?? 0,
        veiculosManutencao: (emManutencao.data ?? []).map((v) => v.placa),
        pendenciasAlocacao: pendencias.count ?? 0,
      }
    },
  })

  // Últimas mensagens recebidas pelo setor (item do canal de comunicação)
  const { data: mensagens } = useQuery({
    queryKey: ['mensagens-recentes'],
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('mensagem')
        .select('*, remetente:remetente_id (id, nome, tipo)')
        .is('responde_a', null)
        .order('criado_em', { ascending: false })
        .limit(5)
      if (err) throw err
      return data as unknown as Mensagem[]
    },
    refetchInterval: 60_000,
  })

  const kpis = useMemo(() => {
    const rotasOperando = (ocupacoes ?? []).filter((o) => o.status === 'ativa' || o.status === 'lotada')
    const emRevisao = (ocupacoes ?? []).filter((o) => o.status === 'revisao').length
    const capacidadeTotal = rotasOperando.reduce((s, o) => s + o.capacidade_maxima, 0)
    const ocupacaoTotal = rotasOperando.reduce((s, o) => s + o.ocupacao, 0)

    return [
      {
        rotulo: 'Estudantes ativos',
        valor: totais?.estudantesAtivos ?? 0,
        sufixo: '',
        Icone: IconeEstudante,
        tom: 'bg-primary/10 text-primary',
        tendencia: `+${numero(totais?.novosNoMes)}`,
        tendenciaCor: 'text-success',
        tendenciaTexto: 'no mês',
        destino: '/estudantes',
      },
      {
        rotulo: 'Rotas em operação',
        valor: rotasOperando.length,
        sufixo: '',
        Icone: IconeRota,
        tom: 'bg-bg-accent text-accent',
        tendencia: String(emRevisao),
        tendenciaCor: 'text-warn',
        tendenciaTexto: 'em revisão',
        destino: '/rotas',
      },
      {
        rotulo: 'Ocupação média',
        valor: percentual(ocupacaoTotal, capacidadeTotal),
        sufixo: '%',
        Icone: IconeVeiculo,
        tom: 'bg-bg-success text-success',
        tendencia: `${ocupacaoTotal}`,
        tendenciaCor: 'text-muted',
        tendenciaTexto: `de ${capacidadeTotal} assentos`,
        destino: '/alocacao',
      },
      {
        rotulo: 'Docs. pendentes',
        valor: totais?.docsPendentes ?? 0,
        sufixo: '',
        Icone: IconeDocumento,
        tom: 'bg-bg-warn text-warn',
        tendencia: `${totais?.docsRevisados24h ?? 0}`,
        tendenciaCor: 'text-success',
        tendenciaTexto: 'revisados em 24h',
        destino: '/documentos',
      },
    ]
  }, [ocupacoes, totais])

  // Alertas gerados a partir do estado real do sistema
  const alertas = useMemo(() => {
    const itens: {
      titulo: string
      descricao: string
      /** Classes de cor do ícone e do fundo do alerta. */
      tom: string
      Icone: typeof IconeAlerta
    }[] = []

    const lotadas = (ocupacoes ?? []).filter(
      (o) => o.capacidade_maxima > 0 && o.ocupacao >= o.capacidade_maxima,
    )
    if (lotadas.length > 0) {
      itens.push({
        titulo: `${lotadas.map((l) => l.codigo).join(', ')} sem vaga`,
        descricao:
          totais?.pendenciasAlocacao
            ? `${totais.pendenciasAlocacao} estudante(s) aguardando realocação.`
            : 'Considere revisar a capacidade dos veículos.',
        tom: 'bg-bg-danger text-danger border-danger/20',
        Icone: IconeAlerta,
      })
    }

    if (totais?.docsPendentes) {
      itens.push({
        titulo: `${totais.docsPendentes} documento(s) pendentes`,
        descricao: 'Estudante só entra na distribuição após aprovação documental.',
        tom: 'bg-bg-warn text-warn border-warn/20',
        Icone: IconeRelogio,
      })
    }

    totais?.veiculosManutencao.forEach((placa) => {
      itens.push({
        titulo: `${placa} em manutenção`,
        descricao: 'Verifique se há rota vinculada a este veículo.',
        tom: 'bg-tint text-muted border-edge',
        Icone: IconeChave,
      })
    })

    if (itens.length === 0) {
      itens.push({
        titulo: 'Nenhuma pendência',
        descricao: 'Frota, documentação e alocação estão em dia.',
        tom: 'bg-bg-success text-success border-success/20',
        Icone: IconeAlocacao,
      })
    }

    return itens
  }, [ocupacoes, totais])

  const rotasOperando = (ocupacoes ?? [])
    .filter((o) => o.status !== 'inativa')
    .slice(0, 5)

  const primeiroNome = (perfil?.nome ?? '').split(' ')[0]

  return (
    <div>
      {/* Boas-vindas */}
      <div className="relative mb-5 animate-entrada overflow-hidden rounded-card bg-gradient-to-br from-realce-de to-realce-ate px-6 py-6 text-white shadow-elevado md:px-7">
        <div className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-20 right-24 h-44 w-44 rounded-full bg-white/5" />
        <div className="pointer-events-none absolute right-8 top-1/2 hidden -translate-y-1/2 opacity-20 md:block">
          <IconeOnibus size={96} strokeWidth={1.1} />
        </div>

        <div className="relative">
          <div className="font-mono text-[11px] uppercase tracking-[0.14em] opacity-75">
            {dataExtenso()}
          </div>
          <h1 className="mt-1.5 text-[26px] font-semibold tracking-[-0.02em]">
            {saudacao()}
            {primeiroNome ? `, ${primeiroNome}` : ''}
          </h1>
          <p className="mt-1 max-w-xl text-[13px] opacity-80">
            Acompanhe a operação do transporte em tempo real: rotas, ocupação, documentos e mensagens.
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              onClick={() => navegar('/alocacao')}
              className="btn bg-white/15 px-3.5 py-2 text-white backdrop-blur hover:bg-white/25"
            >
              <IconeAlocacao size={15} />
              Alocação
              {!!totais?.pendenciasAlocacao && (
                <span className="rounded-full bg-accent px-1.5 font-mono text-[10.5px] text-white">
                  {totais.pendenciasAlocacao}
                </span>
              )}
            </button>
            <button
              onClick={() => navegar('/documentos')}
              className="btn bg-white/15 px-3.5 py-2 text-white backdrop-blur hover:bg-white/25"
            >
              <IconeDocumento size={15} />
              Documentos
            </button>
            <button
              onClick={() => navegar('/mensagens')}
              className="btn bg-white/15 px-3.5 py-2 text-white backdrop-blur hover:bg-white/25"
            >
              <IconeMensagem size={15} />
              Mensagens
            </button>
          </div>
        </div>
      </div>

      {error && <ErroCarregamento mensagem={mensagemErro(error)} />}

      {/* KPIs */}
      <div className="escalonado mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(({ rotulo, valor, sufixo, Icone, tom, tendencia, tendenciaCor, tendenciaTexto, destino }) => (
          <button
            key={rotulo}
            onClick={() => navegar(destino)}
            className="card card-interativo group p-4 text-left"
          >
            <div className="flex items-center justify-between">
              <div className="text-[12px] text-muted">{rotulo}</div>
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-[10px] transition-transform duration-200 group-hover:scale-110 ${tom}`}
              >
                <Icone size={17} />
              </span>
            </div>
            <div className="mt-1 text-[28px] font-semibold tracking-[-0.02em]">
              <NumeroAnimado valor={valor} sufixo={sufixo} />
            </div>
            <div className="mt-0.5 text-[12px] text-muted">
              <span className={`font-medium ${tendenciaCor}`}>{tendencia}</span> {tendenciaTexto}
            </div>
          </button>
        ))}
      </div>

      <div className="mb-3.5 grid grid-cols-1 gap-3.5 xl:grid-cols-[1.5fr_1fr]">
        {/* Ocupação */}
        <div className="card animate-entrada p-5 [animation-delay:120ms]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <div className="text-[14.5px] font-semibold">Ocupação do dia</div>
              <div className="mt-0.5 text-[12px] text-muted">
                {dataBR(dataOcupacao)} · passageiros / capacidade
              </div>
            </div>
            <Tabs
              variante="pilulas"
              abas={[
                { chave: 'hoje', rotulo: 'Hoje' },
                { chave: 'ontem', rotulo: 'Dia anterior' },
              ]}
              ativa={diaOcupacao}
              onMudar={setDiaOcupacao}
            />
          </div>

          {carregandoDia && <CarregandoCards itens={3} altura={38} />}

          <div className="flex flex-col gap-3.5">
            {(ocupacaoDoDia ?? []).map((o) => {
              const pct = percentual(o.ocupacao, o.capacidade_maxima)
              return (
                <div key={o.rota_id}>
                  <div className="mb-1.5 flex justify-between text-[12.5px]">
                    <div>
                      <span className="mr-2 rounded bg-tint px-1.5 py-px font-mono text-[11.5px] text-muted">
                        {o.codigo}
                      </span>
                      {o.nome}
                    </div>
                    <div className="font-mono text-muted">
                      {o.ocupacao} / {o.capacidade_maxima}
                    </div>
                  </div>
                  <ProgressBar percentual={pct} />
                </div>
              )
            })}
            {!carregandoDia && ocupacaoDoDia?.length === 0 && (
              <div className="py-6 text-center text-[12.5px] text-muted">
                {diaOcupacao === 'hoje'
                  ? 'Nenhuma rota cadastrada ainda.'
                  : 'Nenhuma ocupação registrada no dia anterior.'}
              </div>
            )}
          </div>
        </div>

        {/* Alertas */}
        <div className="card animate-entrada p-5 [animation-delay:180ms]">
          <div className="mb-3.5 flex items-center justify-between">
            <div className="text-[14.5px] font-semibold">Alertas</div>
            <span className="rounded-full bg-tint px-2 py-0.5 font-mono text-[10.5px] text-muted">
              {alertas.length}
            </span>
          </div>
          <div className="escalonado flex flex-col gap-2.5">
            {alertas.map(({ titulo, descricao, tom, Icone }) => (
              <div key={titulo} className={`flex gap-3 rounded-btn border p-3 ${tom}`}>
                <span className="mt-px shrink-0">
                  <Icone size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium text-ink">{titulo}</div>
                  <div className="mt-0.5 text-[11.5px] leading-[1.45] text-muted">{descricao}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Mensagens recebidas recentemente */}
      <div className="card mb-3.5 animate-entrada p-5 [animation-delay:240ms]">
        <div className="mb-3 flex items-baseline justify-between">
          <div className="text-[14.5px] font-semibold">Mensagens recentes</div>
          <button
            onClick={() => navegar('/mensagens')}
            className="group inline-flex items-center gap-1 text-[12.5px] font-medium text-primary hover:text-primary-hover"
          >
            Ver todas
            <span className="transition-transform duration-200 group-hover:translate-x-1">
              <IconeSeta size={13} />
            </span>
          </button>
        </div>

        <div className="flex flex-col">
          {(mensagens ?? []).map((m) => (
            <button
              key={m.id}
              onClick={() => navegar(m.tipo === 'solicitacao' ? '/solicitacoes' : '/mensagens')}
              className="-mx-2 flex items-start gap-3 rounded-btn border-t border-line px-2 py-3 text-left transition-colors first:border-t-transparent hover:bg-tint"
            >
              <Avatar nome={m.remetente?.nome ?? '?'} tamanho={30} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[12.5px] font-medium">
                    {m.remetente?.nome ?? 'Remetente removido'}
                  </span>
                  <span className="shrink-0 font-mono text-[10.5px] text-soft">
                    {dataHoraBR(m.criado_em)}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-1.5">
                  {!m.lida_em && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
                  <span className="truncate text-[12.5px]">{m.assunto}</span>
                  {m.tipo === 'solicitacao' && (
                    <span className="shrink-0 rounded-full bg-tint px-2 py-0.5 text-[10px] text-muted">
                      solicitação
                    </span>
                  )}
                </div>
                <div className="mt-0.5 truncate text-[11.5px] text-muted">{m.corpo}</div>
              </div>
            </button>
          ))}

          {(mensagens ?? []).length === 0 && (
            <div className="border-t border-line py-8 text-center text-[12.5px] text-muted">
              Nenhuma mensagem recebida.
            </div>
          )}
        </div>
      </div>

      {/* Rotas em operação */}
      <div className="card animate-entrada p-5 [animation-delay:300ms]">
        <div className="mb-3 flex items-baseline justify-between">
          <div className="text-[14.5px] font-semibold">Rotas em operação</div>
          <button
            onClick={() => navegar('/rotas')}
            className="group inline-flex items-center gap-1 text-[12.5px] font-medium text-primary hover:text-primary-hover"
          >
            Ver todas
            <span className="transition-transform duration-200 group-hover:translate-x-1">
              <IconeSeta size={13} />
            </span>
          </button>
        </div>

        {rotasOperando.map((o) => {
          const pct = percentual(o.ocupacao, o.capacidade_maxima)
          // O badge desta tabela é em caixa alta; a cor e o rótulo vêm do formatador comum.
          const badge = badgeSituacaoOperacional(o.situacao_operacional)
          const situacao = { ...badge, rotulo: badge.rotulo.toUpperCase() }
          return (
            <div
              key={o.rota_id}
              className="grid grid-cols-[56px_1fr_150px_100px_90px] items-center gap-3.5 border-t border-line py-3"
            >
              <div className="justify-self-start rounded-md bg-primary/10 px-2 py-1 font-mono text-[12px] font-semibold text-primary">
                {o.codigo}
              </div>
              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium">{o.nome}</div>
                <div className="mt-px text-[11px] text-soft">{o.motorista}</div>
              </div>
              <HorarioRota partida={o.horario_partida} retorno={o.horario_retorno} />
              <div>
                <div className="font-mono text-[12px]">
                  {o.ocupacao} / {o.capacidade_maxima}
                </div>
                <div className="mt-1 h-[3px] overflow-hidden rounded-full bg-tint">
                  <div
                    className="h-full origin-left animate-crescer"
                    style={{ width: `${pct}%`, background: corOcupacao(pct) }}
                  />
                </div>
              </div>
              <div className="justify-self-end">
                <Badge estilo={situacao} mono />
              </div>
            </div>
          )
        })}

        {rotasOperando.length === 0 && !isLoading && (
          <div className="border-t border-line py-8 text-center text-[12.5px] text-muted">
            Nenhuma rota em operação.
          </div>
        )}
      </div>
    </div>
  )
}

function saudacao() {
  const h = new Date().getHours()
  if (h < 12) return 'Bom dia'
  if (h < 18) return 'Boa tarde'
  return 'Boa noite'
}

/** Data no formato YYYY-MM-DD, no fuso local, para hoje ou para o dia anterior. */
function dataRelativa(dia: 'hoje' | 'ontem') {
  const d = new Date()
  if (dia === 'ontem') d.setDate(d.getDate() - 1)
  return d.toLocaleDateString('sv-SE')
}
