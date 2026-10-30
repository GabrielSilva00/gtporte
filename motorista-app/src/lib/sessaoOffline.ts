import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * O token de acesso do Supabase vale 1 hora. Abrindo o app sem internet com
 * o token vencido, o cliente tenta renová-lo por até 30 segundos antes de
 * desistir — e segura o login e todas as consultas nesse tempo: o app ficava
 * parado em "Carregando…" em vez de mostrar os dados guardados no aparelho.
 *
 * Sem rede, a sessão guardada ganha uma validade provisória para o cliente
 * não tentar renovar; a validade real fica anotada à parte. Quando a internet
 * volta (ou na próxima abertura com rede), a validade real é devolvida e o
 * token é renovado de verdade.
 */
const CHAVE_REAL = 'gtporte:expira-real'

function chaveSessao(): string | undefined {
  return Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))
}

/** Roda antes de criar o cliente do Supabase. */
export function prepararSessaoOffline() {
  try {
    const chave = chaveSessao()
    const bruto = chave ? localStorage.getItem(chave) : null
    if (!chave || !bruto) return
    const sessao = JSON.parse(bruto) as { expires_at?: number; expires_in?: number; refresh_token?: string }
    const real = localStorage.getItem(CHAVE_REAL)

    if (navigator.onLine) {
      // Com rede: devolve a validade real para o cliente renovar o token
      if (real) {
        sessao.expires_at = Number(real)
        localStorage.setItem(chave, JSON.stringify(sessao))
        localStorage.removeItem(CHAVE_REAL)
      }
      return
    }

    const agora = Math.floor(Date.now() / 1000)
    if (!sessao.refresh_token || (sessao.expires_at ?? 0) > agora + 60) return
    if (!real) localStorage.setItem(CHAVE_REAL, String(sessao.expires_at ?? agora))
    sessao.expires_at = agora + 3600
    sessao.expires_in = 3600
    localStorage.setItem(chave, JSON.stringify(sessao))
  } catch {
    /* sem localStorage: segue o fluxo normal */
  }
}

/** Internet de volta: renova o token que estava com validade provisória. */
export function renovarQuandoVoltar(cliente: SupabaseClient) {
  window.addEventListener('online', () => {
    if (!localStorage.getItem(CHAVE_REAL)) return
    localStorage.removeItem(CHAVE_REAL)
    cliente.auth.refreshSession().catch(() => {})
  })
}

/**
 * Sem internet, falha na hora em vez de tentar. O supabase-js repete toda
 * leitura que falha por rede 3 vezes (1 s + 2 s + 4 s); offline isso fazia
 * cada tela esperar uns 7 segundos antes de mostrar o que está guardado no
 * aparelho. AbortError não é repetido; a mensagem mantém "Failed to fetch"
 * para ehFalhaDeRede() reconhecer a falta de rede.
 */
export function semEsperaOffline(base: typeof fetch): typeof fetch {
  return (entrada, init) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return Promise.reject(new DOMException('Failed to fetch (sem internet)', 'AbortError'))
    }
    return base(entrada, init)
  }
}
