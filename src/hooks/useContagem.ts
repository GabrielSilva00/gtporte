import { useEffect, useRef, useState } from 'react'

/**
 * Anima um número de 0 (ou do valor anterior) até o alvo — usado nos
 * indicadores para dar a sensação de "contando". Respeita quem pediu ao
 * sistema para reduzir movimento.
 */
export function useContagem(alvo: number, duracaoMs = 700): number {
  const [atual, setAtual] = useState(0)
  const anterior = useRef(0)

  useEffect(() => {
    const inicio = anterior.current
    anterior.current = alvo
    if (inicio === alvo) {
      setAtual(alvo)
      return
    }
    const reduzir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduzir) {
      setAtual(alvo)
      return
    }

    let quadro = 0
    const t0 = performance.now()
    const passo = (agora: number) => {
      const p = Math.min(1, (agora - t0) / duracaoMs)
      const suave = 1 - Math.pow(1 - p, 3) // ease-out
      setAtual(Math.round(inicio + (alvo - inicio) * suave))
      if (p < 1) quadro = requestAnimationFrame(passo)
    }
    quadro = requestAnimationFrame(passo)
    return () => cancelAnimationFrame(quadro)
  }, [alvo, duracaoMs])

  return atual
}
