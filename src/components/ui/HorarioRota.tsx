import { hora } from '../../lib/format'
import { IconeOnibus } from '../icons'

interface Props {
  partida?: string | null
  retorno?: string | null
  className?: string
}

/**
 * Horário de ida e volta da rota em formato de mini linha do tempo:
 * ponto cheio na partida, trilho tracejado com a van no meio e ponto
 * vazado no retorno. Substitui o antigo "06:30 → 18:00".
 */
export function HorarioRota({ partida, retorno, className = '' }: Props) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono text-[11px] ${className}`}
      title={`Partida ${hora(partida)} · Retorno ${hora(retorno)}`}
    >
      <span className="inline-flex items-center gap-1">
        <span className="h-[7px] w-[7px] rounded-full bg-success" />
        <span className="text-ink/80">{hora(partida)}</span>
      </span>
      <span className="relative inline-flex w-9 items-center justify-center">
        <span className="absolute inset-x-0 top-1/2 border-t-[1.5px] border-dashed border-soft/70" aria-hidden />
        <span className="relative rounded-full bg-surface px-0.5 text-primary">
          <IconeOnibus size={11} />
        </span>
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="text-ink/80">{hora(retorno)}</span>
        <span className="h-[7px] w-[7px] rounded-full border-[1.5px] border-accent" />
      </span>
    </span>
  )
}
