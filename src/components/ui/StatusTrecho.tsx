import { IconeRelogio } from '../icons'

interface Props {
  confirmado?: boolean
  cancelado?: boolean
  motivo?: string | null
  naoSeAplica?: boolean
  /** Hora do registro (HH:MM), mostrada abaixo do rótulo quando confirmado. */
  hora?: string
}

/**
 * Situação de um trecho (ida ou volta) no manifesto: selo redondo com
 * ícone e rótulo curto. O "confirmado" desenha o check ao aparecer e solta
 * um anel verde — retorno visual de que o clique deu certo.
 */
export function StatusTrecho({ confirmado, cancelado, motivo, naoSeAplica, hora }: Props) {
  if (naoSeAplica) {
    return (
      <span className="inline-flex flex-col items-center gap-1" title="Não se aplica a este estudante">
        <span className="flex h-7 w-7 items-center justify-center rounded-full border border-dashed border-edge text-soft">
          <span className="h-[2px] w-2.5 rounded-full bg-current" />
        </span>
        <span className="text-[10.5px] text-soft">não usa</span>
      </span>
    )
  }

  if (confirmado) {
    return (
      <span className="inline-flex flex-col items-center gap-1" title="Presença confirmada">
        <span className="flex h-7 w-7 animate-anel items-center justify-center rounded-full bg-success text-white shadow-sm">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M5 12.5l4.5 4.5L19 7.5"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="24"
              className="animate-desenhar"
            />
          </svg>
        </span>
        <span className="text-[10.5px] font-medium text-success">{hora || 'embarcou'}</span>
      </span>
    )
  }

  if (cancelado) {
    return (
      <span className="inline-flex flex-col items-center gap-1" title={motivo ?? 'Cancelado'}>
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-bg-danger text-danger ring-1 ring-danger/30">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          </svg>
        </span>
        <span className="text-[10.5px] font-medium text-danger">cancelado</span>
      </span>
    )
  }

  return (
    <span className="inline-flex flex-col items-center gap-1" title="Aguardando confirmação">
      <span className="flex h-7 w-7 items-center justify-center rounded-full border-[1.5px] border-dashed border-warn/70 text-warn">
        <IconeRelogio size={13} />
      </span>
      <span className="text-[10.5px] text-warn">aguardando</span>
    </span>
  )
}
