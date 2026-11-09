import { useState } from 'react'
import { createPortal } from 'react-dom'
import { NavLink } from 'react-router-dom'
import { useJanela } from '../components/ui/janela'
import { Logotipo } from '../components/Logo'
import { IconeBusca, IconeFechar, IconeInfo, IconeSair } from '../components/icons'
import { buscarPaginas, modoMovel, type ChavePagina } from '../lib/paginas'
import type { SecaoMenu } from './AppShell'

/** Texto pedido pela secretaria para quem abre o painel pelo celular. */
export const MENSAGEM_CELULAR =
  'Este sistema foi otimizado para uso em computadores. Algumas funções podem estar indisponíveis ou difíceis de visualizar na tela do celular.'

const CHAVE_AVISO = 'gtporte:aviso-celular-visto'

/**
 * Aviso no meio da tela ao abrir o painel no celular. Aparece uma vez por
 * sessão do navegador: fechar e reabrir a aba mostra de novo.
 */
export function AvisoCelular() {
  const [aberto, setAberto] = useState(() => {
    try {
      return sessionStorage.getItem(CHAVE_AVISO) !== '1'
    } catch {
      return true
    }
  })

  const fechar = () => {
    try {
      sessionStorage.setItem(CHAVE_AVISO, '1')
    } catch {
      /* sem storage: o aviso volta na próxima tela, sem prejuízo */
    }
    setAberto(false)
  }

  useJanela(aberto, fechar)
  if (!aberto) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex animate-esmaecer items-center justify-center bg-[rgb(var(--c-sombra)/0.45)] p-5 backdrop-blur-[2px]">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="aviso-celular-titulo"
        aria-describedby="aviso-celular-texto"
        className="w-full max-w-sm animate-surgir rounded-card border border-edge bg-surface p-6 text-center shadow-elevado"
      >
        <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
          <IconeInfo size={20} />
        </span>
        <h2 id="aviso-celular-titulo" className="text-[16px] font-semibold">
          Versão para celular
        </h2>
        <p id="aviso-celular-texto" className="mt-2 text-[13.5px] leading-relaxed text-muted">
          {MENSAGEM_CELULAR}
        </p>
        <button onClick={fechar} autoFocus className="btn-primary-sempre mt-5 h-11 w-full focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/25">
          Entendi
        </button>
      </div>
    </div>,
    document.body,
  )
}

/** Menu lateral do celular: as mesmas seções do computador, indicando o que é só consulta. */
export function MenuCelular({
  aberto,
  secoes,
  badges,
  caminhoAtual,
  nome,
  onFechar,
  onSair,
}: {
  aberto: boolean
  secoes: SecaoMenu[]
  badges: Partial<Record<ChavePagina, number | undefined>>
  caminhoAtual: string
  nome: string
  onFechar: () => void
  onSair: () => void
}) {
  useJanela(aberto, onFechar)
  const [busca, setBusca] = useState('')
  if (!aberto) return null

  // Busca do menu: só as páginas que aparecem nas seções (já filtradas pela permissão)
  const disponiveis = new Set(secoes.flatMap((s) => s.itens.flatMap((i) => i.chaves)))
  const lista: SecaoMenu[] = busca.trim()
    ? [
        {
          titulo: '',
          posicao: 'topo',
          itens: buscarPaginas(busca)
            .filter((p) => disponiveis.has(p.chave))
            .map((p) => ({ ...p, caminhos: [p.caminho], chaves: [p.chave] })),
        },
      ]
    : secoes

  return createPortal(
    <div className="fixed inset-0 z-40 flex animate-esmaecer bg-[rgb(var(--c-sombra)/0.4)]" onClick={onFechar}>
      <nav
        aria-label="Menu principal"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-[84%] max-w-[300px] animate-entrada-lateral flex-col border-r border-edge bg-nav shadow-elevado"
      >
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-4">
          <Logotipo tamanho={30} slogan={false} />
          <button
            onClick={onFechar}
            aria-label="Fechar menu"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:bg-tint"
          >
            <IconeFechar size={16} />
          </button>
        </div>

        <div className="mx-2.5 mt-3 flex items-center gap-2 rounded-btn border border-edge bg-bg px-[11px] py-2">
          <span className="text-soft">
            <IconeBusca size={14} />
          </span>
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar no menu…"
            aria-label="Buscar página do menu"
            className="min-w-0 flex-1 border-none bg-transparent text-[14px] outline-none placeholder:text-soft"
          />
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 pb-3">
          {busca.trim() && lista[0].itens.length === 0 && (
            <p className="px-2.5 py-3 text-[13px] text-soft">Nenhuma página encontrada.</p>
          )}
          {lista.map((sec) => (
            <div
              key={sec.posicao ?? sec.titulo}
              className={sec.posicao === 'rodape' ? 'mt-3 border-t border-line pt-3' : sec.posicao === 'topo' ? 'pt-2' : ''}
            >
              {sec.titulo && (
                <div className="px-2.5 pb-1.5 pt-4 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  {sec.titulo}
                </div>
              )}
              {sec.itens.map((item) => {
                const ativo = item.caminhos.includes(caminhoAtual)
                const modo = modoMovel(item.chave)
                const badge = item.chaves.reduce((t, c) => t + (badges[c] ?? 0), 0)
                return (
                  <NavLink
                    key={item.caminho}
                    to={item.caminho}
                    end={item.caminho === '/'}
                    className={`flex min-h-[44px] items-center gap-3 rounded-[9px] px-2.5 text-[14px] ${
                      ativo
                        ? 'bg-nav-item-ativo font-semibold text-nav-item-ativo-fg'
                        : 'font-medium text-nav-fg'
                    } ${modo === 'indisponivel' ? 'opacity-55' : ''}`}
                  >
                    <item.Icone size={17} />
                    <span className="flex-1 truncate">{item.rotulo}</span>
                    {modo === 'leitura' && <span className="text-[10.5px] text-soft">consulta</span>}
                    {modo === 'indisponivel' && <span className="text-[10.5px] text-soft">computador</span>}
                    {badge > 0 && modo !== 'indisponivel' && (
                      <span className="rounded-full bg-accent px-1.5 py-px font-mono text-[10.5px] text-white">
                        {badge}
                      </span>
                    )}
                  </NavLink>
                )
              })}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2 border-t border-line px-4 py-3">
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{nome}</span>
          <button
            onClick={onSair}
            className="flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-danger hover:bg-bg-danger"
          >
            <IconeSair size={15} />
            Sair
          </button>
        </div>
      </nav>
    </div>,
    document.body,
  )
}

/** Página que depende de tela grande: no celular só explica onde usar. */
export function PaginaSoNoComputador({ titulo }: { titulo: string }) {
  return (
    <div className="mx-auto mt-10 max-w-sm text-center">
      <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-tint text-primary">
        <IconeInfo size={22} />
      </span>
      <h1 className="text-[17px] font-semibold">{titulo || 'Página'} disponível só no computador</h1>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">
        Esta tela tem tabelas e formulários grandes demais para o celular. Abra o painel em um
        computador para usá-la.
      </p>
    </div>
  )
}
