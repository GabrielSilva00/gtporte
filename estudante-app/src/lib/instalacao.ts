/**
 * Instalação do app pelo link de download (/instalar).
 *
 * O Chrome dispara `beforeinstallprompt` logo no carregamento, antes de
 * qualquer tela existir; por isso o evento é guardado aqui, no módulo, e a
 * página de instalação o usa quando a pessoa toca em "Instalar".
 */
interface EventoInstalacao extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let evento: EventoInstalacao | null = null
const ouvintes = new Set<() => void>()

export function capturarInstalacao() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    evento = e as EventoInstalacao
    ouvintes.forEach((o) => o())
  })
  window.addEventListener('appinstalled', () => {
    evento = null
    ouvintes.forEach((o) => o())
  })
}

export const podeInstalar = () => evento !== null

export function aoMudarInstalacao(o: () => void): () => void {
  ouvintes.add(o)
  return () => ouvintes.delete(o)
}

export async function instalar(): Promise<boolean> {
  if (!evento) return false
  await evento.prompt()
  const { outcome } = await evento.userChoice
  evento = null
  ouvintes.forEach((o) => o())
  return outcome === 'accepted'
}

export const jaInstalado = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

export const ehIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
