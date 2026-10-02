import { useEffect, useState } from 'react'

/**
 * Tema visual do painel. É preferência de quem está usando o navegador,
 * não configuração da organização — por isso fica no localStorage e não
 * no banco. O index.html aplica o valor salvo antes do React montar,
 * evitando o "piscar" do tema claro ao abrir no escuro.
 */
export type Tema = 'claro' | 'escuro'

export const TEMAS: { chave: Tema; rotulo: string; descricao: string }[] = [
  { chave: 'claro', rotulo: 'Claro', descricao: 'Fundo branco, ideal para ambientes iluminados.' },
  { chave: 'escuro', rotulo: 'Escuro', descricao: 'Tons de azul-marinho, mais confortável à noite.' },
]

const CHAVE = 'gtporte:tema'
const EVENTO = 'gtporte:tema-alterado'

export function lerTema(): Tema {
  try {
    return localStorage.getItem(CHAVE) === 'escuro' ? 'escuro' : 'claro'
  } catch {
    return 'claro'
  }
}

export function aplicarTema(tema: Tema) {
  document.documentElement.dataset.tema = tema
  try {
    localStorage.setItem(CHAVE, tema)
  } catch {
    // navegação privada sem storage: o tema vale só para esta aba
  }
  window.dispatchEvent(new CustomEvent(EVENTO, { detail: tema }))
}

/** Tema atual + setter, sincronizado entre todos os componentes da página. */
export function useTema(): [Tema, (t: Tema) => void] {
  const [tema, setTema] = useState<Tema>(lerTema)

  useEffect(() => {
    const ouvir = (e: Event) => setTema((e as CustomEvent<Tema>).detail)
    window.addEventListener(EVENTO, ouvir)
    return () => window.removeEventListener(EVENTO, ouvir)
  }, [])

  return [tema, aplicarTema]
}
