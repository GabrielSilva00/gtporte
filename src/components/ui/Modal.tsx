import { useEffect } from 'react'
import { IconeFechar } from '../icons'

interface Props {
  aberto: boolean
  titulo: string
  descricao?: string
  largura?: number
  onFechar: () => void
  children: React.ReactNode
  rodape?: React.ReactNode
}

export function Modal({ aberto, titulo, descricao, largura = 640, onFechar, children, rodape }: Props) {
  useEffect(() => {
    if (!aberto) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFechar()
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [aberto, onFechar])

  if (!aberto) return null

  return (
    <div className="fixed inset-0 z-40 flex animate-esmaecer items-start justify-center overflow-y-auto bg-[rgb(var(--c-sombra)/0.35)] p-6 backdrop-blur-[2px]">
      <div
        className="my-auto w-full animate-surgir rounded-card border border-edge bg-surface shadow-elevado"
        style={{ maxWidth: largura }}
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
      >
        <div className="flex items-start justify-between border-b border-edge px-6 py-5">
          <div>
            <h2 className="text-[16px] font-semibold">{titulo}</h2>
            {descricao && <p className="mt-1 text-[12.5px] text-muted">{descricao}</p>}
          </div>
          <button onClick={onFechar} className="rounded-md p-1 text-soft transition-colors hover:bg-tint hover:text-ink" aria-label="Fechar">
            <IconeFechar size={16} />
          </button>
        </div>

        <div className="px-6 py-5">{children}</div>

        {rodape && (
          <div className="flex justify-end gap-2 border-t border-edge px-6 py-4">{rodape}</div>
        )}
      </div>
    </div>
  )
}
