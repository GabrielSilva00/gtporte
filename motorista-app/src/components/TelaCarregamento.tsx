import { useEffect, useState } from 'react'
import { OnibusEscolar } from '@/components/OnibusEscolar'

// Mesmo com o app pronto antes, o ônibus fica na tela por esse tempo depois de aparecer.
const TEMPO_MINIMO_MS = 1500
const SAIDA_MS = 500

type Fase = 'visivel' | 'saindo' | 'oculta'

/**
 * Camada de carregamento em tela cheia: o ônibus escolar andando sobre a estrada, o mesmo
 * do painel da secretaria. Fica montada na raiz do app; aparece enquanto `carregando` for verdadeiro,
 * permanece pelo menos TEMPO_MINIMO_MS e sai com um fade.
 */
export function TelaCarregamento({ carregando, texto = 'Carregando…' }: { carregando: boolean; texto?: string }) {
  const [fase, setFase] = useState<Fase>(carregando ? 'visivel' : 'oculta')
  // Momento em que a animação ficou visível; o tempo mínimo conta a partir daqui.
  const [vistaDesde, setVistaDesde] = useState<number | null>(null)
  const oculta = fase === 'oculta'

  useEffect(() => {
    if (carregando) {
      setFase('visivel')
      return
    }
    if (oculta) return
    const restante =
      vistaDesde === null
        ? TEMPO_MINIMO_MS
        : Math.max(0, TEMPO_MINIMO_MS - (performance.now() - vistaDesde))
    const paraSaida = setTimeout(() => setFase('saindo'), restante)
    const paraOcultar = setTimeout(() => setFase('oculta'), restante + SAIDA_MS)
    return () => {
      clearTimeout(paraSaida)
      clearTimeout(paraOcultar)
    }
  }, [carregando, oculta, vistaDesde])

  // Cada exibição conta o tempo mínimo a partir de quando apareceu.
  useEffect(() => {
    if (oculta) setVistaDesde(null)
    else if (vistaDesde === null) setVistaDesde(performance.now())
  }, [oculta, vistaDesde])

  if (oculta) return null

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy={fase === 'visivel'}
      className={`fixed inset-0 z-[200] flex flex-col items-center justify-center gap-1 bg-navy-900 px-6 transition-opacity motion-reduce:transition-none ${fase === 'saindo' ? 'pointer-events-none opacity-0' : 'opacity-100'}`}
      style={{ transitionDuration: `${SAIDA_MS}ms` }}
    >
      <OnibusEscolar largura={150} />
      <span
        aria-hidden
        className="gt-estrada -mt-1 mb-3 h-[3px] w-44 rounded-full"
        style={{ backgroundImage: 'repeating-linear-gradient(90deg, rgba(255,255,255,.35) 0 14px, transparent 14px 28px)' }}
      />
      <p className="text-sm text-white/50">{texto}</p>
    </div>
  )
}
