import { defineConfig } from '@playwright/test'

/**
 * Os três testes contam uma história só (a secretaria cria a rota, o
 * estudante entra nela, o motorista leva o estudante), então rodam em
 * ordem e um de cada vez. Antes de rodar: ambiente/resetar.sh e
 * ambiente/subir-apps.sh (ver LEIA-ME.md).
 */
export default defineConfig({
  testDir: '.',
  testMatch: /\d\d-.*\.e2e\.ts$/,
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 10_000 },
  outputDir: 'resultados/playwright',
  reporter: [
    ['list'],
    ['json', { outputFile: 'resultados/resultado.json' }],
    ['html', { outputFolder: 'resultados/relatorio-html', open: 'never' }],
  ],
  use: {
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    // Devagar o bastante para o vídeo ser acompanhado
    launchOptions: { slowMo: 200, args: ['--lang=pt-BR'], env: { ...process.env, LANG: 'pt_BR.UTF-8' } },
    actionTimeout: 15_000,
  },
})
