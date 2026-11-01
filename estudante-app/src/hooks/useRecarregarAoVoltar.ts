import { useEffect, useState } from 'react'
import { aoVoltarConexao } from '@/lib/sessaoOffline'

/**
 * Número que muda quando a internet volta depois de um período sem conexão.
 * Usado como `key` em volta das telas: elas montam de novo e buscam os
 * dados atualizados, em vez de ficar com o que foi mostrado offline.
 */
export function useRecarregarAoVoltar(): number {
  const [geracao, setGeracao] = useState(0)
  useEffect(() => aoVoltarConexao(() => setGeracao((g) => g + 1)), [])
  return geracao
}
