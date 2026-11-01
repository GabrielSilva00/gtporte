import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCidades, useUniversidades } from '../hooks/useCadastros'
import {
  BUCKET_DOCUMENTOS,
  caminhoArquivoEstudante,
  emailDeAcesso,
  mensagemErro,
  supabase,
  supabaseCadastro,
} from '../lib/supabase'
import { RedefinirSenha } from '../components/RedefinirSenha'
import { badgeAlocacao, badgeDocumental, numero } from '../lib/format'
import { Avatar } from '../components/ui/Avatar'
import { Badge } from '../components/ui/Badge'
import { Drawer } from '../components/ui/Drawer'
import { UploadFoto } from '../components/ui/UploadFoto'
import { CarregandoTabela, ErroCarregamento, Vazio } from '../components/ui/Estados'
import { useToast } from '../components/ui/Toast'
import { IconeBusca, IconeCheck, IconeMais, IconeUpload } from '../components/icons'
import {
  GradeSemanal,
  diasInvalidos,
  gradeDeLinhas,
  gradeVazia,
  linhasDaGrade,
  type MapaGrade,
} from '../components/GradeSemanal'
import {
  ROTULO_DOCUMENTO,
  ROTULO_PERFIL_USO,
  TIPOS_DOCUMENTO,
  type Alocacao,
  type Documento,
  type Estudante,
  type PerfilUso,
  type SituacaoEstudante,
  type StatusDocumental,
  type TipoDocumento,
} from '../lib/types'

interface Formulario {
  nome: string
  cpf: string
  data_nascimento: string
  telefone: string
  email: string
  curso: string
  endereco: string
  universidade_id: string
  cidade_id: string
  perfil_uso: PerfilUso
  situacao: SituacaoEstudante
}

const VAZIO: Formulario = {
  nome: '',
  cpf: '',
  data_nascimento: '',
  telefone: '',
  email: '',
  curso: '',
  endereco: '',
  universidade_id: '',
  cidade_id: '',
  perfil_uso: 'ida_volta',
  situacao: 'pendente',
}

/** RF01 (cadastro) + RF02 (upload de documentos) + RF22 (atualização cadastral). */
export default function Estudantes() {
  const [params, setParams] = useSearchParams()
  const { data: universidades } = useUniversidades()
  const { data: cidades } = useCidades()
  const qc = useQueryClient()
  const toast = useToast()

  const [busca, setBusca] = useState(params.get('q') ?? '')
  const [filtroUni, setFiltroUni] = useState('')
  const [filtroStatus, setFiltroStatus] = useState<'' | StatusDocumental>('')
  const [situacao, setSituacao] = useState<'' | SituacaoEstudante>('ativo')

  const [aberto, setAberto] = useState(false)
  const [editando, setEditando] = useState<Estudante | null>(null)
  const [form, setForm] = useState<Formulario>(VAZIO)
  const [grade, setGrade] = useState<MapaGrade>(gradeVazia)
  const [arquivos, setArquivos] = useState<Partial<Record<TipoDocumento, File>>>({})
  // Documentos já gravados no banco: sem isso, ao reabrir o cadastro os
  // cartões voltavam em branco e parecia que nada tinha sido enviado.
  const [enviados, setEnviados] = useState<Partial<Record<TipoDocumento, Documento>>>({})
  const [foto, setFoto] = useState<File | null>(null)
  const [fotoUrl, setFotoUrl] = useState<string | null>(null)
  /** Login e senha do app, criados pela secretaria (0036). */
  const [acesso, setAcesso] = useState({ login: '', senha: '' })

  useEffect(() => {
    const q = params.get('q')
    if (q !== null) setBusca(q)
  }, [params])

  const { data: estudantes, isLoading, error } = useQuery({
    queryKey: ['estudantes'],
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('estudante')
        .select('*, universidade:universidade_id (id, nome, cor), cidade:cidade_id (id, nome)')
        .order('nome')
      if (err) throw err
      return data as unknown as Estudante[]
    },
  })

  // Alocação ativa de cada estudante — preenche a coluna "Rota"
  const { data: alocacoes } = useQuery({
    queryKey: ['alocacoes-ativas'],
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('alocacao_estudante')
        .select('*, rota:rota_id (id, codigo, nome)')
        .eq('ativa', true)
      if (err) throw err
      return data as unknown as Alocacao[]
    },
  })

  const alocacaoPorEstudante = useMemo(
    () => new Map((alocacoes ?? []).map((a) => [a.estudante_id, a])),
    [alocacoes],
  )

  const { data: perfilAcesso } = useQuery({
    queryKey: ['perfil-estudante', editando?.perfil_id],
    enabled: !!editando?.perfil_id,
    queryFn: async () => {
      const { data, error: err } = await supabase
        .from('perfil')
        .select('id, login, email')
        .eq('id', editando!.perfil_id!)
        .maybeSingle()
      if (err) throw err
      return data as { id: string; login: string | null; email: string } | null
    },
  })

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    // Só compara CPF quando a busca tem dígito: sem isso, `''.includes('')`
    // seria verdadeiro e todo estudante casaria com qualquer texto.
    const digitos = termo.replace(/\D/g, '')
    return (estudantes ?? []).filter((e) => {
      if (situacao && situacaoDe(e) !== situacao) return false
      if (filtroUni && e.universidade_id !== filtroUni) return false
      if (filtroStatus && e.status_documental !== filtroStatus) return false
      if (!termo) return true
      return (
        e.nome.toLowerCase().includes(termo) ||
        e.prontuario.toLowerCase().includes(termo) ||
        (digitos.length > 0 && e.cpf.replace(/\D/g, '').includes(digitos))
      )
    })
  }, [estudantes, busca, filtroUni, filtroStatus, situacao])

  const salvar = useMutation({
    mutationFn: async () => {
      const payload = {
        nome: form.nome.trim(),
        cpf: form.cpf.trim(),
        data_nascimento: form.data_nascimento || null,
        telefone: form.telefone.trim() || null,
        email: form.email.trim() || null,
        curso: form.curso.trim() || null,
        endereco: form.endereco.trim() || null,
        universidade_id: form.universidade_id,
        cidade_id: form.cidade_id,
        perfil_uso: form.perfil_uso,
        // a coluna antiga "ativo" acompanha a situação no banco (0037)
        situacao: form.situacao,
      }

      let estudanteId = editando?.id
      if (editando) {
        const { error: err } = await supabase.from('estudante').update(payload).eq('id', editando.id)
        if (err) throw err
      } else {
        const { data, error: err } = await supabase
          .from('estudante')
          .insert(payload)
          .select('id')
          .single()
        if (err) throw err
        estudanteId = data.id
      }
      if (!estudanteId) throw new Error('Falha ao obter o id do estudante')

      // Grade horária (RN02) — um intervalo por dia, de segunda a sábado.
      // A grade é reescrita por inteiro: dia desmarcado deixa de existir.
      const invalidos = diasInvalidos(grade)
      if (invalidos.length > 0) {
        throw new Error(
          `Informe início e término (com término depois do início) em: ${invalidos
            .map((d) => d.rotulo)
            .join(', ')}.`,
        )
      }

      const linhas = linhasDaGrade(grade, estudanteId)
      await supabase.from('grade_horaria').delete().eq('estudante_id', estudanteId)
      if (linhas.length > 0) {
        const { error: err } = await supabase.from('grade_horaria').insert(linhas)
        if (err) throw err
      }

      // Foto do cadastro — mesmo bucket privado, prefixo do estudante
      if (foto) {
        const caminhoFoto = caminhoArquivoEstudante(estudanteId, 'foto', foto)
        const { error: erroFoto } = await supabase.storage
          .from(BUCKET_DOCUMENTOS)
          .upload(caminhoFoto, foto, { upsert: true })
        if (erroFoto) throw erroFoto

        const { error: erroPath } = await supabase
          .from('estudante')
          .update({ foto_path: caminhoFoto })
          .eq('id', estudanteId)
        if (erroPath) throw erroPath
      }

      // RF02 — upload dos documentos para o bucket privado
      for (const tipo of TIPOS_DOCUMENTO) {
        const arquivo = arquivos[tipo]
        if (!arquivo) continue

        const caminho = caminhoArquivoEstudante(estudanteId, tipo, arquivo)

        const { error: erroUpload } = await supabase.storage
          .from(BUCKET_DOCUMENTOS)
          .upload(caminho, arquivo, { upsert: true })
        if (erroUpload) throw erroUpload

        const { error: erroDoc } = await supabase.from('documento').upsert(
          {
            estudante_id: estudanteId,
            tipo,
            nome_arquivo: arquivo.name,
            storage_path: caminho,
            status: 'pendente' as StatusDocumental,
            observacao: null,
            revisado_por: null,
            revisado_em: null,
          },
          { onConflict: 'estudante_id,tipo' },
        )
        if (erroDoc) throw erroDoc
      }

      // Acesso ao app criado pela secretaria: login e senha que ela passa ao aluno
      if (!editando?.perfil_id && acesso.login.trim()) {
        const login = acesso.login.trim().toLowerCase()
        if (login.length < 3 || /\s/.test(login))
          throw new Error('O login precisa ter 3 caracteres ou mais e nenhum espaço.')
        if (acesso.senha.length < 6) throw new Error('A senha do app precisa ter pelo menos 6 caracteres.')
        const { data: existente } = await supabase.rpc('email_do_login', { p_login: login })
        if (existente) throw new Error(`O login "${login}" já está em uso.`)
        const { data, error: erroConta } = await supabaseCadastro.auth.signUp({
          email: emailDeAcesso(login, form.email),
          password: acesso.senha,
          options: { data: { nome: form.nome.trim(), login, tipo: 'estudante' } },
        })
        if (erroConta) throw erroConta
        if (!data.user) throw new Error('Não foi possível criar o acesso. Tente novamente.')
        const { error: erroVinculo } = await supabase.rpc('vincular_acesso_estudante', {
          p_estudante_id: estudanteId,
          p_perfil_id: data.user.id,
        })
        if (erroVinculo) throw erroVinculo
      }

      return estudanteId
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['estudantes'] })
      qc.invalidateQueries({ queryKey: ['perfil-estudante'] })
      qc.invalidateQueries({ queryKey: ['fila-documentos'] })
      qc.invalidateQueries({ queryKey: ['contadores-nav'] })
      toast.sucesso(editando ? 'Cadastro atualizado.' : 'Estudante cadastrado.')
      fechar()
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  async function abrirEdicao(e: Estudante) {
    setEditando(e)
    setAcesso({ login: '', senha: '' })
    setArquivos({})
    setEnviados({})
    setFoto(null)
    setFotoUrl(null)
    if (e.foto_path) {
      const { data: assinada } = await supabase.storage
        .from(BUCKET_DOCUMENTOS)
        .createSignedUrl(e.foto_path, 300)
      setFotoUrl(assinada?.signedUrl ?? null)
    }
    setForm({
      nome: e.nome,
      cpf: e.cpf,
      data_nascimento: e.data_nascimento ?? '',
      telefone: e.telefone ?? '',
      email: e.email ?? '',
      curso: e.curso ?? '',
      endereco: e.endereco ?? '',
      universidade_id: e.universidade_id,
      cidade_id: e.cidade_id,
      perfil_uso: e.perfil_uso,
      situacao: situacaoDe(e),
    })

    const [{ data }, { data: docs }] = await Promise.all([
      supabase.from('grade_horaria').select('dia_semana, hora_inicio, hora_fim').eq('estudante_id', e.id),
      supabase.from('documento').select('*').eq('estudante_id', e.id),
    ])
    setGrade(gradeDeLinhas(data ?? []))
    setEnviados(
      Object.fromEntries(((docs ?? []) as Documento[]).map((d) => [d.tipo, d])) as Partial<
        Record<TipoDocumento, Documento>
      >,
    )
    setAberto(true)
  }

  function abrirNovo() {
    setEditando(null)
    setFoto(null)
    setFotoUrl(null)
    setForm(VAZIO)
    setGrade(gradeVazia())
    setArquivos({})
    setEnviados({})
    setAcesso({ login: '', senha: '' })
    setAberto(true)
  }

  function fechar() {
    setAberto(false)
    setEditando(null)
    setAcesso({ login: '', senha: '' })
  }

  const valido =
    form.nome.trim().length > 2 &&
    form.cpf.trim() !== '' &&
    form.universidade_id !== '' &&
    form.cidade_id !== ''

  return (
    <div>
      <div className="mb-5 flex items-end justify-between">
        <div>
          <h1 className="titulo-pagina">Estudantes</h1>
          <div className="mt-1 max-w-2xl text-[13px] text-muted">
            Quem usa o transporte. O estudante se cadastra pelo aplicativo; aqui a secretaria
            confere os dados, valida e corrige o cadastro.
          </div>
          <div className="mt-1 text-[12px] text-soft">
            {numero(estudantes?.length)} cadastrados
            {filtrados.length !== estudantes?.length && ` · ${filtrados.length} no filtro`}
          </div>
        </div>
        <button onClick={abrirNovo} className="btn-primary">
          <IconeMais size={14} />
          Novo estudante
        </button>
      </div>

      {/* Filtros */}
      <div className="card mb-3.5 flex flex-col gap-2.5 p-3 md:flex-row md:items-center md:px-4">
        <div className="flex flex-1 items-center gap-2 rounded-field border border-edge px-2.5 py-1.5">
          <span className="text-soft">
            <IconeBusca size={14} />
          </span>
          <input
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value)
              setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })
            }}
            placeholder="Nome, prontuário ou CPF"
            className="flex-1 border-none bg-transparent text-[13px] outline-none placeholder:text-soft"
          />
        </div>
        <select
          value={filtroUni}
          onChange={(e) => setFiltroUni(e.target.value)}
          className="rounded-field border border-edge bg-surface px-2.5 py-1.5 text-[12.5px]"
        >
          <option value="">Todas universidades</option>
          {universidades?.map((u) => (
            <option key={u.id} value={u.id}>
              {u.nome}
            </option>
          ))}
        </select>
        <select
          value={filtroStatus}
          onChange={(e) => setFiltroStatus(e.target.value as '' | StatusDocumental)}
          className="rounded-field border border-edge bg-surface px-2.5 py-1.5 text-[12.5px]"
        >
          <option value="">Todos os status</option>
          <option value="aprovado">Aprovado</option>
          <option value="pendente">Pendente</option>
          <option value="rejeitado">Rejeitado</option>
        </select>
        <select
          value={situacao}
          onChange={(e) => setSituacao(e.target.value as '' | SituacaoEstudante)}
          className="rounded-field border border-edge bg-surface px-2.5 py-1.5 text-[12.5px]"
          aria-label="Situação do cadastro"
        >
          <option value="ativo">Ativos</option>
          <option value="pendente">Pendentes</option>
          <option value="inativo">Inativos</option>
          <option value="">Todas as situações</option>
        </select>
      </div>

      {error && <ErroCarregamento mensagem={mensagemErro(error)} />}
      {isLoading && <CarregandoTabela linhas={8} />}

      {estudantes && filtrados.length === 0 && (
        <Vazio
          titulo="Nenhum estudante encontrado"
          descricao={busca ? 'Ajuste os filtros ou o termo de busca.' : 'Cadastre o primeiro estudante.'}
        />
      )}

      {filtrados.length > 0 && (
        <div className="card overflow-hidden">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-edge">
                <th className="th">Estudante</th>
                <th className="th">Prontuário</th>
                <th className="th">Universidade</th>
                <th className="th">Rota</th>
                <th className="th">Documentação</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map((e) => {
                const alocacao = alocacaoPorEstudante.get(e.id)
                return (
                  <tr
                    key={e.id}
                    onClick={() => abrirEdicao(e)}
                    className="cursor-pointer border-b border-line last:border-0 hover:bg-bg"
                  >
                    <td className="td">
                      <div className="flex items-center gap-2.5">
                        <Avatar nome={e.nome} />
                        <div>
                          <div className="flex items-center gap-1.5 font-medium">
                            {e.nome}
                            {situacaoDe(e) !== 'ativo' && (
                              <span
                                className={`rounded-full px-1.5 py-px text-[10px] font-medium ${
                                  situacaoDe(e) === 'pendente' ? 'bg-bg-warn text-fg-warn' : 'bg-tint text-soft'
                                }`}
                              >
                                {situacaoDe(e) === 'pendente' ? 'pendente' : 'inativo'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-soft">
                            {ROTULO_PERFIL_USO[e.perfil_uso]}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="td font-mono text-muted">{e.prontuario}</td>
                    <td className="td">{e.universidade?.nome ?? '-'}</td>
                    <td className="td">
                      {alocacao?.rota ? (
                        <span className="font-mono font-medium text-primary">
                          {alocacao.rota.codigo}
                        </span>
                      ) : alocacao ? (
                        <Badge estilo={badgeAlocacao(alocacao.situacao)} />
                      ) : (
                        <span className="text-soft">-</span>
                      )}
                    </td>
                    <td className="td">
                      <Badge estilo={badgeDocumental(e.status_documental)} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Drawer de cadastro (doc. 4.1.2) */}
      <Drawer
        aberto={aberto}
        titulo={editando ? editando.nome : 'Novo estudante'}
        descricao={
          editando
            ? `Prontuário ${editando.prontuario} · ${editando.universidade?.nome ?? ''}`
            : 'Dados acadêmicos, perfil de uso e documentos obrigatórios.'
        }
        onFechar={fechar}
        rodape={
          <>
            <button onClick={fechar} className="btn-ghost">
              Cancelar
            </button>
            <button
              onClick={() => salvar.mutate()}
              disabled={!valido || salvar.isPending}
              className="btn-primary"
            >
              {salvar.isPending ? 'Salvando…' : 'Salvar cadastro'}
            </button>
          </>
        }
      >
        <section className="mb-6">
          <div className="eyebrow mb-3">Dados pessoais</div>

          <div className="mb-4 rounded-card border border-edge bg-panel p-4">
            <UploadFoto
              nome={form.nome}
              url={fotoUrl}
              arquivo={foto}
              onSelecionar={setFoto}
              rotulo="Foto do estudante"
              ajuda="Aparece na listagem e no crachá. JPG ou PNG."
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
            <label className="sm:col-span-4">
              <span className="field-label">Nome completo</span>
              <input
                value={form.nome}
                onChange={(e) => setForm({ ...form, nome: e.target.value })}
                placeholder="Como está no RG"
                className="field"
              />
            </label>
            <label className="sm:col-span-2">
              <span className="field-label">Prontuário</span>
              <input
                value={editando?.prontuario ?? 'Automático'}
                readOnly
                disabled
                title="Identificador gerado pelo sistema"
                className="field font-mono text-muted"
              />
              <span className="mt-1 block text-[11.5px] text-soft">Gerado ao salvar.</span>
            </label>
            <label className="sm:col-span-2">
              <span className="field-label">CPF</span>
              <input
                value={form.cpf}
                onChange={(e) => setForm({ ...form, cpf: e.target.value })}
                placeholder="000.000.000-00"
                inputMode="numeric"
                maxLength={14}
                className="field font-mono"
              />
            </label>
            <label className="sm:col-span-2">
              <span className="field-label">Data de nascimento</span>
              <input
                type="date"
                value={form.data_nascimento}
                onChange={(e) => setForm({ ...form, data_nascimento: e.target.value })}
                className="field"
              />
            </label>
            <label className="sm:col-span-2">
              <span className="field-label">Telefone</span>
              <input
                type="tel"
                value={form.telefone}
                onChange={(e) => setForm({ ...form, telefone: e.target.value })}
                placeholder="(18) 9 0000-0000"
                maxLength={16}
                className="field"
              />
            </label>
            <label className="sm:col-span-3">
              <span className="field-label">E-mail</span>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="voce@email.com"
                className="field"
              />
            </label>
            <label className="sm:col-span-3">
              <span className="field-label">Endereço</span>
              <input
                value={form.endereco}
                onChange={(e) => setForm({ ...form, endereco: e.target.value })}
                placeholder="Rua, número, bairro"
                className="field"
              />
            </label>
          </div>
        </section>

        <section className="mb-6">
          <div className="eyebrow mb-3">Dados acadêmicos</div>
          <div className="grid grid-cols-2 gap-3">
            <label>
              <span className="field-label">Curso</span>
              <input
                value={form.curso}
                onChange={(e) => setForm({ ...form, curso: e.target.value })}
                placeholder="Direito"
                className="field"
              />
            </label>
            <label>
              <span className="field-label">Universidade</span>
              <select
                value={form.universidade_id}
                onChange={(e) => setForm({ ...form, universidade_id: e.target.value })}
                className="field"
              >
                <option value="">Selecione…</option>
                {universidades
                  ?.filter((u) => u.ativa !== false || u.id === form.universidade_id)
                  .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nome}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="field-label">Cidade de origem</span>
              <select
                value={form.cidade_id}
                onChange={(e) => setForm({ ...form, cidade_id: e.target.value })}
                className="field"
              >
                <option value="">Selecione…</option>
                {cidades?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}/{c.uf}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="field-label">Perfil de uso</span>
              <select
                value={form.perfil_uso}
                onChange={(e) => setForm({ ...form, perfil_uso: e.target.value as PerfilUso })}
                className="field"
              >
                <option value="ida_volta">Ida e volta</option>
                <option value="somente_ida">Somente ida</option>
                <option value="somente_volta">Somente volta</option>
              </select>
            </label>
            <label>
              <span className="field-label">Situação</span>
              <select
                value={form.situacao}
                onChange={(e) => setForm({ ...form, situacao: e.target.value as SituacaoEstudante })}
                className="field"
              >
                <option value="ativo">Ativo</option>
                <option value="pendente">Pendente</option>
                <option value="inativo">Inativo</option>
              </select>
              <span className="mt-1 block text-[11.5px] text-muted">
                {form.situacao === 'ativo'
                  ? 'Usa o transporte e entra na distribuição das rotas.'
                  : form.situacao === 'pendente'
                    ? 'Cadastro ainda não liberado: fica fora da distribuição. Vira ativo sozinho quando a documentação é aprovada.'
                    : 'Saiu do transporte: fica fora da distribuição e das listas, mas o histórico continua.'}
              </span>
            </label>
          </div>
        </section>

        <section className="mb-6">
          <div className="eyebrow mb-1.5">Grade horária</div>
          <p className="mb-3 text-[12px] text-muted">
            Marque os dias com aula e informe início e término de cada um. É o que a
            distribuição automática usa para achar uma rota compatível.
          </p>
          <GradeSemanal grade={grade} onChange={setGrade} />
        </section>

        <section className="mb-6">
          <div className="eyebrow mb-1.5">Acesso ao aplicativo</div>
          {editando?.perfil_id ? (
            <div className="rounded-field border border-edge bg-panel p-3">
              <div className="mb-2 text-[12.5px] text-muted">
                Entra no app com{' '}
                <b className="font-mono text-ink">
                  {perfilAcesso?.login ?? perfilAcesso?.email ?? '…'}
                </b>
                . Esqueceu a senha? Defina uma nova e passe para o estudante.
              </div>
              <RedefinirSenha perfilId={editando.perfil_id} />
            </div>
          ) : (
            <>
              <p className="mb-3 text-[12px] text-muted">
                Opcional. Crie o login e a senha para o estudante entrar no app sem precisar se
                cadastrar sozinho. Se o e-mail estiver preenchido acima, ele também serve para
                recuperar a senha.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label>
                  <span className="field-label">Login</span>
                  <input
                    value={acesso.login}
                    onChange={(e) =>
                      setAcesso({ ...acesso, login: e.target.value.toLowerCase().replace(/\s/g, '') })
                    }
                    placeholder="ex.: maria.souza"
                    autoComplete="off"
                    className="field font-mono"
                  />
                </label>
                <label>
                  <span className="field-label">Senha</span>
                  <input
                    value={acesso.senha}
                    onChange={(e) => setAcesso({ ...acesso, senha: e.target.value })}
                    placeholder="Mínimo 6 caracteres"
                    autoComplete="new-password"
                    className="field font-mono"
                  />
                </label>
              </div>
            </>
          )}
        </section>

        <section>
          <div className="eyebrow mb-1.5">Documentos</div>
          <p className="mb-3 text-[12px] text-muted">
            Todo envio entra como <b>pendente</b> e precisa de aprovação do administrador antes da
            alocação.
          </p>
          <div className="mb-2.5 flex items-center gap-2 text-[12px]">
            <span className="rounded-full bg-bg-success px-2.5 py-0.5 font-medium text-success">
              {TIPOS_DOCUMENTO.filter((t) => arquivos[t] || enviados[t]).length} de{' '}
              {TIPOS_DOCUMENTO.length} enviados
            </span>
            {TIPOS_DOCUMENTO.some((t) => !arquivos[t] && !enviados[t]) && (
              <span className="text-muted">Os cartões em branco ainda faltam.</span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {TIPOS_DOCUMENTO.map((tipo) => {
              const arquivo = arquivos[tipo]
              const doc = enviados[tipo]
              // Novo arquivo escolhido agora > documento já salvo > faltando
              const rejeitado = !arquivo && doc?.status === 'rejeitado'
              const ok = !!arquivo || (!!doc && !rejeitado)
              const legenda = arquivo
                ? `${arquivo.name} · será enviado ao salvar`
                : doc
                  ? `${doc.nome_arquivo} · ${
                      doc.status === 'aprovado'
                        ? 'aprovado'
                        : doc.status === 'rejeitado'
                          ? 'rejeitado, envie outro'
                          : 'aguardando análise'
                    }`
                  : 'Falta enviar · PDF, JPG ou PNG'
              return (
                <label
                  key={tipo}
                  title={rejeitado && doc?.observacao ? doc.observacao : undefined}
                  className={`flex cursor-pointer items-center gap-3 rounded-field border px-3 py-3 transition-colors ${
                    ok
                      ? 'border-success bg-bg-success'
                      : rejeitado
                        ? 'border-danger bg-bg-danger'
                        : 'border-dashed border-edge hover:border-primary/40'
                  }`}
                >
                  <span className={ok ? 'text-success' : rejeitado ? 'text-danger' : 'text-soft'}>
                    {ok ? <IconeCheck size={16} /> : <IconeUpload size={16} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-medium">{ROTULO_DOCUMENTO[tipo]}</span>
                    <span
                      className={`block truncate text-[11px] ${
                        ok ? 'text-success' : rejeitado ? 'text-danger' : 'text-muted'
                      }`}
                    >
                      {legenda}
                    </span>
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) setArquivos((a) => ({ ...a, [tipo]: f }))
                    }}
                  />
                </label>
              )
            })}
          </div>
        </section>
      </Drawer>
    </div>
  )
}

/** Situação do cadastro (0037); antes dela só existia "ativo". */
function situacaoDe(e: Estudante): SituacaoEstudante {
  return e.situacao ?? (e.ativo === false ? 'inativo' : 'ativo')
}
