-- ---------------------------------------------------------------------
-- Motorista: conversa com a secretaria, documentos exigidos e assumir
-- outra rota
--
-- 1. abrir_conversa_secretaria(): o motorista comeca uma conversa com a
--    secretaria pelo app (antes so a secretaria comecava; o motorista
--    escrevia na tabela antiga `mensagem`, que nao e mais lida no painel).
--
-- 2. Documentos exigidos: eram 4 fixos no codigo (CNH frente e verso,
--    residencia e toxicologico). A secretaria passa a escolher a lista em
--    Configuracoes (chave documentos_motorista_exigidos). O status
--    documental do motorista e recalculado por ela.
--
-- 3. assumir_rota(): o motorista que vai fazer uma rota que nao e a dele
--    confirma o login no app e informa o motivo. A rota passa para ele, a
--    troca fica no log e a secretaria e avisada.
-- Idempotente.
-- ---------------------------------------------------------------------

-- 1. -------------------------------------------------------------------
create or replace function public.abrir_conversa_secretaria(
  p_assunto  text,
  p_mensagem text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_motorista uuid := public.meu_motorista_id();
  v_assunto   text := coalesce(nullif(trim(p_assunto), ''), 'Mensagem do motorista');
  v_id        uuid;
begin
  if v_motorista is null then
    raise exception 'Este acesso nao esta vinculado a um motorista.';
  end if;
  if length(trim(coalesce(p_mensagem, ''))) = 0 then
    raise exception 'Escreva a mensagem.';
  end if;

  select c.id into v_id
    from public.conversa c
   where c.tipo = 'direta' and c.motorista_id = v_motorista
     and c.assunto = v_assunto and c.situacao <> 'encerrada'
   order by c.ultima_em desc
   limit 1;

  if v_id is null then
    insert into public.conversa (tipo, destino, motorista_id, assunto, situacao)
         values ('direta', 'secretaria', v_motorista, v_assunto, 'humano')
      returning id into v_id;
  end if;

  insert into public.conversa_mensagem (conversa_id, autor_id, corpo)
       values (v_id, auth.uid(), trim(p_mensagem));

  return v_id;
end;
$$;

revoke all on function public.abrir_conversa_secretaria(text, text) from public, anon;
grant execute on function public.abrir_conversa_secretaria(text, text) to authenticated;


-- 2. -------------------------------------------------------------------
insert into public.configuracao_sistema (chave, valor, descricao) values
  ('documentos_motorista_exigidos', 'cnh_frente,cnh_verso,residencia,toxicologico',
   'Documentos que o motorista precisa enviar (tipos separados por virgula)')
on conflict (chave) do nothing;

/** Tipos de documento exigidos do motorista, na ordem da configuracao. */
create or replace function public.documentos_exigidos_motorista()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select array_agg(trim(t) order by ord)
       from public.configuracao_sistema c,
            unnest(string_to_array(c.valor, ',')) with ordinality as x(t, ord)
      where c.chave = 'documentos_motorista_exigidos' and trim(t) <> ''),
    '{}'::text[]);
$$;

grant execute on function public.documentos_exigidos_motorista() to authenticated;

/**
 * Aprovado quando cada documento exigido tem um envio aprovado; rejeitado
 * quando todos os exigidos enviados foram rejeitados; senao pendente.
 * Vale o envio mais recente de cada tipo.
 */
create or replace function public.recalcular_status_documental_motorista(p_motorista_id uuid)
returns status_documental
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_exigidos   text[] := public.documentos_exigidos_motorista();
  v_aprovados  int;
  v_enviados   int;
  v_rejeitados int;
  v_novo       status_documental;
begin
  with ultimo as (
    select distinct on (d.tipo) d.tipo::text as tipo, d.status
      from public.documento_motorista d
     where d.motorista_id = p_motorista_id
       and d.tipo::text = any(v_exigidos)
     order by d.tipo, (d.status = 'aprovado') desc, d.criado_em desc
  )
  select count(*) filter (where status = 'aprovado'),
         count(*),
         count(*) filter (where status = 'rejeitado')
    into v_aprovados, v_enviados, v_rejeitados
    from ultimo;

  if v_aprovados >= coalesce(array_length(v_exigidos, 1), 0) then
    v_novo := 'aprovado';
  elsif v_enviados > 0 and v_rejeitados = v_enviados then
    v_novo := 'rejeitado';
  else
    v_novo := 'pendente';
  end if;

  update public.motorista set status_documental = v_novo
   where id = p_motorista_id and status_documental is distinct from v_novo;
  return v_novo;
end;
$fn$;

/** Mudou a lista de exigidos: recalcula todos os motoristas. */
create or replace function public.tg_config_documentos_motorista()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.chave = 'documentos_motorista_exigidos' then
    perform public.recalcular_status_documental_motorista(m.id) from public.motorista m;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_config_documentos_motorista on public.configuracao_sistema;
create trigger trg_config_documentos_motorista
  after insert or update of valor on public.configuracao_sistema
  for each row execute function public.tg_config_documentos_motorista();

do $$
begin
  perform public.recalcular_status_documental_motorista(id) from public.motorista;
end;
$$;


-- 3. -------------------------------------------------------------------
create or replace function public.assumir_rota(p_rota_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_motorista uuid := public.meu_motorista_id();
  v_nome      text;
  v_rota      public.rota;
  v_anterior  text;
begin
  if v_motorista is null then
    raise exception 'Este acesso nao esta vinculado a um motorista.';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 5 then
    raise exception 'Informe o motivo de assumir esta rota.';
  end if;

  select * into v_rota from public.rota where id = p_rota_id and status <> 'inativa' for update;
  if not found then
    raise exception 'Rota nao encontrada ou inativa.';
  end if;
  if v_rota.motorista_id = v_motorista then
    return;
  end if;

  select nome into v_nome from public.motorista where id = v_motorista;
  select nome into v_anterior from public.motorista where id = v_rota.motorista_id;

  update public.rota set motorista_id = v_motorista where id = p_rota_id;

  perform public.registrar_log('assumiu_rota', 'rota', p_rota_id,
    jsonb_build_object('motorista_novo', v_nome, 'motorista_anterior', v_anterior,
                       'motivo', trim(p_motivo)));

  -- Avisa a secretaria (admin e operadores)
  insert into public.notificacao (perfil_id, tipo, titulo, corpo, destino, urgente)
  select p.id, 'rota',
         coalesce(v_nome, 'Motorista') || ' assumiu a rota ' || v_rota.codigo,
         'Antes: ' || coalesce(v_anterior, 'sem motorista') || '. Motivo: ' || trim(p_motivo),
         'rotas', true
    from public.perfil p
   where p.tipo in ('admin', 'operador') and coalesce(p.ativo, true);
end;
$$;

revoke all on function public.assumir_rota(uuid, text) from public, anon;
grant execute on function public.assumir_rota(uuid, text) to authenticated;
