import { useState } from 'react'
import { Logotipo } from '@/components/Logo'
import { ArrowLeft, Eye, EyeOff, KeyRound, LogIn, Mail } from 'lucide-react'
import { Spinner } from '@/components/Spinner'

export function Login({
  onLogin,
  onRecuperar,
}: {
  onLogin: (id: string, pw: string) => Promise<void>
  onRecuperar: (id: string) => Promise<'enviado' | 'sem-email'>
}) {
  const [id, setId] = useState('')
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [esqueci, setEsqueci] = useState(false)
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'info'; texto: string } | null>(null)

  const go = async () => {
    if (!id.trim() || !pw) return
    setErr('')
    setBusy(true)
    try {
      await onLogin(id.trim(), pw)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const recuperar = async () => {
    if (!id.trim()) {
      setErr('Informe seu login ou e-mail.')
      return
    }
    setErr('')
    setAviso(null)
    setBusy(true)
    try {
      const r = await onRecuperar(id.trim())
      setAviso(
        r === 'enviado'
          ? { tipo: 'ok', texto: 'Enviamos um link para o seu e-mail. Abra-o neste celular para criar a senha nova.' }
          : {
              tipo: 'info',
              texto: 'Seu acesso não tem e-mail cadastrado. Peça à secretaria para redefinir sua senha.',
            },
      )
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6">
      <div className="anim-in mb-8 flex flex-col items-center gap-3">
        <h1 className="sr-only">GTPorte — App do Motorista</h1>
        <Logotipo tamanho={76} subtitulo="App do Motorista" />
      </div>
      <div className="anim-in w-full max-w-sm space-y-4" style={{ animationDelay: '.15s' }}>
        {esqueci && (
          <div className="flex items-center gap-2">
            <button onClick={() => { setEsqueci(false); setAviso(null); setErr('') }} aria-label="Voltar" className="p-1 text-white/60">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <p className="text-sm font-semibold">Esqueci minha senha</p>
          </div>
        )}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-white/50">Login ou e-mail</label>
          <input
            className="input-dark"
            placeholder="Seu login"
            value={id}
            onChange={(e) => setId(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (esqueci ? recuperar() : go())}
            autoCapitalize="off"
            autoCorrect="off"
          />
        </div>
        {!esqueci && (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-white/50">Senha</label>
            <div className="relative">
              <input
                className="input-dark pr-12"
                type={show ? 'text' : 'password'}
                placeholder="••••••••"
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && go()}
              />
              <button onClick={() => setShow((s) => !s)} aria-label={show ? 'Ocultar senha' : 'Mostrar senha'} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30">
                {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>
        )}
        {err && <p className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-400">{err}</p>}
        {aviso && (
          <p className={`rounded-xl px-4 py-3 text-sm ${aviso.tipo === 'ok' ? 'bg-emerald-500/10 text-emerald-300' : 'bg-gold-500/10 text-gold-400'}`}>
            {aviso.texto}
          </p>
        )}
        {esqueci ? (
          <button onClick={recuperar} disabled={busy} className="btn-gold flex items-center justify-center gap-2">
            {busy ? <Spinner /> : <><Mail className="h-4 w-4" />Enviar link</>}
          </button>
        ) : (
          <>
            <button onClick={go} disabled={busy} className="btn-gold flex items-center justify-center gap-2">
              {busy ? <Spinner /> : <><LogIn className="h-4 w-4" />Entrar</>}
            </button>
            <button onClick={() => { setEsqueci(true); setErr('') }} className="flex w-full items-center justify-center gap-1.5 py-1 text-xs font-semibold text-white/50">
              <KeyRound className="h-3.5 w-3.5" />
              Esqueci minha senha
            </button>
          </>
        )}
      </div>
      <p className="mt-10 text-[10px] text-white/20">Transporte Acadêmico Municipal</p>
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
      <div className="mb-8"><Logotipo tamanho={64} subtitulo="Criar senha nova" /></div>
      <div className="w-full max-w-sm space-y-4">
        <input className="input-dark" type="password" placeholder="Senha nova" value={senha} onChange={(e) => setSenha(e.target.value)} />
        <input className="input-dark" type="password" placeholder="Repita a senha" value={conf} onChange={(e) => setConf(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && salvar()} />
        {err && <p className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-400">{err}</p>}
        <button onClick={salvar} disabled={busy} className="btn-gold flex items-center justify-center gap-2">
          {busy ? <Spinner /> : 'Salvar senha'}
        </button>
      </div>
    </div>
  )
}
