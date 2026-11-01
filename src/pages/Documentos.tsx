import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BUCKET_DOCUMENTOS, mensagemErro, supabase } from '../lib/supabase'
import { dataBR, dataHoraBR } from '../lib/format'
import { useAuth } from '../auth/AuthProvider'
import { Modal } from '../components/ui/Modal'
import { Tabs } from '../components/ui/Tabs'
import { CarregandoTabela, ErroCarregamento, Vazio } from '../components/ui/Estados'
import { useToast } from '../components/ui/Toast'
import { Avatar } from '../components/ui/Avatar'
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina'
import { IconeArquivo, IconeBusca, IconeChevron, IconeInfo, IconeOlho } from '../components/icons'
import {
  ROTULO_DOCUMENTO,
  ROTULO_DOCUMENTO_MOTORISTA,
  SIGLA_DOCUMENTO,
  TIPOS_DOCUMENTO,
  SIGLA_DOCUMENTO_MOTORISTA,
  type Documento,
  type DocumentoMotorista,
  type Estudante,
  type Motorista,
  type StatusDocumental,
  type TipoDocumento,
  type TipoDocumentoMotorista,
} from '../lib/types'

type Aba = StatusDocumental

/** Qual população está sendo analisada. */
type Titular = 'estudante' | 'motorista'

/**
 * Estudante e motorista têm tabelas de documento separadas, com enums
 * próprios (migration 0010), porque os tipos são disjuntos. Para a tela
 * poder atender os dois sem duplicar a fila inteira, os dois lados são
 * normalizados nesta forma comum.
 */
interface DocNormalizado {
  id: string
  rotulo: string
  sigla: string
  ordem: number
  nome_arquivo: string
  storage_path: string
  status: StatusDocumental
  observacao: string | null
  criado_em: string
  revisado_em: string | null
  validade: string | null
}

interface TitularComDocs {
  id: string
  nome: string
  /** Linha secundária na fila: universidade ou categoria da CNH. */
  subtitulo: string
  /** Linha de identificação no cabeçalho do detalhe. */
  detalhe: string
  status_documental: StatusDocumental
  documentos: DocNormalizado[]
  /** Último envio; nulo quando ainda não mandou nada. */
  ultimoEnvio: string | null
  /** Documentos exigidos que ainda não foram enviados. */
  faltando: { tipo: string; rotulo: string; sigla: string }[]
}

const CORES_SIGLA: Record<StatusDocumental, { bg: string; fg: string }> = {
  aprovado: { bg: 'rgb(var(--c-bg-success))', fg: 'rgb(var(--c-success))' },
  pendente: { bg: 'rgb(var(--c-bg-warn))', fg: 'rgb(var(--c-fg-warn))' },
  rejeitado: { bg: 'rgb(var(--c-bg-danger))', fg: 'rgb(var(--c-danger))' },
}

/** RF03 — análise documental. RN07: aprovar/rejeitar é exclusivo de admin. */
export default function Documentos() {
  const { ehAdmin } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()

  const [titular, setTitular] = useState<Titular>('estudante')
  const [aba, setAba] = useState<Aba>('pendente')
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null)
  const [previews, setPreviews] = useState<Record<string, string>>({})
  // Documento aberto em tamanho grande, por cima do detalhe
  const [ampliadoId, setAmpliadoId] = useState<string | null>(null)
  const [modalRejeicao, setModalRejeicao] = useState<{
    doc?: DocNormalizado
    todos?: boolean
  } | null>(null)
  const [observacao, setObservacao] = useState('')
  const [busca, setBusca] = useState('')

  const filaEstudantes = useQuery({
    queryKey: ['fila-documentos'],
    enabled: titular === 'estudante',
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('estudante')
        .select(
          '*, universidade:universidade_id (id, nome, cor), cidade:cidade_id (id, nome), documento (*)',
        )
        .order('nome')
      if (err) throw err

      // Todo estudante que ainda usa o sistema entra na fila, inclusive quem
      // não mandou nada: "pendente" é o que falta enviar ou foi recusado.
      return (data as unknown as (Estudante & { documento: Documento[] })[])
        .filter((e) => (e.situacao ?? (e.ativo ? 'ativo' : 'inativo')) !== 'inativo')
        .map<TitularComDocs>((e) => ({
          id: e.id,
          nome: e.nome,
          subtitulo: e.universidade?.nome ?? '—',
          detalhe: [`Prontuário ${e.prontuario}`, e.universidade?.nome, e.curso]
            .filter(Boolean)
            .join(' · '),
          status_documental: e.status_documental,
          documentos: normalizarEstudante(e.documento),
          ultimoEnvio: ultimoEnvioDe(e.documento),
          faltando: TIPOS_DOCUMENTO.filter((t) => !e.documento.some((d) => d.tipo === t)).map((t) => ({
            tipo: t,
            rotulo: ROTULO_DOCUMENTO[t],
            sigla: SIGLA_DOCUMENTO[t],
          })),
        }))
    },
  })

  const filaMotoristas = useQuery({
    queryKey: ['fila-documentos-motorista'],
    enabled: titular === 'motorista',
    queryFn: async () => {
      const [{ data, error: err }, { data: exigidos }] = await Promise.all([
        supabase.from('motorista').select('*, documento_motorista (*)').order('nome'),
        // Lista escolhida em Configurações → Documentos exigidos (0035)
        supabase.rpc('documentos_exigidos_motorista'),
      ])
      if (err) throw err
      const tiposExigidos = ((exigidos as string[] | null) ?? []) as TipoDocumentoMotorista[]

      return (data as unknown as (Motorista & { documento_motorista: DocumentoMotorista[] })[])
        .filter((m) => (m.situacao ?? 'ativo') !== 'inativo')
        .map<TitularComDocs>((m) => ({
          id: m.id,
          nome: m.nome,
          subtitulo: `CNH ${m.cnh} · cat. ${m.categoria_cnh}`,
          detalhe: [
            `CNH ${m.cnh}`,
            `categoria ${m.categoria_cnh}`,
            m.matricula_interna ? `matrícula ${m.matricula_interna}` : null,
          ]
            .filter(Boolean)
            .join(' · '),
          status_documental: m.status_documental ?? 'pendente',
          documentos: normalizarMotorista(m.documento_motorista),
          ultimoEnvio: ultimoEnvioDe(m.documento_motorista),
          faltando: tiposExigidos
            .filter((t) => !m.documento_motorista.some((d) => d.tipo === t))
            .map((t) => ({
              tipo: t,
              rotulo: ROTULO_DOCUMENTO_MOTORISTA[t] ?? t,
              sigla: SIGLA_DOCUMENTO_MOTORISTA[t] ?? t,
            })),
        }))
    },
  })

  const ativa = titular === 'estudante' ? filaEstudantes : filaMotoristas
  const fila = ativa.data
  const isLoading = ativa.isLoading
  const error = ativa.error

  const contadores = useMemo(() => {
    const c: Record<Aba, number> = { pendente: 0, aprovado: 0, rejeitado: 0 }
    ;(fila ?? []).forEach((e) => c[e.status_documental]++)
    return c
  }, [fila])

  const listaAba = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return (fila ?? []).filter(
      (e) => e.status_documental === aba && (!termo || e.nome.toLowerCase().includes(termo)),
    )
  }, [fila, aba, busca])

  // Nada aberto até clicar no nome: o detalhe não aparece sozinho.
  // Procura na fila inteira: aprovar tudo muda a pessoa de aba, e a janela
  // continua aberta mostrando o resultado.
  const selecionado = useMemo(
    () => (fila ?? []).find((e) => e.id === selecionadoId) ?? null,
    [fila, selecionadoId],
  )
  useEffect(() => setAmpliadoId(null), [selecionadoId])
  // Lido da fila a cada render: aprovar na janela grande já mostra o novo status
  const ampliado = selecionado?.documentos.find((d) => d.id === ampliadoId) ?? null

  // Gera signed URLs para pré-visualizar os arquivos do bucket privado
  useEffect(() => {
    if (!selecionado) return
    let ativo = true
    ;(async () => {
      const entradas: Record<string, string> = {}
      for (const doc of selecionado.documentos) {
        const { data } = await supabase.storage
          .from(BUCKET_DOCUMENTOS)
          .createSignedUrl(doc.storage_path, 900)
        if (data?.signedUrl) entradas[doc.id] = data.signedUrl
      }
      if (ativo) setPreviews(entradas)
    })()
    return () => {
      ativo = false
    }
  }, [selecionado])

  function aoConcluir(mensagem: string) {
    qc.invalidateQueries({ queryKey: ['fila-documentos'] })
    qc.invalidateQueries({ queryKey: ['fila-documentos-motorista'] })
    qc.invalidateQueries({ queryKey: ['motoristas'] })
    qc.invalidateQueries({ queryKey: ['estudantes'] })
    qc.invalidateQueries({ queryKey: ['contadores-nav'] })
    qc.invalidateQueries({ queryKey: ['dashboard-totais'] })
    toast.sucesso(mensagem)
  }

  const aprovar = useMutation({
    mutationFn: async (documentoId: string) => {
      const rpc = titular === 'estudante' ? 'aprovar_documento' : 'aprovar_documento_motorista'
      const { error: err } = await supabase.rpc(rpc, { p_documento_id: documentoId })
      if (err) throw err
    },
    onSuccess: () => {
      aoConcluir('Documento aprovado.')
      setAmpliadoId(null)
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  const rejeitar = useMutation({
    mutationFn: async ({ documentoId, motivo }: { documentoId: string; motivo: string }) => {
      const rpc = titular === 'estudante' ? 'rejeitar_documento' : 'rejeitar_documento_motorista'
      const { error: err } = await supabase.rpc(rpc, {
        p_documento_id: documentoId,
        p_observacao: motivo,
      })
      if (err) throw err
    },
    onSuccess: () => {
      aoConcluir('Documento rejeitado.')
      setModalRejeicao(null)
      setAmpliadoId(null)
      setObservacao('')
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  const cancelarAprovacao = useMutation({
    mutationFn: async (documentoId: string) => {
      const rpc =
        titular === 'estudante'
          ? 'cancelar_aprovacao_documento'
          : 'cancelar_aprovacao_documento_motorista'
      const { error: err } = await supabase.rpc(rpc, { p_documento_id: documentoId })
      if (err) throw err
    },
    onSuccess: () => aoConcluir('Aprovação cancelada. O documento voltou para pendente.'),
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  const revisarTudo = useMutation({
    mutationFn: async ({ status, motivo }: { status: StatusDocumental; motivo?: string }) => {
      if (!selecionado) return
      const { error: err } =
        titular === 'estudante'
          ? await supabase.rpc('revisar_documentos_estudante', {
              p_estudante_id: selecionado.id,
              p_status: status,
              p_observacao: motivo ?? null,
            })
          : await supabase.rpc('revisar_documentos_motorista', {
              p_motorista_id: selecionado.id,
              p_status: status,
              p_observacao: motivo ?? null,
            })
      if (err) throw err
    },
    onSuccess: (_d, v) => {
      aoConcluir(
        v.status === 'aprovado' ? 'Todos os documentos aprovados.' : 'Documentos rejeitados.',
      )
      setModalRejeicao(null)
      setObservacao('')
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  return (
    <div>
      <CabecalhoPagina
        secao="Administração"
        titulo="Validação de documentos"
        descricao={
          titular === 'estudante'
            ? 'Estudante só é alocado após aprovação documental.'
            : 'Motorista sem documentação válida não pode assumir rota.'
        }
        className="mb-4"
        acoes={
          <Tabs
            variante="pilulas"
            abas={[
              { chave: 'estudante', rotulo: 'Estudantes' },
              { chave: 'motorista', rotulo: 'Motoristas' },
            ]}
            ativa={titular}
            onMudar={(t) => {
              setTitular(t)
              setSelecionadoId(null)
              setPreviews({})
            }}
          />
        }
      />

      {!ehAdmin && (
        <div className="mb-4 flex items-start gap-2.5 rounded-card border border-primary/15 bg-primary/5 px-4 py-3 text-[12.5px] text-muted">
          <span className="mt-px shrink-0 text-primary">
            <IconeInfo size={15} />
          </span>
          apenas administradores podem aprovar ou rejeitar documentos. Você está em modo leitura.
        </div>
      )}

      {error && <ErroCarregamento mensagem={mensagemErro(error)} />}
      {isLoading && <CarregandoTabela />}

      {fila && fila.length === 0 && (
        <Vazio
          titulo={titular === 'estudante' ? 'Nenhum estudante cadastrado' : 'Nenhum motorista cadastrado'}
          descricao="Quem estiver cadastrado aparece aqui, com o que já enviou e o que ainda falta."
        />
      )}

      {fila && fila.length > 0 && (
        <>
          <div className="mb-3.5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <Tabs
              variante="pilulas"
              abas={(['pendente', 'aprovado', 'rejeitado'] as Aba[]).map((a) => ({
                chave: a,
                rotulo: ROTULO_ABA[a],
                contador: contadores[a],
              }))}
              ativa={aba}
              onMudar={(a) => {
                setAba(a)
                setSelecionadoId(null)
              }}
            />
            <label className="flex w-full items-center gap-2 rounded-btn border border-edge bg-surface px-3 py-2 transition-all focus-within:border-primary/40 focus-within:ring-[3px] focus-within:ring-primary/10 md:w-[260px]">
              <span className="text-soft">
                <IconeBusca size={14} />
              </span>
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder={titular === 'estudante' ? 'Buscar estudante…' : 'Buscar motorista…'}
                className="flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-soft"
              />
            </label>
          </div>

          <div>
            {/* Fila: clicar no nome abre uma janela só com os documentos dessa pessoa */}
            <div className="card flex flex-col overflow-hidden">
              <div className="flex-1">
                {listaAba.map((e) => {
                  const ativo = selecionado?.id === e.id
                  return (
                    <button
                      key={e.id}
                      onClick={() => setSelecionadoId(e.id)}
                      className={`group relative flex w-full items-center gap-3 border-b border-line px-4 py-3 text-left transition-colors last:border-b-0 ${
                        ativo ? 'bg-primary/[0.07]' : 'hover:bg-tint'
                      }`}
                    >
                      {ativo && <span className="absolute inset-y-0 left-0 w-[3px] bg-primary" />}
                      <Avatar nome={e.nome} tamanho={34} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[13px] font-medium">{e.nome}</div>
                            <div className="mt-0.5 truncate text-[11.5px] text-soft">
                              {e.subtitulo}
                            </div>
                          </div>
                          <div className="whitespace-nowrap font-mono text-[10.5px] text-soft">
                            {e.ultimoEnvio
                              ? new Date(e.ultimoEnvio).toLocaleDateString('pt-BR', {
                                  day: '2-digit',
                                  month: 'short',
                                })
                              : 'nada enviado'}
                          </div>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {e.documentos.map((d) => {
                            const c = CORES_SIGLA[d.status]
                            return (
                              <span
                                key={d.id}
                                className="rounded-full px-1.5 py-0.5 font-mono text-3xs tracking-[0.04em]"
                                style={{ background: c.bg, color: c.fg }}
                              >
                                {d.sigla}
                              </span>
                            )
                          })}
                          {e.faltando.map((f) => (
                            <span
                              key={f.tipo}
                              title={`${f.rotulo}: não enviado`}
                              className="rounded-full border border-dashed border-danger/50 px-1.5 py-0.5 font-mono text-3xs tracking-[0.04em] text-danger"
                            >
                              {f.sigla} falta
                            </span>
                          ))}
                        </div>
                      </div>
                      <span className="shrink-0 -rotate-90 text-soft">
                        <IconeChevron size={13} />
                      </span>
                    </button>
                  )
                })}

                {listaAba.length === 0 && (
                  <div className="px-4 py-10 text-center text-[12.5px] text-muted">
                    {busca
                      ? 'Ninguém encontrado com esse nome.'
                      : titular === 'estudante'
                        ? 'Nenhum estudante nesta aba.'
                        : 'Nenhum motorista nesta aba.'}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Detalhe: janela só com os documentos de quem foi clicado */}
      <Modal
        aberto={!!selecionado}
        titulo={selecionado?.nome ?? ''}
        descricao={selecionado?.detalhe}
        largura={1000}
        onFechar={() => setSelecionadoId(null)}
        rodape={
          <>
            {ehAdmin && selecionado?.documentos.some((d) => d.status !== 'aprovado') && (
              <button
                onClick={() => setModalRejeicao({ todos: true })}
                className="btn-danger mr-auto px-3.5 py-2 text-[12.5px]"
              >
                Rejeitar tudo
              </button>
            )}
            <button
              onClick={() => setSelecionadoId(null)}
              className="btn-ghost px-3.5 py-2 text-[12.5px]"
            >
              Fechar
            </button>
            {ehAdmin && (selecionado?.documentos.length ?? 0) > 0 && (
              <button
                onClick={() => revisarTudo.mutate({ status: 'aprovado' })}
                disabled={revisarTudo.isPending}
                className="btn-success px-3.5 py-2 text-[12.5px]"
              >
                Aprovar tudo
              </button>
            )}
          </>
        }
      >
        {selecionado && (
          <div>
            <div className="escalonado grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {selecionado.documentos.map((d) => {
                const c = CORES_SIGLA[d.status]
                const url = previews[d.id]
                return (
                  <div
                    key={d.id}
                    className="overflow-hidden rounded-[10px] border border-edge transition-shadow duration-200 hover:shadow-elevado"
                  >
                    <div
                      className="relative flex h-[200px] w-full items-center justify-center bg-panel"
                      style={{
                        backgroundImage:
                          'repeating-linear-gradient(45deg, rgb(var(--c-line)) 0 6px, transparent 6px 12px)',
                      }}
                    >
                      {url && formatoArquivo(d) !== 'outro' ? (
                        <button
                          type="button"
                          onClick={() => setAmpliadoId(d.id)}
                          className="group absolute inset-0 overflow-hidden"
                          aria-label={`Ampliar ${d.rotulo}`}
                        >
                          <Previa url={url} doc={d} miniatura />
                          {/* Celular e alguns navegadores não desenham PDF dentro da página */}
                          {formatoArquivo(d) === 'pdf' && (
                            <span className="absolute left-2 top-2 flex max-w-[70%] items-center gap-1 rounded-md border border-edge bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                              <IconeArquivo size={11} />
                              <span className="truncate font-mono">PDF · {d.nome_arquivo}</span>
                            </span>
                          )}
                          <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-[rgb(var(--c-sombra)/0.55)] py-1.5 text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                            <IconeOlho size={13} /> Ampliar
                          </span>
                        </button>
                      ) : url ? (
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex max-w-[90%] items-center gap-1.5 rounded-md border border-edge bg-surface px-2 py-1.5 text-[10.5px] text-muted hover:border-primary/40"
                        >
                          <IconeArquivo size={12} />
                          <span className="truncate font-mono">{d.nome_arquivo}</span>
                        </a>
                      ) : (
                        <span className="rounded-md border border-edge bg-surface px-2 py-1.5 text-[10.5px] text-soft">
                          arquivo indisponível
                        </span>
                      )}
                      <span
                        className="absolute right-2 top-2 rounded-full px-1.5 py-px text-[9.5px] uppercase"
                        style={{ background: c.bg, color: c.fg }}
                      >
                        {d.status}
                      </span>
                    </div>

                    <div className="px-3 py-2.5">
                      <div className="text-[12px] font-medium">{d.rotulo}</div>
                      <div className="mt-0.5 text-[10.5px] text-soft">
                        Enviado {dataHoraBR(d.criado_em)}
                      </div>
                      {d.validade && (
                        <div className="mt-0.5 text-[10.5px] text-muted">
                          Válido até {dataBR(d.validade)}
                        </div>
                      )}
                      {d.observacao && (
                        <div className="mt-1.5 rounded-md bg-bg-danger px-2 py-1 text-[10.5px] text-danger">
                          {d.observacao}
                        </div>
                      )}

                      {ehAdmin && (
                        <div className="mt-2 flex gap-1.5">
                          {d.status === 'aprovado' ? (
                            <button
                              onClick={() => cancelarAprovacao.mutate(d.id)}
                              disabled={cancelarAprovacao.isPending}
                              className="flex-1 rounded-md border border-edge py-1 text-[11px] text-muted hover:border-warn hover:text-warn"
                            >
                              Cancelar aprovação
                            </button>
                          ) : (
                            <>
                              <button
                                onClick={() => setModalRejeicao({ doc: d })}
                                className="flex-1 rounded-md border border-danger py-1 text-[11px] text-danger hover:bg-bg-danger"
                              >
                                Rejeitar
                              </button>
                              <button
                                onClick={() => aprovar.mutate(d.id)}
                                disabled={aprovar.isPending}
                                className="flex-1 rounded-md bg-success py-1 text-[11px] font-medium text-white hover:brightness-95"
                              >
                                Aprovar
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
              {/* Exigidos que ainda não chegaram */}
              {selecionado.faltando.map((f) => (
                <div
                  key={f.tipo}
                  className="flex flex-col overflow-hidden rounded-[10px] border border-dashed border-danger/40"
                >
                  <div className="flex h-[200px] w-full flex-col items-center justify-center gap-2 bg-bg-danger/40 text-danger">
                    <IconeArquivo size={22} />
                    <span className="text-[12px] font-medium">Não enviado</span>
                  </div>
                  <div className="px-3 py-2.5">
                    <div className="text-[12px] font-medium">{f.rotulo}</div>
                    <div className="mt-0.5 text-[10.5px] text-soft">
                      {titular === 'estudante'
                        ? 'O estudante envia pelo app, ou a secretaria anexa no cadastro dele.'
                        : 'O motorista envia pelo app, ou a secretaria anexa no cadastro dele.'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* Documento em tamanho grande, com as mesmas ações do cartão */}
      <Modal
        aberto={!!ampliado}
        titulo={ampliado?.rotulo ?? ''}
        descricao={
          ampliado ? `${selecionado?.nome ?? ''} · enviado ${dataHoraBR(ampliado.criado_em)}` : undefined
        }
        largura={1100}
        onFechar={() => setAmpliadoId(null)}
        rodape={
          ampliado && (
            <>
              {previews[ampliado.id] && (
                <a
                  href={previews[ampliado.id]}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-ghost mr-auto px-3.5 py-2 text-[12.5px]"
                >
                  Abrir em nova aba
                </a>
              )}
              {ehAdmin && ampliado.status === 'aprovado' && (
                <button
                  onClick={() => cancelarAprovacao.mutate(ampliado.id)}
                  disabled={cancelarAprovacao.isPending}
                  className="btn-ghost px-3.5 py-2 text-[12.5px]"
                >
                  Cancelar aprovação
                </button>
              )}
              {ehAdmin && ampliado.status !== 'aprovado' && (
                <>
                  <button
                    onClick={() => setModalRejeicao({ doc: ampliado })}
                    className="btn-danger px-3.5 py-2 text-[12.5px]"
                  >
                    Rejeitar
                  </button>
                  <button
                    onClick={() => aprovar.mutate(ampliado.id)}
                    disabled={aprovar.isPending}
                    className="btn-success px-3.5 py-2 text-[12.5px]"
                  >
                    Aprovar
                  </button>
                </>
              )}
            </>
          )
        }
      >
        {ampliado &&
          (previews[ampliado.id] ? (
            <div className="flex h-[70vh] items-center justify-center overflow-hidden rounded-[10px] border border-edge bg-panel">
              <Previa url={previews[ampliado.id]} doc={ampliado} />
            </div>
          ) : (
            <Vazio titulo="Arquivo indisponível" />
          ))}
      </Modal>

      {/* Modal de observação obrigatória na rejeição */}
      <Modal
        aberto={modalRejeicao !== null}
        titulo={modalRejeicao?.todos ? 'Rejeitar todos os documentos' : 'Rejeitar documento'}
        descricao="Informe o motivo, ele fica visível para o estudante."
        largura={480}
        onFechar={() => {
          setModalRejeicao(null)
          setObservacao('')
        }}
        rodape={
          <>
            <button
              onClick={() => {
                setModalRejeicao(null)
                setObservacao('')
              }}
              className="btn-ghost"
            >
              Cancelar
            </button>
            <button
              onClick={() => {
                if (modalRejeicao?.todos) {
                  revisarTudo.mutate({ status: 'rejeitado', motivo: observacao })
                } else if (modalRejeicao?.doc) {
                  rejeitar.mutate({ documentoId: modalRejeicao.doc.id, motivo: observacao })
                }
              }}
              disabled={!observacao.trim() || rejeitar.isPending || revisarTudo.isPending}
              className="btn-danger"
            >
              Confirmar rejeição
            </button>
          </>
        }
      >
        <label>
          <span className="field-label">Motivo da rejeição</span>
          <textarea
            rows={4}
            value={observacao}
            onChange={(e) => setObservacao(e.target.value)}
            placeholder="Ex.: comprovante de residência ilegível; reenvie em melhor qualidade."
            className="field resize-none"
          />
        </label>
      </Modal>
    </div>
  )
}

const ROTULO_ABA: Record<Aba, string> = {
  pendente: 'Pendentes',
  aprovado: 'Aprovados',
  rejeitado: 'Rejeitados',
}

const TIPO_ORDEM: TipoDocumento[] = ['rg', 'cpf', 'matricula', 'residencia']

/** Os quatro obrigatórios primeiro; os opcionais em seguida. */
const TIPO_ORDEM_MOTORISTA: TipoDocumentoMotorista[] = [
  'cnh_frente',
  'cnh_verso',
  'residencia',
  'toxicologico',
  'aso',
  'contrato',
  'certificado',
  'outro',
]

type FormatoArquivo = 'imagem' | 'pdf' | 'outro'

/** Pela extensão do arquivo guardado: os apps gravam `<tipo>-<data>.<extensão>`. */
function formatoArquivo(d: Pick<DocNormalizado, 'storage_path' | 'nome_arquivo'>): FormatoArquivo {
  const ext = (d.storage_path.split('.').pop() || d.nome_arquivo.split('.').pop() || '').toLowerCase()
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'heic', 'heif'].includes(ext)) return 'imagem'
  if (ext === 'pdf') return 'pdf'
  return 'outro'
}

/** Mostra a imagem ou o PDF enviado. Na miniatura o PDF não recebe cliques: o clique amplia. */
function Previa({ url, doc, miniatura }: { url: string; doc: DocNormalizado; miniatura?: boolean }) {
  if (formatoArquivo(doc) === 'imagem') {
    return (
      <img
        src={url}
        alt={`${doc.rotulo} enviado`}
        loading="lazy"
        className={miniatura ? 'h-full w-full object-cover object-top' : 'max-h-full max-w-full object-contain'}
      />
    )
  }
  return (
    <iframe
      src={`${url}#toolbar=${miniatura ? 0 : 1}&navpanes=0&view=FitH`}
      title={`${doc.rotulo} enviado`}
      className={`h-full w-full border-0 bg-surface ${miniatura ? 'pointer-events-none' : ''}`}
      tabIndex={miniatura ? -1 : undefined}
    />
  )
}

function normalizarEstudante(docs: Documento[]): DocNormalizado[] {
  return docs
    .map((d) => ({
      id: d.id,
      rotulo: ROTULO_DOCUMENTO[d.tipo],
      sigla: SIGLA_DOCUMENTO[d.tipo],
      ordem: TIPO_ORDEM.indexOf(d.tipo),
      nome_arquivo: d.nome_arquivo,
      storage_path: d.storage_path,
      status: d.status,
      observacao: d.observacao,
      criado_em: d.criado_em,
      revisado_em: d.revisado_em,
      validade: null,
    }))
    .sort((a, b) => a.ordem - b.ordem)
}

function normalizarMotorista(docs: DocumentoMotorista[]): DocNormalizado[] {
  return docs
    .map((d) => ({
      id: d.id,
      rotulo: ROTULO_DOCUMENTO_MOTORISTA[d.tipo],
      sigla: SIGLA_DOCUMENTO_MOTORISTA[d.tipo],
      ordem: TIPO_ORDEM_MOTORISTA.indexOf(d.tipo),
      nome_arquivo: d.nome_arquivo,
      storage_path: d.storage_path,
      status: d.status,
      observacao: d.observacao,
      criado_em: d.criado_em,
      revisado_em: d.revisado_em,
      validade: d.validade,
    }))
    .sort((a, b) => a.ordem - b.ordem || a.criado_em.localeCompare(b.criado_em))
}

function ultimoEnvioDe(docs: { criado_em: string }[]): string | null {
  if (docs.length === 0) return null
  return docs.reduce((max, d) => (d.criado_em > max ? d.criado_em : max), docs[0].criado_em)
}
