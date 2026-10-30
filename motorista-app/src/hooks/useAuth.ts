import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { comCache } from '@/lib/offline'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'

export interface Perfil { id:string; nome:string; tipo:string; login:string|null }

/** Dominio sintetico dos acessos criados sem e-mail real (ver src/lib/supabase.ts da raiz). */
const DOMINIO_LOGIN = 'gtporte.local'

/**
 * O acesso do motorista e criado com login e senha, e o Supabase Auth autentica
 * por e-mail. Quem sabe qual e-mail ficou gravado e o banco: email_do_login() e
 * security definer e liberada para anon justamente por rodar antes do login.
 * Adivinhar o dominio aqui quebra todo acesso criado com e-mail informado.
 */
export async function resolverEmail(identificador:string):Promise<string> {
  const valor = identificador.trim()
  if (valor.includes('@')) return valor
  const login = valor.toLowerCase()
  const {data} = await supabase.rpc('email_do_login', {p_login: login})
  if (data) return data as string
  // Acessos antigos, criados sem e-mail: o endereco deriva do proprio login.
  return `${login}@${DOMINIO_LOGIN}`
}

/**
 * Sessão gravada no aparelho pelo supabase-js. Sem internet, com o token de
 * 1 hora vencido, o supabase não consegue renovar e responde "sem sessão" —
 * e o app caía no login, que não funciona offline. A sessão continua
 * guardada (ele só apaga quando o servidor recusa de vez), então o app abre
 * com ela e mostra os dados do aparelho; quando a rede volta, o próprio
 * supabase renova o token e tudo segue.
 */
export function sessaoGuardada(): Session | null {
  try {
    const chave = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))
    const bruto = chave ? localStorage.getItem(chave) : null
    const s = bruto ? (JSON.parse(bruto) as Session & { currentSession?: Session }) : null
    const sessao = s?.currentSession ?? s
    return sessao?.user?.id ? sessao : null
  } catch {
    return null
  }
}

/** Sessão que vale para abrir o app: a do supabase ou, sem ela, a guardada (exceto em logout). */
function sessaoParaUsar(evento: AuthChangeEvent | 'INICIO', s: Session | null): Session | null {
  if (s || evento === 'SIGNED_OUT') return s
  return sessaoGuardada()
}

/** Chegou pelo link do e-mail de redefinição? (antes do supabase limpar o endereço) */
const VEIO_DA_RECUPERACAO = typeof window !== 'undefined' && window.location.hash.includes('type=recovery')

export function useAuth() {
  const [session, setSession] = useState<Session|null>(null)
  const [recuperando, setRecuperando] = useState(VEIO_DA_RECUPERACAO)
  const [perfil, setPerfil] = useState<Perfil|null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({data}) => { const s=sessaoParaUsar('INICIO',data.session); setSession(s); if(s) fetchPerfil(s.user.id); else setLoading(false) })
    const { data:{subscription} } = supabase.auth.onAuthStateChange((evento,atual) => { if(evento==='PASSWORD_RECOVERY') setRecuperando(true); const s=sessaoParaUsar(evento,atual); setSession(s); if(s) fetchPerfil(s.user.id); else { setPerfil(null); setLoading(false) }})
    return () => subscription.unsubscribe()
  }, [])

  async function fetchPerfil(uid:string) {
    // Sem internet vale o perfil guardado no aparelho na última vez
    const {data} = await comCache<Perfil|null>(`perfil:${uid}`, () => supabase.from('perfil').select('id,nome,tipo,login').eq('id',uid).maybeSingle())
    setPerfil(data); setLoading(false)
  }

  async function login(id:string, senha:string) {
    const email = await resolverEmail(id)
    const {error} = await supabase.auth.signInWithPassword({email,password:senha})
    if(error) throw new Error(error.message==='Invalid login credentials'?'Login ou senha incorretos.':error.message)
  }

  /**
   * Manda o e-mail com o link para criar uma senha nova. Acesso criado só com
   * login (e-mail interno @gtporte.local) não recebe e-mail: quem redefine é a
   * secretaria.
   */
  async function enviarRecuperacao(id:string):Promise<'enviado'|'sem-email'> {
    const email = await resolverEmail(id)
    if (email.endsWith(`@${DOMINIO_LOGIN}`)) return 'sem-email'
    const {error} = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
    if(error) throw new Error(error.message)
    return 'enviado'
  }

  async function definirSenha(nova:string) {
    const {error} = await supabase.auth.updateUser({password:nova})
    if(error) throw new Error(error.message)
    setRecuperando(false)
  }

  async function logout() {
    // Sem internet o logout no servidor falha; apaga ao menos a sessão do aparelho
    const {error} = await supabase.auth.signOut()
    if (error) await supabase.auth.signOut({ scope: 'local' })
    setPerfil(null); setSession(null)
  }

  return { session, perfil, loading, isMotorista: perfil?.tipo==='motorista', login, logout, recuperando, enviarRecuperacao, definirSenha }
}
