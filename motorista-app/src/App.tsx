import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useAuth, type Perfil as TipoPerfil } from '@/hooks/useAuth'
import { supabaseConfigurado } from '@/lib/supabase'
import { BottomNav, type Tab } from '@/components/BottomNav'
import { ToastContainer } from '@/components/Toast'
import { TelaCarregamento } from '@/components/TelaCarregamento'
import { Login } from '@/pages/Login'
import { Viagem } from '@/pages/Viagem'
import { CheckIn } from '@/pages/CheckIn'
import { Avisos } from '@/pages/Avisos'
import { Conversas } from '@/pages/Conversas'
import { Perfil } from '@/pages/Perfil'
import { Instalar } from '@/pages/Instalar'
import { BarraOffline } from '@/components/BarraOffline'

function Aviso({titulo,texto,acao}:{titulo:string;texto:string;acao?:{label:string;onClick:()=>void}}) {
  return <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-8 text-center">
    <AlertTriangle className="h-10 w-10 text-gold-500" />
    <h1 className="text-lg font-bold">{titulo}</h1>
    <p className="text-sm text-white/50">{texto}</p>
    {acao && <button onClick={acao.onClick} className="btn-outline mt-2 max-w-xs">{acao.label}</button>}
  </div>
}

function AppAutenticado({perfil,logout}:{perfil:TipoPerfil;logout:()=>void}) {
  const [tab, setTab] = useState<Tab>('viagem')

  return (
    <div className="mx-auto min-h-screen max-w-lg">
      <BarraOffline />
      {tab === 'viagem' && <Viagem onIrParaCheckIn={()=>setTab('checkin')} />}
      {tab === 'checkin' && <CheckIn />}
      {tab === 'avisos' && <Avisos />}
      {tab === 'mensagens' && <Conversas />}
      {tab === 'perfil' && <Perfil perfil={perfil} onLogout={logout} />}
      <BottomNav active={tab} onChange={setTab} />
    </div>
  )
}

export default function App() {
  // Link de download divulgado pela secretaria: página pública, sem login.
  if (window.location.pathname.replace(/\/+$/, '') === '/instalar') return <Instalar />
  return <AppPrincipal />
}

function AppPrincipal() {
  // Um unico useAuth: duas instancias mantinham sessoes independentes, cada uma
  // com sua propria subscription de onAuthStateChange.
  const { session, perfil, loading, isMotorista, login, logout } = useAuth()

  if (!supabaseConfigurado) {
    return <Aviso titulo="App não configurado"
      texto="Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no ambiente e publique de novo." />
  }

  return (
    <>
      <ToastContainer />
      <TelaCarregamento carregando={loading} />
      {loading ? null : !session ? (
        <Login onLogin={login} />
      ) : !isMotorista ? (
        // Perfil ausente ou de outro tipo: antes ficava em spinner infinito, sem saida.
        <Aviso titulo="Este acesso não é de motorista"
          texto={perfil ? `O acesso de ${perfil.nome} é do tipo "${perfil.tipo}". Use o painel administrativo.` : 'Não encontramos o perfil deste acesso. Procure a administração.'}
          acao={{label:'Sair', onClick:logout}} />
      ) : (
        <AppAutenticado perfil={perfil!} logout={logout} />
      )}
    </>
  )
}
