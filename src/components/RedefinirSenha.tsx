import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { mensagemErro, supabase } from '../lib/supabase'
import { useToast } from './ui/Toast'
import { IconeChave } from './icons'

/**
 * A secretaria define uma senha nova para o acesso (0036). Serve para quem
 * esqueceu a senha e não tem e-mail cadastrado para recuperar sozinho.
 */
export function RedefinirSenha({ perfilId, rotulo = 'Redefinir senha' }: { perfilId: string; rotulo?: string }) {
  const toast = useToast()
  const [aberto, setAberto] = useState(false)
  const [senha, setSenha] = useState('')

  const salvar = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('redefinir_senha', { p_perfil_id: perfilId, p_senha: senha })
      if (error) throw error
    },
    onSuccess: () => {
      toast.sucesso('Senha redefinida. Passe a senha nova para a pessoa.')
      setSenha('')
      setAberto(false)
    },
    onError: (e) => toast.erro(mensagemErro(e)),
  })

  if (!aberto) {
    return (
      <button type="button" onClick={() => setAberto(true)} className="btn-ghost px-3 py-1.5 text-[12px]">
        <IconeChave size={13} />
        {rotulo}
      </button>
    )
  }

  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="min-w-[180px] flex-1">
        <span className="field-label">Senha nova</span>
        <input
          type="text"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          placeholder="Mínimo 6 caracteres"
          autoComplete="new-password"
          className="field font-mono"
        />
      </label>
      <button type="button" onClick={() => setAberto(false)} className="btn-ghost">
        Cancelar
      </button>
      <button
        type="button"
        onClick={() => salvar.mutate()}
        disabled={senha.length < 6 || salvar.isPending}
        className="btn-primary"
      >
        {salvar.isPending ? 'Salvando…' : 'Salvar senha'}
      </button>
    </div>
  )
}
