import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bell, Bus, FileWarning, MessageCircle, UserCog, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { comCache } from '@/lib/offline'
import type { Tab } from '@/components/BottomNav'

/** Linha de `notificacao` (0027): gerada pelos gatilhos do banco. */
interface Notificacao {
  id: string
  tipo: string
  titulo: string
  corpo: string
  destino: string | null
  urgente: boolean
  lida_em: string | null
  criado_em: string
}

const ICONE: Record<string, typeof Bell> = {
  mensagem: MessageCircle,
  documento: FileWarning,
  cadastro: UserCog,
  rota: Bus,
  onibus: Bus,
}

/** Destino gravado pelo banco → aba do app. */
const ABA: Record<string, Tab> = {
  mensagens: 'mensagens',
  avisos: 'avisos',
  viagem: 'viagem',
  rotas: 'viagem',
  documentos: 'perfil',
  perfil: 'perfil',
}

function quando(iso: string) {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `há ${h}h`
  const d = Math.floor(h / 24)
  return d === 1 ? 'ontem' : `há ${d} dias`
}

/**
 * Sino do motorista: mensagens de alunos e da secretaria, documentos
 * recusados e avisos de rota. Chega em tempo real e guarda a leitura no
 * banco; sem internet mostra o que estava no aparelho.
 */
export function SinoNotificacoes({ onIr, aba, onMensagensNaoLidas }: {
  onIr: (t: Tab) => void
  aba: Tab
  onMensagensNaoLidas: (tem: boolean) => void
}) {
  const [itens, setItens] = useState<Notificacao[]>([])
  const [aberto, setAberto] = useState(false)

  const carregar = useCallback(async () => {
    const { data } = await comCache<Notificacao[]>('notificacoes', () =>
      supabase
        .from('notificacao')
        .select('id,tipo,titulo,corpo,destino,urgente,lida_em,criado_em')
        .order('criado_em', { ascending: false })
        .limit(40),
    )
    setItens(data ?? [])
  }, [])

  useEffect(() => {
    carregar()
    window.addEventListener('online', carregar)
    const canal = supabase
      .channel('motorista-notificacoes')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notificacao' }, () => carregar())
      .subscribe()
    return () => {
      window.removeEventListener('online', carregar)
      supabase.removeChannel(canal)
    }
  }, [carregar])

  const naoLidas = itens.filter((n) => !n.lida_em).length

  const mensagens = itens.some(n => n.destino === 'mensagens' && !n.lida_em)
  useEffect(() => onMensagensNaoLidas(mensagens), [mensagens, onMensagensNaoLidas])

  const marcarLidas = useCallback(async (ids: string[]) => {
    if (!ids.length) return
    const agora = new Date().toISOString()
    const { error } = await supabase.from('notificacao').update({ lida_em: agora }).in('id', ids)
    if (!error) setItens(atual => atual.map(n => ids.includes(n.id) ? { ...n, lida_em: agora } : n))
  }, [])

  useEffect(() => {
    if (aba === 'mensagens') {
      void marcarLidas(itens.filter(n => n.destino === 'mensagens' && !n.lida_em).map(n => n.id))
    }
  }, [aba, itens, marcarLidas])

  const abrir = () => {
    setAberto(true)
    void marcarLidas(itens.filter(n => n.destino !== 'mensagens' && !n.lida_em).map(n => n.id))
  }

  return (
    <>
      <button
        onClick={abrir}
        aria-label={naoLidas > 0 ? `Notificações, ${naoLidas} não lidas` : 'Notificações'}
        className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white/5 text-white/80 active:scale-95"
      >
        <Bell className="h-5 w-5" />
        {naoLidas > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white ring-2 ring-navy-900">
            {naoLidas > 9 ? '9+' : naoLidas}
          </span>
        )}
      </button>

      {aberto &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 pt-[calc(env(safe-area-inset-top)+3.5rem)] backdrop-blur-sm"
            onClick={() => setAberto(false)}
          >
            <div
              className="max-h-[70vh] w-[calc(100%-2rem)] max-w-md overflow-hidden rounded-2xl border border-white/10 bg-navy-800 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
            >
              <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
                <h3 className="text-sm font-bold">Notificações</h3>
                <button onClick={() => setAberto(false)} aria-label="Fechar">
                  <X className="h-4 w-4 text-white/40" />
                </button>
              </div>
              <div className="max-h-[calc(70vh-3rem)] overflow-y-auto">
                {itens.length === 0 ? (
                  <div className="px-6 py-12 text-center">
                    <Bell className="mx-auto mb-3 h-10 w-10 text-white/10" />
                    <p className="text-sm text-white/40">Nada por aqui ainda.</p>
                  </div>
                ) : (
                  itens.map((n) => {
                    const Icone = ICONE[n.tipo] ?? Bell
                    return (
                      <button
                        key={n.id}
                        onClick={() => {
                          const aba = n.destino ? ABA[n.destino] : undefined
                          if (aba) onIr(aba)
                          setAberto(false)
                        }}
                        className="flex w-full items-start gap-3 border-b border-white/[0.04] px-4 py-3 text-left last:border-0"
                      >
                        <span
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            n.urgente ? 'bg-rose-500/15 text-rose-400' : 'bg-gold-500/10 text-gold-500'
                          }`}
                        >
                          <Icone className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-[13px] font-semibold">{n.titulo}</span>
                            <span className="shrink-0 text-[11px] text-white/30">{quando(n.criado_em)}</span>
                          </span>
                          <span className="mt-0.5 line-clamp-2 block text-xs text-white/50">{n.corpo}</span>
                        </span>
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
