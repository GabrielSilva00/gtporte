/**
 * Teste 3 — O motorista conduz a viagem (RF12, RF13, RF15, RF16).
 *
 * 1. No app do motorista, João vê a R07 do dia e a lista de embarque:
 *    Ana já aparece com a ida confirmada pelo QR. O teste desfaz esse
 *    check-in (motivo obrigatório) e registra de novo pelo código do
 *    aluno, que é o caminho quando a câmera não lê o QR.
 * 2. Marca a viagem como "Em rota" e publica um aviso para a rota.
 * 3. No app da estudante, a rota aparece "Em rota" e o aviso do motorista
 *    está na tela da rota.
 */
import { expect, test } from '@playwright/test'
import { DIGITACAO, abrirCena, entrarComoEstudante, entrarComoMotorista, esperarToast } from './apoio'

const AVISO = 'Saímos agora do Terminal de Birigui. Chegada prevista às 18h40.'

test('Teste 3: motorista inicia a viagem, registra o embarque e avisa os estudantes', async ({ browser }, info) => {
  await test.step('Motorista: check-in, viagem em rota e aviso', async () => {
    const cena = await abrirCena(browser, info, 'motorista', 'App do motorista')
    const { page } = cena
    await entrarComoMotorista(cena)

    await cena.passo('Rota do dia: R07, veículo GTP1E23, aguardando saída')
    await expect(page.getByText('Birigui → UniSALESIANO')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(/GTP1E23/)).toBeVisible()
    await cena.evidencia('viagem-aguardando')

    await cena.passo('Abrindo o check-in: Ana já confirmou a ida pelo QR')
    const nav = page.locator('nav').last()
    await nav.getByText('Check-in', { exact: true }).click()
    const ana = page.locator('div', { has: page.getByText('Ana Beatriz Moreira') }).filter({
      has: page.getByRole('button', { name: /Desfazer/ }),
    }).last()
    await expect(ana).toBeVisible()
    const codigo = (await ana.textContent())?.match(/(\d{6})\s*·/)?.[1]
    expect(codigo, 'código (prontuário) do aluno na lista').toBeTruthy()
    await cena.evidencia('checkin-confirmado')

    await cena.passo('Desfazendo o check-in (o app exige um motivo)')
    await ana.getByRole('button', { name: /Desfazer/ }).click()
    await page.getByPlaceholder(/aluno desembarcou/).pressSequentially('Teste E2E: registrar o embarque pelo código', DIGITACAO)
    await page.getByRole('button', { name: 'Confirmar' }).click()
    await esperarToast(page, /Presen[cç]a cancelada/)
    await expect(page.getByText('Pendente', { exact: true })).toBeVisible()

    await cena.passo(`Registrando o embarque pelo código do aluno (${codigo})`)
    await page.getByPlaceholder('Código do aluno ou nome').pressSequentially(codigo!, DIGITACAO)
    await page.getByPlaceholder('Código do aluno ou nome').press('Enter')
    await esperarToast(page, /Presen[cç]a de ida confirmada/)
    await expect(page.getByText('1/1')).toBeVisible()
    await cena.evidencia('checkin-pelo-codigo')

    await cena.passo('Iniciando a viagem: situação "Em rota"')
    await nav.getByText('Viagem', { exact: true }).click()
    await page.getByRole('button', { name: 'Em rota', exact: true }).click()
    await esperarToast(page, 'Situação: Em rota')
    await cena.evidencia('viagem-em-rota')

    await cena.passo('Publicando um aviso para os passageiros da R07')
    await nav.getByText('Avisos', { exact: true }).click()
    await page.getByRole('button', { name: 'Novo' }).click()
    await page.getByPlaceholder(/o ônibus sairá/).pressSequentially(AVISO, DIGITACAO)
    await page.getByRole('button', { name: /enviar aviso/i }).click()
    await esperarToast(page, 'Aviso enviado')
    await expect(page.getByText(AVISO)).toBeVisible()
    await cena.evidencia('aviso-publicado')
    await cena.fechar()
  })

  await test.step('Estudante acompanha a viagem e lê o aviso', async () => {
    const cena = await abrirCena(browser, info, 'estudante', 'App do estudante')
    const { page } = cena
    await entrarComoEstudante(cena)

    await cena.passo('Na tela inicial: "Motorista a caminho"')
    await expect(page.getByText('Motorista a caminho')).toBeVisible({ timeout: 20_000 })
    await cena.evidencia('motorista-a-caminho')

    await cena.passo('Na tela da rota: viagem "Em rota" e o aviso do motorista')
    await page.getByText('Ver detalhes da rota').click()
    await page.getByRole('button', { name: /Hoje/ }).filter({ hasText: 'R07' })
      .click()
    await expect(page.getByText('Em rota', { exact: true })).toBeVisible()
    await expect(page.getByText('Avisos do motorista')).toBeVisible()
    await page.getByText(AVISO).scrollIntoViewIfNeeded()
    await expect(page.getByText(AVISO)).toBeVisible()
    await cena.evidencia('aviso-recebido')
    await cena.passo('Teste 3 concluído: embarque registrado e aviso entregue')
    await cena.fechar()
  })
})
