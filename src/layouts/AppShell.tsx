import { useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { CATEGORIAS, GRUPOS, PAGINAS, type ChavePagina, type Pagina } from '../lib/paginas'
import { useContadoresNav } from '../hooks/useContadoresNav'
import { useTema } from '../lib/tema'
import { Avatar } from '../components/ui/Avatar'
import { Notificacoes } from '../components/Notificacoes'
import { ROTULO_TIPO_PERFIL } from '../lib/types'
import {
  IconeBarras,
  IconeBusca,
  IconeChevron,
  IconeLua,
  IconeOnibus,
  IconeSair,
  IconeSol,
} from '../components/icons'

const CHAVE_RECOLHIDO = 'gtporte:menu-recolhido'
const CHAVE_ABERTOS = 'gtporte:menu-abertos'

function lerRecolhido(): boolean {
  return localStorage.getItem(CHAVE_RECOLHIDO) === '1'
}

function lerAbertos(): Set<string> {
  try {
    const bruto = localStorage.getItem(CHAVE_ABERTOS)
    if (!bruto) return new Set(CATEGORIAS) // primeira visita: tudo aberto
    return new Set(JSON.parse(bruto) as string[])
  } catch {
    return new Set(CATEGORIAS)
  }
}

export default function AppShell() {
  const { perfil, sair, podeAcessar } = useAuth()
  const navegar = useNavigate()
  const local = useLocation()

  const [busca, setBusca] = useState('')
  const [recolhido, setRecolhido] = useState(lerRecolhido)
  const [abertos, setAbertos] = useState<Set<string>>(lerAbertos)
  const [tema, setTema] = useTema()

  useEffect(() => {
    localStorage.setItem(CHAVE_RECOLHIDO, recolhido ? '1' : '0')
  }, [recolhido])

  useEffect(() => {
    localStorage.setItem(CHAVE_ABERTOS, JSON.stringify([...abertos]))
  }, [abertos])

  const { data: contadores } = useContadoresNav()

  const badges: Partial<Record<ChavePagina, number | undefined>> = useMemo(
    () => ({
      alocacao: contadores?.alocacao,
      documentos: contadores?.documentos,
      solicitacoes: contadores?.solicitacoes,
      mensagens: contadores?.mensagens,
      conversas: contadores?.conversas,
    }),
    [contadores],
  )

  // Menu montado a partir do catálogo, filtrado pelas permissões do usuário.
  // Páginas do mesmo grupo viram uma entrada só, que leva à primeira aba liberada.
  const secoes = useMemo(
    () =>
      CATEGORIAS.map((titulo) => {
        const itens: ItemMenu[] = []
        PAGINAS.filter((p) => p.categoria === titulo && podeAcessar(p.chave)).forEach((p) => {
          if (!p.grupo) {
            itens.push({ ...p, caminhos: [p.caminho], chaves: [p.chave] })
            return
          }
          const existente = itens.find((i) => i.grupo === p.grupo)
          if (existente) {
            existente.caminhos.push(p.caminho)
            existente.chaves.push(p.chave)
          } else {
            const { rotulo, Icone } = GRUPOS[p.grupo]
            itens.push({ ...p, rotulo, Icone, caminhos: [p.caminho], chaves: [p.chave] })
          }
        })
        return { titulo, itens }
      }).filter((s) => s.itens.length > 0),
    [podeAcessar],
  )

  function alternarCategoria(titulo: string) {
    setAbertos((atual) => {
      const proxima = new Set(atual)
      if (proxima.has(titulo)) proxima.delete(titulo)
      else proxima.add(titulo)
      return proxima
    })
  }

  function submeterBusca(e: React.FormEvent) {
    e.preventDefault()
    if (!busca.trim()) return
    navegar(`/estudantes?q=${encodeURIComponent(busca.trim())}`)
  }

  async function sairDoSistema() {
    await sair()
    navegar('/login', { replace: true })
  }

  const paginaAtual = PAGINAS.find((p) => p.caminho === local.pathname)
  const titulo = paginaAtual?.grupo ? GRUPOS[paginaAtual.grupo].rotulo : (paginaAtual?.rotulo ?? '')
  // Abas da mesma central não refazem a animação de entrada da página.
  const chaveTransicao = paginaAtual?.grupo ?? local.pathname

  return (
    <div className="flex min-h-screen">
      {/* SIDEBAR */}
      <aside
        className="sticky top-0 hidden h-screen shrink-0 flex-col border-r border-edge bg-nav text-nav-fg transition-[width] duration-300 ease-out md:flex"
        style={{ width: recolhido ? 68 : 244 }}
      >
        <div
          className={`flex items-center gap-2.5 pb-4 pt-5 ${recolhido ? 'justify-center px-2' : 'px-4'}`}
        >
          {!recolhido && (
            <>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-realce-de to-realce-ate text-white shadow-md">
                <IconeOnibus size={19} />
              </span>
              <div className="min-w-0 flex-1 animate-esmaecer">
                <div className="text-[14.5px] font-semibold tracking-[0.01em] text-ink">GTPORTE</div>
                <div className="mt-px font-mono text-[9.5px] uppercase tracking-[0.1em] text-soft">
                  Painel de Controle
                </div>
              </div>
            </>
          )}
          <button
            onClick={() => setRecolhido((v) => !v)}
            title={recolhido ? 'Expandir menu' : 'Recolher menu'}
            aria-label={recolhido ? 'Expandir menu' : 'Recolher menu'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-tint hover:text-ink"
          >
            <IconeBarras size={16} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 pb-3">
          {secoes.map((sec) => {
            const aberta = recolhido || abertos.has(sec.titulo)
            return (
              <div key={sec.titulo}>
                {!recolhido && (
                  <button
                    onClick={() => alternarCategoria(sec.titulo)}
                    aria-expanded={aberta}
                    className="flex w-full items-center gap-1.5 rounded-field px-2.5 pb-1.5 pt-4 text-left text-[10px] font-medium uppercase tracking-[0.14em] text-soft transition-colors hover:text-ink"
                  >
                    <span className="flex-1">{sec.titulo}</span>
                    <span
                      className="transition-transform duration-200"
                      style={{ transform: aberta ? 'rotate(0deg)' : 'rotate(-90deg)' }}
                    >
                      <IconeChevron size={12} />
                    </span>
                  </button>
                )}

                {aberta && (
                  <div className={`flex animate-esmaecer flex-col gap-0.5 ${recolhido ? 'py-1.5' : ''}`}>
                    {sec.itens.map((item) => {
                      const { caminho, caminhos, chaves, rotulo, Icone } = item
                      const badge = chaves.reduce((t, c) => t + (badges[c] ?? 0), 0)
                      const ativo = caminhos.includes(local.pathname)
                      return (
                        <NavLink
                          key={caminho}
                          to={caminho}
                          end={caminho === '/'}
                          title={recolhido ? rotulo : undefined}
                          className={`group relative flex items-center gap-[11px] rounded-[9px] py-2 text-left text-[13.5px] transition-all duration-150 ${
                            recolhido ? 'justify-center px-0' : 'px-2.5'
                          } ${
                            ativo
                              ? 'bg-primary/10 font-semibold text-nav-ativo'
                              : 'font-normal hover:bg-tint hover:text-ink'
                          }`}
                        >
                          {ativo && (
                            <span className="absolute -left-2.5 top-1/2 h-5 w-[3px] -translate-y-1/2 animate-esmaecer rounded-r-full bg-primary" />
                          )}
                          <span
                            className={`relative flex h-[18px] w-[18px] shrink-0 items-center justify-center transition-transform duration-200 group-hover:scale-110 ${
                              ativo ? 'text-primary' : ''
                            }`}
                          >
                            <Icone size={17} />
                            {recolhido && badge > 0 && (
                              <span className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-accent" />
                            )}
                          </span>
                          {!recolhido && (
                            <>
                              <span className="flex-1 truncate">{rotulo}</span>
                              {badge > 0 && (
                                <span className="rounded-full bg-accent px-1.5 py-px font-mono text-[10.5px] font-medium text-white">
                                  {badge}
                                </span>
                              )}
                            </>
                          )}
                        </NavLink>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </nav>

        <div
          className={`m-2.5 flex items-center gap-2.5 rounded-card border border-line bg-panel py-2.5 ${
            recolhido ? 'justify-center px-1' : 'px-3'
          }`}
        >
          {!recolhido && (
            <>
              <Avatar nome={perfil?.nome ?? '?'} tamanho={32} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium text-ink">{perfil?.nome ?? '—'}</div>
                <div className="text-[10.5px] text-soft">
                  {perfil ? ROTULO_TIPO_PERFIL[perfil.tipo] : ''}
                </div>
              </div>
            </>
          )}
          <button
            onClick={sairDoSistema}
            title="Sair"
            aria-label="Sair"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-bg-danger hover:text-danger"
          >
            <IconeSair size={16} />
          </button>
        </div>
      </aside>

      {/* MAIN */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-[60px] items-center gap-3 border-b border-edge bg-surface/80 px-5 backdrop-blur-md md:px-[30px]">
          <div key={titulo} className="animate-esmaecer text-[14px] font-semibold">
            {titulo}
          </div>
          <div className="flex-1" />

          <form
            onSubmit={submeterBusca}
            className="hidden w-[280px] items-center gap-2 rounded-btn border border-edge bg-bg px-[11px] py-1.5 transition-all focus-within:w-[320px] focus-within:border-primary/40 focus-within:bg-surface focus-within:ring-[3px] focus-within:ring-primary/10 lg:flex"
          >
            <span className="text-soft">
              <IconeBusca size={14} />
            </span>
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar estudante…"
              className="flex-1 border-none bg-transparent text-[13px] outline-none placeholder:text-soft"
            />
          </form>

          <button
            onClick={() => setTema(tema === 'escuro' ? 'claro' : 'escuro')}
            title={tema === 'escuro' ? 'Mudar para o tema claro' : 'Mudar para o tema escuro'}
            aria-label={tema === 'escuro' ? 'Mudar para o tema claro' : 'Mudar para o tema escuro'}
            className="flex h-9 w-9 items-center justify-center rounded-btn border border-edge bg-surface text-muted transition-colors hover:bg-tint hover:text-ink"
          >
            <span key={tema} className="animate-surgir">
              {tema === 'escuro' ? <IconeSol size={16} /> : <IconeLua size={16} />}
            </span>
          </button>

          <Notificacoes />
        </header>

        <div className="flex-1 overflow-auto px-5 pb-16 pt-6 md:px-[30px]">
          <div key={chaveTransicao} className="animate-entrada">
            <Outlet />
          </div>
        </div>
      </main>
    </div>
  )
}

type ItemMenu = Pagina & { caminhos: string[]; chaves: ChavePagina[] }
