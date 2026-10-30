/**
 * Validações de formato usadas nos formulários do painel. Campo vazio não é
 * inválido aqui — obrigatoriedade é conferida à parte, por quem usa.
 */

const digitos = (valor: string) => valor.replace(/\D/g, '')

/** 11 dígitos, não todos iguais, e os dois dígitos verificadores conferem. */
export function cpfValido(valor: string): boolean {
  const d = digitos(valor)
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  const digito = (ate: number) => {
    let soma = 0
    let peso = ate + 1
    for (let i = 0; i < ate; i++) soma += Number(d[i]) * peso--
    const resto = (soma * 10) % 11
    return resto === 10 ? 0 : resto
  }
  return digito(9) === Number(d[9]) && digito(10) === Number(d[10])
}

export function emailValido(valor: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valor.trim())
}

/** DDD + 8 ou 9 dígitos. */
export function telefoneValido(valor: string): boolean {
  const d = digitos(valor)
  return d.length === 10 || d.length === 11
}

export function cepValido(valor: string): boolean {
  return digitos(valor).length === 8
}

/** Número de registro da CNH: 11 dígitos (os modelos antigos tinham 9). */
export function cnhValida(valor: string): boolean {
  const d = digitos(valor)
  return d.length === 11 || d.length === 9
}

/** Mensagem de erro do formato, ou null se o valor estiver vazio ou certo. */
export function erroDeFormato(tipo: string | undefined, valor: unknown): string | null {
  if (valor === null || valor === undefined || valor === '') return null
  const texto = String(valor)
  switch (tipo) {
    case 'cpf':
      return cpfValido(texto) ? null : 'CPF inválido: confira os números.'
    case 'email':
      return emailValido(texto) ? null : 'E-mail inválido (ex.: nome@exemplo.com).'
    case 'telefone':
      return telefoneValido(texto) ? null : 'Telefone incompleto: DDD + número.'
    case 'cep':
      return cepValido(texto) ? null : 'CEP precisa ter 8 dígitos.'
    default:
      return null
  }
}
