/**
 * Apoio aos testes E2E do GTPorte.
 *
 * Cada "cena" é um navegador aberto numa das três telas do sistema
 * (painel da secretaria, app do estudante, app do motorista). A cena grava
 * vídeo e guarda as legendas com o tempo em que cada passo começou: o
 * script montar-video.mjs junta as cenas na ordem em que aconteceram e
 * escreve as legendas ao lado da tela.
 */
import { expect, type Browser, type Page, type TestInfo } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

export const URL_APP = {
  painel: 'http://localhost:5173',
  estudante: 'http://localhost:5180',
  motorista: 'http://localhost:5190',
} as const

export type Tela = keyof typeof URL_APP

/** Contas criadas por ambiente/preparar.sh (só existem no Supabase local). */
export const CONTA = {
  secretaria: { login: 'secretaria@gtporte.local', senha: 'secretaria123' },
  motorista: { login: 'joao.pereira', senha: 'motorista123' },
  estudante: { email: 'ana.moreira@aluno.test', senha: 'Estudante@123' },
}

export const DIR_RESULTADOS = path.join(import.meta.dirname, 'resultados')
const DIR_VIDEOS = path.join(DIR_RESULTADOS, 'videos')
const DIR_EVIDENCIAS = path.join(DIR_RESULTADOS, 'evidencias')
export const ARQ_CENAS = path.join(DIR_RESULTADOS, 'cenas.json')

/** Digitação visível no vídeo, tecla a tecla. */
export const DIGITACAO = { delay: 45 }

export const TAMANHO = {
  painel: { width: 1440, height: 810 },
  celular: { width: 390, height: 844 },
}

interface Legenda {
  t: number
  texto: string
}

export class Cena {
  readonly legendas: Legenda[] = []
  private evidencias = 0

  constructor(
    readonly page: Page,
    readonly tela: Tela,
    readonly titulo: string,
    private readonly info: TestInfo,
    /** Início da gravação: as legendas contam a partir daqui. */
    private readonly t0: number,
  ) {}

  /** Passo explicado no vídeo. Espera um pouco para dar tempo de ler. */
  async passo(texto: string) {
    this.legendas.push({ t: (Date.now() - this.t0) / 1000, texto })
    await this.page.waitForTimeout(1600)
  }

  /** Captura de tela anexada ao relatório do teste. */
  async evidencia(nome: string) {
    fs.mkdirSync(DIR_EVIDENCIAS, { recursive: true })
    const n = String(++this.evidencias).padStart(2, '0')
    const arquivo = path.join(
      DIR_EVIDENCIAS,
      `${this.info.title.slice(0, 7).replace(/\W+/g, '')}-${this.tela}-${n}-${nome}.png`,
    )
    await this.page.screenshot({ path: arquivo })
    await this.info.attach(nome, { path: arquivo, contentType: 'image/png' })
  }

  /** Fecha o navegador da cena e registra o vídeo na ordem da gravação. */
  async fechar() {
    await this.page.waitForTimeout(1200)
    const video = this.page.video()
    const duracao = (Date.now() - this.t0) / 1000
    await this.page.context().close()
    const cenas = fs.existsSync(ARQ_CENAS) ? JSON.parse(fs.readFileSync(ARQ_CENAS, 'utf8')) : []
    cenas.push({
      teste: this.info.title,
      tela: this.tela,
      titulo: this.titulo,
      video: video ? await video.path() : null,
      duracao,
      legendas: this.legendas,
    })
    fs.writeFileSync(ARQ_CENAS, JSON.stringify(cenas, null, 2))
  }
}

export async function abrirCena(
  browser: Browser,
  info: TestInfo,
  tela: Tela,
  titulo: string,
): Promise<Cena> {
  fs.mkdirSync(DIR_VIDEOS, { recursive: true })
  const tamanho = tela === 'painel' ? TAMANHO.painel : TAMANHO.celular
  const contexto = await browser.newContext({
    viewport: tamanho,
    ...(tela === 'painel' ? {} : { isMobile: true, hasTouch: true }),
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    recordVideo: { dir: DIR_VIDEOS, size: tamanho },
  })
  const page = await contexto.newPage()
  const t0 = Date.now()
  // Erros de JavaScript da tela entram no relatório do teste
  page.on('pageerror', (e) => info.annotations.push({ type: 'erro de página', description: e.message }))
  page.on('dialog', (d) => d.accept())
  await page.goto(URL_APP[tela])
  return new Cena(page, tela, titulo, info, t0)
}

/** Toast de sucesso dos três apps. */
export async function esperarToast(page: Page, texto: string | RegExp) {
  await expect(page.getByText(texto).first()).toBeVisible({ timeout: 10_000 })
}

export async function entrarNoPainel(cena: Cena) {
  const { page } = cena
  await cena.passo('Secretaria: tela de login do painel')
  await page.getByPlaceholder('seu.login').pressSequentially(CONTA.secretaria.login, DIGITACAO)
  await page.locator('input[type=password]').pressSequentially(CONTA.secretaria.senha, DIGITACAO)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByText('Visão geral').first()).toBeVisible({ timeout: 15_000 })
}

export async function entrarComoEstudante(cena: Cena) {
  const { page } = cena
  await cena.passo('Estudante: entrando com e-mail e senha')
  // Depois do cadastro o app já traz o e-mail preenchido
  await page.getByPlaceholder('seu@email.com').clear()
  await page.getByPlaceholder('seu@email.com').pressSequentially(CONTA.estudante.email, DIGITACAO)
  await page.getByPlaceholder('Sua senha').pressSequentially(CONTA.estudante.senha, DIGITACAO)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByText(/^(Bom dia|Boa tarde|Boa noite),$/)).toBeVisible({ timeout: 15_000 })
}

export async function entrarComoMotorista(cena: Cena) {
  const { page } = cena
  await cena.passo('Motorista: login curto, sem e-mail (joao.pereira)')
  await page.getByPlaceholder('Seu login').pressSequentially(CONTA.motorista.login, DIGITACAO)
  await page.locator('input[type=password]').pressSequentially(CONTA.motorista.senha, DIGITACAO)
  await page.getByRole('button', { name: /entrar/i }).click()
}
