import { describe, expect, it } from 'vitest'
import { validarSenha, ResultadoValidacao } from '../lib/validarSenha'

// Requisitos: RF01 (cadastro estudante), RF20 (cadastro funcionário)

function esperaValida(r: ResultadoValidacao) {
  expect(r.erros).toEqual([])
  expect(r.valida).toBe(true)
}

function esperaInvalida(r: ResultadoValidacao, qtdErrosMin = 1) {
  expect(r.valida).toBe(false)
  expect(r.erros.length).toBeGreaterThanOrEqual(qtdErrosMin)
}

function esperaErroContendo(r: ResultadoValidacao, trecho: string) {
  expect(r.erros.some(e => e.toLowerCase().includes(trecho.toLowerCase()))).toBe(true)
}

describe('comprimento mínimo (8 caracteres)', () => {
  it('rejeita senha vazia', () => {
    esperaInvalida(validarSenha(''))
  })

  it('rejeita senha com 1 caractere', () => {
    esperaInvalida(validarSenha('A'))
  })

  it('rejeita senha com 7 caracteres (limite inferior)', () => {
    esperaInvalida(validarSenha('Abc1@xx'))
    esperaErroContendo(validarSenha('Abc1@xx'), '8 caracteres')
  })

  it('aceita senha com exatamente 8 caracteres', () => {
    esperaValida(validarSenha('Abc1@xxx'))
  })

  it('aceita senha com 20 caracteres', () => {
    esperaValida(validarSenha('Abcdefg1@xxxxxxxxxxx'))
  })

  it('rejeita senha com apenas espaços', () => {
    esperaInvalida(validarSenha('        '))
  })
})

describe('letra maiúscula', () => {
  it('rejeita senha sem letra maiúscula', () => {
    esperaInvalida(validarSenha('abc1@xxx'))
    esperaErroContendo(validarSenha('abc1@xxx'), 'maiúscula')
  })

  it.each(['Abc1@xxx', 'abC1@xxx', 'abc1@xxX', 'ABC1@xxx'])('aceita "%s"', senha => {
    esperaValida(validarSenha(senha))
  })
})

describe('número', () => {
  it('rejeita senha sem número', () => {
    esperaInvalida(validarSenha('Abcde@xx'))
    esperaErroContendo(validarSenha('Abcde@xx'), 'número')
  })

  it.each(['1Abcde@x', 'Abc1de@x', 'Abcde@x1', 'A123@xxx'])('aceita "%s"', senha => {
    esperaValida(validarSenha(senha))
  })
})

describe('caractere especial', () => {
  it('rejeita senha sem caractere especial', () => {
    esperaInvalida(validarSenha('Abcde1xx'))
    esperaErroContendo(validarSenha('Abcde1xx'), 'especial')
  })

  it.each(['@', '!', '#', '$', '%', '&', '*', '_', '.'])('aceita senha com %s', especial => {
    esperaValida(validarSenha(`Abcde1x${especial}`))
  })
})

describe('combinações inválidas', () => {
  it('rejeita senha curta, sem maiúscula, sem número e sem especial', () => {
    esperaInvalida(validarSenha('abc'), 4)
  })

  it.each(['12345678', 'ABCDEFGH', '!@#$%^&*'])('rejeita "%s"', senha => {
    esperaInvalida(validarSenha(senha))
  })
})

describe('senhas válidas realistas', () => {
  it.each(['Gtporte@2026', 'Senh@123', 'M1nh@Senh4Forte!', 'Tr@nsporte1'])('aceita "%s"', senha => {
    esperaValida(validarSenha(senha))
  })
})

describe('casos limite', () => {
  it('rejeita undefined', () => {
    esperaInvalida(validarSenha(undefined as unknown as string))
  })

  it('rejeita null', () => {
    esperaInvalida(validarSenha(null as unknown as string))
  })

  it('aceita senha com acentos e caractere especial', () => {
    esperaValida(validarSenha('Açaí@123'))
  })
})
