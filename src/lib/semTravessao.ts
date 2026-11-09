/**
 * Troca o travessão " — " por " · " nos textos que vêm do banco (por
 * exemplo, "R-01 — Centro" das conversas e do histórico), sem precisar
 * recriar as funções SQL que montam esses rótulos.
 */
export function semTravessao<T>(valor: T): T {
  if (typeof valor === 'string') return valor.replace(/ — /g, ' · ') as T
  if (Array.isArray(valor)) return valor.map(semTravessao) as T
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(
      Object.entries(valor as Record<string, unknown>).map(([k, v]) => [k, semTravessao(v)]),
    ) as T
  }
  return valor
}
