import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { PAGINAS, type ChavePagina } from '../lib/paginas'
import { useContadoresNav } from '../hooks/useContadoresNav'
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina'
import { Tabs } from '../components/ui/Tabs'
import Mensagens from './Mensagens'
import Conversas from './Conversas'
import Comunicados from './Comunicados'

type AbaCentral = Extract<ChavePagina, 'mensagens' | 'conversas' | 'comunicados'>

const ABAS: { chave: AbaCentral; rotulo: string; descricao: string }[] = [
  {
    chave: 'conversas',
    rotulo: 'Conversas',
    descricao: 'Converse com estudantes e motoristas pelo chat do aplicativo e acompanhe os grupos das rotas.',
  },
  {
    chave: 'comunicados',
    rotulo: 'Comunicados',
    descricao: 'Avisos da secretaria que aparecem na tela inicial do aplicativo do estudante.',
  },
  {
    chave: 'mensagens',
    rotulo: 'Mensagens antigas',
    descricao: 'Recados do canal antigo (portal web). As conversas novas ficam na aba Conversas.',
  },
]

/**
 * Mensagens, conversas do app e comunicados numa tela só, uma aba para cada.
 * Cada aba continua sendo uma rota (/mensagens, /conversas, /comunicados)
 * com a própria permissão — só aparecem as abas que o usuário pode abrir.
 */
export default function CentralMensagens({ aba }: { aba: AbaCentral }) {
  const navegar = useNavigate()
  const { podeAcessar } = useAuth()
  const { data: contadores } = useContadoresNav()

  const contador: Record<AbaCentral, number | undefined> = {
    mensagens: contadores?.mensagens || undefined,
    conversas: contadores?.conversas || undefined,
    comunicados: undefined,
  }

  // O canal antigo só aparece enquanto ainda houver recado aberto nele
  const abas = ABAS.filter(
    (a) =>
      podeAcessar(a.chave) && (a.chave !== 'mensagens' || aba === 'mensagens' || !!contadores?.mensagens),
  ).map((a) => ({
    chave: a.chave,
    rotulo: a.rotulo,
    contador: contador[a.chave],
  }))
  const atual = ABAS.find((a) => a.chave === aba)!

  function mudar(chave: AbaCentral) {
    const destino = PAGINAS.find((p) => p.chave === chave)
    if (destino) navegar(destino.caminho)
  }

  return (
    <div>
      <CabecalhoPagina
        secao="Comunicação"
        titulo="Central de mensagens"
        descricao={atual.descricao}
        className="mb-4"
      />

      {abas.length > 1 && <Tabs abas={abas} ativa={aba} onMudar={mudar} className="mb-5" />}

      <div key={aba} className="animate-entrada">
        {aba === 'mensagens' && <Mensagens tipo="mensagem" embutida />}
        {aba === 'conversas' && <Conversas embutida />}
        {aba === 'comunicados' && <Comunicados embutida />}
      </div>
    </div>
  )
}
