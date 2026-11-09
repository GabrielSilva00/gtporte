import {
  IconeAlocacao,
  IconeDashboard,
  IconeDocumento,
  IconeEngrenagem,
  IconeEquipe,
  IconeEstudante,
  IconeMensagem,
  IconeMotorista,
  IconePino,
  IconePresenca,
  IconeRelatorio,
  IconeRota,
  IconeSolicitacao,
  IconeUniversidade,
  IconeVeiculo,
} from '../components/icons'

export type ChavePagina =
  | 'dashboard'
  | 'alocacao'
  | 'presenca'
  | 'rotas'
  | 'paradas'
  | 'estudantes'
  | 'veiculos'
  | 'motoristas'
  | 'universidades'
  | 'documentos'
  | 'alteracoes'
  | 'relatorios'
  | 'funcionarios'
  | 'solicitacoes'
  | 'mensagens'
  | 'conversas'
  | 'comunicados'
  | 'configuracoes'

export interface Pagina {
  chave: ChavePagina
  rotulo: string
  caminho: string
  categoria: string
  Icone: typeof IconeDashboard
  /** Páginas exclusivas de administrador nunca são liberadas para operadores. */
  somenteAdmin?: boolean
  /**
   * Páginas que dividem a mesma tela, cada uma numa aba. A permissão continua
   * individual (a chave não muda), mas o menu mostra uma entrada só.
   */
  grupo?: GrupoPagina
  /**
   * Fica fora dos grupos do menu, numa entrada própria no fim da lista. A
   * categoria continua valendo para a tela de permissões.
   */
  avulsa?: boolean
  /** Fica no topo do menu, antes dos grupos (Visão geral). */
  topo?: boolean
}

/**
 * Como cada página se comporta no celular. O painel foi feito para o
 * computador: no celular a maior parte vira só consulta, e o que depende de
 * tela grande (relatórios, permissões, configuração) fica indisponível.
 * Páginas fora desta lista funcionam por completo.
 */
export type ModoMovel = 'completo' | 'leitura' | 'indisponivel'

const MODO_MOVEL: Partial<Record<ChavePagina, ModoMovel>> = {
  alocacao: 'leitura',
  presenca: 'leitura',
  rotas: 'leitura',
  paradas: 'leitura',
  estudantes: 'leitura',
  veiculos: 'leitura',
  motoristas: 'leitura',
  universidades: 'leitura',
  comunicados: 'leitura',
  documentos: 'leitura',
  alteracoes: 'leitura',
  relatorios: 'indisponivel',
  funcionarios: 'indisponivel',
  configuracoes: 'indisponivel',
}

export function modoMovel(chave: ChavePagina | undefined): ModoMovel {
  return (chave && MODO_MOVEL[chave]) || 'completo'
}

export type GrupoPagina = 'central-mensagens'

export const GRUPOS: Record<GrupoPagina, { rotulo: string; Icone: typeof IconeDashboard }> = {
  'central-mensagens': { rotulo: 'Central de mensagens', Icone: IconeMensagem },
}

/**
 * Fonte única do menu, das rotas protegidas e da tela de permissões (RF20).
 * As chaves espelham paginas_do_sistema() (última versão em
 * 0027_conversas_motivos_geofence.sql) — mexer aqui
 * exige mexer lá também.
 */
export const PAGINAS: Pagina[] = [
  { chave: 'dashboard', rotulo: 'Visão geral', caminho: '/', categoria: 'Operação', Icone: IconeDashboard, topo: true },
  { chave: 'alocacao', rotulo: 'Alocação', caminho: '/alocacao', categoria: 'Operação', Icone: IconeAlocacao },
  { chave: 'presenca', rotulo: 'Presença', caminho: '/presenca', categoria: 'Operação', Icone: IconePresenca },
  { chave: 'rotas', rotulo: 'Rotas', caminho: '/rotas', categoria: 'Operação', Icone: IconeRota },
  { chave: 'paradas', rotulo: 'Pontos de parada', caminho: '/paradas', categoria: 'Operação', Icone: IconePino },

  { chave: 'estudantes', rotulo: 'Estudantes', caminho: '/estudantes', categoria: 'Cadastros', Icone: IconeEstudante },
  { chave: 'veiculos', rotulo: 'Veículos', caminho: '/veiculos', categoria: 'Cadastros', Icone: IconeVeiculo },
  { chave: 'motoristas', rotulo: 'Motoristas', caminho: '/motoristas', categoria: 'Cadastros', Icone: IconeMotorista },
  { chave: 'universidades', rotulo: 'Universidades', caminho: '/universidades', categoria: 'Cadastros', Icone: IconeUniversidade },

  { chave: 'solicitacoes', rotulo: 'Solicitações', caminho: '/solicitacoes', categoria: 'Comunicação', Icone: IconeSolicitacao },
  { chave: 'conversas', rotulo: 'Conversas', caminho: '/conversas', categoria: 'Comunicação', Icone: IconeMensagem, grupo: 'central-mensagens' },
  { chave: 'comunicados', rotulo: 'Comunicados', caminho: '/comunicados', categoria: 'Comunicação', Icone: IconeMensagem, grupo: 'central-mensagens' },
  { chave: 'mensagens', rotulo: 'Mensagens antigas', caminho: '/mensagens', categoria: 'Comunicação', Icone: IconeMensagem, grupo: 'central-mensagens' },

  { chave: 'documentos', rotulo: 'Documentos', caminho: '/documentos', categoria: 'Administração', Icone: IconeDocumento },
  { chave: 'alteracoes', rotulo: 'Alterações cadastrais', caminho: '/alteracoes', categoria: 'Administração', Icone: IconeEstudante },
  { chave: 'relatorios', rotulo: 'Relatórios', caminho: '/relatorios', categoria: 'Administração', Icone: IconeRelatorio },
  { chave: 'funcionarios', rotulo: 'Funcionários', caminho: '/funcionarios', categoria: 'Administração', Icone: IconeEquipe, somenteAdmin: true },
  { chave: 'configuracoes', rotulo: 'Configurações', caminho: '/configuracoes', categoria: 'Administração', Icone: IconeEngrenagem, avulsa: true },
]

/** Ordem em que as categorias aparecem no menu. */
export const CATEGORIAS = [...new Set(PAGINAS.map((p) => p.categoria))]

/** Páginas que o administrador pode liberar para um operador. */
export const PAGINAS_CONCEDIVEIS = PAGINAS.filter((p) => !p.somenteAdmin)

export function paginaPorCaminho(caminho: string): Pagina | undefined {
  return PAGINAS.find((p) => p.caminho === caminho)
}

const normalizar = (t: string) =>
  t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

/**
 * Busca do menu: páginas cujo nome, grupo ou categoria contém o termo
 * (sem diferenciar acentos e maiúsculas). Cada página aparece sozinha,
 * mesmo as que no menu ficam dentro de um grupo.
 */
export function buscarPaginas(termo: string, paginas: Pagina[] = PAGINAS): Pagina[] {
  const t = normalizar(termo)
  if (!t) return []
  return paginas.filter((p) =>
    normalizar(`${p.rotulo} ${p.grupo ? GRUPOS[p.grupo].rotulo : ''} ${p.categoria}`).includes(t),
  )
}
