import '@fontsource/montserrat/500.css'
import '@fontsource/montserrat/800.css'
import emblemaClaro from '@/assets/logo/emblema.svg'
import emblemaEscuro from '@/assets/logo/emblema-escuro.svg'

/**
 * Logo do GTPorte (mesma arte do painel: src/assets/logo/ na raiz do repo).
 * No tema escuro o emblema troca para a versão de contorno escuro.
 */
export function Logotipo({
  tamanho = 64,
  vertical = true,
  slogan = true,
  subtitulo,
}: {
  tamanho?: number
  vertical?: boolean
  slogan?: boolean
  /** Linha extra abaixo do slogan (ex.: "Portal do Estudante"). */
  subtitulo?: string
}) {
  return (
    <div
      role="img"
      aria-label="GTPorte — Gestão de Transporte Acadêmico"
      className={`flex items-center ${vertical ? 'flex-col text-center' : ''}`}
      style={{ gap: tamanho * (vertical ? 0.14 : 0.22) }}
    >
      <span className="inline-flex shrink-0" style={{ width: tamanho, height: tamanho }} aria-hidden>
        <img src={emblemaClaro} alt="" className="h-full w-full dark:hidden" />
        <img src={emblemaEscuro} alt="" className="hidden h-full w-full dark:block" />
      </span>
      <span className="flex flex-col leading-none" aria-hidden>
        <span className="font-logo font-extrabold tracking-[-0.02em]" style={{ fontSize: tamanho * 0.5 }}>
          <span className="text-logo-azul">GT</span>
          <span className="text-logo-marinho">Porte</span>
        </span>
        {slogan && (
          <span
            className="font-logo font-medium uppercase text-logo-marinho"
            style={{ fontSize: Math.max(8.5, tamanho * 0.115), letterSpacing: '0.16em', marginTop: tamanho * 0.08 }}
          >
            Gestão de Transporte Acadêmico
          </span>
        )}
        {subtitulo && <span className="mt-2 text-sm text-muted">{subtitulo}</span>}
      </span>
    </div>
  )
}
