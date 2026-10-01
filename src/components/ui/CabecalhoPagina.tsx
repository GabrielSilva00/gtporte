interface Props {
  /** Linha pequena acima do título (ex.: categoria do menu). */
  secao?: string
  titulo: string
  descricao?: React.ReactNode
  /** Botões e filtros à direita. */
  acoes?: React.ReactNode
  className?: string
}

/** Cabeçalho padrão das telas internas: categoria, título, descrição e ações. */
export function CabecalhoPagina({ secao, titulo, descricao, acoes, className = 'mb-6' }: Props) {
  return (
    <div
      className={`flex animate-entrada flex-col gap-3 md:flex-row md:items-end md:justify-between ${className}`}
    >
      <div className="min-w-0">
        {secao && (
          <div className="eyebrow mb-1.5 flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            {secao}
          </div>
        )}
        <h1 className="titulo-pagina">{titulo}</h1>
        {descricao && <div className="mt-1 max-w-2xl text-[13px] text-muted">{descricao}</div>}
      </div>
      {acoes && <div className="flex shrink-0 flex-wrap items-center gap-2">{acoes}</div>}
    </div>
  )
}
