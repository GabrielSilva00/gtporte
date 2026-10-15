import { useEffect, useState } from 'react'

/** Tela de celular: abaixo do breakpoint `md` do Tailwind (768px). */
const CONSULTA = '(max-width: 767px)'

export function useTelaPequena(): boolean {
  const [pequena, setPequena] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(CONSULTA).matches : false,
  )
  useEffect(() => {
    const mq = window.matchMedia(CONSULTA)
    const mudar = () => setPequena(mq.matches)
    mq.addEventListener('change', mudar)
    return () => mq.removeEventListener('change', mudar)
  }, [])
  return pequena
}
