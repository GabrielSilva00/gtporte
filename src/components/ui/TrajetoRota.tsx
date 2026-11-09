import { hora } from '../../lib/format'
import { IconeOnibus, IconePino } from '../icons'

interface Props {
  origem?: string | null
  destino?: string | null
  partida?: string | null
  retorno?: string | null
  /** Rótulos das pontas (padrão: Origem e Destino). */
  rotuloOrigem?: string
  rotuloDestino?: string
  /** Texto das etiquetas de horário (padrão: partida e "retorno …"). */
  etiquetaOrigem?: string
  etiquetaDestino?: string
}

/**
 * Origem e destino ligados por um trilho tracejado com a van no meio.
 * O trilho "anda" quando o card pai (classe `group`) recebe o mouse.
 */
export function TrajetoRota({
  origem,
  destino,
  partida,
  retorno,
  rotuloOrigem = 'Origem',
  rotuloDestino = 'Destino',
  etiquetaOrigem,
  etiquetaDestino,
}: Props) {
  return (
    <div className="flex items-center gap-3 rounded-btn border border-line bg-panel p-3">
      <div className="min-w-0 max-w-[40%]">
        <div className="text-[10px] uppercase tracking-[0.08em] text-muted">{rotuloOrigem}</div>
        <div className="mt-0.5 truncate text-[13px] font-medium">{origem ?? '-'}</div>
        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-bg-success px-2 py-px font-mono text-[11px] text-success">
          <span className="h-1.5 w-1.5 rounded-full bg-success" />
          {etiquetaOrigem ?? hora(partida)}
        </span>
      </div>

      <div className="relative flex h-7 min-w-[48px] flex-1 items-center">
        <span className="absolute left-0 h-2.5 w-2.5 rounded-full border-2 border-success bg-surface" />
        <span
          className="absolute inset-x-3 top-1/2 h-[2px] -translate-y-1/2 group-hover:animate-fluir"
          style={{
            backgroundImage:
              'linear-gradient(90deg, rgb(var(--c-soft) / 0.7) 50%, transparent 50%)',
            backgroundSize: '8px 2px',
          }}
        />
        <span className="absolute left-1/2 -translate-x-1/2 rounded-full border border-edge bg-surface p-1 text-primary shadow-sm transition-transform duration-500 group-hover:translate-x-[calc(-50%+10px)]">
          <IconeOnibus size={13} />
        </span>
        <span className="absolute right-0 text-accent">
          <IconePino size={15} />
        </span>
      </div>

      <div className="min-w-0 max-w-[40%] text-right">
        <div className="text-[10px] uppercase tracking-[0.08em] text-muted">{rotuloDestino}</div>
        <div className="mt-0.5 truncate text-[13px] font-medium">{destino ?? '-'}</div>
        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-bg-accent px-2 py-px font-mono text-[11px] text-accent">
          {etiquetaDestino ?? `retorno ${hora(retorno)}`}
        </span>
      </div>
    </div>
  )
}
