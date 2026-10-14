import { describe, expect, it } from 'vitest'
import { alocacoesDoDia, diaDaSemana } from './manifesto'

const a = (estudante_id: string, rota_id: string, dia_semana: number | null) => ({
  estudante_id,
  rota_id,
  dia_semana,
})

describe('diaDaSemana', () => {
  it('segue o extract(dow) do Postgres (0 = domingo)', () => {
    expect(diaDaSemana('2026-10-11')).toBe(0) // domingo
    expect(diaDaSemana('2026-10-14')).toBe(3) // quarta
  })
})

describe('alocacoesDoDia', () => {
  it('mantém a alocação genérica quando não há uma do dia', () => {
    expect(alocacoesDoDia([a('e1', 'R1', null)], 'R1', 3)).toHaveLength(1)
  })

  it('a alocação do dia vence a genérica, como no confirmar_presenca', () => {
    const lista = [a('e1', 'R1', null), a('e1', 'R1', 3)]
    expect(alocacoesDoDia(lista, 'R1', 3)).toEqual([a('e1', 'R1', 3)])
  })

  it('tira do manifesto quem, neste dia, viaja em outra rota', () => {
    const lista = [a('e1', 'R1', null), a('e1', 'R2', 3)]
    expect(alocacoesDoDia(lista, 'R1', 3)).toEqual([])
    expect(alocacoesDoDia(lista, 'R2', 3)).toEqual([a('e1', 'R2', 3)])
  })

  it('ignora alocações de outros dias', () => {
    expect(alocacoesDoDia([a('e1', 'R1', 2)], 'R1', 3)).toEqual([])
  })

  it('lista o estudante uma vez só', () => {
    const lista = [a('e1', 'R1', 3), a('e2', 'R1', null)]
    expect(alocacoesDoDia(lista, 'R1', 3)).toHaveLength(2)
  })
})
