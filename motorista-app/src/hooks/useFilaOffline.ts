import { useEffect, useState } from 'react'
import { aoMudarFila } from '@/lib/offline'

/** Quantas ações feitas sem internet ainda esperam envio. */
export function useFilaOffline(): number {
  const [pendentes, setPendentes] = useState(0)
  useEffect(() => aoMudarFila(setPendentes), [])
  return pendentes
}
