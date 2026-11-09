import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { mensagemErro, supabase } from '../lib/supabase'
import { Modal } from './ui/Modal'
import { Tabs } from './ui/Tabs'
import { CarregandoTabela } from './ui/Estados'
import { useToast } from './ui/Toast'
import { IconeBusca, IconeEnviar } from './icons'

type Publico = 'estudante' | 'motorista'

interface Pessoa {
  id: string
  nome: string
  /** Linha secundária: prontuário e universidade, ou a situação do motorista. */
  detalhe: string
  /** Rotas em que viaja (estudante) ou que dirige (motorista). */
  rotas: string[]
}

interface Rota {
  id: string
  codigo: string
  nome: string
  motorista_id: string | null
}

const ROTULO_STATUS_MOTORISTA: Record<string, string> = {
  em_rota: 'em rota',
  aguardando: 'aguardando',
  folga: 'de folga',
  inativo: 'inativo',
}

/**
 * A secretaria escreve para um ou vários estudantes e motoristas. A
 * mensagem entra no chat de cada um (uma conversa por pessoa, 0031) e
 * chega como notificação no aplicativo.
 */
export function MensagemDireta({
  aberto,
  onFechar,
  publicoInicial = 'estudante',
}: {
  aberto: boolean
  onFechar: () => void
  publicoInicial?: Publico
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const [publico, setPublico] = useState<Publico>('estudante')
  const [busca, setBusca] = useState('')
  const [rotaFiltro, setRotaFiltro] = useState('')
  const [estudantes, setEstudantes] = useState<Set<string>>(new Set())
  const [motoristas, setMotoristas] = useState<Set<string>>(new Set())
  const [assunto, setAssunto] = useState('')
  const [texto, setTexto] = useState('')
  useEffect(() => {
    if (aberto) setPublico(publicoInicial)
  }, [aberto, publicoInicial])

  const { data, isLoading } = useQuery({
    queryKey: ['destinatarios-mensagem-direta'],
    enabled: aberto,
    queryFn: async () => {
      const [est, mot, rot, aloc] = await Promise.all([
        supabase
          .from('estudante')
          .select('id, nome, prontuario, universidade:universidade_id (nome)')
          .eq('ativo', true)
          .order('nome'),
        supabase.from('motorista').select('id, nome, status').eq('ativo', true).order('nome'),
        supabase
          .from('rota')
          .select('id, codigo, nome, motorista_id')
          .neq('status', 'inativa')
          .order('codigo'),
        supabase
          .from('alocacao_estudante')
          .select('estudante_id, rota_id')
          .eq('ativa', true)
          .eq('situacao', 'alocado'),
      ])
      const erro = est.error ?? mot.error ?? rot.error ?? aloc.error
      if (erro) throw erro

      const rotas = (rot.data ?? []) as Rota[]
      // Um estudante pode estar em rotas diferentes conforme o dia (0022)
      const rotasDoAluno = new Map<string, Set<string>>()
      for (const a of (aloc.data ?? []) as { estudante_id: string; rota_id: string | null }[]) {
        if (!a.rota_id) continue
        const s = rotasDoAluno.get(a.estudante_id) ?? new Set<string>()
        s.add(a.rota_id)
        rotasDoAluno.set(a.estudante_id, s)
      }

      const listaEstudantes: Pessoa[] = (
        (est.data ?? []) as unknown as {
          id: string
          nome: string
          prontuario: string | null
          universidade: { nome: string } | null
        }[]
      ).map((e) => ({
        id: e.id,
        nome: e.nome,
        detalhe: [e.prontuario, e.universidade?.nome].filter(Boolean).join(' · '),
        rotas: [...(rotasDoAluno.get(e.id) ?? [])],
      }))

      const listaMotoristas: Pessoa[] = (
        (mot.data ?? []) as { id: string; nome: string; status: string }[]
      ).map((m) => {
        const dele = rotas.filter((r) => r.motorista_id === m.id)
        return {
          id: m.id,
          nome: m.nome,
          detalhe: [ROTULO_STATUS_MOTORISTA[m.status] ?? m.status, dele.map((r) => r.codigo).join(', ')]
            .filter(Boolean)
            .join(' · '),
          rotas: dele.map((r) => r.id),
        }
      })

      return { estudantes: listaEstudantes, motoristas: listaMotoristas, rotas }
    },
  })

  const selecionados = publico === 'estudante' ? estudantes : motoristas
  const setSelecionados = publico === 'estudante' ? setEstudantes : setMotoristas

  const visiveis = useMemo(() => {
    const lista = (publico === 'estudante' ? data?.estudantes : data?.motoristas) ?? []
    const termo = busca.trim().toLowerCase()
    return lista.filter(
      (p) =>
        (!rotaFiltro || p.rotas.includes(rotaFiltro)) &&
        (!termo || p.nome.toLowerCase().includes(termo) || p.detalhe.toLowerCase().includes(termo)),
    )
  }, [data, publico, busca, rotaFiltro])

  const todosVisiveisMarcados = visiveis.length > 0 && visiveis.every((p) => selecionados.has(p.id))

  function alternar(id: string) {
    setSelecionados((atual) => {
      const novo = new Set(atual)
      if (novo.has(id)) novo.delete(id)
      else novo.add(id)
      return novo
    })
  }

  function marcarVisiveis() {
    setSelecionados((atual) => {
      const novo = new Set(atual)
      for (const p of visiveis) {
        if (todosVisiveisMarcados) novo.delete(p.id)
        else novo.add(p.id)
      }
      return novo
    })
  }

  function fechar() {
    setBusca('')
    setRotaFiltro('')
    setEstudantes(new Set())
    setMotoristas(new Set())
    setAssunto('')
    setTexto('')
    setPublico('estudante')
    onFechar()
  }

  const total = estudantes.size + motoristas.size

  const enviar = useMutation({
    mutationFn: async () => {
      const { data: enviadas, error } = await supabase.rpc('enviar_mensagem_direta', {
        p_estudante_ids: [...estudantes],
        p_motorista_ids: [...motoristas],
        p_assunto: assunto.trim() || null,
        p_mensagem: texto.trim(),
      })
      if (error) throw error
      return (enviadas as number) ?? total
    },
    onSuccess: (enviadas) => {
      qc.invalidateQueries({ queryKey: ['conversas-atendimento'] })
      qc.invalidateQueries({ queryKey: ['conversa-mensagens'] })
      toast.sucesso(
        enviadas === 1
          ? 'Mensagem enviada para o chat de 1 pessoa.'
          : `Mensagem enviada para o chat de ${enviadas} pessoas.`,
      )
      fechar()
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  const resumo = [
    estudantes.size > 0 && `${estudantes.size} estudante${estudantes.size > 1 ? 's' : ''}`,
    motoristas.size > 0 && `${motoristas.size} motorista${motoristas.size > 1 ? 's' : ''}`,
  ]
    .filter(Boolean)
    .join(' e ')

  return (
    <Modal
      aberto={aberto}
      titulo="Nova mensagem"
      descricao="Vai direto para o chat de cada pessoa escolhida no aplicativo, com notificação."
      largura={760}
      onFechar={fechar}
      rodape={
        <>
          <span className="mr-auto self-center text-[12px] text-muted">
            {total === 0 ? 'Nenhum destinatário escolhido' : `Para ${resumo}`}
          </span>
          <button onClick={fechar} className="btn-ghost px-3.5 py-2 text-[12.5px]">
            Cancelar
          </button>
          <button
            onClick={() => enviar.mutate()}
            disabled={total === 0 || !texto.trim() || enviar.isPending}
            className="btn-primary px-3.5 py-2 text-[12.5px]"
          >
            <IconeEnviar size={14} />
            {enviar.isPending ? 'Enviando…' : 'Enviar'}
          </button>
        </>
      }
    >
      <Tabs
        variante="pilulas"
        abas={[
          { chave: 'estudante', rotulo: 'Estudantes', contador: estudantes.size || undefined },
          { chave: 'motorista', rotulo: 'Motoristas', contador: motoristas.size || undefined },
        ]}
        ativa={publico}
        onMudar={(p) => {
          setPublico(p)
          setBusca('')
        }}
      />

      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-soft">
            <IconeBusca size={14} />
          </span>
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder={publico === 'estudante' ? 'Nome, prontuário ou universidade' : 'Nome do motorista'}
            className="field pl-9"
          />
        </div>
        <select
          value={rotaFiltro}
          onChange={(e) => setRotaFiltro(e.target.value)}
          className="field sm:w-[220px]"
          aria-label="Filtrar por rota"
        >
          <option value="">Todas as rotas</option>
          {data?.rotas.map((r) => (
            <option key={r.id} value={r.id}>
              {r.codigo} · {r.nome}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-2 flex items-center justify-between text-[12px] text-muted">
        <span>
          {visiveis.length} {publico === 'estudante' ? 'estudante(s)' : 'motorista(s)'}
          {selecionados.size > 0 && ` · ${selecionados.size} marcado(s)`}
        </span>
        <div className="flex gap-3">
          {selecionados.size > 0 && (
            <button onClick={() => setSelecionados(new Set())} className="hover:text-ink">
              Limpar
            </button>
          )}
          <button
            onClick={marcarVisiveis}
            disabled={visiveis.length === 0}
            className="font-medium text-primary hover:underline disabled:opacity-40"
          >
            {todosVisiveisMarcados ? 'Desmarcar os listados' : 'Marcar todos os listados'}
          </button>
        </div>
      </div>

      <div className="mt-1.5 max-h-[260px] overflow-y-auto rounded-field border border-edge p-1.5">
        {isLoading ? (
          <CarregandoTabela linhas={4} />
        ) : visiveis.length === 0 ? (
          <p className="py-6 text-center text-[12.5px] text-soft">Ninguém encontrado.</p>
        ) : (
          visiveis.map((p) => (
            <label
              key={p.id}
              className="flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2 py-1.5 hover:bg-tint"
            >
              <input
                type="checkbox"
                checked={selecionados.has(p.id)}
                onChange={() => alternar(p.id)}
                className="h-3.5 w-3.5 shrink-0 accent-primary"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px]">{p.nome}</span>
                {p.detalhe && (
                  <span className="block truncate text-[11px] text-soft">{p.detalhe}</span>
                )}
              </span>
            </label>
          ))
        )}
      </div>

      <div className="mt-4 grid gap-3">
        <div>
          <label className="field-label" htmlFor="md-assunto">
            Assunto
          </label>
          <input
            id="md-assunto"
            value={assunto}
            onChange={(e) => setAssunto(e.target.value)}
            maxLength={80}
            placeholder="Mensagem da secretaria"
            className="field"
          />
        </div>
        <div>
          <label className="field-label" htmlFor="md-texto">
            Mensagem
          </label>
          <textarea
            id="md-texto"
            rows={4}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Escreva a mensagem…"
            className="field resize-none"
          />
        </div>
      </div>
    </Modal>
  )
}
