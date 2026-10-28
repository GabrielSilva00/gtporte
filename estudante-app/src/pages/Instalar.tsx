import { useEffect, useState } from 'react'
import { CheckCircle2, Database, Download, Share, SquarePlus, WifiOff } from 'lucide-react'
import { Logotipo } from '@/components/Logo'
import { bancoLocal } from '@/lib/offline'
import { aoMudarInstalacao, ehIOS, instalar, jaInstalado, podeInstalar } from '@/lib/instalacao'

/**
 * Página aberta pelo link de download que a secretaria divulga
 * (Configurações → Acessos no painel). Instala o app no celular; o banco
 * local (SQLite) já é preparado aqui, para o app abrir sem internet desde o
 * primeiro uso.
 */
export function Instalar({ nomeApp, descricao }: { nomeApp: string; descricao: string }) {
  const [, forcar] = useState(0)
  const [bancoPronto, setBancoPronto] = useState(false)
  const [instalado, setInstalado] = useState(jaInstalado())

  useEffect(() => aoMudarInstalacao(() => forcar((n) => n + 1)), [])
  useEffect(() => {
    bancoLocal()
      .then(() => setBancoPronto(true))
      .catch(() => setBancoPronto(false))
  }, [])

  const ios = ehIOS()
  const disponivel = podeInstalar()

  return (
    <div className="flex min-h-screen flex-col items-center px-6 pb-10 pt-14">
      <Logotipo tamanho={84} subtitulo={nomeApp} />

      <p className="mt-6 max-w-sm text-center text-sm leading-relaxed text-muted">{descricao}</p>

      <div className="mt-8 w-full max-w-sm space-y-3">
        {instalado ? (
          <div className="aviso border-ok/20 bg-ok/10">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-ok" />
            <p className="text-sm">O aplicativo já está instalado neste aparelho.</p>
          </div>
        ) : disponivel ? (
          <button
            onClick={async () => {
              if (await instalar()) setInstalado(true)
            }}
            className="btn-primary flex items-center justify-center gap-2 py-3.5 text-base"
          >
            <Download className="h-5 w-5" />
            Instalar aplicativo
          </button>
        ) : ios ? (
          <div className="card space-y-3">
            <p className="text-sm font-semibold">Para instalar no iPhone</p>
            <ol className="space-y-2.5 text-sm text-muted">
              <li className="flex items-center gap-2.5">
                <Share className="h-4 w-4 shrink-0 text-brand-500" />
                Toque em <b className="text-ink">Compartilhar</b> no Safari.
              </li>
              <li className="flex items-center gap-2.5">
                <SquarePlus className="h-4 w-4 shrink-0 text-brand-500" />
                Escolha <b className="text-ink">Adicionar à Tela de Início</b>.
              </li>
            </ol>
          </div>
        ) : (
          <div className="card text-sm text-muted">
            Abra este link no <b className="text-ink">Chrome</b> do celular e toque em{' '}
            <b className="text-ink">Instalar aplicativo</b> (ou no menu ⋮ → Instalar app).
          </div>
        )}

        <div className="card space-y-2.5">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Database className="h-4 w-4 text-brand-500" />
            Banco local (SQLite) {bancoPronto ? 'instalado' : 'sendo preparado…'}
          </p>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
            <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            O app guarda seus dados no aparelho e funciona sem internet. O que você fizer offline é
            enviado automaticamente quando a conexão voltar.
          </p>
        </div>

        <a href="/" className="btn-outline block">
          {instalado ? 'Abrir o aplicativo' : 'Continuar no navegador'}
        </a>
      </div>
    </div>
  )
}
