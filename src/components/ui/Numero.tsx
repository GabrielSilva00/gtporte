import { useContagem } from '../../hooks/useContagem'
import { numero } from '../../lib/format'

/** Número que conta até o valor ao aparecer ou mudar. */
export function NumeroAnimado({ valor, sufixo = '' }: { valor: number; sufixo?: string }) {
  const atual = useContagem(valor)
  return (
    <>
      {numero(atual)}
      {sufixo}
    </>
  )
}
