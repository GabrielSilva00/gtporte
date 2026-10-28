import { useEffect, useRef } from 'react'

/**
 * Pilha das janelas abertas (Modal e Drawer). Com uma janela por cima de
 * outra — o detalhe de um aluno e, sobre ele, o motivo da rejeição — o Esc
 * fecha só a de cima, e a rolagem da página só volta quando todas fecham.
 */
const pilha: number[] = []
let proximoId = 1

export function useJanela(aberto: boolean, onFechar: () => void) {
  const fechar = useRef(onFechar)
  fechar.current = onFechar

  useEffect(() => {
    if (!aberto) return
    const id = proximoId++
    pilha.push(id)
    document.body.style.overflow = 'hidden'

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pilha[pilha.length - 1] === id) fechar.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      pilha.splice(pilha.indexOf(id), 1)
      if (pilha.length === 0) document.body.style.overflow = ''
    }
  }, [aberto])
}
