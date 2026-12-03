import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * O app tem de abrir e funcionar sem internet — o motorista passa por
 * trechos sem sinal e o aluno também. Três coisas travavam isso:
 *
 * 1. Rede que "existe" mas não responde (Wi-Fi sem internet, sinal fraco):
 *    o navegador acha que está online e cada pedido fica pendurado sem
 *    prazo. Aqui todo pedido tem prazo; o primeiro que estoura põe o app em
 *    modo "sem conexão", e daí em diante os pedidos falham na hora e as
 *    telas usam o que está guardado no aparelho. Uma sondagem leve verifica
 *    a cada 10 s se a internet voltou.
 *
 * 2. Renovação do login: o token vale 1 hora. Vencido e sem rede, o
 *    supabase tenta renová-lo por até 30 s e segura login e consultas nesse
 *    tempo. A sessão guardada recebe uma validade provisória (o supabase
 *    não tenta renovar sozinho); a validade real fica anotada à parte e a
 *    renovação é feita por aqui, só quando há conexão confirmada.
 *
 * 3. O supabase-js repete cada leitura que falha 3 vezes (1 + 2 + 4 s).
 *    Falha "sem rede" sai como AbortError, que ele não repete.
 *
 * 4. Telas sem cópia no aparelho abriam vazias sem rede ("nenhum documento
 *    enviado" para quem já tinha tudo aprovado). Agora toda leitura que dá
 *    certo fica guardada no aparelho (Cache Storage), e sem conexão o pedido
 *    é respondido com a última versão recebida.
 *
 * Quando a internet volta, é disparado o evento "online": a fila de ações
 * feitas offline (check-ins, mensagens) é enviada, e aoVoltarConexao avisa o
 * app para recarregar as telas com os dados novos.
 */

const CHAVE_REAL = 'gtporte:expira-real'
const PRAZO_MS = 8000
const PRAZO_AUTH_MS = 10000
const INTERVALO_SONDA_MS = 10000

let semConexao = typeof navigator !== 'undefined' && navigator.onLine === false
let renovacao: Promise<void> | null = null
let sondaAgendada: ReturnType<typeof setTimeout> | null = null
let cliente: SupabaseClient | null = null
/** Pedidos em andamento: ao detectar que não há conexão, desistem todos juntos. */
const emAndamento = new Set<() => void>()
const aoVoltar = new Set<() => void>()

/** Avisa quando a internet volta depois de um período sem conexão. */
export function aoVoltarConexao(f: () => void): () => void {
  aoVoltar.add(f)
  return () => aoVoltar.delete(f)
}

// ---- cópia das leituras no aparelho ----------------------------------------

const CACHE_DADOS = 'gtporte-dados-v1'

/** Funções do banco que só leem: a resposta pode ser guardada e reaproveitada. */
const RPC_DE_LEITURA = new Set([
  'manifesto_motorista', 'minha_rota', 'minhas_rotas_semana', 'minha_situacao_acesso', 'meus_comunicados',
  'minhas_conversas', 'mensagens_da_conversa', 'conversas_do_motorista',
  'paradas_da_rota', 'mapa_motorista', 'trocas_pendentes_motorista', 'rotas_para_troca',
  'documentos_exigidos_motorista', 'destinatarios_mensagem', 'atividade_estudante',
])

export function usuarioAtual(): string {
  const sessao = lerSessao()?.sessao as { user?: { id?: string } } | undefined
  return sessao?.user?.id ?? 'anon'
}

/** Endereço que identifica a leitura no cache (por usuário), ou null se não é leitura. */
function chaveDeLeitura(url: string, init?: RequestInit): string | null {
  if (!url.includes('/rest/v1/')) return null
  const metodo = (init?.method ?? 'GET').toUpperCase()
  const sep = url.includes('?') ? '&' : '?'
  if (metodo === 'GET') return `${url}${sep}__u=${usuarioAtual()}`
  const rpc = url.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1]
  if (metodo === 'POST' && rpc && RPC_DE_LEITURA.has(rpc)) {
    const corpo = typeof init?.body === 'string' ? init.body : ''
    return `${url}${sep}__u=${usuarioAtual()}&__b=${encodeURIComponent(corpo)}`
  }
  return null
}

async function guardarLeitura(chave: string, resposta: Response) {
  try {
    const cache = await caches.open(CACHE_DADOS)
    await cache.put(chave, resposta)
  } catch {
    /* sem Cache Storage: segue sem cópia */
  }
}

async function lerLeitura(chave: string): Promise<Response | null> {
  try {
    const cache = await caches.open(CACHE_DADOS)
    return (await cache.match(chave)) ?? null
  } catch {
    return null
  }
}

/** Apaga as leituras guardadas (ao sair da conta). */
export async function limparDadosGuardados() {
  try {
    await caches.delete(CACHE_DADOS)
  } catch {
    /* nada a limpar */
  }
}
let urlBase = ''

/** Sem internet agora? (sem rede no aparelho ou rede que não responde) */
export function estaSemConexao(): boolean {
  return semConexao || (typeof navigator !== 'undefined' && navigator.onLine === false)
}

function chaveSessao(): string | undefined {
  try {
    return Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))
  } catch {
    return undefined
  }
}

function lerSessao(): { chave: string; sessao: Record<string, unknown> & { expires_at?: number; access_token?: string; refresh_token?: string } } | null {
  const chave = chaveSessao()
  const bruto = chave ? localStorage.getItem(chave) : null
  if (!chave || !bruto) return null
  try {
    return { chave, sessao: JSON.parse(bruto) }
  } catch {
    return null
  }
}

/** Token perto de vencer: dá validade provisória para o supabase não tentar renovar sem rede. */
function aplicarValidadeProvisoria() {
  const lida = lerSessao()
  if (!lida?.sessao.refresh_token) return
  const agora = Math.floor(Date.now() / 1000)
  if ((lida.sessao.expires_at ?? 0) > agora + 120) return
  if (!localStorage.getItem(CHAVE_REAL)) localStorage.setItem(CHAVE_REAL, String(lida.sessao.expires_at ?? agora))
  lida.sessao.expires_at = agora + 3600
  lida.sessao.expires_in = 3600
  localStorage.setItem(lida.chave, JSON.stringify(lida.sessao))
}

/** Roda antes de criar o cliente do Supabase. */
export function prepararSessaoOffline() {
  try {
    aplicarValidadeProvisoria()
  } catch {
    /* sem localStorage: segue o fluxo normal */
  }
}

function avisarMudanca() {
  // Eventos sintéticos: as telas, a barra de conexão e a fila offline já
  // escutam online/offline. isTrusted = false separa estes dos do navegador.
  window.dispatchEvent(new Event(semConexao ? 'offline' : 'online'))
}

function marcarSemConexao() {
  aplicarValidadeProvisoria()
  agendarSonda()
  if (semConexao) return
  semConexao = true
  emAndamento.forEach((desistir) => desistir())
  avisarMudanca()
}

function agendarSonda(ms = INTERVALO_SONDA_MS) {
  if (sondaAgendada) return
  sondaAgendada = setTimeout(() => {
    sondaAgendada = null
    void sondar()
  }, ms)
}

/** Pergunta ao Supabase se está lá. Qualquer resposta HTTP serve: há internet. */
async function sondar() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    marcarSemConexao()
    return
  }
  const controle = new AbortController()
  const prazo = setTimeout(() => controle.abort(), 4000)
  try {
    // no-cors: qualquer resposta do servidor (mesmo opaca) prova que há internet;
    // o número no fim impede que o service worker responda com uma cópia.
    await fetch(`${urlBase}/auth/v1/health?sonda=${Date.now()}`, {
      mode: 'no-cors',
      signal: controle.signal,
      cache: 'no-store',
    })
    clearTimeout(prazo)
    await conexaoVoltou()
  } catch {
    clearTimeout(prazo)
    marcarSemConexao()
  }
}

/** Internet confirmada: renova o token se ele estava com validade provisória. */
async function conexaoVoltou() {
  const estava = semConexao
  semConexao = false
  if (localStorage.getItem(CHAVE_REAL) && cliente) {
    const real = Number(localStorage.getItem(CHAVE_REAL))
    localStorage.removeItem(CHAVE_REAL)
    const lida = lerSessao()
    if (lida) {
      lida.sessao.expires_at = real
      localStorage.setItem(lida.chave, JSON.stringify(lida.sessao))
    }
    renovacao = cliente.auth
      .refreshSession()
      .then(() => undefined)
      .catch(() => undefined)
      .finally(() => {
        renovacao = null
      })
    await renovacao
  }
  if (estava) {
    avisarMudanca()
    aoVoltar.forEach((f) => f())
  }
}

/** Liga a sondagem ao cliente: na abertura e sempre que o aparelho voltar a ter rede. */
export function iniciarConexao(c: SupabaseClient, url: string) {
  cliente = c
  urlBase = url
  // Cache antigo do service worker para a API (versões anteriores): saía velho
  if (typeof caches !== 'undefined') void caches.delete('api').catch(() => {})
  window.addEventListener('online', (e) => {
    if (e.isTrusted) void sondar()
  })
  window.addEventListener('offline', (e) => {
    if (e.isTrusted) marcarSemConexao()
  })
  // Token com validade provisória: os pedidos esperam a renovação da abertura
  const inicial = sondar()
  if (localStorage.getItem(CHAVE_REAL)) {
    renovacao = inicial.finally(() => {
      renovacao = null
    })
  }
}

function urlDe(entrada: RequestInfo | URL): string {
  return typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url
}

/** Troca o token do cabeçalho pelo renovado (o pedido foi montado antes da renovação). */
function comTokenAtual(init: RequestInit | undefined): RequestInit | undefined {
  const token = lerSessao()?.sessao.access_token
  if (!token || !init?.headers) return init
  const cabecalhos = new Headers(init.headers)
  if (cabecalhos.get('Authorization')?.startsWith('Bearer ') && cabecalhos.get('apikey') !== cabecalhos.get('Authorization')?.slice(7)) {
    cabecalhos.set('Authorization', `Bearer ${token}`)
  }
  return { ...init, headers: cabecalhos }
}

const semRede = () => new DOMException('Failed to fetch (sem internet)', 'AbortError')

/** fetch do cliente do Supabase: com prazo, sem espera quando não há conexão. */
export function fetchResiliente(base: typeof fetch): typeof fetch {
  return async (entrada, init) => {
    const url = urlDe(entrada)
    const ehAuth = url.includes('/auth/v1/')
    const chave = chaveDeLeitura(url, init)
    // Sem conexão: a última versão guardada no aparelho, se houver
    const guardada = async () => {
      const r = chave ? await lerLeitura(chave) : null
      if (r) return r
      throw semRede()
    }
    if (estaSemConexao()) {
      agendarSonda()
      return guardada()
    }
    if (renovacao && !ehAuth) {
      await Promise.race([renovacao, new Promise((r) => setTimeout(r, 5000))])
      if (estaSemConexao()) return guardada()
      init = comTokenAtual(init)
    }

    const controle = new AbortController()
    let estourou = false
    const desistir = () => {
      estourou = true
      controle.abort()
    }
    const prazo = setTimeout(desistir, ehAuth ? PRAZO_AUTH_MS : PRAZO_MS)
    emAndamento.add(desistir)
    const sinalExterno = init?.signal
    if (sinalExterno) {
      if (sinalExterno.aborted) controle.abort()
      else sinalExterno.addEventListener('abort', () => controle.abort(), { once: true })
    }

    try {
      const resposta = await base(entrada, { ...init, signal: controle.signal })
      if (chave && resposta.ok) void guardarLeitura(chave, resposta.clone())
      return resposta
    } catch (e) {
      // Cancelado por quem pediu: não é falta de rede
      if (!estourou && sinalExterno?.aborted) throw e
      marcarSemConexao()
      return guardada()
    } finally {
      clearTimeout(prazo)
      emAndamento.delete(desistir)
    }
  }
}
