import { describe, expect, it } from 'vitest'
import { proximaParada, type ParadaHorario } from './proximaParada'

const paradas: ParadaHorario[] = [
  { trecho: 'ida', ordem: 1, nome: 'Praça Rui Barbosa', minutos_partida: 0 },
  { trecho: 'ida', ordem: 2, nome: 'UNESP', minutos_partida: 12 },
  { trecho: 'ida', ordem: 3, nome: 'UniSALESIANO', minutos_partida: 25 },
  { trecho: 'volta', ordem: 1, nome: 'UniSALESIANO', minutos_partida: 0 },
  { trecho: 'volta', ordem: 2, nome: 'Praça Rui Barbosa', minutos_partida: 30 },
]
const as = (h: number, m: number) => new Date(2026, 10, 9, h, m)

describe('proximaParada', () => {
  it('sem paradas devolve null', () => {
    expect(proximaParada([], '06:30', '18:10')).toBeNull()
  })

  it('antes da partida, a próxima é a primeira da ida', () => {
    const r = proximaParada(paradas, '06:30', '18:10', as(5, 0))!
    expect(r.trecho).toBe('ida')
    expect(r.proxima).toEqual({ nome: 'Praça Rui Barbosa', hora: '06:30' })
    expect(r.destino).toEqual({ nome: 'UniSALESIANO', hora: '06:55' })
    expect(r.amanha).toBe(false)
  })

  it('no meio da ida, pula as paradas que já passaram', () => {
    const r = proximaParada(paradas, '06:30', '18:10', as(6, 40))!
    expect(r.proxima).toEqual({ nome: 'UNESP', hora: '06:42' })
  })

  it('à tarde, a próxima é a da volta e o destino é o fim da volta', () => {
    const r = proximaParada(paradas, '06:30', '18:10', as(12, 0))!
    expect(r.trecho).toBe('volta')
    expect(r.proxima).toEqual({ nome: 'UniSALESIANO', hora: '18:10' })
    expect(r.destino).toEqual({ nome: 'Praça Rui Barbosa', hora: '18:40' })
  })

  it('depois da última parada, volta para a primeira da ida de amanhã', () => {
    const r = proximaParada(paradas, '06:30', '18:10', as(22, 0))!
    expect(r.amanha).toBe(true)
    expect(r.proxima.nome).toBe('Praça Rui Barbosa')
    expect(r.trecho).toBe('ida')
  })

  it('parada sem minutos usa o horário do trecho', () => {
    const r = proximaParada([{ trecho: 'volta', ordem: 1, nome: 'Campus', minutos_partida: null }], '06:30', '18:10', as(9, 0))!
    expect(r.proxima).toEqual({ nome: 'Campus', hora: '18:10' })
  })
})
