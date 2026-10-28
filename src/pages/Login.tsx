import { useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { rotaInicial, useAuth } from '../auth/AuthProvider'
import { IconeAlerta, IconeOlho, IconeOlhoFechado } from '../components/icons'
import { Logotipo } from '../components/Logo'
import { DOMINIO_LOGIN, mensagemErro, supabase } from '../lib/supabase'
import { useToast } from '../components/ui/Toast'

/** Público declarado no formulário. Não concede acesso: serve para orientar a
 *  interface e barrar quem escolheu a opção errada. Quem manda é o tipo gravado
 *  em public.perfil, respaldado pelas policies de RLS.
 *
 *  O estudante saiu daqui: entra e se cadastra pelo aplicativo próprio. */
type Publico = 'servidor' | 'motorista'

const NOME_TIPO: Record<string, string> = {
  admin: 'servidor (administrador)',
  operador: 'servidor (operador)',
  motorista: 'motorista',
  estudante: 'estudante',
}

/** O tipo do perfil corresponde ao público escolhido?
 *  Motorista entra pelo acesso de servidor, que é como ele consta na prefeitura. */
function corresponde(publico: Publico, tipo: string): boolean {
  // Conta de estudante nao entra por aqui: cai na mensagem de tipo incorreto,
  // que orienta a usar o aplicativo do estudante.
  if (publico === 'servidor') return tipo === 'admin' || tipo === 'operador' || tipo === 'motorista'
  return tipo === 'motorista'
}

/**
 * O acesso de servidor é criado com login e senha (RF20), e o Supabase Auth
 * autentica por e-mail. Sem "@" no campo, traduzimos login → e-mail com a
 * função email_do_login(), liberada para o papel anon justamente por rodar
 * antes da autenticação.
 */
async function resolverEmail(identificador: string): Promise<string> {
  const valor = identificador.trim()
  if (valor.includes('@')) return valor

  const { data, error } = await supabase.rpc('email_do_login', { p_login: valor.toLowerCase() })
  if (error) throw error
  if (!data) throw new Error('Login não encontrado.')
  return data as string
}

export default function Login() {
  const { sessao, perfil, entrar, sair, carregando } = useAuth()
  const navegar = useNavigate()
  const local = useLocation() as { state?: { de?: string } }
  const toast = useToast()

  // ?publico= vem dos links divulgados em Configurações › Acessos. Só
  // pré-seleciona a interface — quem autoriza continua sendo a RLS.
  const [params] = useSearchParams()
  const publicoDaUrl = params.get('publico')
  const [publico] = useState<Publico>(publicoDaUrl === 'motorista' ? 'motorista' : 'servidor')
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [verSenha, setVerSenha] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  // Já autenticado: vai para o painel do próprio perfil (RF21). Durante o envio a
  // sessão já existe mas o público ainda não foi conferido — por isso o !enviando,
  // que evita um redirecionamento antes da validação terminar.
  if (!carregando && !enviando && sessao && perfil) {
    return <Navigate to={local.state?.de ?? rotaInicial(perfil.tipo)} replace />
  }

  async function submeter(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    setEnviando(true)
    try {
      const tipo = await entrar(await resolverEmail(email), senha)

      if (!tipo) {
        await sair()
        setErro('Sua conta não tem perfil configurado. Procure o Setor de Transporte.')
        return
      }

      if (!corresponde(publico, tipo)) {
        await sair()
        setErro(
          `Esta conta é de ${NOME_TIPO[tipo] ?? tipo}, e você escolheu entrar como ` +
            `${publico}. ` +
            'A senha está certa; use a outra opção de acesso.',
        )
        return
      }

      navegar(local.state?.de ?? rotaInicial(tipo), { replace: true })
    } catch (err) {
      const msg = mensagemErro(err)
      setErro(
        msg.includes('Invalid login credentials') || msg.includes('Login não encontrado')
          ? 'Login ou senha incorretos.'
          : msg,
      )
    } finally {
      setEnviando(false)
    }
  }

  async function recuperarSenha() {
    if (!email.trim()) {
      toast.alerta('Informe seu login ou e-mail para receber o link de redefinição.')
      return
    }
    try {
      const destino = await resolverEmail(email)

      // Acesso criado sem e-mail real não tem caixa postal para receber o link.
      if (destino.endsWith(`@${DOMINIO_LOGIN}`)) {
        toast.alerta(
          'Este acesso foi criado sem e-mail. Peça ao administrador para redefinir sua senha.',
        )
        return
      }

      const { error } = await supabase.auth.resetPasswordForEmail(destino, {
        redirectTo: `${window.location.origin}/login`,
      })
      if (error) toast.erro(mensagemErro(error))
      else toast.sucesso('Link de redefinição enviado para o seu e-mail.')
    } catch (err) {
      toast.erro(mensagemErro(err))
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-bg px-4 py-10">
      {/* Fundo: só um halo suave na cor da marca, sem foto nem texto. */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[-240px] h-[520px] w-[820px] -translate-x-1/2 rounded-full bg-primary/[0.07] blur-3xl"
      />

      <main className="relative w-full max-w-[380px] animate-entrada">
        <div className="mb-7 flex justify-center">
          <Logotipo tamanho={50} />
        </div>

        <form
          onSubmit={submeter}
          noValidate
          className="card px-6 py-7 sm:px-7"
          aria-describedby={erro ? 'erro-login' : undefined}
        >
          <h1 className="text-[19px] font-semibold tracking-[-0.01em]">Entrar</h1>
          <p className="mb-6 mt-1 text-[13px] text-muted">
            {publico === 'motorista' ? 'Acesso do motorista.' : 'Acesso do Setor de Transporte.'}
          </p>

          <div className="flex flex-col gap-4">
            <label className="block">
              <span className="field-label">Login ou e-mail</span>
              <input
                type="text"
                required
                autoFocus
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu.login"
                className="field h-11"
              />
            </label>

            <div>
              <div className="mb-1.5 flex items-baseline justify-between">
                <label htmlFor="senha" className="text-xs font-medium text-ink">
                  Senha
                </label>
                <button
                  type="button"
                  onClick={recuperarSenha}
                  className="rounded text-xs text-primary transition-colors hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                >
                  Esqueci minha senha
                </button>
              </div>
              <div className="relative">
                <input
                  id="senha"
                  type={verSenha ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  className="field h-11 pr-11"
                />
                <button
                  type="button"
                  onClick={() => setVerSenha((v) => !v)}
                  aria-label={verSenha ? 'Ocultar senha' : 'Mostrar senha'}
                  aria-pressed={verSenha}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-field text-soft transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                >
                  {verSenha ? <IconeOlhoFechado size={17} /> : <IconeOlho size={17} />}
                </button>
              </div>
            </div>

            {erro && (
              <div
                id="erro-login"
                role="alert"
                className="flex animate-surgir items-start gap-2 rounded-btn border border-danger/30 bg-bg-danger px-3 py-2.5 text-[12.5px] text-danger"
              >
                <span className="mt-px shrink-0">
                  <IconeAlerta size={14} />
                </span>
                {erro}
              </div>
            )}

            <button
              type="submit"
              disabled={enviando || !email.trim() || !senha}
              className="btn-primary mt-1 h-11 w-full disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100"
            >
              {enviando && (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-fg/40 border-t-primary-fg" />
              )}
              {enviando ? 'Entrando…' : 'Entrar'}
            </button>
          </div>
        </form>

        <p className="mt-6 text-center text-[11.5px] text-soft">
          Prefeitura de Araçatuba · Setor de Transporte
        </p>
      </main>
    </div>
  )
}
