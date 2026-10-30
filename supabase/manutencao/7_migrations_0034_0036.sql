-- ============================================================================
-- GTPORTE — MIGRATIONS 0034, 0035 E 0036 (rodar no Supabase → SQL Editor)
--
--   0034_paradas_ida_e_volta                 pontos de parada separados em ida e volta
--   0035_motorista_conversa_documentos_e_rota motorista escreve para a secretaria,
--                                             documentos exigidos configuráveis e
--                                             "fazer outra rota" com motivo
--   0036_acessos_autorizados_e_senha          CORREÇÃO DE SEGURANÇA no cadastro,
--                                             login do estudante pela secretaria e
--                                             redefinir senha
--
-- Precisa das migrations até a 0033 já aplicadas (arquivos 4, 5 e 6).
-- Idempotente: rodar de novo não causa erro nem duplica nada.
-- ============================================================================

-- ########## 0034_paradas_ida_e_volta.sql ##########
-- ---------------------------------------------------------------------
-- Pontos de parada separados por trecho: ida e volta
--
-- A rota tinha uma lista so de paradas. Na volta o onibus sai das
-- universidades e passa pelos pontos em outra ordem (e as vezes por
-- outros pontos), entao a secretaria precisa cadastrar os dois trechos.
--
--   * parada_rota.trecho: 'ida' (padrao, vale para o que ja existe) ou
--     'volta'; a ordem passa a ser por rota e trecho.
--   * paradas_da_rota_completa devolve o trecho de cada parada, ida
--     primeiro; a ordem das universidades no aviso de chegada segue a ida.
-- Idempotente.
-- ---------------------------------------------------------------------

alter table public.parada_rota
  add column if not exists trecho text not null default 'ida';

do $$
begin
  alter table public.parada_rota
    add constraint parada_rota_trecho_valido check (trecho in ('ida', 'volta'));
exception when duplicate_object then null;
end;
$$;

alter table public.parada_rota drop constraint if exists parada_rota_rota_id_ordem_key;
alter table public.parada_rota drop constraint if exists parada_rota_rota_trecho_ordem_key;
alter table public.parada_rota
  add constraint parada_rota_rota_trecho_ordem_key unique (rota_id, trecho, ordem);

drop index if exists public.idx_parada_rota;
create index if not exists idx_parada_rota on public.parada_rota (rota_id, trecho, ordem) where ativo;


create or replace function public.paradas_da_rota_completa(p_rota_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'paradas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'ordem', p.ordem, 'nome', p.nome, 'endereco', p.endereco,
               'latitude', p.latitude, 'longitude', p.longitude,
               'universidade', u.nome, 'minutos_partida', p.minutos_partida,
               'trecho', p.trecho
             ) order by p.trecho = 'volta', p.ordem)
        from public.parada_rota p
        left join public.universidade u on u.id = p.universidade_id
       where p.rota_id = p_rota_id and p.ativo
    ), '[]'::jsonb),
    'veiculo', (
      select jsonb_build_object(
               'latitude', l.latitude, 'longitude', l.longitude,
               'registrado_em', l.registrado_em
             )
        from public.localizacao_rota l
       where l.rota_id = p_rota_id
       order by l.registrado_em desc
       limit 1
    ),
    'situacao', (select r.situacao_operacional from public.rota r where r.id = p_rota_id)
  );
$$;

revoke all on function public.paradas_da_rota_completa(uuid) from public, authenticated, anon;


create or replace function public.universidades_da_rota(p_rota_id uuid)
returns table (
  universidade_id uuid,
  nome            text,
  latitude        double precision,
  longitude       double precision,
  raio_m          integer,
  ordem           integer
)
language sql
stable
security definer
set search_path = public
as $$
  with pelas_paradas as (
    select p.universidade_id, min(p.ordem)::int as ordem,
           (array_agg(p.latitude order by p.ordem))[1]  as lat,
           (array_agg(p.longitude order by p.ordem))[1] as lng
      from public.parada_rota p
     where p.rota_id = p_rota_id and p.ativo and p.universidade_id is not null
       and p.trecho = 'ida'
     group by p.universidade_id
  ),
  pelos_alunos as (
    select distinct e.universidade_id
      from public.alocacao_estudante a
      join public.estudante e on e.id = a.estudante_id
     where a.rota_id = p_rota_id and a.ativa and a.situacao = 'alocado'
  ),
  todas as (
    select universidade_id from pelas_paradas
    union
    select universidade_id from pelos_alunos
  )
  select u.id, u.nome,
         coalesce(u.latitude, pp.lat),
         coalesce(u.longitude, pp.lng),
         u.raio_aviso_m,
         coalesce(pp.ordem, 1000)
    from todas t
    join public.universidade u on u.id = t.universidade_id
    left join pelas_paradas pp on pp.universidade_id = u.id
   order by coalesce(pp.ordem, 1000), u.nome;
$$;

revoke all on function public.universidades_da_rota(uuid) from public, authenticated, anon;


-- ########## 0035_motorista_conversa_documentos_e_rota.sql ##########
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


-- ########## 0036_acessos_autorizados_e_senha.sql ##########
-- ---------------------------------------------------------------------
-- Acessos criados pela secretaria e redefinição de senha
--
-- 1. SEGURANCA: handle_new_user() gravava o tipo do perfil que vinha do
--    proprio cadastro (raw_user_meta_data->>'tipo'). Qualquer pessoa com a
--    chave publica do app podia chamar auth.signUp com {tipo: 'admin'} e
--    virar administrador. Agora so nasce como admin, operador ou motorista
--    quem a secretaria autorizou antes (autorizar_cadastro); o resto nasce
--    estudante.
--
-- 2. redefinir_senha(): a secretaria define uma senha nova para um
--    estudante ou motorista (e o administrador, tambem para operadores).
--    Acesso criado so com login (e-mail interno @gtporte.local) nao recebe
--    e-mail de recuperacao: quem redefine e a secretaria.
--
-- 3. vincular_acesso_estudante(): liga o login criado pela secretaria ao
--    cadastro do estudante.
-- Idempotente.
-- ---------------------------------------------------------------------

-- 1. -------------------------------------------------------------------
create table if not exists public.cadastro_autorizado (
  email      text primary key,
  tipo       tipo_perfil not null,
  criado_por uuid references public.perfil(id) on delete set null,
  expira_em  timestamptz not null default now() + interval '1 hour'
);

-- Sem policies: so as funcoes abaixo (security definer) leem e escrevem.
alter table public.cadastro_autorizado enable row level security;

create or replace function public.autorizar_cadastro(p_email text, p_tipo tipo_perfil)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.eh_staff() then
    raise exception 'Apenas a secretaria pode criar acessos.';
  end if;
  if p_tipo in ('admin', 'operador') and not public.eh_admin() then
    raise exception 'Apenas administradores criam acessos de funcionario.';
  end if;
  insert into public.cadastro_autorizado (email, tipo, criado_por)
  values (lower(trim(p_email)), p_tipo, auth.uid())
  on conflict (email) do update
    set tipo = excluded.tipo, criado_por = excluded.criado_por,
        expira_em = now() + interval '1 hour';
end;
$$;

revoke all on function public.autorizar_cadastro(text, tipo_perfil) from public, anon;
grant execute on function public.autorizar_cadastro(text, tipo_perfil) to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pedido tipo_perfil := coalesce((new.raw_user_meta_data->>'tipo')::tipo_perfil, 'estudante');
  v_tipo   tipo_perfil := 'estudante';
begin
  if v_pedido <> 'estudante' then
    delete from public.cadastro_autorizado c
     where c.email = lower(new.email) and c.tipo = v_pedido and c.expira_em > now()
    returning c.tipo into v_tipo;
    v_tipo := coalesce(v_tipo, 'estudante');
  end if;

  insert into public.perfil (id, nome, email, telefone, tipo, login)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)),
    new.email,
    new.raw_user_meta_data->>'telefone',
    v_tipo,
    nullif(lower(trim(new.raw_user_meta_data->>'login')), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;


-- 2. -------------------------------------------------------------------
create or replace function public.redefinir_senha(p_perfil_id uuid, p_senha text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_tipo tipo_perfil;
begin
  if not public.eh_staff() then
    raise exception 'Apenas a secretaria pode redefinir senhas.';
  end if;
  if length(coalesce(p_senha, '')) < 6 then
    raise exception 'A senha precisa ter pelo menos 6 caracteres.';
  end if;

  select tipo into v_tipo from public.perfil where id = p_perfil_id;
  if v_tipo is null then
    raise exception 'Acesso nao encontrado.';
  end if;
  if v_tipo = 'admin' and p_perfil_id <> auth.uid() then
    raise exception 'A senha de outro administrador nao pode ser redefinida por aqui.';
  end if;
  if v_tipo = 'operador' and not public.eh_admin() then
    raise exception 'Apenas administradores redefinem a senha de funcionarios.';
  end if;

  update auth.users
     set encrypted_password = crypt(p_senha, gen_salt('bf')),
         updated_at = now()
   where id = p_perfil_id;

  perform public.registrar_log('redefiniu_senha', 'perfil', p_perfil_id,
    jsonb_build_object('tipo', v_tipo));
end;
$$;

revoke all on function public.redefinir_senha(uuid, text) from public, anon;
grant execute on function public.redefinir_senha(uuid, text) to authenticated;


-- 3. -------------------------------------------------------------------
create or replace function public.vincular_acesso_estudante(p_estudante_id uuid, p_perfil_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.eh_staff() then
    raise exception 'Apenas a secretaria pode vincular acessos.';
  end if;
  if not exists (select 1 from public.perfil where id = p_perfil_id and tipo = 'estudante') then
    raise exception 'O acesso informado nao e de estudante.';
  end if;
  if exists (select 1 from public.estudante where perfil_id = p_perfil_id and id <> p_estudante_id) then
    raise exception 'Este login ja esta ligado a outro estudante.';
  end if;
  update public.estudante set perfil_id = p_perfil_id where id = p_estudante_id;
  if not found then
    raise exception 'Estudante nao encontrado.';
  end if;
end;
$$;

revoke all on function public.vincular_acesso_estudante(uuid, uuid) from public, anon;
grant execute on function public.vincular_acesso_estudante(uuid, uuid) to authenticated;


