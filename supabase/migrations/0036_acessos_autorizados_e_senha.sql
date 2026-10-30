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
