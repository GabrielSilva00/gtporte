import '@fontsource/montserrat/500.css'
import '@fontsource/montserrat/800.css'
import emblemaClaro from '../assets/logo/emblema.svg'
import emblemaEscuro from '../assets/logo/emblema-escuro.svg'

/**
 * Logo do GTPorte: o emblema (capelo, estrada em "G" e o ônibus) e o
 * logotipo "GTPorte" com a linha "Gestão de Transporte Acadêmico".
 *
 * Os arquivos ficam em src/assets/logo/. Para usar a arte original no lugar
 * da versão vetorial, basta substituir emblema.svg (e emblema-escuro.svg).
 */
export function Emblema({ tamanho = 40, className = '' }: { tamanho?: number; className?: string }) {
  return (
    <span className={`inline-flex shrink-0 ${className}`} style={{ width: tamanho, height: tamanho }} aria-hidden>
      <img src={emblemaClaro} alt="" width={tamanho} height={tamanho} className="logo-no-claro h-full w-full" />
      <img src={emblemaEscuro} alt="" width={tamanho} height={tamanho} className="logo-no-escuro h-full w-full" />
    </span>
  )
}

export function Logotipo({
  tamanho = 44,
  slogan = true,
  vertical = false,
  className = '',
}: {
  /** Altura do emblema, em px; o texto acompanha. */
  tamanho?: number
  slogan?: boolean
  vertical?: boolean
  className?: string
}) {
  return (
    <span
      role="img"
      aria-label="GTPorte — Gestão de Transporte Acadêmico"
      className={`inline-flex items-center ${vertical ? 'flex-col text-center' : ''} ${className}`}
      style={{ gap: tamanho * (vertical ? 0.12 : 0.22) }}
    >
      <Emblema tamanho={tamanho} />
      <span className="flex flex-col leading-none" aria-hidden>
        <span
          className="font-logo font-extrabold tracking-[-0.02em]"
          style={{ fontSize: tamanho * (vertical ? 0.62 : 0.6) }}
        >
          <span className="text-logo-azul">GT</span>
          <span className="text-logo-marinho">Porte</span>
        </span>
        {slogan && (
          <span
            className="font-logo font-medium uppercase text-logo-marinho"
            style={{ fontSize: Math.max(8, tamanho * 0.135), letterSpacing: '0.16em', marginTop: tamanho * 0.08 }}
          >
            Gestão de Transporte Acadêmico
          </span>
        )}
      </span>
    </span>
  )
}
