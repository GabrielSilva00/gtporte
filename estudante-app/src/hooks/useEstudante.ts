import { useCallback, useEffect, useRef, useState } from 'react'
import { useAtualizacaoRota, type SituacaoOperacional } from '@/hooks/useAtualizacaoRota'
import { supabase, erroMsg } from '@/lib/supabase'
import { acoesPendentes, comCache, executarOuEnfileirar } from '@/lib/offline'

export type PerfilUso='ida_volta'|'somente_ida'|'somente_volta'
export type StatusDoc='pendente'|'aprovado'|'rejeitado'
export type TipoDoc='rg'|'cpf'|'matricula'|'residencia'
export type SolStatus='pendente'|'aprovada'|'recusada'|'cancelada'

export const ROTULO_DOC:Record<TipoDoc,string>={rg:'RG',cpf:'CPF',matricula:'Comprovante de matrícula',residencia:'Comprovante de residência'}
export const TIPOS_DOC:TipoDoc[]=['rg','cpf','matricula','residencia']
export const ROTULO_PERFIL:Record<PerfilUso,string>={ida_volta:'Ida e volta',somente_ida:'Somente ida',somente_volta:'Somente volta'}

export interface MinhaRota {
  estudante:{id:string;nome:string;prontuario:string;curso:string|null;perfil_uso:PerfilUso;status_documental:StatusDoc;universidade:string|null}
  alocacao:{id:string;situacao:string;origem:string|null;motivo:string|null}|null
  rota:{id:string;codigo:string;nome:string;horario_partida:string;horario_retorno:string;status:string;situacao_operacional:string;origem:string|null;destino:string|null;motorista:string|null;motorista_telefone:string|null;veiculo:string|null;veiculo_modelo:string|null;capacidade:number|null}|null
  presenca_hoje:{confirmou_ida:boolean;hora_ida:string|null;confirmou_volta:boolean;hora_volta:string|null}|null
  solicitacao_volta:{id:string;status:SolStatus;justificativa:string;motivo_recusa:string|null}|null
}

export interface Documento { id:string;estudante_id:string;tipo:TipoDoc;nome_arquivo:string;storage_path:string;status:StatusDoc;observacao:string|null;criado_em:string }
export interface AvisoRota { id:string;rota_id:string;mensagem:string;criado_em:string }

export function useMinhaRota(){
  const [rota,setRota]=useState<MinhaRota|null>(null);const [loading,setLoading]=useState(true)
  const consultaAtual = useRef(0)
  const rotaId = rota?.rota?.id ?? null

  const refresh = useCallback(async () => {
    const consulta = ++consultaAtual.current
    const data = hoje()
    const resposta = await comCache<MinhaRota | null>(`minha_rota:${data}`, () =>
      supabase.rpc('minha_rota', { p_data: data }),
    )
    const rota = resposta.data
    if (rota?.rota) {
      const presenca = { confirmou_ida: false, confirmou_volta: false, hora_ida: null, hora_volta: null, ...rota.presenca_hoje }
      for (const { rpc, args, criadoEm } of await acoesPendentes()) {
        if (args.p_data !== data || (rpc !== 'confirmar_presenca' && rpc !== 'cancelar_presenca')) continue
        const confirmado = rpc === 'confirmar_presenca'
        if (args.p_trecho === 'ida') {
          presenca.confirmou_ida = confirmado
          presenca.hora_ida = confirmado ? criadoEm : null
        } else if (args.p_trecho === 'volta') {
          presenca.confirmou_volta = confirmado
          presenca.hora_volta = confirmado ? criadoEm : null
        }
      }
      if (consulta !== consultaAtual.current) return
      setRota({ ...rota, presenca_hoje: presenca })
    } else {
      if (consulta !== consultaAtual.current) return
      setRota(rota)
    }
    setLoading(false)
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])
  useEffect(() => {
    if (rotaId) return
    const intervalo = setInterval(() => {
      if (!document.hidden) void refresh()
    }, 30_000)
    return () => clearInterval(intervalo)
  }, [rotaId, refresh])
  const aplicarSituacao = useCallback((id: string, situacao: SituacaoOperacional) => {
    // Uma resposta iniciada antes do evento pode trazer o status anterior.
    consultaAtual.current++
    setRota(atual => atual?.rota?.id === id
      ? { ...atual, rota: { ...atual.rota, situacao_operacional: situacao } }
      : atual)
  }, [])
  useAtualizacaoRota(rotaId, refresh, aplicarSituacao)
  return {rota,loading,refresh}
}

export function useAvisos(rotaId:string|null){
  const [avisos,setAvisos]=useState<AvisoRota[]>([])
  useEffect(()=>{if(!rotaId)return;(async()=>{const{data}=await supabase.from('aviso_rota').select('*').eq('rota_id',rotaId).order('criado_em',{ascending:false}).limit(10);setAvisos((data as AvisoRota[])||[])})()},[rotaId])
  return avisos
}

export function useDocumentos(estudanteId:string|null){
  const [docs,setDocs]=useState<Documento[]>([]);const [loading,setLoading]=useState(true)
  const refresh=useCallback(async()=>{if(!estudanteId){setLoading(false);return};const{data}=await supabase.from('documento').select('*').eq('estudante_id',estudanteId);setDocs((data as Documento[])||[]);setLoading(false)},[estudanteId])
  useEffect(()=>{refresh()},[refresh])
  const enviar=async(tipo:TipoDoc,arquivo:File)=>{
    if(!estudanteId)throw new Error('Cadastro nao encontrado')
    const ext=arquivo.name.split('.').pop()?.toLowerCase()||'pdf'
    const path=`${estudanteId}/${tipo}-${Date.now()}.${ext}`
    const{error:upErr}=await supabase.storage.from('documentos').upload(path,arquivo,{upsert:true})
    if(upErr)throw new Error(erroMsg(upErr))
    const existente=docs.find(d=>d.tipo===tipo)
    if(existente){await supabase.from('documento').update({nome_arquivo:arquivo.name,storage_path:path,status:'pendente' as const,observacao:null}).eq('id',existente.id)}
    else{await supabase.from('documento').insert({estudante_id:estudanteId,tipo,nome_arquivo:arquivo.name,storage_path:path,status:'pendente'})}
    await refresh()
  }
  return {docs,loading,refresh,enviar}
}

function hoje() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

/** 'na-fila' quando ficou guardada no aparelho para enviar quando a internet voltar. */
export async function confirmarPresenca(trecho:'ida'|'volta'){
  const data = hoje()
  return executarOuEnfileirar('confirmar_presenca',{p_estudante_id:null,p_trecho:trecho,p_data:data},`Confirmar presença (${trecho}) de ${data.split('-').reverse().join('/')}`)
}

/**
 * Cancela a presenca com motivo padronizado. Quando o motivo e troca de
 * onibus, registra tambem a solicitacao para o motorista da outra rota
 * decidir — a vaga la depende dele.
 */
export async function cancelarPresenca(
  trecho:'ida'|'volta',
  motivo:string,
  motivoTipo?:string,
  rotaDestinoId?:string,
){
  const data = hoje()
  // Cancelar sem internet entra na fila; a troca de onibus nao, porque depende
  // da resposta do motorista de outra rota no mesmo dia.
  if(!rotaDestinoId){
    return executarOuEnfileirar('cancelar_presenca',{p_estudante_id:null,p_trecho:trecho,p_motivo:motivo,p_data:data,p_motivo_tipo:motivoTipo??null},`Cancelar presença (${trecho}) de ${data.split('-').reverse().join('/')}`)
  }
  const { error } = await supabase.rpc('cancelar_e_solicitar_troca', {
    p_rota_destino_id: rotaDestinoId, p_trecho: trecho, p_motivo: motivo,
    p_motivo_tipo: motivoTipo ?? null, p_data: data,
  })
  if (error) throw new Error(erroMsg(error))
  return 'enviado' as const
}

export async function solicitarVolta(justificativa:string){
  const{error}=await supabase.rpc('solicitar_volta_avulsa',{p_justificativa:justificativa,p_data:hoje()});if(error)throw new Error(erroMsg(error))
}
