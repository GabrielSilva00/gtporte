import { useEffect, useState } from 'react'
import { CheckCircle2, Database, Download, Share, SquarePlus, WifiOff } from 'lucide-react'
import { Logotipo } from '@/components/Logo'
import { bancoLocal } from '@/lib/offline'
import { aoMudarInstalacao, ehIOS, instalar, jaInstalado, podeInstalar } from '@/lib/instalacao'

/**
 * Página aberta pelo link de download (painel → Configurações → Acessos).
 * Instala o app e já prepara o banco local (SQLite) para o check-in
 * funcionar mesmo sem sinal na estrada.
 */
export function Instalar() {
  const [, forcar] = useState(0)
  const [bancoPronto, setBancoPronto] = useState(false)
  const [instalado, setInstalado] = useState(jaInstalado())

  useEffect(() => aoMudarInstalacao(() => forcar((n) => n + 1)), [])
  useEffect(() => {
    bancoLocal().then(() => setBancoPronto(true)).catch(() => setBancoPronto(false))
  }, [])

  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col items-center px-6 pb-10 pt-14">
      <Logotipo tamanho={84} subtitulo="App do Motorista" />
      <p className="mt-6 max-w-sm text-center text-sm leading-relaxed text-white/60">
        Viagem do dia, check-in dos alunos por QR code, rastreamento por GPS e mensagens.
      </p>

      <div className="mt-8 w-full max-w-sm space-y-3">
        {instalado ? (
          <div className="card flex items-center gap-3 border-emerald-500/30">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
            <p className="text-sm">O aplicativo já está instalado neste aparelho.</p>
          </div>
        ) : podeInstalar() ? (
          <button
            onClick={async () => {
              if (await instalar()) setInstalado(true)
            }}
            className="btn-gold flex items-center justify-center gap-2"
          >
            <Download className="h-5 w-5" />
            Instalar aplicativo
          </button>
        ) : ehIOS() ? (
          <div className="card space-y-3">
            <p className="text-sm font-semibold">Para instalar no iPhone</p>
            <p className="flex items-center gap-2.5 text-sm text-white/60">
              <Share className="h-4 w-4 shrink-0 text-gold-500" /> Toque em <b className="text-white">Compartilhar</b> no Safari.
            </p>
            <p className="flex items-center gap-2.5 text-sm text-white/60">
              <SquarePlus className="h-4 w-4 shrink-0 text-gold-500" /> Escolha <b className="text-white">Adicionar à Tela de Início</b>.
            </p>
          </div>
        ) : (
          <div className="card text-sm text-white/60">
            Abra este link no <b className="text-white">Chrome</b> do celular e toque em{' '}
            <b className="text-white">Instalar aplicativo</b> (ou no menu ⋮ → Instalar app).
          </div>
        )}

        <div className="card space-y-2.5">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Database className="h-4 w-4 text-gold-500" />
            Banco local (SQLite) {bancoPronto ? 'instalado' : 'sendo preparado…'}
          </p>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-white/50">
            <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            A lista de alunos fica guardada no aparelho. Check-ins e mensagens feitos sem sinal são
            enviados automaticamente quando a conexão voltar.
          </p>
        </div>

        <a href="/" className="btn-outline block">
          {instalado ? 'Abrir o aplicativo' : 'Continuar no navegador'}
        </a>
      </div>
    </div>
  )
}
