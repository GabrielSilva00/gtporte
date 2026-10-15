import '@fontsource/montserrat/500.css'
import '@fontsource/montserrat/800.css'
import emblema from '@/assets/logo/emblema-escuro.svg'

/** Logo do GTPorte no tema escuro do app do motorista. */
export function Logotipo({ tamanho = 72, subtitulo }: { tamanho?: number; subtitulo?: string }) {
  return (
    <div role="img" aria-label="GTPorte — Gestão de Transporte Acadêmico" className="flex flex-col items-center text-center" style={{ gap: tamanho * 0.14 }}>
      <img src={emblema} alt="" aria-hidden width={tamanho} height={tamanho} />
      <span className="flex flex-col leading-none" aria-hidden>
        <span className="font-logo font-extrabold tracking-[-0.02em]" style={{ fontSize: tamanho * 0.5 }}>
          <span className="text-logo-azul">GT</span>
          <span className="text-white">Porte</span>
        </span>
        <span className="font-logo font-medium uppercase text-white/70" style={{ fontSize: Math.max(8.5, tamanho * 0.115), letterSpacing: '0.16em', marginTop: tamanho * 0.08 }}>
          Gestão de Transporte Acadêmico
        </span>
        {subtitulo && <span className="mt-2 text-sm text-white/50">{subtitulo}</span>}
      </span>
    </div>
  )
}
