import { IconeBusca } from '../icons'

export type FiltroSituacao = 'ativos' | 'inativos' | 'todos'

interface Props {
  busca: string
  onBusca: (v: string) => void
  placeholder?: string
  situacao?: FiltroSituacao
  onSituacao?: (v: FiltroSituacao) => void
  /** Rótulos no gênero da página: "Ativas", "Inativas", "Todas". */
  rotulos?: Partial<Record<FiltroSituacao, string>>
  /** Quantos registros o filtro mostra. */
  total?: number
  /** Filtros próprios da página, ao lado da busca. */
  children?: React.ReactNode
  className?: string
}

const PADRAO: Record<FiltroSituacao, string> = {
  ativos: 'Ativos',
  inativos: 'Inativos',
  todos: 'Todos',
}

/**
 * Barra de filtro das listagens: busca, situação (começa em "Ativos") e os
 * filtros próprios da página. Todas as telas de cadastro usam esta barra para
 * se comportarem igual.
 */
export function FiltroLista({
  busca,
  onBusca,
  placeholder = 'Buscar…',
  situacao,
  onSituacao,
  rotulos,
  total,
  children,
  className = '',
}: Props) {
  const nomes = { ...PADRAO, ...rotulos }
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <div className="relative min-w-[200px] flex-1">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-soft">
          <IconeBusca size={14} />
        </span>
        <input
          value={busca}
          onChange={(e) => onBusca(e.target.value)}
          placeholder={placeholder}
          aria-label="Buscar"
          className="field py-2 pl-9 text-[13px]"
        />
      </div>
      {children}
      {situacao && onSituacao && (
        <div className="flex rounded-btn border border-edge bg-surface p-0.5" role="radiogroup" aria-label="Situação">
          {(['ativos', 'inativos', 'todos'] as FiltroSituacao[]).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={situacao === s}
              onClick={() => onSituacao(s)}
              className={`rounded-[7px] px-3 py-1.5 text-[12px] font-medium transition-colors ${
                situacao === s ? 'bg-primary text-primary-fg' : 'text-muted hover:text-ink'
              }`}
            >
              {nomes[s]}
            </button>
          ))}
        </div>
      )}
      {total !== undefined && (
        <span className="text-[12px] text-soft">
          {total} {total === 1 ? 'registro' : 'registros'}
        </span>
      )}
    </div>
  )
}

/** O registro passa no filtro de situação? `ativo` nulo conta como ativo. */
export function passaSituacao(filtro: FiltroSituacao, ativo: boolean | null | undefined) {
  if (filtro === 'todos') return true
  return (filtro === 'ativos') === (ativo ?? true)
}
