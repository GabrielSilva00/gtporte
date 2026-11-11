import { useState } from 'react'
import { Logotipo } from '@/components/Logo'
import { ArrowLeft, CloudOff, Eye, EyeOff, KeyRound, LogIn, Mail, UserPlus } from 'lucide-react'
import { Spinner } from '@/components/Spinner'
import { useConexao } from '@/hooks/useConexao'

type Props = {
  onLogin: (e: string, p: string) => Promise<void>
  /** Abre o cadastro em passos; a conta so e criada no fim dele. */
  onCriarConta: () => void
  onRecuperar: (id: string) => Promise<'enviado' | 'sem-email'>
  /** E-mail da conta recem-criada, para o aluno so digitar a senha. */
  emailInicial?: string
}

export function Login({ onLogin, onCriarConta, onRecuperar, emailInicial = '' }: Props) {
  const [esqueci, setEsqueci] = useState(false)
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)
  const [email, setEmail] = useState(emailInicial)
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const { situacao } = useConexao()
  const offline = situacao === 'offline'

  const entrar = async () => {
    if (!email || !pw) return
    setErr('')
    setBusy(true)
    try {
      await onLogin(email.trim(), pw)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const recuperar = async () => {
    if (!email.trim()) {
      setErr('Informe seu e-mail ou login.')
      return
    }
    setErr('')
    setAviso(null)
    setBusy(true)
    try {
      const r = await onRecuperar(email.trim())
      setAviso(
        r === 'enviado'
          ? { ok: true, texto: 'Enviamos um link para o seu e-mail. Abra-o neste aparelho para criar a senha nova.' }
          : { ok: false, texto: 'Seu acesso não tem e-mail cadastrado. Peça à secretaria para redefinir sua senha.' },
      )
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-6 py-10">
      {/* brilho de fundo, puramente decorativo */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-32 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-brand-500/20 blur-3xl"
      />

      <div className="anim-in relative mb-8 flex flex-col items-center gap-3">
        <h1 className="sr-only">GTPorte · Portal do Estudante</h1>
        <Logotipo tamanho={76} subtitulo="Portal do Estudante" />
      </div>

      <div className="anim-in relative w-full max-w-sm space-y-3" style={{ animationDelay: '.15s' }}>
        {offline && (
          <div className="aviso-err">
            <CloudOff className="mt-0.5 h-5 w-5 shrink-0 text-err" />
            <div>
              <p className="text-sm font-semibold text-err">Sem conexão</p>
              <p className="mt-0.5 text-xs text-muted">Conecte-se à internet para entrar.</p>
            </div>
          </div>
        )}

        {esqueci && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setEsqueci(false)
                setAviso(null)
                setErr('')
              }}
              aria-label="Voltar"
              className="p-1 text-muted"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <p className="text-sm font-semibold">Esqueci minha senha</p>
          </div>
        )}

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">E-mail ou login</span>
          <input
            className="field"
            autoComplete="username"
            autoCapitalize="off"
            autoCorrect="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (esqueci ? recuperar() : entrar())}
            placeholder="seu@email.com"
          />
        </label>

        {!esqueci && (
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Senha</span>
          <div className="relative">
            <input
              className="field pr-11"
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && entrar()}
              placeholder="Sua senha"
            />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? 'Ocultar senha' : 'Mostrar senha'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-faint"
            >
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </label>
        )}

        {err && <p className="rounded-lg bg-err/10 px-3 py-2.5 text-sm text-err">{err}</p>}
        {aviso && (
          <p className={`rounded-lg px-3 py-2.5 text-sm ${aviso.ok ? 'bg-ok/10 text-ok' : 'bg-warn/10 text-warn'}`}>
            {aviso.texto}
          </p>
        )}

        {esqueci ? (
          <button
            onClick={recuperar}
            disabled={busy || offline}
            className="btn-primary flex items-center justify-center gap-2"
          >
            {busy ? <Spinner /> : (
              <>
                <Mail className="h-4 w-4" />
                Enviar link
              </>
            )}
          </button>
        ) : (
        <>
        <button
          onClick={entrar}
          disabled={busy || offline}
          className="btn-primary flex items-center justify-center gap-2"
        >
          {busy ? <Spinner /> : (
            <>
              <LogIn className="h-4 w-4" />
              Entrar
            </>
          )}
        </button>

        <div className="flex items-center gap-3 py-1">
          <span className="h-px flex-1 bg-line" />
          <span className="text-[11px] text-faint">ou</span>
          <span className="h-px flex-1 bg-line" />
        </div>

        <button
          onClick={onCriarConta}
          disabled={offline}
          className="btn-outline flex items-center justify-center gap-2"
        >
          <UserPlus className="h-4 w-4" />
          Criar conta de estudante
        </button>

        <button
          onClick={() => {
            setEsqueci(true)
            setErr('')
          }}
          className="flex w-full items-center justify-center gap-1.5 py-1 text-xs font-semibold text-muted"
        >
          <KeyRound className="h-3.5 w-3.5" />
          Esqueci minha senha
        </button>
        </>
        )}
      </div>

      <p className="relative mt-10 text-[11px] text-faint">Transporte Acadêmico Municipal</p>
    </div>
  )
}

/** Tela aberta pelo link do e-mail: cria a senha nova. */
export function NovaSenha({ onSalvar }: { onSalvar: (senha: string) => Promise<void> }) {
  const [senha, setSenha] = useState('')
  const [conf, setConf] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const salvar = async () => {
    if (senha.length < 6) return setErr('A senha precisa ter pelo menos 6 caracteres.')
    if (senha !== conf) return setErr('As senhas não conferem.')
    setErr('')
    setBusy(true)
    try {
      await onSalvar(senha)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6">
      <div className="mb-8">
        <Logotipo tamanho={64} subtitulo="Criar senha nova" />
      </div>
      <div className="w-full max-w-sm space-y-3">
        <input className="field" type="password" placeholder="Senha nova" value={senha} onChange={(e) => setSenha(e.target.value)} />
        <input
          className="field"
          type="password"
          placeholder="Repita a senha"
          value={conf}
          onChange={(e) => setConf(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && salvar()}
        />
        {err && <p className="rounded-lg bg-err/10 px-3 py-2.5 text-sm text-err">{err}</p>}
        <button onClick={salvar} disabled={busy} className="btn-primary flex items-center justify-center gap-2">
          {busy ? <Spinner /> : 'Salvar senha'}
        </button>
      </div>
    </div>
  )
}
