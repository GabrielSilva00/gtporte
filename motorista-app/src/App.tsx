import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useRotas } from '@/hooks/useMotorista'
import { useAuth, type Perfil as TipoPerfil } from '@/hooks/useAuth'
import { supabaseConfigurado } from '@/lib/supabase'
import { BottomNav, type Tab } from '@/components/BottomNav'
import { ToastContainer } from '@/components/Toast'
import { TelaCarregamento } from '@/components/TelaCarregamento'
import { Login, NovaSenha } from '@/pages/Login'
import { Viagem } from '@/pages/Viagem'
import { CheckIn } from '@/pages/CheckIn'
import { Avisos } from '@/pages/Avisos'
import { Conversas } from '@/pages/Conversas'
import { Perfil } from '@/pages/Perfil'
import { Instalar } from '@/pages/Instalar'
import { BarraOffline } from '@/components/BarraOffline'
import { SinoNotificacoes } from '@/components/SinoNotificacoes'
import { useRecarregarAoVoltar } from '@/hooks/useRecarregarAoVoltar'
import emblema from '@/assets/logo/emblema-escuro.svg'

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
  const [rotaSelecionada, selecionarRota] = useState<string | null>(null)
  const [mensagensNaoLidas, setMensagensNaoLidas] = useState(false)
  // Internet de volta: as telas montam de novo e trazem os dados atualizados
  const geracao = useRecarregarAoVoltar()
  const rotas = useRotas()
  useEffect(() => {
    if (geracao > 0) void rotas.refresh()
  }, [geracao, rotas.refresh])

  return (
    <div className="mx-auto min-h-screen max-w-lg">
      <BarraOffline />
      {/* Cabeçalho fixo: marca à esquerda, notificações à direita */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/[0.06] bg-navy-900/90 px-4 pb-2.5 pt-[calc(env(safe-area-inset-top)+0.625rem)] backdrop-blur-xl">
        <span className="flex items-center gap-2">
          <img src={emblema} alt="" aria-hidden width={26} height={26} />
          <span className="font-logo text-[17px] font-extrabold tracking-[-0.02em]">
            <span className="text-logo-azul">GT</span>Porte
          </span>
          <span className="text-xs text-white/40">· {perfil.nome.split(' ')[0]}</span>
        </span>
        <SinoNotificacoes onIr={setTab} aba={tab} onMensagensNaoLidas={setMensagensNaoLidas} />
      </header>
      <div key={geracao} className="contents">
        {tab === 'viagem' && <Viagem dadosRotas={rotas} selecionada={rotaSelecionada} onSelecionar={selecionarRota} onIrParaCheckIn={()=>setTab('checkin')} />}
        {tab === 'checkin' && <CheckIn dadosRotas={rotas} selecionada={rotaSelecionada} onSelecionar={selecionarRota} />}
        {tab === 'avisos' && <Avisos />}
        {tab === 'mensagens' && <Conversas />}
        {tab === 'perfil' && <Perfil perfil={perfil} onLogout={logout} />}
      </div>
      <BottomNav active={tab} onChange={setTab} mensagensNaoLidas={mensagensNaoLidas} />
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
  const { session, perfil, loading, isMotorista, login, logout, recuperando, enviarRecuperacao, definirSenha } = useAuth()

  if (!supabaseConfigurado) {
    return <Aviso titulo="App não configurado"
      texto="Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no ambiente e publique de novo." />
  }

  return (
    <>
      <ToastContainer />
      <TelaCarregamento carregando={loading} />
      {loading ? null : session && recuperando ? (
        <NovaSenha onSalvar={definirSenha} />
      ) : !session ? (
        <Login onLogin={login} onRecuperar={enviarRecuperacao} />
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
