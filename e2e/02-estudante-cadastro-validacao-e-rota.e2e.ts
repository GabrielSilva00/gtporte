/**
 * Teste 2 — Do cadastro do estudante até a rota com QR Code
 * (RF01, RF02, RF03, RF09, RF11, RF13).
 *
 * 1. No app do estudante (celular), a aluna cria a conta em 4 passos:
 *    dados pessoais, dados acadêmicos com a grade de aulas, os quatro
 *    documentos e o acesso. O app volta ao login e, ao entrar, mostra o
 *    cadastro em análise.
 * 2. No painel, a secretaria aprova os documentos e executa a
 *    distribuição automática: a aluna cai na rota R07, compatível com a
 *    grade dela.
 * 3. De volta ao app, a rota do dia aparece e a confirmação da ida gera o
 *    QR Code de embarque.
 */
import { expect, test } from '@playwright/test'
import path from 'node:path'
import { DIGITACAO, CONTA, abrirCena, entrarComoEstudante, entrarNoPainel, esperarToast } from './apoio'

const ARQUIVOS = path.join(import.meta.dirname, 'arquivos')
const DIAS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

test('Teste 2: estudante se cadastra, secretaria valida e aloca, estudante vê a rota e o QR Code', async ({
  browser,
}, info) => {
  await test.step('Estudante cria a conta e envia os documentos', async () => {
    const cena = await abrirCena(browser, info, 'estudante', 'App do estudante')
    const { page } = cena

    await cena.passo('Estudante: "Criar conta de estudante"')
    await page.getByRole('button', { name: 'Criar conta de estudante' }).click()

    await cena.passo('Passo 1 de 4: dados pessoais')
    await page.locator('input').first().pressSequentially('Ana Beatriz Moreira', DIGITACAO)
    await page.getByPlaceholder('000.000.000-00').pressSequentially('52998224725', DIGITACAO)
    await page.locator('input[type=date]').fill('2004-03-15')
    await page.getByPlaceholder(/\(18\) 9/).pressSequentially('18997001122', DIGITACAO)
    await page.locator('select').first().selectOption({ label: 'Birigui/SP' })
    await page.getByPlaceholder('Rua, número, bairro').pressSequentially('Rua Siqueira Campos, 410, Centro', DIGITACAO)
    await cena.evidencia('passo1-dados-pessoais')
    await page.getByRole('button', { name: 'Continuar' }).click()

    await cena.passo('Passo 2 de 4: universidade, curso e grade de aulas')
    await expect(page.getByText('Passo 2 de 4.')).toBeVisible()
    await page.locator('select').nth(1).selectOption({ label: 'UniSALESIANO Araçatuba' })
    await page.getByPlaceholder('Direito').pressSequentially('Engenharia de Software', DIGITACAO)
    await page.locator('select').nth(3).selectOption({ label: '5º semestre' })
    await cena.passo('Aulas das 19:00 às 22:30, de segunda a sábado')
    for (const dia of DIAS) await page.getByText(dia, { exact: true }).click()
    const horarios = page.locator('input[type=time]')
    await expect(horarios).toHaveCount(DIAS.length * 2)
    for (let i = 0; i < DIAS.length; i++) {
      await horarios.nth(i * 2).fill('19:00')
      await horarios.nth(i * 2 + 1).fill('22:30')
    }
    await cena.evidencia('passo2-grade')
    await page.getByRole('button', { name: 'Continuar' }).click()

    await cena.passo('Passo 3 de 4: anexando RG, CPF, matrícula e residência (PDF)')
    await expect(page.getByText('Passo 3 de 4.')).toBeVisible()
    const anexos = page.locator('input[type=file]')
    for (const [i, arq] of ['rg.pdf', 'cpf.pdf', 'matricula.pdf', 'residencia.pdf'].entries())
      await anexos.nth(i).setInputFiles(path.join(ARQUIVOS, arq))
    await expect(page.getByText('4 de 4 anexado(s). Faltam 0.')).toBeVisible()
    await cena.evidencia('passo3-documentos')
    await page.getByRole('button', { name: 'Continuar' }).click()

    await cena.passo('Passo 4 de 4: e-mail e senha forte')
    await page.getByPlaceholder('seu@email.com').pressSequentially(CONTA.estudante.email, DIGITACAO)
    const senhas = page.locator('input[type=password]')
    await senhas.nth(0).pressSequentially(CONTA.estudante.senha, DIGITACAO)
    await senhas.nth(1).pressSequentially(CONTA.estudante.senha, DIGITACAO)
    await page.getByRole('button', { name: 'Criar conta' }).click()

    await cena.passo('Conta criada: o app volta ao login com o e-mail preenchido')
    await expect(page.getByPlaceholder('seu@email.com')).toHaveValue(CONTA.estudante.email, { timeout: 20_000 })
    await cena.evidencia('volta-ao-login')

    await entrarComoEstudante(cena)
    await cena.passo('Cadastro na fila: "Documentação em análise", rota bloqueada')
    await expect(page.getByText('Documentação em análise')).toBeVisible()
    await expect(page.getByText('Liberado após a validação')).toBeVisible()
    await cena.evidencia('cadastro-em-analise')
    await cena.fechar()
  })

  await test.step('Secretaria valida os documentos e distribui os estudantes', async () => {
    const cena = await abrirCena(browser, info, 'painel', 'Painel da secretaria')
    const { page } = cena
    await entrarNoPainel(cena)

    await cena.passo('Abrindo Administração > Documentos (pendentes)')
    await page.getByRole('link', { name: /^Documentos/ }).click()
    await page.getByText('Ana Beatriz Moreira').click()
    await cena.passo('Os quatro PDFs da Ana estão pendentes')
    await expect(page.getByText(/^pendente$/i)).toHaveCount(4)
    await cena.evidencia('documentos-pendentes')

    await cena.passo('Aprovando todos os documentos')
    await page.getByRole('button', { name: 'Aprovar tudo' }).click()
    await esperarToast(page, 'Todos os documentos aprovados.')
    await expect(page.getByText(/^aprovado$/i)).toHaveCount(4)
    await cena.evidencia('documentos-aprovados')
    await page.getByText('Fechar', { exact: true }).click()

    await cena.passo('Abrindo Operação > Alocação')
    await page.getByRole('link', { name: 'Alocação', exact: true }).click()
    await cena.passo('Executando a distribuição automática pela grade de aulas')
    await page.getByRole('button', { name: 'Executar alocação' }).click()
    await esperarToast(page, /Distribuição concluída/)

    await cena.passo('Conferindo: a R07 recebeu 1 estudante (1/28)')
    const r07 = page.locator('div', { has: page.getByText('Birigui → UniSALESIANO') }).filter({
      hasText: 'restam',
    }).last()
    await expect(r07).toContainText('1/28')
    await expect(r07).toContainText('restam 27')
    await r07.scrollIntoViewIfNeeded()
    await cena.evidencia('alocacao-r07')
    await cena.fechar()
  })

  await test.step('Estudante vê a rota do dia e o QR Code de embarque', async () => {
    const cena = await abrirCena(browser, info, 'estudante', 'App do estudante')
    const { page } = cena
    await entrarComoEstudante(cena)

    await cena.passo('A rota do dia aparece na tela inicial')
    await expect(page.getByText('R07 · Birigui → UniSALESIANO')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('18:00 / 22:40')).toBeVisible()
    await cena.evidencia('rota-na-inicial')

    await cena.passo('Abrindo "Minha Rota": a semana, com hoje destacado')
    await page.getByText('Ver detalhes da rota').click()
    const hoje = page.getByRole('button', { name: /Hoje/ }).filter({ hasText: 'R07' })
    await expect(hoje).toBeVisible()
    await cena.evidencia('rotas-da-semana')
    await hoje.click()

    await cena.passo('Detalhe: motorista João Pereira e veículo GTP1E23')
    await expect(page.getByText('João Pereira')).toBeVisible()
    await expect(page.getByText(/GTP1E23/)).toBeVisible()

    await cena.passo('Confirmando a ida: o app mostra o QR Code de embarque')
    await page.getByRole('button', { name: /Confirmar Ida/i }).click()
    await esperarToast(page, 'Presença confirmada!')
    await expect(page.getByText('Ida confirmada').first()).toBeVisible()
    await expect(page.getByText('Mostre este código ao motorista no embarque.')).toBeVisible()
    await expect(page.locator('canvas, img[src^="data:image"], svg').first()).toBeVisible()
    await cena.evidencia('qr-code')
    await page.waitForTimeout(1500)
    await page.getByText('Fechar', { exact: true }).click()
    await cena.passo('Teste 2 concluído: cadastro validado, rota e QR Code no celular')
    await cena.fechar()
  })
})
