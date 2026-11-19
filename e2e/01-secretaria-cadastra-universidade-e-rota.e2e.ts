/**
 * Teste 1 — A secretaria cadastra uma universidade e uma rota (RF06, RF08, RF21).
 *
 * Painel administrativo, no tamanho de um notebook. Ao final a rota R07
 * aparece na lista com motorista, veículo, horários e a universidade
 * atendida, pronta para receber estudantes.
 */
import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import { DIGITACAO, ARQ_CENAS, abrirCena, entrarNoPainel, esperarToast } from './apoio'

test.beforeAll(() => fs.rmSync(ARQ_CENAS, { force: true }))

test('Teste 1: secretaria cadastra universidade e rota', async ({ browser }, info) => {
  const cena = await abrirCena(browser, info, 'painel', 'Painel da secretaria')
  const { page } = cena
  await entrarNoPainel(cena)

  await test.step('Cadastrar a universidade', async () => {
    await cena.passo('Abrindo Cadastros > Universidades')
    await page.getByRole('link', { name: 'Universidades', exact: true }).click()
    await page.getByRole('button', { name: 'Nova', exact: true }).first().click()

    await cena.passo('Preenchendo nome, cidade e endereço do campus')
    await page.getByPlaceholder('UNESP Araçatuba').pressSequentially('UniSALESIANO Araçatuba', DIGITACAO)
    await page.locator('select').first().selectOption({ label: 'Araçatuba/SP' })
    await page.getByPlaceholder('Rua Marechal Rondon').pressSequentially('Rodovia Senador Teotônio Vilela', DIGITACAO)
    await page.getByPlaceholder('2100').pressSequentially('3821', DIGITACAO)
    await page.getByPlaceholder('Centro').pressSequentially('Jardim Alvorada', DIGITACAO)
    await page.getByPlaceholder('16050-000').pressSequentially('16016500', DIGITACAO)

    await cena.passo('Marcando o campus no mapa (raio de aviso de chegada)')
    await page.locator('.leaflet-container').click()
    await cena.evidencia('formulario-universidade')

    await cena.passo('Salvando a universidade')
    await page.getByRole('button', { name: 'Salvar', exact: true }).click()
    await esperarToast(page, 'Universidade cadastrada.')

    await cena.passo('Conferindo: a universidade aparece na lista')
    await page.getByPlaceholder('Buscar por nome ou cidade').pressSequentially('Salesiano', DIGITACAO)
    await expect(page.getByText('UniSALESIANO Araçatuba')).toBeVisible()
    await cena.evidencia('universidade-na-lista')
  })

  await test.step('Cadastrar a rota', async () => {
    await cena.passo('Abrindo Operação > Rotas > Nova rota')
    await page.getByRole('link', { name: 'Rotas', exact: true }).click()
    await page.getByRole('button', { name: 'Nova rota' }).click()

    await cena.passo('Nome, origem Birigui e destino Araçatuba')
    await page.getByPlaceholder('Araçatuba → UNESP').pressSequentially('Birigui → UniSALESIANO', DIGITACAO)
    const selects = page.locator('select')
    await selects.nth(0).selectOption({ label: 'Birigui/SP' })
    await selects.nth(1).selectOption({ label: 'Araçatuba/SP' })

    await cena.passo('A rota atende a universidade recém-cadastrada')
    await page.getByLabel('UniSALESIANO Araçatuba').check()

    await cena.passo('Veículo GTP1E23 (28 lugares) e motorista João Pereira')
    await selects.nth(2).selectOption({ label: 'GTP1E23 · 28 lugares' })
    await selects.nth(3).selectOption({ label: 'João Pereira · CNH D' })

    await cena.passo('Partida 18:00 e retorno 22:40')
    const horarios = page.locator('input[type=time]')
    await horarios.nth(0).fill('18:00')
    await horarios.nth(1).fill('22:40')
    await page
      .getByPlaceholder(/Pontos de parada/)
      .pressSequentially('Saída da Praça Dr. Gama, parada no Terminal Rodoviário de Birigui.', DIGITACAO)
    await cena.evidencia('formulario-rota')

    await cena.passo('Salvando a rota')
    await page.getByRole('button', { name: 'Salvar rota' }).click()
    await esperarToast(page, 'Rota cadastrada.')

    await cena.passo('Conferindo: R07 ativa, com motorista, veículo e horários')
    await page.getByPlaceholder(/Buscar código/).pressSequentially('UniSALESIANO', DIGITACAO)
    const card = page.locator('div', { has: page.getByText('Birigui → UniSALESIANO') }).filter({
      has: page.getByRole('button', { name: 'Editar' }),
    }).last()
    for (const texto of ['R07', 'ATIVA', 'João Pereira', 'GTP1E23', '18:00', '22:40', 'UniSALESIANO Araçatuba', '0/28'])
      await expect(card).toContainText(texto, { ignoreCase: true })
    await cena.evidencia('rota-na-lista')
  })

  await cena.passo('Teste 1 concluído: universidade e rota cadastradas')
  await cena.fechar()
})
