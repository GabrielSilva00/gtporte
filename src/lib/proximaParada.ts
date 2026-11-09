/** Parada de uma rota, como vem de parada_rota. */
export interface ParadaHorario {
  trecho: 'ida' | 'volta'
  ordem: number
  nome: string
  /** Minutos depois da partida do trecho (ida: horário de partida; volta: horário de retorno). */
  minutos_partida: number | null
}

export interface PontoPrevisto {
  nome: string
  /** Horário previsto, "HH:MM". */
  hora: string
}

export interface ProximaParada {
  trecho: 'ida' | 'volta'
  proxima: PontoPrevisto
  /** Última parada do mesmo trecho. */
  destino: PontoPrevisto
  /** true quando as paradas de hoje já passaram e a próxima é a primeira de amanhã. */
  amanha: boolean
}

const paraMinutos = (h: string) => {
  const [hh, mm] = h.split(':').map(Number)
  return (hh || 0) * 60 + (mm || 0)
}

const paraHora = (min: number) => {
  const m = ((min % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/**
 * Próxima parada da rota pelo relógio: cada parada tem o horário previsto
 * (partida do trecho + minutos_partida). Fica a primeira que ainda não
 * passou; se todas já passaram, a primeira da ida de amanhã.
 * Sem paradas cadastradas, devolve null.
 */
export function proximaParada(
  paradas: ParadaHorario[],
  partida: string,
  retorno: string,
  agora: Date = new Date(),
): ProximaParada | null {
  if (paradas.length === 0) return null
  const base = { ida: paraMinutos(partida), volta: paraMinutos(retorno) }
  const previstas = paradas
    .map((p) => ({ ...p, min: base[p.trecho] + (p.minutos_partida ?? 0) }))
    .sort((a, b) => a.min - b.min || (a.trecho === b.trecho ? a.ordem - b.ordem : a.trecho === 'ida' ? -1 : 1))
  const agoraMin = agora.getHours() * 60 + agora.getMinutes()

  let proxima = previstas.find((p) => p.min >= agoraMin)
  let amanha = false
  if (!proxima) {
    amanha = true
    const daIda = previstas.filter((p) => p.trecho === 'ida')
    proxima = (daIda.length ? daIda : previstas)[0]
  }
  const doTrecho = previstas.filter((p) => p.trecho === proxima!.trecho)
  const ultima = doTrecho.reduce((a, b) => (b.ordem > a.ordem ? b : a))
  return {
    trecho: proxima.trecho,
    proxima: { nome: proxima.nome, hora: paraHora(proxima.min) },
    destino: { nome: ultima.nome, hora: paraHora(ultima.min) },
    amanha,
  }
}
