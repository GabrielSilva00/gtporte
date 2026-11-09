import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCidades, useMotoristas, useRotas } from '../hooks/useCadastros'
import { useAuth } from '../auth/AuthProvider'
import { cnhValida, erroDeFormato } from '../lib/validacao'
import {
  BUCKET_DOCUMENTOS,
  caminhoArquivoMotorista,
  mensagemErro,
  supabase,
} from '../lib/supabase'
import {
  badgeDocumental,
  badgeMotorista,
  badgeSituacaoMotorista,
  dataBR,
  diasParaVencer,
} from '../lib/format'
import {
  ABAS_MOTORISTA,
  CAMPOS_CNH,
  CAMPOS_ENDERECO,
  CAMPOS_EXAMES,
  CAMPOS_PESSOAIS,
  CAMPOS_POR_ABA,
  CAMPOS_PROFISSIONAL,
  type AbaMotorista,
} from '../lib/motorista'
import { Avatar } from '../components/ui/Avatar'
import { Badge } from '../components/ui/Badge'
import { Campo, GradeCampos } from '../components/ui/Campo'
import { Modal } from '../components/ui/Modal'
import { Tabs } from '../components/ui/Tabs'
import { UploadFoto } from '../components/ui/UploadFoto'
import { CarregandoTabela, ErroCarregamento, Vazio } from '../components/ui/Estados'
import { useToast } from '../components/ui/Toast'
import { IconeArquivo, IconeBusca, IconeInfo, IconeMais } from '../components/icons'
import {
  ROTULO_CURSO,
  ROTULO_DOCUMENTO_MOTORISTA,
  ROTULO_SITUACAO_MOTORISTA,
  type DocumentoMotorista,
  type Motorista,
  type MotoristaContatoEmergencia,
  type MotoristaCurso,
  type Perfil,
  type SituacaoMotorista,
  type StatusMotorista,
  type TipoCursoMotorista,
  type TipoDocumentoMotorista,
} from '../lib/types'

/** Documento anexado pela secretaria, enviado junto com o cadastro. */
interface DocumentoNovo {
  tipo: TipoDocumentoMotorista
  validade: string
  arquivo: File
}

/** Linhas editáveis das tabelas filhas — sem id enquanto não salvas. */
type LinhaCurso = Omit<MotoristaCurso, 'id' | 'motorista_id'>
type LinhaContato = Omit<MotoristaContatoEmergencia, 'id' | 'motorista_id'>

/** Obrigatórios: nome, CNH e os campos marcados com * (obrigatorio) no catálogo. */
type Formulario = Record<string, unknown> & {
  nome: string
  cnh: string
  status: StatusMotorista
  situacao: SituacaoMotorista
  perfil_id: string
}

const VAZIO: Formulario = {
  nome: '',
  cnh: '',
  categoria_cnh: 'D',
  status: 'aguardando',
  situacao: 'ativo',
  perfil_id: '',
  cnh_ear: true,
}

const SITUACOES: SituacaoMotorista[] = ['ativo', 'ferias', 'afastado', 'inativo']

/** RF04 — cadastro e gerenciamento de motoristas. */
export default function Motoristas() {
  const { data: motoristas, isLoading, error } = useMotoristas()
  const { data: rotas } = useRotas()
  const { data: cidades } = useCidades()
  const qc = useQueryClient()
  const toast = useToast()

  const [busca, setBusca] = useState('')
  const [filtroSituacao, setFiltroSituacao] = useState<'todos' | SituacaoMotorista>('ativo')

  const [aberto, setAberto] = useState(false)
  const [aba, setAba] = useState<AbaMotorista>('pessoais')
  const [editando, setEditando] = useState<Motorista | null>(null)
  const [form, setForm] = useState<Formulario>(VAZIO)
  const [cursos, setCursos] = useState<LinhaCurso[]>([])
  const [contatos, setContatos] = useState<LinhaContato[]>([])
  const [foto, setFoto] = useState<File | null>(null)
  const [fotoUrl, setFotoUrl] = useState<string | null>(null)
  const [docsNovos, setDocsNovos] = useState<DocumentoNovo[]>([])
  const [aprovarDocs, setAprovarDocs] = useState(true)
  /** Depois da primeira tentativa de salvar, os obrigatórios em branco ficam vermelhos. */
  const [tentou, setTentou] = useState(false)
  const { ehAdmin } = useAuth()

  const rotaPorMotorista = new Map((rotas ?? []).map((r) => [r.motorista_id, r.codigo]))

  // Usuários com perfil de motorista disponíveis para vincular ao cadastro.
  // Sem esse vínculo o painel do motorista não sabe qual rota mostrar.
  const { data: perfisMotorista } = useQuery({
    queryKey: ['perfis-motorista'],
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('perfil')
        .select('*')
        .eq('tipo', 'motorista')
        .order('nome')
      if (err) throw err
      return data as Perfil[]
    },
  })

  // Documentos do motorista em edição, carregados só quando o modal abre
  const { data: documentos } = useQuery({
    queryKey: ['documentos-motorista', editando?.id],
    enabled: !!editando,
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('documento_motorista')
        .select('*')
        .eq('motorista_id', editando!.id)
        .order('criado_em', { ascending: false })
      if (err) throw err
      return data as DocumentoMotorista[]
    },
  })

  const vinculados = new Set(
    (motoristas ?? []).map((m) => m.perfil_id).filter((id): id is string => !!id),
  )
  const disponiveis = (perfisMotorista ?? []).filter(
    (p) => p.id === form.perfil_id || !vinculados.has(p.id),
  )
  const acessoSelecionado = perfisMotorista?.find((p) => p.id === form.perfil_id) ?? null

  const contadores = useMemo(() => {
    const base: Record<'todos' | SituacaoMotorista, number> = {
      todos: motoristas?.length ?? 0,
      ativo: 0,
      ferias: 0,
      afastado: 0,
      inativo: 0,
    }
    for (const m of motoristas ?? []) base[m.situacao ?? 'ativo'] += 1
    return base
  }, [motoristas])

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return (motoristas ?? []).filter((m) => {
      if (filtroSituacao !== 'todos' && (m.situacao ?? 'ativo') !== filtroSituacao) return false
      if (!termo) return true
      return `${m.nome} ${m.cnh} ${m.cpf ?? ''} ${m.matricula_interna ?? ''}`
        .toLowerCase()
        .includes(termo)
    })
  }, [motoristas, filtroSituacao, busca])

  const salvar = useMutation({
    mutationFn: async () => {
      // Uma única RPC grava motorista, cursos e contatos na mesma
      // transação — evita cadastro salvo pela metade (migration 0011).
      const { data: id, error: err } = await supabase.rpc('salvar_motorista', {
        p_motorista_id: editando?.id ?? null,
        p_dados: { ...form, nome: form.nome.trim(), cnh: form.cnh.trim() },
        p_cursos: cursos.filter((c) => !!c.tipo),
        p_contatos: contatos.filter((c) => c.nome.trim() && c.telefone.trim()),
      })
      if (err) throw err

      const motoristaId = id as string
      if (foto && motoristaId) {
        const caminho = caminhoArquivoMotorista(motoristaId, 'foto', foto)
        const { error: erroFoto } = await supabase.storage
          .from(BUCKET_DOCUMENTOS)
          .upload(caminho, foto, { upsert: true })
        if (erroFoto) throw erroFoto

        const { error: erroPath } = await supabase
          .from('motorista')
          .update({ foto_path: caminho })
          .eq('id', motoristaId)
        if (erroPath) throw erroPath
      }

      // Documentos anexados aqui entram como os que o motorista envia pelo app;
      // o administrador pode já deixá-los aprovados.
      for (const d of docsNovos) {
        const caminho = caminhoArquivoMotorista(motoristaId, d.tipo, d.arquivo)
        const { error: erroUp } = await supabase.storage
          .from(BUCKET_DOCUMENTOS)
          .upload(caminho, d.arquivo)
        if (erroUp) throw erroUp
        const { data: doc, error: erroDoc } = await supabase
          .from('documento_motorista')
          .insert({
            motorista_id: motoristaId,
            tipo: d.tipo,
            nome_arquivo: d.arquivo.name,
            storage_path: caminho,
            validade: d.validade || null,
            status: 'pendente',
          })
          .select('id')
          .single()
        if (erroDoc) throw erroDoc
        if (ehAdmin && aprovarDocs) {
          const { error: erroAprov } = await supabase.rpc('aprovar_documento_motorista', {
            p_documento_id: doc.id,
          })
          if (erroAprov) throw erroAprov
        }
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['motoristas'] })
      qc.invalidateQueries({ queryKey: ['rotas'] })
      qc.invalidateQueries({ queryKey: ['documentos-motorista'] })
      qc.invalidateQueries({ queryKey: ['fila-documentos-motorista'] })
      toast.sucesso(editando ? 'Motorista atualizado.' : 'Motorista cadastrado.')
      fechar()
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  function abrirNovo() {
    setEditando(null)
    setForm(VAZIO)
    setCursos([])
    setContatos([])
    setFoto(null)
    setFotoUrl(null)
    setDocsNovos([])
    setTentou(false)
    setAba('pessoais')
    setAberto(true)
  }

  async function abrirEdicao(m: Motorista) {
    setEditando(m)
    setAba('pessoais')
    setFoto(null)
    setFotoUrl(null)
    setDocsNovos([])
    setTentou(false)
    setForm({ ...(m as unknown as Formulario), perfil_id: m.perfil_id ?? '' })
    setAberto(true)

    const [{ data: cs }, { data: ct }] = await Promise.all([
      supabase.from('motorista_curso').select('*').eq('motorista_id', m.id),
      supabase.from('motorista_contato_emergencia').select('*').eq('motorista_id', m.id),
    ])
    setCursos((cs ?? []) as LinhaCurso[])
    setContatos((ct ?? []) as LinhaContato[])

    if (m.foto_path) {
      const { data: assinada } = await supabase.storage
        .from(BUCKET_DOCUMENTOS)
        .createSignedUrl(m.foto_path, 300)
      setFotoUrl(assinada?.signedUrl ?? null)
    }
  }

  function fechar() {
    setAberto(false)
    setEditando(null)
    setCursos([])
    setContatos([])
  }

  function mudar(chave: string, valor: unknown) {
    setForm((atual) => ({ ...atual, [chave]: valor }))
  }

  /**
   * Por que o cadastro não pode ser salvo, campo a campo. Nome, CNH e os
   * campos marcados como obrigatórios precisam estar preenchidos; os demais
   * só são conferidos quando preenchidos.
   */
  const erros = useMemo(() => {
    const e: Record<string, string> = {}
    if (!form.nome.trim()) e.nome = 'Informe o nome completo.'
    else if (form.nome.trim().length < 3) e.nome = 'Nome muito curto.'
    if (!form.cnh.trim()) e.cnh = 'Informe o número de registro da CNH.'
    else if (!cnhValida(form.cnh))
      e.cnh = `A CNH tem 11 dígitos (você digitou ${form.cnh.replace(/\D/g, '').length}).`
    for (const campos of Object.values(CAMPOS_POR_ABA)) {
      for (const c of campos ?? []) {
        const v = form[c.chave]
        if (c.obrigatorio && (v === null || v === undefined || String(v).trim() === '')) {
          e[c.chave] = 'Campo obrigatório.'
          continue
        }
        const msg = erroDeFormato(c.tipo, v)
        if (msg) e[c.chave] = msg
      }
    }
    const emissao = form.cnh_emissao as string | null
    const validade = form.validade_cnh as string | null
    if (emissao && validade && validade < emissao)
      e.validade_cnh = 'A validade não pode ser antes da emissão.'
    return e
  }, [form])

  /** Mostra o erro de obrigatório só depois da primeira tentativa; os de formato, sempre. */
  function erroDe(chave: string) {
    const msg = erros[chave]
    if (!msg) return null
    // Obrigatório em branco só fica vermelho depois da primeira tentativa de salvar
    if (!tentou && !form[chave]) return null
    return msg
  }

  function abaDoErro(chave: string): AbaMotorista | null {
    for (const [aba, campos] of Object.entries(CAMPOS_POR_ABA)) {
      if (campos?.some((c) => c.chave === chave)) return aba as AbaMotorista
    }
    return null
  }

  function tentarSalvar() {
    const chaves = Object.keys(erros)
    if (chaves.length === 0) {
      salvar.mutate()
      return
    }
    setTentou(true)
    // Leva para a aba do primeiro problema que estiver dentro das abas
    const aba = chaves.map(abaDoErro).find((a): a is AbaMotorista => !!a)
    if (!erros.nome && !erros.cnh && aba) setAba(aba)
    toast.erro(
      chaves.length === 1
        ? `Corrija antes de salvar: ${erros[chaves[0]]}`
        : `Há ${chaves.length} campos para corrigir antes de salvar (marcados em vermelho).`,
    )
  }

  /** Aba com algum campo ainda em branco ganha o ponto de atenção. */
  function temPendencia(chave: AbaMotorista) {
    const campos = CAMPOS_POR_ABA[chave]
    if (!campos) return false
    return campos.some((c) => erros[c.chave] || (c.tipo !== 'booleano' && !form[c.chave]))
  }

  const qtdErros = Object.keys(erros).filter((k) => erroDe(k)).length

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="titulo-pagina">Motoristas</h1>
          <div className="mt-1 text-[13px] text-muted">
            Equipe que conduz as rotas. Para o motorista entrar no app, crie o login em
            Funcionários e vincule ao cadastro.
          </div>
          <div className="mt-1 text-[12px] text-soft">
            {motoristas?.length ?? 0} cadastrados · {filtrados.length} no filtro
          </div>
        </div>
        <button onClick={abrirNovo} className="btn-primary">
          <IconeMais size={14} />
          Novo motorista
        </button>
      </div>

      {error && <ErroCarregamento mensagem={mensagemErro(error)} />}
      {isLoading && <CarregandoTabela />}

      {motoristas && motoristas.length === 0 && (
        <Vazio
          titulo="Nenhum motorista cadastrado"
          descricao="Toda rota exige um motorista responsável."
        />
      )}

      {motoristas && motoristas.length > 0 && (
        <div className="card mb-3.5 flex flex-wrap items-center gap-3 p-3.5">
          <div className="relative min-w-[220px] flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-soft">
              <IconeBusca size={15} />
            </span>
            <input
              className="field pl-9"
              placeholder="Nome, CNH, CPF ou matrícula"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
          <Tabs
            variante="pilulas"
            abas={[
              { chave: 'todos', rotulo: 'Todos', contador: contadores.todos },
              ...SITUACOES.map((s) => ({
                chave: s,
                rotulo: ROTULO_SITUACAO_MOTORISTA[s],
                contador: contadores[s],
              })),
            ]}
            ativa={filtroSituacao}
            onMudar={setFiltroSituacao}
          />
        </div>
      )}

      {motoristas && motoristas.length > 0 && filtrados.length === 0 && (
        <Vazio titulo="Nenhum motorista no filtro" descricao="Ajuste a busca ou a situação." />
      )}

      {filtrados.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-edge">
                <th className="th">Motorista</th>
                <th className="th">CNH</th>
                <th className="th">Cat.</th>
                <th className="th">Validade</th>
                <th className="th">Rota</th>
                <th className="th">Telefone</th>
                <th className="th">Situação</th>
                <th className="th">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map((m) => {
                const restam = diasParaVencer(m.validade_cnh)
                return (
                  <tr
                    key={m.id}
                    onClick={() => abrirEdicao(m)}
                    className="cursor-pointer border-b border-line last:border-0 hover:bg-bg"
                  >
                    <td className="td">
                      <div className="flex items-center gap-2.5">
                        <Avatar nome={m.nome} />
                        <div className="min-w-0">
                          <div className="font-medium">{m.nome}</div>
                          {m.matricula_interna && (
                            <div className="font-mono text-[11px] text-soft">
                              mat. {m.matricula_interna}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="td font-mono text-muted">{m.cnh}</td>
                    <td className="td">
                      <span className="rounded-[5px] bg-tint px-1.5 py-0.5 font-mono text-[11.5px]">
                        {m.categoria_cnh}
                      </span>
                    </td>
                    <td className="td font-mono text-[12px]">
                      <span
                        className={
                          restam !== null && restam < 0
                            ? 'text-danger'
                            : restam !== null && restam <= 60
                              ? 'text-warn'
                              : 'text-muted'
                        }
                      >
                        {dataBR(m.validade_cnh)}
                      </span>
                    </td>
                    <td className="td font-mono font-medium text-primary">
                      {rotaPorMotorista.get(m.id) ?? '-'}
                    </td>
                    <td className="td font-mono text-[12px] text-muted">{m.telefone ?? '-'}</td>
                    <td className="td">
                      <Badge estilo={badgeSituacaoMotorista(m.situacao ?? 'ativo')} />
                    </td>
                    <td className="td">
                      <Badge estilo={badgeMotorista(m.status)} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        aberto={aberto}
        titulo={editando ? `Editar ${editando.nome}` : 'Novo motorista'}
        descricao="Campos com * são obrigatórios. Os demais podem ser completados depois."
        largura={820}
        onFechar={fechar}
        rodape={
          <>
            {qtdErros > 0 && (
              <span className="mr-auto self-center text-[12px] text-danger">
                {qtdErros === 1 ? '1 campo para corrigir' : `${qtdErros} campos para corrigir`}
              </span>
            )}
            <button onClick={fechar} className="btn-ghost">
              Cancelar
            </button>
            <button
              onClick={tentarSalvar}
              disabled={salvar.isPending}
              className="btn-primary"
            >
              {salvar.isPending ? 'Salvando…' : 'Salvar motorista'}
            </button>
          </>
        }
      >
        {/*
          Identificação fora das abas: nome, CNH e situação são os campos
          mais consultados, e enterrá-los em uma aba atrapalharia o uso.
        */}
        <div className="mb-4 grid grid-cols-1 gap-3.5 rounded-card border border-edge bg-panel p-4 sm:grid-cols-[auto_1fr]">
          <UploadFoto
            nome={form.nome}
            url={fotoUrl}
            arquivo={foto}
            tamanho={76}
            onSelecionar={setFoto}
            rotulo="Foto do motorista"
            ajuda="Aparece na lista e no crachá."
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className={`sm:col-span-2 ${erroDe('nome') ? 'campo-com-erro' : ''}`}>
              <span className="field-label">
                Nome completo<span className="ml-0.5 text-danger">*</span>
              </span>
              <input
                value={form.nome}
                onChange={(e) => mudar('nome', e.target.value)}
                placeholder="Como consta na CNH"
                className="field"
              />
              {erroDe('nome') && (
                <span className="mt-1 block text-[11.5px] text-danger">{erroDe('nome')}</span>
              )}
            </label>
            <label>
              <span className="field-label">Situação cadastral</span>
              <select
                value={form.situacao}
                onChange={(e) => mudar('situacao', e.target.value)}
                className="field"
              >
                {SITUACOES.map((s) => (
                  <option key={s} value={s}>
                    {ROTULO_SITUACAO_MOTORISTA[s]}
                  </option>
                ))}
              </select>
            </label>
            <label className={`sm:col-span-2 ${erroDe('cnh') ? 'campo-com-erro' : ''}`}>
              <span className="field-label">
                Número de registro da CNH<span className="ml-0.5 text-danger">*</span>
              </span>
              <input
                value={form.cnh}
                onChange={(e) => mudar('cnh', e.target.value.replace(/\D/g, '').slice(0, 11))}
                placeholder="11 dígitos, somente números"
                inputMode="numeric"
                className="field font-mono"
              />
              {erroDe('cnh') && (
                <span className="mt-1 block text-[11.5px] text-danger">{erroDe('cnh')}</span>
              )}
            </label>
            <label>
              <span className="field-label">Status operacional</span>
              <select
                value={form.status}
                onChange={(e) => mudar('status', e.target.value)}
                className="field"
              >
                <option value="aguardando">Aguardando</option>
                <option value="em_rota">Em rota</option>
                <option value="folga">Folga</option>
                <option value="inativo">Inativo</option>
              </select>
            </label>
          </div>
        </div>

        <Tabs
          className="mb-4"
          abas={ABAS_MOTORISTA.map((a) => ({
            ...a,
            alerta: temPendencia(a.chave),
            contador:
              a.chave === 'cursos'
                ? cursos.length
                : a.chave === 'contatos'
                  ? contatos.length
                  : a.chave === 'documentos'
                    ? (documentos?.length ?? 0) + docsNovos.length
                    : undefined,
          }))}
          ativa={aba}
          onMudar={setAba}
        />

        {aba === 'pessoais' && (
          <>
            <GradeCampos>
              {CAMPOS_PESSOAIS.map((c) => (
                <Campo key={c.chave} campo={c} valor={form[c.chave]} onMudar={mudar} erro={erroDe(c.chave)} />
              ))}
            </GradeCampos>

            <div className="eyebrow mb-3 mt-5">Endereço</div>
            <GradeCampos>
              {CAMPOS_ENDERECO.map((c) => (
                <Campo key={c.chave} campo={c} valor={form[c.chave]} onMudar={mudar} erro={erroDe(c.chave)} />
              ))}
              <label className="sm:col-span-2">
                <span className="field-label">Cidade</span>
                <select
                  value={(form.cidade_id as string) ?? ''}
                  onChange={(e) => mudar('cidade_id', e.target.value || null)}
                  className="field"
                >
                  <option value="">Não informada</option>
                  {cidades?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}/{c.uf}
                    </option>
                  ))}
                </select>
              </label>
            </GradeCampos>
          </>
        )}

        {aba === 'cnh' && (
          <GradeCampos>
            {CAMPOS_CNH.map((c) => (
              <Campo key={c.chave} campo={c} valor={form[c.chave]} onMudar={mudar} erro={erroDe(c.chave)} />
            ))}
          </GradeCampos>
        )}

        {aba === 'exames' && (
          <>
            <GradeCampos>
              {CAMPOS_EXAMES.map((c) => (
                <Campo key={c.chave} campo={c} valor={form[c.chave]} onMudar={mudar} erro={erroDe(c.chave)} />
              ))}
            </GradeCampos>
            <Nota>
              O exame toxicológico é obrigatório para as categorias C, D e E e precisa estar
              válido para o motorista poder assumir rota.
            </Nota>
          </>
        )}

        {aba === 'profissional' && (
          <GradeCampos>
            {CAMPOS_PROFISSIONAL.map((c) => (
              <Campo key={c.chave} campo={c} valor={form[c.chave]} onMudar={mudar} erro={erroDe(c.chave)} />
            ))}
          </GradeCampos>
        )}

        {aba === 'cursos' && (
          <ListaCursos linhas={cursos} onMudar={setCursos} />
        )}

        {aba === 'contatos' && (
          <ListaContatos linhas={contatos} onMudar={setContatos} />
        )}

        {aba === 'documentos' && (
          <div className="flex flex-col gap-4">
            <AnexarDocumento onAnexar={(d) => setDocsNovos((atual) => [...atual, d])} />

            {docsNovos.length > 0 && (
              <div className="flex flex-col gap-2">
                <div className="eyebrow">Serão enviados ao salvar</div>
                {docsNovos.map((d, i) => (
                  <div
                    key={i}
                    className="flex flex-wrap items-center gap-2 rounded-field border border-dashed border-primary/40 bg-primary/[0.04] px-3 py-2.5"
                  >
                    <span className="text-[12.5px] font-medium">
                      {ROTULO_DOCUMENTO_MOTORISTA[d.tipo]}
                    </span>
                    <span className="flex items-center gap-1 font-mono text-[11px] text-muted">
                      <IconeArquivo size={12} />
                      {d.arquivo.name}
                    </span>
                    {d.validade && (
                      <span className="text-[11px] text-muted">até {dataBR(d.validade)}</span>
                    )}
                    <button
                      onClick={() => setDocsNovos((atual) => atual.filter((_, k) => k !== i))}
                      className="ml-auto text-[11.5px] text-danger hover:underline"
                    >
                      Remover
                    </button>
                  </div>
                ))}
                {ehAdmin && (
                  <label className="flex items-center gap-2 text-[12px] text-muted">
                    <input
                      type="checkbox"
                      checked={aprovarDocs}
                      onChange={(e) => setAprovarDocs(e.target.checked)}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    Já conferi: salvar estes documentos como aprovados
                  </label>
                )}
              </div>
            )}

            {(documentos ?? []).length > 0 && (
              <div className="flex flex-col gap-2">
                <div className="eyebrow">Já enviados</div>
                {(documentos ?? []).map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center gap-2 rounded-field border border-edge px-3 py-2.5"
                  >
                    <span className="text-[12.5px] font-medium">
                      {ROTULO_DOCUMENTO_MOTORISTA[d.tipo]}
                    </span>
                    <span className="flex items-center gap-1 font-mono text-[11px] text-muted">
                      <IconeArquivo size={12} />
                      {d.nome_arquivo}
                    </span>
                    {d.validade && (
                      <span className="text-[11px] text-muted">até {dataBR(d.validade)}</span>
                    )}
                    <span className="ml-auto">
                      <Badge estilo={badgeDocumental(d.status)} />
                    </span>
                  </div>
                ))}
              </div>
            )}

            {(documentos ?? []).length === 0 && docsNovos.length === 0 && (
              <Nota>
                Nenhum documento ainda. Anexe acima ou peça ao motorista para enviar pelo app, em
                <b> Documentos</b>; a aprovação fica na tela de Documentos.
              </Nota>
            )}
          </div>
        )}

        {/* Vínculo de acesso — vale para qualquer aba, então fica no rodapé */}
        <div className="mt-5 border-t border-line pt-4">
          <label>
            <span className="field-label">Usuário de acesso ao painel do motorista</span>
            <select
              value={form.perfil_id}
              onChange={(e) => mudar('perfil_id', e.target.value)}
              className="field"
            >
              <option value="">Sem acesso ao painel</option>
              {disponiveis.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome} · {p.login ?? p.email}
                </option>
              ))}
            </select>
          </label>
          <Nota>
            {acessoSelecionado ? (
              <>
                Ao salvar, <b>{acessoSelecionado.nome}</b> passa a ver no painel do motorista as
                rotas em que este cadastro for o responsável.
              </>
            ) : (
              <>
                O acesso é criado em <b>Funcionários</b>, com o perfil <b>Motorista</b>. Sem esse
                vínculo o cadastro funciona normalmente, mas a pessoa não entra no painel.
              </>
            )}
          </Nota>
        </div>
      </Modal>
    </div>
  )
}

function Nota({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-3 flex items-start gap-2.5 rounded-btn bg-tint px-3.5 py-3 text-[12px] text-muted">
      <span className="mt-px shrink-0 text-primary">
        <IconeInfo size={15} />
      </span>
      <span>{children}</span>
    </div>
  )
}

const TIPOS_CURSO = Object.keys(ROTULO_CURSO) as TipoCursoMotorista[]

/** Cursos e treinamentos: todos opcionais, N por motorista. */
function ListaCursos({
  linhas,
  onMudar,
}: {
  linhas: LinhaCurso[]
  onMudar: (l: LinhaCurso[]) => void
}) {
  function atualizar(i: number, campo: keyof LinhaCurso, valor: string) {
    onMudar(linhas.map((l, idx) => (idx === i ? { ...l, [campo]: valor || null } : l)))
  }

  return (
    <div>
      <div className="flex flex-col gap-2.5">
        {linhas.map((l, i) => (
          <div key={i} className="rounded-field border border-edge p-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
              <label className="sm:col-span-2">
                <span className="field-label">Curso</span>
                <select
                  value={l.tipo ?? ''}
                  onChange={(e) => atualizar(i, 'tipo', e.target.value)}
                  className="field"
                >
                  {TIPOS_CURSO.map((t) => (
                    <option key={t} value={t}>
                      {ROTULO_CURSO[t]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="field-label">Conclusão</span>
                <input
                  type="date"
                  value={l.conclusao ?? ''}
                  onChange={(e) => atualizar(i, 'conclusao', e.target.value)}
                  className="field"
                />
              </label>
              <label>
                <span className="field-label">Validade</span>
                <input
                  type="date"
                  value={l.validade ?? ''}
                  onChange={(e) => atualizar(i, 'validade', e.target.value)}
                  className="field"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="field-label">Instituição</span>
                <input
                  value={l.instituicao ?? ''}
                  onChange={(e) => atualizar(i, 'instituicao', e.target.value)}
                  placeholder="SEST SENAT, autoescola…"
                  className="field"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="field-label">
                  Descrição {l.tipo === 'outro' && <span className="text-accent">*</span>}
                </span>
                <input
                  value={l.descricao ?? ''}
                  onChange={(e) => atualizar(i, 'descricao', e.target.value)}
                  placeholder={l.tipo === 'outro' ? 'Nome do curso' : 'Opcional'}
                  className="field"
                />
              </label>
            </div>
            <button
              onClick={() => onMudar(linhas.filter((_, idx) => idx !== i))}
              className="mt-2 text-[11.5px] text-danger hover:underline"
            >
              remover curso
            </button>
          </div>
        ))}
      </div>

      <button
        onClick={() =>
          onMudar([
            ...linhas,
            { tipo: 'mopp', descricao: null, instituicao: null, conclusao: null, validade: null },
          ])
        }
        className="btn-ghost mt-3"
      >
        <IconeMais size={13} />
        Adicionar curso
      </button>

      {linhas.length === 0 && (
        <Nota>
          Cursos são opcionais no cadastro, mas MOPP e transporte coletivo costumam ser exigidos
          pela fiscalização conforme o tipo de rota.
        </Nota>
      )}
    </div>
  )
}

/** Contatos de emergência — pelo menos um é recomendado. */
function ListaContatos({
  linhas,
  onMudar,
}: {
  linhas: LinhaContato[]
  onMudar: (l: LinhaContato[]) => void
}) {
  function atualizar(i: number, campo: keyof LinhaContato, valor: string) {
    onMudar(linhas.map((l, idx) => (idx === i ? { ...l, [campo]: valor } : l)))
  }

  return (
    <div>
      <div className="flex flex-col gap-2.5">
        {linhas.map((l, i) => (
          <div key={i} className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-[2fr_1fr_1fr_auto]">
            <label>
              <span className="field-label">Nome</span>
              <input
                value={l.nome}
                onChange={(e) => atualizar(i, 'nome', e.target.value)}
                className="field"
              />
            </label>
            <label>
              <span className="field-label">Parentesco</span>
              <input
                value={l.parentesco ?? ''}
                onChange={(e) => atualizar(i, 'parentesco', e.target.value)}
                placeholder="Cônjuge, filho…"
                className="field"
              />
            </label>
            <label>
              <span className="field-label">Telefone</span>
              <input
                value={l.telefone}
                onChange={(e) => atualizar(i, 'telefone', e.target.value)}
                placeholder="(18) 99999-0000"
                className="field font-mono"
              />
            </label>
            <button
              onClick={() => onMudar(linhas.filter((_, idx) => idx !== i))}
              className="btn-ghost mb-px px-3 py-2.5 text-[12px] text-danger"
            >
              Remover
            </button>
          </div>
        ))}
      </div>

      <button
        onClick={() => onMudar([...linhas, { nome: '', parentesco: null, telefone: '' }])}
        className="btn-ghost mt-3"
      >
        <IconeMais size={13} />
        Adicionar contato
      </button>

      {linhas.length === 0 && (
        <Nota>
          Cadastre ao menos uma pessoa para ser acionada em caso de acidente. Contatos sem nome ou
          sem telefone são ignorados ao salvar.
        </Nota>
      )}
    </div>
  )
}

/** Escolhe tipo, validade e arquivo de um documento do motorista. */
function AnexarDocumento({ onAnexar }: { onAnexar: (d: DocumentoNovo) => void }) {
  const [tipo, setTipo] = useState<TipoDocumentoMotorista>('cnh_frente')
  const [validade, setValidade] = useState('')
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [chave, setChave] = useState(0)

  return (
    <div className="grid grid-cols-1 items-end gap-3 rounded-card border border-edge bg-panel p-3.5 sm:grid-cols-[1.2fr_0.8fr_1.4fr_auto]">
      <label>
        <span className="field-label">Documento</span>
        <select
          value={tipo}
          onChange={(e) => setTipo(e.target.value as TipoDocumentoMotorista)}
          className="field"
        >
          {(Object.keys(ROTULO_DOCUMENTO_MOTORISTA) as TipoDocumentoMotorista[]).map((t) => (
            <option key={t} value={t}>
              {ROTULO_DOCUMENTO_MOTORISTA[t]}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="field-label">Validade</span>
        <input
          type="date"
          value={validade}
          onChange={(e) => setValidade(e.target.value)}
          className="field"
        />
      </label>
      <label>
        <span className="field-label">Arquivo (imagem ou PDF)</span>
        <input
          key={chave}
          type="file"
          accept="image/*,application/pdf"
          onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
          className="field py-2 text-[12.5px] file:mr-3 file:rounded-md file:border-0 file:bg-tint file:px-2.5 file:py-1 file:text-[12px] file:text-ink"
        />
      </label>
      <button
        type="button"
        disabled={!arquivo}
        onClick={() => {
          if (!arquivo) return
          onAnexar({ tipo, validade, arquivo })
          setArquivo(null)
          setValidade('')
          setChave((k) => k + 1)
        }}
        className="btn-primary"
      >
        <IconeMais size={14} />
        Anexar
      </button>
    </div>
  )
}
