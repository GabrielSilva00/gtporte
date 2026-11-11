import { useEffect, useState, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { comCache } from '@/lib/offline'
import { limparDadosGuardados } from '@/lib/sessaoOffline'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'

export interface Perfil { id:string; nome:string; tipo:string; login:string|null; email?:string|null; telefone?:string|null }

/** Domínio dos acessos criados só com login, sem e-mail real (ver src/lib/supabase.ts da raiz). */
const DOMINIO_LOGIN = 'gtporte.local'

/** Login ou e-mail → e-mail do Auth. A secretaria pode criar o acesso só com login. */
async function resolverEmail(identificador:string):Promise<string> {
  const valor = identificador.trim()
  if (valor.includes('@')) return valor
  const login = valor.toLowerCase()
  const {data} = await supabase.rpc('email_do_login', {p_login: login})
  return (data as string | null) ?? `${login}@${DOMINIO_LOGIN}`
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

/**
 * Perfil e cadastro guardados no aparelho junto com a sessão: o app abre na
 * hora com o que já tinha, sem esperar resposta do servidor. Com rede, os
 * dados são conferidos e atualizados em seguida.
 */
const PERFIL_LOCAL = 'gtporte:perfil'
type Guardado = { uid: string; perfil: Perfil; estudanteId: string | null }

function lerPerfilLocal(uid: string): Guardado | null {
  try {
    const v = JSON.parse(localStorage.getItem(PERFIL_LOCAL) || 'null') as Guardado | null
    return v?.uid === uid ? v : null
  } catch {
    return null
  }
}

function gravarPerfilLocal(v: Guardado | null) {
  try {
    if (v) localStorage.setItem(PERFIL_LOCAL, JSON.stringify(v))
    else localStorage.removeItem(PERFIL_LOCAL)
  } catch {
    /* sem localStorage: segue sem atalho */
  }
}

/** O que dá para mostrar já na abertura, só com o que está no aparelho. */
function abertura(): { sessao: Session | null; guardado: Guardado | null } {
  const sessao = sessaoGuardada()
  const guardado = sessao ? lerPerfilLocal(sessao.user.id) : null
  return guardado ? { sessao, guardado } : { sessao: null, guardado: null }
}

export function useAuth() {
  const [inicio] = useState(abertura)
  const [session, setSession] = useState<Session|null>(inicio.sessao)
  const [recuperando, setRecuperando] = useState(VEIO_DA_RECUPERACAO)
  const [perfil, setPerfil] = useState<Perfil|null>(inicio.guardado?.perfil ?? null)
  const [estudanteId, setEstudanteId] = useState<string|null>(inicio.guardado?.estudanteId ?? null)
  const [loading, setLoading] = useState(!inicio.guardado)

  const fetchPerfil = useCallback(async(uid:string)=>{
    // Sem internet vale o que ficou guardado no aparelho na última vez
    const {data,offline}=await comCache<Perfil|null>(`perfil:${uid}`,()=>supabase.from('perfil').select('id,nome,tipo,login,email,telefone').eq('id',uid).maybeSingle())
    // Sem rede e sem nada no cache, mantém o que o app abriu
    if(!data){
      if(!offline){setPerfil(null);setEstudanteId(null);gravarPerfilLocal(null)}
      setLoading(false)
      return
    }
    // Perfil e estudante entram juntos: com o perfil sozinho, o app acharia
    // que falta o cadastro e mostraria a tela de cadastro por um instante.
    let idEstudante:string|null=null
    if(data.tipo==='estudante'){
      const {data:est,offline:semRede}=await comCache<{id:string}|null>(`estudante-do-perfil:${uid}`,()=>supabase.from('estudante').select('id').eq('perfil_id',uid).maybeSingle())
      idEstudante=est?.id??(semRede?lerPerfilLocal(uid)?.estudanteId??null:null)
    }
    setEstudanteId(idEstudante)
    setPerfil(data)
    gravarPerfilLocal({uid,perfil:data,estudanteId:idEstudante})
    setLoading(false)
  },[])

  useEffect(()=>{
    supabase.auth.getSession().then(({data})=>{const s=sessaoParaUsar('INICIO',data.session);setSession(s);if(s)fetchPerfil(s.user.id);else setLoading(false)})
    const {data:{subscription}}=supabase.auth.onAuthStateChange((evento,atual)=>{if(evento==='PASSWORD_RECOVERY')setRecuperando(true);const s=sessaoParaUsar(evento,atual);setSession(s);if(s)fetchPerfil(s.user.id);else{setPerfil(null);setEstudanteId(null);setLoading(false)}})
    return ()=>subscription.unsubscribe()
  },[fetchPerfil])

  const login=async(identificador:string,senha:string)=>{
    const email=await resolverEmail(identificador)
    const {error}=await supabase.auth.signInWithPassword({email,password:senha})
    if(error)throw new Error(error.message==='Invalid login credentials'?'Login ou senha incorretos.':error.message)
  }

  /** Link de redefinição por e-mail; acesso só com login é redefinido pela secretaria. */
  const enviarRecuperacao=async(identificador:string):Promise<'enviado'|'sem-email'>=>{
    const email=await resolverEmail(identificador)
    if(email.endsWith(`@${DOMINIO_LOGIN}`))return 'sem-email'
    const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin})
    if(error)throw new Error(error.message)
    return 'enviado'
  }

  const definirSenha=async(nova:string)=>{
    const {error}=await supabase.auth.updateUser({password:nova})
    if(error)throw new Error(error.message)
    setRecuperando(false)
  }

  const cadastrar=async(nome:string,email:string,telefone:string,senha:string)=>{
    const {data,error}=await supabase.auth.signUp({email:email.trim(),password:senha,options:{data:{nome:nome.trim(),telefone:telefone.trim()||null,tipo:'estudante'}}})
    if(error) throw new Error(error.message.includes('already registered')?'Ja existe uma conta com este e-mail.':error.message)
    return data
  }

  const logout=async()=>{
    // Sem internet o logout no servidor falha; apaga ao menos a sessão do aparelho
    const {error}=await supabase.auth.signOut()
    if(error)await supabase.auth.signOut({scope:'local'})
    gravarPerfilLocal(null)
    await limparDadosGuardados()
    setPerfil(null);setSession(null);setEstudanteId(null)
  }
  const recarregar=async()=>{const{data}=await supabase.auth.getSession();if(data.session?.user)await fetchPerfil(data.session.user.id)}

  return { session, perfil, estudanteId, loading, isEstudante:perfil?.tipo==='estudante', cadastroCompleto:!!estudanteId, login, cadastrar, logout, recarregar, recuperando, enviarRecuperacao, definirSenha }
}
