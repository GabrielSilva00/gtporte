import { TEMAS, useTema, type Tema } from '../../lib/tema'
import { IconeCheck, IconeLua, IconeSol } from '../icons'

/**
 * Prévia em miniatura de cada tema. As cores aqui são literais de propósito:
 * a miniatura do tema escuro precisa continuar azul-marinho mesmo quando o
 * painel está no claro, e vice-versa.
 */
const PREVIA: Record<
  Tema,
  { fundo: string; menu: string; card: string; linha: string; destaque: string }
> = {
  claro: {
    fundo: '#F7F8FA',
    menu: '#FFFFFF',
    card: '#FFFFFF',
    linha: '#E2E7EE',
    destaque: '#1E40AF',
  },
  escuro: {
    fundo: '#08132B',
    menu: '#060F23',
    card: '#0E1E40',
    linha: '#233A6E',
    destaque: '#4C8DF6',
  },
}

/** Escolha do tema do painel (Configurações → Geral). Vale só para este navegador. */
export function SeletorTema() {
  const [tema, setTema] = useTema()

  return (
    <div className="card p-5">
      <div className="text-[14.5px] font-semibold">Aparência</div>
      <p className="mt-0.5 text-[12.5px] text-muted">
        Escolha o tema do painel. A preferência fica salva neste navegador e vale só para você.
      </p>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {TEMAS.map(({ chave, rotulo, descricao }) => {
          const ativo = tema === chave
          const c = PREVIA[chave]
          const Icone = chave === 'claro' ? IconeSol : IconeLua
          return (
            <button
              key={chave}
              type="button"
              onClick={() => setTema(chave)}
              aria-pressed={ativo}
              className={`group relative overflow-hidden rounded-card border-2 p-3 text-left transition-all duration-200 ${
                ativo
                  ? 'border-primary shadow-elevado'
                  : 'border-edge hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-card'
              }`}
            >
              {/* Miniatura do painel */}
              <div
                className="flex h-[96px] overflow-hidden rounded-lg border"
                style={{ background: c.fundo, borderColor: c.linha }}
                aria-hidden
              >
                <div
                  className="flex w-[26%] flex-col gap-1.5 p-2"
                  style={{ background: c.menu, borderRight: `1px solid ${c.linha}` }}
                >
                  <span className="h-2.5 w-2.5 rounded" style={{ background: c.destaque }} />
                  <span
                    className="mt-1 h-1.5 w-full rounded-full"
                    style={{ background: c.destaque, opacity: 0.35 }}
                  />
                  <span className="h-1.5 w-4/5 rounded-full" style={{ background: c.linha }} />
                  <span className="h-1.5 w-3/5 rounded-full" style={{ background: c.linha }} />
                </div>
                <div className="flex flex-1 flex-col gap-1.5 p-2">
                  <span className="h-2 w-1/2 rounded-full" style={{ background: c.linha }} />
                  <div className="grid flex-1 grid-cols-2 gap-1.5">
                    <span
                      className="rounded-md"
                      style={{ background: c.card, border: `1px solid ${c.linha}` }}
                    />
                    <span
                      className="rounded-md"
                      style={{ background: c.card, border: `1px solid ${c.linha}` }}
                    />
                    <span
                      className="col-span-2 rounded-md"
                      style={{ background: c.card, border: `1px solid ${c.linha}` }}
                    />
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2.5">
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                    ativo ? 'bg-primary text-primary-fg' : 'bg-tint text-muted'
                  }`}
                >
                  <Icone size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold">{rotulo}</div>
                  <div className="text-[11.5px] text-muted">{descricao}</div>
                </div>
                {ativo && (
                  <span className="flex h-6 w-6 animate-surgir items-center justify-center rounded-full bg-primary text-primary-fg">
                    <IconeCheck size={13} />
                  </span>
                )}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
