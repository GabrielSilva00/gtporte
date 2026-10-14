import { createPortal } from 'react-dom'
import { useJanela } from './janela'

interface Props {
  aberto: boolean
  onFechar: () => void
  /** Nome acessível da janela. */
  rotulo: string
  largura?: number
  children: React.ReactNode
}

/**
 * Janela centralizada sem cabeçalho próprio: quem usa monta o topo (avatar,
 * título, botão de fechar). Serve para abrir um item de lista — uma
 * mensagem, uma conversa — sozinho, por cima da lista.
 */
export function JanelaDetalhe({ aberto, onFechar, rotulo, largura = 720, children }: Props) {
  useJanela(aberto, onFechar)
  if (!aberto) return null

  return createPortal(
    <div className="fixed inset-0 z-40 flex animate-esmaecer items-center justify-center bg-[rgb(var(--c-sombra)/0.35)] p-3 backdrop-blur-[2px] sm:p-6">
      <section
        className="flex max-h-full w-full animate-surgir flex-col overflow-hidden rounded-card border border-edge bg-surface shadow-elevado"
        style={{ maxWidth: largura }}
        role="dialog"
        aria-modal="true"
        aria-label={rotulo}
      >
        {children}
      </section>
    </div>,
    document.body,
  )
}
