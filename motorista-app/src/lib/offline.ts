import initSqlJs, { type Database } from 'sql.js'
import urlWasm from 'sql.js/dist/sql-wasm.wasm?url'
import { erroMsg, supabase } from '@/lib/supabase'
import { estaSemConexao } from '@/lib/sessaoOffline'

/**
 * Banco local do aparelho (SQLite) para o app funcionar sem internet.
 *
 * O SQLite vem compilado em WebAssembly (sql.js) dentro do próprio app:
 * ao instalar pelo link de download, ele já vai junto e fica guardado pelo
 * service worker. Duas tabelas:
 *
 *   cache — última resposta de cada consulta (rota do dia, conversas...),
 *           usada quando a rede falha;
 *   fila  — ações feitas sem internet (confirmar presença, mensagem...),
 *           enviadas ao Supabase, na ordem, assim que a conexão volta.
 *
 * O arquivo do banco é salvo no IndexedDB do navegador a cada gravação.
 * O Supabase continua sendo a fonte da verdade: o banco local é cópia e
 * caixa de saída, nunca o contrário.
 */

const NOME_IDB = 'gtporte-offline'
const LOJA_IDB = 'arquivos'
const CHAVE_ARQUIVO = 'sqlite'

let aberto: Promise<Database> | null = null

function idb(): Promise<IDBDatabase> {
  return new Promise((ok, erro) => {
    const req = indexedDB.open(NOME_IDB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(LOJA_IDB)
    req.onsuccess = () => ok(req.result)
    req.onerror = () => erro(req.error)
  })
}

async function lerArquivo(): Promise<Uint8Array | null> {
  try {
    const db = await idb()
    return await new Promise((ok) => {
      const req = db.transaction(LOJA_IDB).objectStore(LOJA_IDB).get(CHAVE_ARQUIVO)
      req.onsuccess = () => ok((req.result as Uint8Array | undefined) ?? null)
      req.onerror = () => ok(null)
    })
  } catch {
    return null
  }
}

let salvarAgendado: ReturnType<typeof setTimeout> | null = null
function agendarSalvar(banco: Database) {
  if (salvarAgendado) clearTimeout(salvarAgendado)
  salvarAgendado = setTimeout(async () => {
    salvarAgendado = null
    try {
      const db = await idb()
      db.transaction(LOJA_IDB, 'readwrite').objectStore(LOJA_IDB).put(banco.export(), CHAVE_ARQUIVO)
    } catch {
      /* sem IndexedDB (aba anônima): o banco vale só nesta sessão */
    }
  }, 150)
}

/** Abre (uma vez) o SQLite local, recuperando o arquivo salvo no aparelho. */
export function bancoLocal(): Promise<Database> {
  if (!aberto) {
    aberto = (async () => {
      const SQL = await initSqlJs({ locateFile: () => urlWasm })
      const arquivo = await lerArquivo()
      const banco = arquivo ? new SQL.Database(arquivo) : new SQL.Database()
      banco.run(`
        create table if not exists cache (
          chave text primary key,
          valor text not null,
          atualizado_em text not null
        );
        create table if not exists fila (
          id integer primary key autoincrement,
          rpc text not null,
          args text not null,
          descricao text not null,
          criado_em text not null,
          tentativas integer not null default 0,
          erro text
        );
      `)
      return banco
    })()
  }
  return aberto
}

// ---- detecção de falta de rede -------------------------------------------

/** Erro de rede (sem internet, DNS, timeout) — e não recusa do servidor. */
export function ehFalhaDeRede(erro: unknown): boolean {
  if (estaSemConexao()) return true
  const msg = (erro as { message?: string } | null)?.message ?? String(erro ?? '')
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(msg)
}

// ---- cache de leitura ------------------------------------------------------

export async function lerCache<T>(chave: string): Promise<{ valor: T; atualizado_em: string } | null> {
  try {
    const banco = await bancoLocal()
    const r = banco.exec('select valor, atualizado_em from cache where chave = ?', [chave])
    if (!r.length || !r[0].values.length) return null
    const [valor, atualizado_em] = r[0].values[0] as [string, string]
    return { valor: JSON.parse(valor) as T, atualizado_em }
  } catch {
    return null
  }
}

export async function gravarCache(chave: string, valor: unknown) {
  try {
    const banco = await bancoLocal()
    banco.run('insert or replace into cache (chave, valor, atualizado_em) values (?, ?, ?)', [
      chave,
      JSON.stringify(valor ?? null),
      new Date().toISOString(),
    ])
    agendarSalvar(banco)
  } catch {
    /* cache é opcional */
  }
}

/**
 * Consulta com plano B: com rede, busca e guarda a resposta; sem rede,
 * devolve a última resposta guardada. `offline` avisa a tela para mostrar
 * que o dado pode estar desatualizado.
 */
export async function comCache<T>(
  chave: string,
  buscar: () => PromiseLike<{ data: T | null; error: unknown }>,
): Promise<{ data: T | null; error: unknown; offline: boolean; atualizado_em?: string }> {
  try {
    const { data, error } = await buscar()
    if (!error) {
      await gravarCache(chave, data)
      return { data, error: null, offline: false }
    }
    if (!ehFalhaDeRede(error)) return { data: null, error, offline: false }
  } catch (e) {
    if (!ehFalhaDeRede(e)) return { data: null, error: e, offline: false }
  }
  const salvo = await lerCache<T>(chave)
  return { data: salvo?.valor ?? null, error: null, offline: true, atualizado_em: salvo?.atualizado_em }
}

// ---- fila de envio ---------------------------------------------------------

type Ouvinte = (pendentes: number) => void
const ouvintes = new Set<Ouvinte>()

async function contarPendentes(): Promise<number> {
  try {
    const banco = await bancoLocal()
    const r = banco.exec('select count(*) from fila')
    return Number(r[0]?.values[0]?.[0] ?? 0)
  } catch {
    return 0
  }
}

async function avisar() {
  const n = await contarPendentes()
  ouvintes.forEach((o) => o(n))
}

export function aoMudarFila(ouvinte: Ouvinte): () => void {
  ouvintes.add(ouvinte)
  contarPendentes().then(ouvinte)
  return () => ouvintes.delete(ouvinte)
}

/** Guarda a ação na fila do aparelho para enviar quando a internet voltar. */
export async function guardarNaFila(rpc: string, args: Record<string, unknown>, descricao: string) {
  const banco = await bancoLocal()
  banco.run('insert into fila (rpc, args, descricao, criado_em) values (?, ?, ?, ?)', [
    rpc,
    JSON.stringify(args),
    descricao,
    new Date().toISOString(),
  ])
  agendarSalvar(banco)
  await avisar()
}

/**
 * Executa a função do banco; sem internet, guarda a ação na fila local e
 * devolve 'na-fila'. Recusa do servidor (regra de negócio) vira erro na
 * hora, como antes — só a falta de rede é adiada.
 */
export async function executarOuEnfileirar(
  rpc: string,
  args: Record<string, unknown>,
  descricao: string,
): Promise<'enviado' | 'na-fila'> {
  if (!estaSemConexao()) {
    try {
      const { error } = await supabase.rpc(rpc, args)
      if (!error) return 'enviado'
      if (!ehFalhaDeRede(error)) throw new Error(erroMsg(error))
    } catch (e) {
      if (!ehFalhaDeRede(e)) throw e
    }
  }
  await guardarNaFila(rpc, args, descricao)
  return 'na-fila'
}

export interface ResultadoSincronia {
  enviados: number
  recusados: { descricao: string; erro: string }[]
}

let sincronizando: Promise<ResultadoSincronia> | null = null

/** Envia a fila na ordem em que as ações foram feitas. Para no primeiro erro de rede. */
export function sincronizar(): Promise<ResultadoSincronia> {
  if (sincronizando) return sincronizando
  sincronizando = (async () => {
    const resultado: ResultadoSincronia = { enviados: 0, recusados: [] }
    try {
      const banco = await bancoLocal()
      const r = banco.exec('select id, rpc, args, descricao from fila order by id')
      for (const [id, rpc, args, descricao] of (r[0]?.values ?? []) as [number, string, string, string][]) {
        let error: unknown = null
        try {
          ;({ error } = await supabase.rpc(rpc, JSON.parse(args)))
        } catch (e) {
          error = e
        }
        if (error && ehFalhaDeRede(error)) {
          banco.run('update fila set tentativas = tentativas + 1 where id = ?', [id])
          break
        }
        // Enviada ou recusada pelo servidor: sai da fila. A recusa é avisada à tela.
        if (error) resultado.recusados.push({ descricao, erro: erroMsg(error) })
        else resultado.enviados++
        banco.run('delete from fila where id = ?', [id])
      }
      agendarSalvar(banco)
    } finally {
      sincronizando = null
      await avisar()
    }
    return resultado
  })()
  return sincronizando
}

type OuvinteSincronia = (r: ResultadoSincronia) => void
const ouvintesSincronia = new Set<OuvinteSincronia>()

/** Avisa a tela quando a fila foi enviada (para recarregar dados e mostrar recusas). */
export function aoSincronizar(ouvinte: OuvinteSincronia): () => void {
  ouvintesSincronia.add(ouvinte)
  return () => ouvintesSincronia.delete(ouvinte)
}

async function tentarEnviar() {
  if (estaSemConexao()) return
  if ((await contarPendentes()) === 0) return
  const r = await sincronizar()
  if (r.enviados || r.recusados.length) ouvintesSincronia.forEach((o) => o(r))
}

/** Liga a sincronização automática: ao voltar a conexão e a cada minuto. */
export function iniciarSincronizacao() {
  window.addEventListener('online', tentarEnviar)
  setInterval(tentarEnviar, 60_000)
  tentarEnviar()
}
