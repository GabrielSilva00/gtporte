export type TipoCampo =
  | 'texto'
  | 'data'
  | 'numero'
  | 'moeda'
  | 'booleano'
  | 'select'
  | 'textarea'
  | 'cep'
  | 'cpf'
  | 'cnpj'
  | 'telefone'
  | 'email'

export interface DefinicaoCampo {
  chave: string
  rotulo: string
  tipo?: TipoCampo
  opcoes?: { valor: string; rotulo: string }[]
  ajuda?: string
  placeholder?: string
  /** Legado: 2 = linha inteira. Prefira `largura`. */
  colSpan?: 1 | 2
  /**
   * Colunas ocupadas na grade de 4 (GradeCampos). Sem isso a largura vem do
   * tipo: dados curtos (CPF, CEP, data, telefone, número) ocupam 1 coluna,
   * texto e listas 2, texto longo a linha inteira.
   */
  largura?: 1 | 2 | 3 | 4
  obrigatorio?: boolean
}

interface Props {
  campo: DefinicaoCampo
  valor: unknown
  onMudar: (chave: string, valor: unknown) => void
  somenteLeitura?: boolean
  /** Mensagem de erro: borda vermelha e o texto abaixo do campo. */
  erro?: string | null
}

/** Máscaras leves: formatam enquanto digita, sem travar a edição. */
const MASCARAS: Partial<Record<TipoCampo, (v: string) => string>> = {
  cep: (v) => digitos(v, 8).replace(/^(\d{5})(\d)/, '$1-$2'),
  cpf: (v) =>
    digitos(v, 11)
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2'),
  cnpj: (v) =>
    digitos(v, 14)
      .replace(/^(\d{2})(\d)/, '$1.$2')
      .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1/$2')
      .replace(/(\d{4})(\d{1,2})$/, '$1-$2'),
  telefone: (v) =>
    digitos(v, 11)
      .replace(/^(\d{2})(\d)/, '($1) $2')
      .replace(/(\d{4,5})(\d{4})$/, '$1-$2'),
}

function digitos(valor: string, max: number) {
  return valor.replace(/\D/g, '').slice(0, max)
}

/**
 * Renderiza um campo a partir da sua definição. Existe para que telas com
 * dezenas de campos (motorista, organização) sejam descritas como dados
 * em vez de JSX repetido.
 */
const TIPOS_CURTOS: TipoCampo[] = ['data', 'numero', 'moeda', 'cep', 'cpf', 'cnpj', 'telefone']

const SPAN: Record<1 | 2 | 3 | 4, string> = {
  1: 'sm:col-span-1',
  2: 'sm:col-span-2',
  3: 'sm:col-span-3',
  4: 'sm:col-span-4',
}

function larguraDoCampo(campo: DefinicaoCampo, tipo: TipoCampo): 1 | 2 | 3 | 4 {
  if (campo.largura) return campo.largura
  if (campo.colSpan === 2 || tipo === 'textarea') return 4
  if (TIPOS_CURTOS.includes(tipo)) return 1
  return 2
}

export function Campo({ campo, valor, onMudar, somenteLeitura, erro }: Props) {
  const tipo = campo.tipo ?? 'texto'
  const span = SPAN[larguraDoCampo(campo, tipo)]

  if (tipo === 'booleano') {
    return (
      <label className={`flex items-start gap-2.5 rounded-field border border-edge p-3 ${span}`}>
        <input
          type="checkbox"
          checked={valor === true}
          disabled={somenteLeitura}
          onChange={(e) => onMudar(campo.chave, e.target.checked)}
          className="mt-0.5 h-3.5 w-3.5 accent-primary"
        />
        <span>
          <span className="block text-[13px] text-ink">{campo.rotulo}</span>
          {campo.ajuda && <span className="mt-0.5 block text-[11.5px] text-muted">{campo.ajuda}</span>}
        </span>
      </label>
    )
  }

  return (
    <label className={`${span} ${erro ? 'campo-com-erro' : ''}`}>
      <span className="field-label">
        {campo.rotulo}
        {campo.obrigatorio && <span className="ml-0.5 text-danger">*</span>}
      </span>
      {controle(tipo, campo, valor, onMudar, somenteLeitura)}
      {erro ? (
        <span className="mt-1 block text-[11.5px] text-danger">{erro}</span>
      ) : (
        campo.ajuda && <span className="mt-1 block text-[11.5px] text-muted">{campo.ajuda}</span>
      )}
    </label>
  )
}

function controle(
  tipo: TipoCampo,
  campo: DefinicaoCampo,
  valor: unknown,
  onMudar: (chave: string, valor: unknown) => void,
  somenteLeitura?: boolean,
) {
  const texto = valor === null || valor === undefined ? '' : String(valor)

  if (tipo === 'select') {
    return (
      <select
        className="field"
        value={texto}
        disabled={somenteLeitura}
        onChange={(e) => onMudar(campo.chave, e.target.value || null)}
      >
        <option value="">Não informado</option>
        {(campo.opcoes ?? []).map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.rotulo}
          </option>
        ))}
      </select>
    )
  }

  if (tipo === 'textarea') {
    return (
      <textarea
        className="field resize-y"
        rows={3}
        value={texto}
        disabled={somenteLeitura}
        placeholder={campo.placeholder}
        onChange={(e) => onMudar(campo.chave, e.target.value || null)}
      />
    )
  }

  const mascara = MASCARAS[tipo]
  const htmlType = tipo === 'data' ? 'date' : tipo === 'numero' || tipo === 'moeda' ? 'number' : tipo === 'email' ? 'email' : 'text'

  return (
    <input
      className="field"
      type={htmlType}
      step={tipo === 'moeda' ? '0.01' : undefined}
      inputMode={mascara ? 'numeric' : undefined}
      value={texto}
      disabled={somenteLeitura}
      placeholder={campo.placeholder}
      onChange={(e) => {
        const bruto = mascara ? mascara(e.target.value) : e.target.value
        if (htmlType === 'number') {
          onMudar(campo.chave, bruto === '' ? null : Number(bruto))
        } else {
          onMudar(campo.chave, bruto === '' ? null : bruto)
        }
      }}
    />
  )
}

/**
 * Grade de 4 colunas para blocos de campos; cada Campo escolhe a própria
 * largura pelo tipo de dado, para campo curto não ocupar a linha toda.
 */
export function GradeCampos({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-4">{children}</div>
}
