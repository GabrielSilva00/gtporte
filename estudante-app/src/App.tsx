import { useEffect, useState } from 'react'
import { ArrowLeft, Lock, Menu } from 'lucide-react'
import { useRecarregarAoVoltar } from '@/hooks/useRecarregarAoVoltar'
import { useAuth } from '@/hooks/useAuth'
import { useAcesso } from '@/hooks/useAcesso'
import { TITULO_SECAO, type Tab } from '@/lib/navegacao'
import { ToastContainer } from '@/components/Toast'
import { BarraConexao } from '@/components/StatusConexao'
import { SinoNotificacoes } from '@/components/SinoNotificacoes'
import { MenuLateral } from '@/components/MenuLateral'
import { TelaCarregamento } from '@/components/TelaCarregamento'
import { Login, NovaSenha } from '@/pages/Login'
import { Instalar } from '@/pages/Instalar'
import { Inicio } from '@/pages/Inicio'
import { MinhaRota } from '@/pages/MinhaRota'
import { RotasSemana } from '@/pages/RotasSemana'
import { Documentos } from '@/pages/Documentos'
import { Historico } from '@/pages/Historico'
import { Conversas } from '@/pages/Conversas'
import { Perfil } from '@/pages/Perfil'
import { CompletarCadastro } from '@/pages/CompletarCadastro'

/**
 * Abas que so existem com o cadastro validado. Enquanto o aluno esta na
 * fila de validacao ele usa o app — documentos, perfil, historico e
 * conversa com a secretaria —, mas nenhum dado externo: rota, motorista,
 * veiculo e paradas. O banco reforca a mesma regra (0027).
 */
const ABAS_RESTRITAS: Tab[] = ['rota']

function AguardandoValidacao({ documentos, onIr }: { documentos: number; onIr: (t: Tab) => void }) {
  return (
    <div className="flex flex-col items-center px-8 pt-24 text-center">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-warn/10 text-warn">
        <Lock className="h-7 w-7" />
      </div>
      <p className="text-lg font-semibold">Aguardando validação</p>
      <p className="mt-2 text-sm text-muted">
        Esta seção é liberada quando a secretaria validar o seu cadastro e você for alocado em
        uma rota.
      </p>
      <p className="mt-3 text-xs text-faint">
        {documentos === 0
          ? 'Você ainda não enviou documentos.'
          : `${documentos} de 4 documentos enviados.`}
      </p>
      <button onClick={() => onIr('documentos')} className="btn-primary mt-6 max-w-xs">
        Ver meus documentos
      </button>
    </div>
  )
}

function AppAutenticado({ onCarregando }: { onCarregando: (carregando: boolean) => void }) {
  const { perfil, estudanteId, logout, recarregar } = useAuth()
  const { situacao, loading: carregandoAcesso, refresh: recarregarAcesso } = useAcesso(estudanteId)
  const [tab, setTab] = useState<Tab>('inicio')
  const [menu, setMenu] = useState(false)
  // dentro da aba Rota: lista da semana ou detalhe do dia
  const [rotaAberta, setRotaAberta] = useState(false)
  // Internet de volta: as telas montam de novo e trazem os dados atualizados
  const geracao = useRecarregarAoVoltar()
  useEffect(() => {
    if (geracao > 0) void recarregarAcesso()
  }, [geracao, recarregarAcesso])

  // A secretaria aprova os documentos e aloca o aluno no painel enquanto o
  // app pode estar aberto. A situacao e conferida de novo ao trocar de
  // tela, ao voltar para o app e, enquanto ainda nao ha rota, a cada 15 s;
  // sem isso a rota so aparecia depois de fechar e abrir o app.
  useEffect(() => {
    void recarregarAcesso()
  }, [tab, recarregarAcesso])
  useEffect(() => {
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') void recarregarAcesso()
    }
    document.addEventListener('visibilitychange', aoVoltar)
    return () => document.removeEventListener('visibilitychange', aoVoltar)
  }, [recarregarAcesso])
  const aguardandoRota = !situacao.acesso_liberado || !situacao.tem_rota
  useEffect(() => {
    if (!aguardandoRota) return
    const iv = setInterval(() => void recarregarAcesso(), 15000)
    return () => clearInterval(iv)
  }, [aguardandoRota, recarregarAcesso])

  const carregando = !perfil || (!!estudanteId && carregandoAcesso)
  useEffect(() => onCarregando(carregando), [carregando, onCarregando])
  // Ao sair (logout), o próximo login recomeça carregando.
  useEffect(() => () => onCarregando(true), [onCarregando])

  // A camada de carregamento da raiz cobre a tela enquanto isso.
  if (!perfil) return <div className="min-h-screen" />

  // Conta sem registro em `estudante`: o cadastro vem antes de qualquer
  // aba (RF01). Sem ele nao ha documentos, historico nem alocacao.
  if (!estudanteId) {
    return (
      <CompletarCadastro
        perfil={perfil}
        modo="completar"
        onPronto={recarregar}
        onSair={logout}
      />
    )
  }

  if (carregandoAcesso) return <div className="min-h-screen" />

  const validado = situacao.acesso_liberado
  const bloqueada = ABAS_RESTRITAS.includes(tab) && !validado
  const naInicial = tab === 'inicio'

  const voltar = () => (tab === 'rota' && rotaAberta ? setRotaAberta(false) : setTab('inicio'))

  return (
    <div className="min-h-screen">
      {/*
        Cabecalho. Na inicial nao ha menu: so o titulo e o sino, na mesma
        linha. Nas demais telas entram o botao de voltar e o menu lateral.
      */}
      <header className="fixed inset-x-0 top-0 z-[80] flex items-center gap-2 border-b border-line/60 bg-surface/95 px-3 py-2 backdrop-blur-xl safe-t">
        {!naInicial && (
          <button onClick={voltar} aria-label="Voltar" className="-ml-1 p-1.5">
            <ArrowLeft className="h-5 w-5 text-ink" />
          </button>
        )}
        <span className={`flex-1 truncate font-bold ${naInicial ? 'pl-1 text-lg' : 'text-sm'}`}>
          {TITULO_SECAO[tab]}
        </span>
        <SinoNotificacoes estudanteId={estudanteId} onIr={setTab} destaque={naInicial} />
        {!naInicial && (
          <button onClick={() => setMenu(true)} aria-label="Abrir menu" className="-mr-1 p-1.5">
            <Menu className="h-5 w-5 text-ink" />
          </button>
        )}
      </header>

      <MenuLateral
        aberto={menu && !naInicial}
        ativa={tab}
        bloqueadas={validado ? [] : ABAS_RESTRITAS}
        nome={perfil.nome}
        onIr={(t) => {
          if (t === 'rota') setRotaAberta(false)
          setTab(t)
        }}
        onFechar={() => setMenu(false)}
        onSair={logout}
      />

      {bloqueada ? (
        <AguardandoValidacao documentos={situacao.documentos_enviados} onIr={setTab} />
      ) : (
        // Validacao ou rota nova: as telas montam de novo e buscam a rota
        <div key={`${geracao}:${situacao.acesso_liberado}:${situacao.tem_rota}`} className="contents">
          {tab === 'inicio' && (
            <Inicio
              estudanteId={estudanteId}
              validado={validado}
              statusCadastro={situacao.status_documental}
              onIr={setTab}
            />
          )}
          {tab === 'rota' &&
            (rotaAberta ? <MinhaRota /> : <RotasSemana onAbrir={() => setRotaAberta(true)} />)}
          {tab === 'documentos' && <Documentos estudanteId={estudanteId} />}
          {tab === 'historico' && <Historico estudanteId={estudanteId} />}
          {tab === 'feedback' && <Conversas validado={validado} />}
          {tab === 'perfil' && <Perfil perfil={perfil} estudanteId={estudanteId} onLogout={logout} />}
        </div>
      )}
    </div>
  )
}

export default function App() {
  // Link de download divulgado pela secretaria: página pública, sem login.
  if (window.location.pathname.replace(/\/+$/, '') === '/instalar') {
    return (
      <Instalar
        nomeApp="App do Estudante"
        descricao="Acompanhe sua rota, confirme presença, envie documentos e fale com a secretaria e com o motorista."
      />
    )
  }
  return <AppPrincipal />
}

function AppPrincipal() {
  const { session, loading, login, recuperando, enviarRecuperacao, definirSenha } = useAuth()
  const [criandoConta, setCriandoConta] = useState(false)
  const [emailInicial, setEmailInicial] = useState('')
  const [carregandoApp, setCarregandoApp] = useState(true)

  return (
    <>
      <BarraConexao />
      <ToastContainer />
      <TelaCarregamento carregando={loading || (!!session && !criandoConta && carregandoApp)} />
      {loading ? null : session && recuperando ? (
        <NovaSenha onSalvar={definirSenha} />
      ) : criandoConta ? (
        // Cadastro completo antes de existir conta: e-mail e senha sao o
        // ultimo passo, e a conta so nasce no fim. O signUp ja abre uma
        // sessao, mas a tela fica aqui ate gravar estudante, grade e
        // documentos; no fim a sessao e encerrada e o aluno entra pelo Login.
        <CompletarCadastro
          modo="novo"
          onPronto={(email) => {
            setEmailInicial(email ?? '')
            setCriandoConta(false)
          }}
          onCancelar={() => setCriandoConta(false)}
        />
      ) : !session ? (
        <Login
          emailInicial={emailInicial}
          onLogin={login}
          onCriarConta={() => setCriandoConta(true)}
          onRecuperar={enviarRecuperacao}
        />
      ) : (
        <AppAutenticado onCarregando={setCarregandoApp} />
      )}
    </>
  )
}
