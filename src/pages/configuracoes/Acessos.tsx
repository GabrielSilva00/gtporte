import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { useAuth } from '../../auth/AuthProvider'
import { mensagemErro, supabase } from '../../lib/supabase'
import { useToast } from '../../components/ui/Toast'
import { IconeCheck, IconeInfo } from '../../components/icons'

type ChaveApp = 'app_estudante_url' | 'app_motorista_url'

interface AppPublicado {
  chave: ChaveApp
  titulo: string
  publico: string
  descricao: string
  /** Endereço de fábrica, vindo do build do painel; a configuração tem precedência. */
  padrao: string
}

const APPS: AppPublicado[] = [
  {
    chave: 'app_estudante_url',
    titulo: 'App do estudante',
    publico: 'estudantes',
    descricao: 'Cadastro, documentos, rota do dia, confirmação de presença e mensagens.',
    padrao: import.meta.env.VITE_URL_APP_ESTUDANTE ?? '',
  },
  {
    chave: 'app_motorista_url',
    titulo: 'App do motorista',
    publico: 'motoristas',
    descricao: 'Viagem do dia, check-in dos alunos por QR code, GPS e mensagens.',
    padrao: import.meta.env.VITE_URL_APP_MOTORISTA ?? '',
  },
]

/** Normaliza o endereço digitado: sem barra no fim e com https:// quando faltar. */
function normalizar(url: string) {
  const limpo = url.trim().replace(/\/+$/, '')
  if (!limpo) return ''
  return /^https?:\/\//i.test(limpo) ? limpo : `https://${limpo}`
}

function linkInstalacao(base: string) {
  return base ? `${base}/instalar` : ''
}

function QrLink({ url }: { url: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (ref.current && url) QRCode.toCanvas(ref.current, url, { width: 132, margin: 1 })
  }, [url])
  return (
    <canvas
      ref={ref}
      aria-label={`QR code do link ${url}`}
      className="h-[132px] w-[132px] shrink-0 rounded-field border border-edge bg-white"
    />
  )
}

/**
 * Links de download dos aplicativos do estudante e do motorista.
 *
 * Os apps são PWAs: o link abre a página /instalar do próprio app, que
 * instala o aplicativo no celular junto com o banco local (SQLite). Com ele
 * o app abre e registra ações sem internet e envia tudo quando a conexão
 * volta. Não concede acesso: quem instala ainda precisa entrar com a conta.
 */
export default function Acessos() {
  const { perfil } = useAuth()
  const ehAdmin = perfil?.tipo === 'admin'
  const toast = useToast()
  const qc = useQueryClient()
  const [copiado, setCopiado] = useState<string | null>(null)
  const [rascunho, setRascunho] = useState<Record<ChaveApp, string>>({
    app_estudante_url: '',
    app_motorista_url: '',
  })

  const { data: config } = useQuery({
    queryKey: ['configuracao-sistema'],
    queryFn: async () => {
      const { data, error } = await supabase.from('configuracao_sistema').select('chave, valor, descricao')
      if (error) throw error
      return data as { chave: string; valor: string }[]
    },
  })

  const salvo = (app: AppPublicado) =>
    normalizar(config?.find((c) => c.chave === app.chave)?.valor || app.padrao)

  useEffect(() => {
    if (!config) return
    setRascunho({
      app_estudante_url: salvo(APPS[0]),
      app_motorista_url: salvo(APPS[1]),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config])

  const salvar = useMutation({
    mutationFn: async (app: AppPublicado) => {
      const valor = normalizar(rascunho[app.chave])
      if (valor) {
        try {
          new URL(valor)
        } catch {
          throw new Error('Endereço inválido. Use o formato https://exemplo.com.br')
        }
      }
      const { error } = await supabase
        .from('configuracao_sistema')
        .upsert({ chave: app.chave, valor }, { onConflict: 'chave' })
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['configuracao-sistema'] })
      toast.sucesso('Endereço salvo.')
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  async function copiar(chave: string, url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopiado(chave)
      toast.sucesso('Link copiado.')
      setTimeout(() => setCopiado((c) => (c === chave ? null : c)), 2500)
    } catch {
      // clipboard exige contexto seguro (https ou localhost)
      toast.alerta('Não foi possível copiar. Selecione o endereço e copie manualmente.')
    }
  }

  return (
    <div className="max-w-3xl">
      <p className="mb-4 text-[13px] leading-relaxed text-muted">
        Envie o link de download (ou mostre o QR code) para estudantes e motoristas instalarem o
        aplicativo no celular. O app é instalado junto com um banco local (SQLite): funciona sem
        internet e envia as ações registradas assim que a conexão voltar.
      </p>

      <div className="flex flex-col gap-3.5">
        {APPS.map((app) => {
          const base = salvo(app)
          const download = linkInstalacao(base)
          const alterado = normalizar(rascunho[app.chave]) !== base
          return (
            <section key={app.chave} className="card p-5" aria-labelledby={`titulo-${app.chave}`}>
              <h3 id={`titulo-${app.chave}`} className="text-[14.5px] font-semibold">
                {app.titulo}
              </h3>
              <p className="mt-0.5 text-[12.5px] text-muted">{app.descricao}</p>

              <label className="mt-4 block max-w-md">
                <span className="field-label">Endereço publicado do app</span>
                <div className="flex gap-2">
                  <input
                    type="url"
                    inputMode="url"
                    value={rascunho[app.chave]}
                    readOnly={!ehAdmin}
                    onChange={(e) => setRascunho((r) => ({ ...r, [app.chave]: e.target.value }))}
                    placeholder="https://"
                    className="field font-mono text-[12.5px]"
                  />
                  {ehAdmin && alterado && (
                    <button
                      onClick={() => salvar.mutate(app)}
                      disabled={salvar.isPending}
                      className="btn-primary shrink-0"
                    >
                      Salvar
                    </button>
                  )}
                </div>
                <span className="mt-1 block text-[11.5px] text-soft">
                  Onde o app foi publicado (Vercel ou domínio da prefeitura).
                  {!ehAdmin && ' Só administradores alteram.'}
                </span>
              </label>

              {download ? (
                <div className="mt-4 flex flex-col gap-4 rounded-card border border-line bg-panel p-4 sm:flex-row sm:items-start">
                  <QrLink url={download} />
                  <div className="min-w-0 flex-1">
                    <div className="field-label">Link de download</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        readOnly
                        value={download}
                        onFocus={(e) => e.currentTarget.select()}
                        aria-label={`Link de download do ${app.titulo}`}
                        className="field min-w-0 flex-1 font-mono text-[12px]"
                      />
                      <button
                        onClick={() => copiar(app.chave, download)}
                        className="btn-ghost whitespace-nowrap"
                      >
                        {copiado === app.chave ? (
                          <>
                            <IconeCheck size={13} />
                            Copiado
                          </>
                        ) : (
                          'Copiar link'
                        )}
                      </button>
                      <a href={download} target="_blank" rel="noreferrer" className="btn-ghost whitespace-nowrap">
                        Abrir
                      </a>
                    </div>
                    <ul className="mt-3 space-y-1 text-[12px] leading-relaxed text-muted">
                      <li>
                        <b className="font-medium text-ink">Android:</b> abra o link no Chrome e toque em
                        “Instalar aplicativo”.
                      </li>
                      <li>
                        <b className="font-medium text-ink">iPhone:</b> abra no Safari, toque em
                        Compartilhar e depois em “Adicionar à Tela de Início”.
                      </li>
                    </ul>
                  </div>
                </div>
              ) : (
                <div className="mt-4 flex items-start gap-2 rounded-card bg-bg-warn px-3.5 py-3 text-[12.5px] text-fg-warn">
                  <span className="mt-px shrink-0">
                    <IconeInfo size={14} />
                  </span>
                  Informe o endereço publicado do {app.titulo.toLowerCase()} para gerar o link de
                  download e o QR code para os {app.publico}.
                </div>
              )}
            </section>
          )
        })}
      </div>

      <div className="mt-4 flex items-start gap-2.5 rounded-card bg-tint px-4 py-3.5 text-[12px] leading-relaxed text-muted">
        <span className="mt-px shrink-0 text-primary">
          <IconeInfo size={15} />
        </span>
        <span>
          O link só instala o aplicativo — não libera acesso. O estudante cria a conta no próprio app
          e espera a validação da secretaria; o motorista entra com o login criado em Funcionários.
        </span>
      </div>
    </div>
  )
}
