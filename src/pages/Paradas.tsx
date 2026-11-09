import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { mensagemErro, supabase } from '../lib/supabase'
import { useUniversidades } from '../hooks/useCadastros'
import { Modal } from '../components/ui/Modal'
import { Tabs } from '../components/ui/Tabs'
import { MapaPonto } from '../components/MapaPonto'
import { MapaParadas } from '../components/MapaParadas'
import { CarregandoCards, ErroCarregamento, Vazio } from '../components/ui/Estados'
import { useToast } from '../components/ui/Toast'
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina'
import { IconeAlerta, IconeChevron, IconeMais, IconePino } from '../components/icons'

interface Parada {
  id: string
  rota_id: string
  ordem: number
  nome: string
  endereco: string | null
  latitude: number | null
  longitude: number | null
  universidade_id: string | null
  minutos_partida: number | null
  ativo: boolean
  /** Ida e volta têm listas próprias (0034). */
  trecho: Trecho
}

type Trecho = 'ida' | 'volta'

interface Rota {
  id: string
  codigo: string
  nome: string
}

const VAZIO = {
  nome: '',
  endereco: '',
  latitude: null as number | null,
  longitude: null as number | null,
  universidade_id: '',
  minutos_partida: '',
}

/**
 * Pontos de parada da rota (migration 0023).
 *
 * O trajeto não existia no sistema: havia apenas a posição crua do
 * veículo em localizacao_rota. Sem as paradas, o mapa do aplicativo do
 * estudante não tem o que desenhar além do ponto do ônibus, e o aluno
 * não sabe onde embarcar.
 */
export default function Paradas() {
  const qc = useQueryClient()
  const toast = useToast()
  const { data: universidades } = useUniversidades()
  const [rotaId, setRotaId] = useState('')
  const [trecho, setTrecho] = useState<Trecho>('ida')
  const [modal, setModal] = useState(false)
  const [editando, setEditando] = useState<Parada | null>(null)
  const [form, setForm] = useState(VAZIO)

  const { data: rotas } = useQuery({
    queryKey: ['rotas-paradas'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('rota')
        .select('id,codigo,nome')
        .neq('status', 'inativa')
        .order('codigo')
      if (error) throw error
      return data as Rota[]
    },
  })

  // Primeira rota assim que a lista chega, para a tela não abrir vazia.
  useEffect(() => {
    if (!rotaId && rotas && rotas.length > 0) setRotaId(rotas[0].id)
  }, [rotas, rotaId])

  const { data: todasParadas, isLoading, error } = useQuery({
    queryKey: ['paradas', rotaId],
    enabled: !!rotaId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('parada_rota')
        .select('*')
        .eq('rota_id', rotaId)
        .order('ordem')
      if (error) throw error
      return (data as Parada[]).map((p) => ({ ...p, trecho: p.trecho ?? 'ida' }))
    },
  })
  const paradas = useMemo(
    () => todasParadas?.filter((p) => p.trecho === trecho),
    [todasParadas, trecho],
  )
  const qtdIda = todasParadas?.filter((p) => p.trecho === 'ida').length ?? 0
  const qtdVolta = todasParadas?.filter((p) => p.trecho === 'volta').length ?? 0

  const salvar = useMutation({
    mutationFn: async () => {
      const payload = {
        rota_id: rotaId,
        nome: form.nome.trim(),
        endereco: form.endereco.trim() || null,
        latitude: form.latitude,
        longitude: form.longitude,
        universidade_id: form.universidade_id || null,
        minutos_partida: form.minutos_partida ? Number(form.minutos_partida) : null,
      }
      if (editando) {
        const { error } = await supabase.from('parada_rota').update(payload).eq('id', editando.id)
        if (error) throw error
      } else {
        // A ordem segue a sequência atual; reordenar é feito pelas setas.
        const proxima = Math.max(0, ...(paradas ?? []).map((p) => p.ordem)) + 1
        const { error } = await supabase
          .from('parada_rota')
          .insert({ ...payload, trecho, ordem: proxima })
        if (error) throw error
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['paradas', rotaId] })
      toast.sucesso(editando ? 'Parada atualizada.' : 'Parada adicionada.')
      setModal(false)
      setEditando(null)
      setForm(VAZIO)
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  /** A volta costuma ser a ida ao contrário: copia e inverte a ordem. */
  const copiarDaIda = useMutation({
    mutationFn: async () => {
      const ida = (todasParadas ?? []).filter((p) => p.trecho === 'ida')
      const linhas = [...ida].reverse().map((p, i) => ({
        rota_id: rotaId,
        trecho: 'volta',
        ordem: i + 1,
        nome: p.nome,
        endereco: p.endereco,
        latitude: p.latitude,
        longitude: p.longitude,
        universidade_id: p.universidade_id,
        minutos_partida: null,
      }))
      const { error } = await supabase.from('parada_rota').insert(linhas)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['paradas', rotaId] })
      toast.sucesso('Paradas da ida copiadas para a volta, em ordem inversa.')
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  const remover = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('parada_rota').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['paradas', rotaId] })
      toast.sucesso('Parada removida.')
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  /** Troca a ordem com a parada vizinha. */
  const mover = useMutation({
    mutationFn: async ({ id, direcao }: { id: string; direcao: -1 | 1 }) => {
      if (!paradas) return
      const i = paradas.findIndex((p) => p.id === id)
      const j = i + direcao
      if (i < 0 || j < 0 || j >= paradas.length) return
      const a = paradas[i]
      const b = paradas[j]
      // Passo pelo valor negativo evita colidir com o unique (rota_id, ordem).
      await supabase.from('parada_rota').update({ ordem: -1 }).eq('id', a.id)
      await supabase.from('parada_rota').update({ ordem: a.ordem }).eq('id', b.id)
      const { error } = await supabase.from('parada_rota').update({ ordem: b.ordem }).eq('id', a.id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['paradas', rotaId] }),
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  const abrirNovo = () => {
    setEditando(null)
    setForm(VAZIO)
    setModal(true)
  }

  const abrirEdicao = (p: Parada) => {
    setEditando(p)
    setForm({
      nome: p.nome,
      endereco: p.endereco ?? '',
      latitude: p.latitude,
      longitude: p.longitude,
      universidade_id: p.universidade_id ?? '',
      minutos_partida: p.minutos_partida?.toString() ?? '',
    })
    setModal(true)
  }

  const semCoordenada = (paradas ?? []).filter((p) => p.latitude === null || p.longitude === null)
  const valido = form.nome.trim().length > 1

  const rotaAtual = rotas?.find((r) => r.id === rotaId)

  /** Escolher a universidade traz o local do campus do cadastro dela. */
  function escolherUniversidade(id: string) {
    const u = universidades?.find((x) => x.id === id)
    setForm((f) => ({
      ...f,
      universidade_id: id,
      nome: f.nome.trim() || !u ? f.nome : u.nome,
      endereco:
        f.endereco.trim() || !u
          ? f.endereco
          : [[u.logradouro, u.numero].filter(Boolean).join(', '), u.bairro].filter(Boolean).join(' - '),
      latitude: u?.latitude ?? f.latitude,
      longitude: u?.longitude ?? f.longitude,
    }))
  }

  const uniDoForm = universidades?.find((u) => u.id === form.universidade_id)
  // Sem ponto marcado, o mapa abre no último ponto da lista (o trajeto costuma seguir dali)
  const ultimaComCoord = [...(paradas ?? [])].reverse().find((p) => p.latitude != null)

  return (
    <div>
      <CabecalhoPagina
        secao="Operação"
        titulo="Pontos de parada"
        descricao="Onde o ônibus para ao longo do trajeto. É o que o estudante vê no mapa do aplicativo."
        acoes={
          <button onClick={abrirNovo} disabled={!rotaId} className="btn-primary px-4 py-2.5">
            <IconeMais size={15} />
            Nova parada
          </button>
        }
      />

      <div className="card mb-4 flex animate-entrada flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-end">
        <label className="block flex-1 sm:max-w-md">
          <span className="field-label">Rota</span>
          <select className="field" value={rotaId} onChange={(e) => setRotaId(e.target.value)}>
            {rotas?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.codigo} · {r.nome}
              </option>
            ))}
          </select>
        </label>
        <Tabs
          variante="pilulas"
          abas={[
            { chave: 'ida', rotulo: 'Ida', contador: qtdIda },
            { chave: 'volta', rotulo: 'Volta', contador: qtdVolta },
          ]}
          ativa={trecho}
          onMudar={setTrecho}
        />
        {paradas && (
          <div className="flex gap-2 text-[12px]">
            <span className="rounded-full bg-primary/10 px-3 py-1.5 font-medium text-primary">
              {paradas.length} parada(s)
            </span>
            {semCoordenada.length > 0 && (
              <span className="rounded-full bg-bg-warn px-3 py-1.5 font-medium text-fg-warn">
                {semCoordenada.length} sem coordenada
              </span>
            )}
          </div>
        )}
      </div>

      {semCoordenada.length > 0 && (
        <div className="mb-4 flex animate-entrada items-start gap-2.5 rounded-card border border-warn/30 bg-bg-warn px-4 py-3 text-[12.5px]">
          <span className="mt-px shrink-0 text-warn">
            <IconeAlerta size={15} />
          </span>
          <div>
            <b className="text-fg-warn">{semCoordenada.length} parada(s) sem coordenada.</b>{' '}
            Paradas sem latitude e longitude aparecem na lista do aplicativo, mas não são
            desenhadas no mapa.
          </div>
        </div>
      )}

      <div>
        {isLoading ? (
          <CarregandoCards />
        ) : error ? (
          <ErroCarregamento mensagem={mensagemErro(error)} />
        ) : !paradas || paradas.length === 0 ? (
          <div>
            <Vazio
              titulo={trecho === 'ida' ? 'Nenhuma parada na ida' : 'Nenhuma parada na volta'}
              descricao={
                trecho === 'ida'
                  ? 'Adicione os pontos em que o ônibus para no caminho até as universidades, na ordem do trajeto.'
                  : 'Adicione os pontos da volta, saindo das universidades, na ordem em que o ônibus passa.'
              }
            />
            {trecho === 'volta' && qtdIda > 0 && (
              <div className="mt-3 flex justify-center">
                <button
                  onClick={() => copiarDaIda.mutate()}
                  disabled={copiarDaIda.isPending}
                  className="btn-ghost"
                >
                  Copiar as {qtdIda} paradas da ida em ordem inversa
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
          {paradas.some((p) => p.latitude != null) && (
            <div className="card mb-4 animate-entrada p-3">
              <MapaParadas paradas={paradas} altura={300} />
            </div>
          )}
          <div className="card animate-entrada p-4 sm:p-5">
            {rotaAtual && (
              <div className="mb-4 flex items-center gap-2 text-[12.5px] text-muted">
                <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono font-semibold text-primary">
                  {rotaAtual.codigo}
                </span>
                {trecho === 'ida'
                  ? 'Ida: na ordem em que o ônibus passa até as universidades'
                  : 'Volta: na ordem em que o ônibus passa saindo das universidades'}
              </div>
            )}
            <ol className="escalonado relative">
              {paradas.map((p, i) => {
                const primeira = i === 0
                const ultima = i === paradas.length - 1
                const semCoord = p.latitude === null || p.longitude === null
                return (
                  <li key={p.id} className="group relative flex gap-4 pb-3 last:pb-0">
                    {/* Trilho da linha do tempo */}
                    {!ultima && (
                      <span className="absolute left-[17px] top-9 h-[calc(100%-28px)] w-[2px] bg-gradient-to-b from-primary/40 to-primary/10" />
                    )}
                    <span
                      className={`relative z-[1] flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-mono text-[12px] font-semibold shadow-sm ring-4 ring-surface transition-transform duration-200 group-hover:scale-110 ${
                        ultima
                          ? 'bg-accent text-white'
                          : primeira
                            ? 'bg-success text-white'
                            : 'bg-primary text-primary-fg'
                      }`}
                    >
                      {ultima && paradas.length > 1 ? <IconePino size={15} /> : p.ordem}
                    </span>

                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3 rounded-btn border border-line px-3.5 py-2.5 transition-colors group-hover:border-edge group-hover:bg-panel">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13.5px] font-medium">{p.nome}</span>
                          {primeira && (
                            <span className="rounded-full bg-bg-success px-2 py-px text-[10.5px] text-success">
                              início
                            </span>
                          )}
                          {p.minutos_partida !== null && (
                            <span className="rounded-full bg-tint px-2 py-px font-mono text-[10.5px] text-muted">
                              +{p.minutos_partida} min
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[12px] text-muted">
                          {p.endereco || 'Sem endereço'}
                          {p.universidade_id &&
                            ` · ${universidades?.find((u) => u.id === p.universidade_id)?.nome ?? ''}`}
                        </div>
                        <div
                          className={`mt-0.5 font-mono text-[11px] ${semCoord ? 'text-warn' : 'text-soft'}`}
                        >
                          {!semCoord
                            ? `${p.latitude!.toFixed(5)}, ${p.longitude!.toFixed(5)}`
                            : 'sem coordenada'}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <div className="flex overflow-hidden rounded-btn border border-edge">
                          <button
                            onClick={() => mover.mutate({ id: p.id, direcao: -1 })}
                            disabled={i === 0 || mover.isPending}
                            className="flex h-8 w-8 items-center justify-center text-muted transition-colors hover:bg-tint hover:text-ink disabled:opacity-30"
                            aria-label="Mover para cima"
                            title="Mover para cima"
                          >
                            <span className="rotate-180">
                              <IconeChevron size={14} />
                            </span>
                          </button>
                          <button
                            onClick={() => mover.mutate({ id: p.id, direcao: 1 })}
                            disabled={ultima || mover.isPending}
                            className="flex h-8 w-8 items-center justify-center border-l border-edge text-muted transition-colors hover:bg-tint hover:text-ink disabled:opacity-30"
                            aria-label="Mover para baixo"
                            title="Mover para baixo"
                          >
                            <IconeChevron size={14} />
                          </button>
                        </div>
                        <button onClick={() => abrirEdicao(p)} className="btn-ghost px-3 py-1.5 text-[12px]">
                          Editar
                        </button>
                        <button
                          onClick={() => remover.mutate(p.id)}
                          disabled={remover.isPending}
                          className="btn px-3 py-1.5 text-[12px] text-danger hover:bg-bg-danger"
                        >
                          Remover
                        </button>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ol>
          </div>
          </>
        )}
      </div>

      <Modal
        aberto={modal}
        titulo={editando ? 'Editar parada' : trecho === 'ida' ? 'Nova parada da ida' : 'Nova parada da volta'}
        largura={680}
        onFechar={() => setModal(false)}
      >
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px]">
            <label className="block">
              <span className="field-label">Universidade atendida</span>
              <select
                className="field"
                value={form.universidade_id}
                onChange={(e) => escolherUniversidade(e.target.value)}
              >
                <option value="">Nenhuma (ponto de embarque)</option>
                {universidades
                  ?.filter((u) => u.ativa !== false || u.id === form.universidade_id)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nome}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block">
              <span className="field-label">Minutos da partida</span>
              <input
                className="field"
                type="number"
                min={0}
                value={form.minutos_partida}
                onChange={(e) => setForm({ ...form, minutos_partida: e.target.value })}
                placeholder="15"
              />
            </label>
          </div>
          {uniDoForm && uniDoForm.latitude == null && (
            <p className="-mt-1 text-[11.5px] text-warn">
              {uniDoForm.nome} ainda não tem o local marcado no cadastro da universidade; marque
              o ponto no mapa abaixo.
            </p>
          )}

          <label className="block">
            <span className="field-label">Nome do ponto</span>
            <input
              className="field"
              value={form.nome}
              onChange={(e) => setForm({ ...form, nome: e.target.value })}
              placeholder="Ex.: Praça Rui Barbosa"
            />
          </label>

          <label className="block">
            <span className="field-label">Endereço</span>
            <input
              className="field"
              value={form.endereco}
              onChange={(e) => setForm({ ...form, endereco: e.target.value })}
              placeholder="Rua, número, bairro"
            />
          </label>

          <div>
            <span className="field-label">Local no mapa</span>
            <MapaPonto
              key={editando?.id ?? 'novo'}
              valor={
                form.latitude != null && form.longitude != null
                  ? { lat: form.latitude, lng: form.longitude }
                  : null
              }
              onMudar={(c) => setForm((f) => ({ ...f, latitude: c.lat, longitude: c.lng }))}
              endereco={form.endereco}
              centroInicial={
                ultimaComCoord
                  ? { lat: ultimaComCoord.latitude!, lng: ultimaComCoord.longitude! }
                  : null
              }
              altura={240}
            />
          </div>

          <button
            onClick={() => salvar.mutate()}
            disabled={!valido || salvar.isPending}
            className="btn-primary mt-1 w-full py-2.5"
          >
            {salvar.isPending ? 'Salvando…' : editando ? 'Salvar alterações' : 'Adicionar parada'}
          </button>
        </div>
      </Modal>
    </div>
  )
}
