import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, KeyRound, Repeat, X } from 'lucide-react'
import { supabase, erroMsg } from '@/lib/supabase'
import { resolverEmail } from '@/hooks/useAuth'
import { Spinner } from '@/components/Spinner'
import { toast } from '@/components/Toast'

interface RotaDoMotorista { rota_id: string; codigo: string; nome: string }
interface OutraRota { id: string; codigo: string; nome: string; motorista: { nome: string } | null }

const OUTRA = '__outra__'

/**
 * Escolha da rota nas telas do motorista. As rotas dele aparecem direto; para
 * fazer uma rota de outro motorista ele confirma login e senha e diz o motivo
 * (0035: a rota passa para ele, fica no log e a secretaria é avisada).
 */
export function SeletorRota({
  rotas,
  valor,
  onMudar,
  onAssumida,
}: {
  rotas: RotaDoMotorista[]
  valor: string | null
  onMudar: (id: string) => void
  onAssumida: (id: string) => void | Promise<void>
}) {
  const [aberto, setAberto] = useState(false)

  return (
    <>
      {rotas.length > 1 ? (
        <div className="relative">
          <select
            aria-label="Rota"
            className="w-full appearance-none rounded-xl border border-white/10 bg-white/5 px-4 py-3 pr-10 text-sm font-medium text-white"
            value={valor ?? ''}
            onChange={(e) => (e.target.value === OUTRA ? setAberto(true) : onMudar(e.target.value))}
          >
            {rotas.map((r) => (
              <option key={r.rota_id} value={r.rota_id}>
                {r.codigo} — {r.nome}
              </option>
            ))}
            <option value={OUTRA}>＋ Fazer outra rota…</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
        </div>
      ) : (
        <button
          onClick={() => setAberto(true)}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 py-2.5 text-xs font-semibold text-white/60"
        >
          <Repeat className="h-3.5 w-3.5" />
          {rotas.length === 0 ? 'Fazer uma rota' : 'Fazer outra rota hoje'}
        </button>
      )}
      {aberto && (
        <AssumirRota
          minhas={rotas.map((r) => r.rota_id)}
          onFechar={() => setAberto(false)}
          onAssumida={async (id) => {
            setAberto(false)
            await onAssumida(id)
          }}
        />
      )}
    </>
  )
}

function AssumirRota({
  minhas,
  onFechar,
  onAssumida,
}: {
  minhas: string[]
  onFechar: () => void
  onAssumida: (id: string) => void
}) {
  const [outras, setOutras] = useState<OutraRota[] | null>(null)
  const [rota, setRota] = useState('')
  const [login, setLogin] = useState('')
  const [senha, setSenha] = useState('')
  const [motivo, setMotivo] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase
      .from('rota')
      .select('id, codigo, nome, motorista:motorista_id (nome)')
      .neq('status', 'inativa')
      .order('codigo')
      .then(({ data }) =>
        setOutras(((data ?? []) as unknown as OutraRota[]).filter((r) => !minhas.includes(r.id))),
      )
  }, [minhas])

  const confirmar = async () => {
    setBusy(true)
    try {
      // Confirma que quem está com o celular é o dono do acesso
      const {
        data: { user },
      } = await supabase.auth.getUser()
      const email = await resolverEmail(login)
      const { data, error } = await supabase.auth.signInWithPassword({ email, password: senha })
      if (error || !data.user) throw new Error('Login ou senha incorretos.')
      if (user && data.user.id !== user.id) {
        throw new Error('Use o seu próprio login para assumir a rota.')
      }
      const { error: erro } = await supabase.rpc('assumir_rota', { p_rota_id: rota, p_motivo: motivo.trim() })
      if (erro) throw new Error(erroMsg(erro))
      toast('Rota assumida. A secretaria foi avisada.')
      onAssumida(rota)
    } catch (e) {
      toast((e as Error).message, 'err')
    } finally {
      setBusy(false)
    }
  }

  const pronto = !!rota && login.trim() && senha && motivo.trim().length >= 5

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center" onClick={onFechar}>
      <div
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-navy-800 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold">Fazer outra rota</h3>
          <button onClick={onFechar} aria-label="Fechar">
            <X className="h-5 w-5 text-white/40" />
          </button>
        </div>
        <p className="mb-4 text-xs text-white/50">
          A rota passa para você. Confirme seu login e diga o motivo: a secretaria recebe o aviso.
        </p>

        <div className="space-y-3">
          <div className="relative">
            <select className="input-dark appearance-none pr-10" value={rota} onChange={(e) => setRota(e.target.value)} aria-label="Rota">
              <option value="">{outras === null ? 'Carregando rotas…' : 'Escolha a rota'}</option>
              {(outras ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.codigo} — {r.nome}
                  {r.motorista ? ` (${r.motorista.nome})` : ''}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
          </div>
          <textarea
            className="input-dark min-h-[80px] resize-none"
            placeholder="Motivo (ex.: motorista da rota está de atestado)"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
          <div className="flex items-center gap-2 pt-1 text-xs font-semibold text-white/60">
            <KeyRound className="h-3.5 w-3.5 text-gold-500" />
            Confirme seu acesso
          </div>
          <input className="input-dark" placeholder="Seu login" value={login} onChange={(e) => setLogin(e.target.value)} autoCapitalize="off" autoCorrect="off" />
          <input className="input-dark" type="password" placeholder="Sua senha" value={senha} onChange={(e) => setSenha(e.target.value)} />
        </div>

        <button onClick={confirmar} disabled={!pronto || busy} className="btn-gold mt-5 flex items-center justify-center gap-2 disabled:opacity-40">
          {busy && <Spinner className="h-4 w-4" />}
          Assumir rota
        </button>
      </div>
    </div>,
    document.body,
  )
}
