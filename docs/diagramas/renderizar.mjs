// Converte os .svg desta pasta em .png (2,5x) usando o Chromium do Playwright.
// Uso (na raiz): npm install --no-save playwright && node docs/diagramas/renderizar.mjs [pasta-de-saida]
import { chromium } from 'playwright'
import { readdirSync, readFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
const saida = process.argv[2] ?? join(aqui, 'png')
mkdirSync(saida, { recursive: true })
const browser = await chromium.launch()
for (const f of readdirSync(aqui).filter((n) => n.endsWith('.svg'))) {
  const svg = readFileSync(join(aqui, f), 'utf8')
  const [, w, h] = svg.match(/width="(\d+)" height="(\d+)"/)
  const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 2.5 })
  await page.setContent(`<html><body style="margin:0">${svg}</body></html>`)
  await page.screenshot({ path: join(saida, f.replace(/^\d+-/, '').replace('.svg', '.png')) })
  await page.close()
  console.log(f)
}
await browser.close()
