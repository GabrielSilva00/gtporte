-- ---------------------------------------------------------------------
-- Mensagem direta da secretaria para estudantes e motoristas
--
-- Ate aqui so o estudante abria conversa: a secretaria respondia, mas
-- nao tinha como chamar ninguem, e com motorista nao existia conversa
-- nenhuma (so a tabela antiga `mensagem`).
--
--   * conversa.motorista_id: conversa direta secretaria <-> motorista.
--     Fica com destino 'secretaria' e sem estudante.
--   * enviar_mensagem_direta(): a secretaria escolhe um ou varios
--     estudantes e motoristas e a mensagem entra no chat de cada um,
--     uma conversa por pessoa. Se ja houver conversa aberta com o mesmo
--     assunto, a mensagem entra nela.
--   * participacao, listas e notificacao passam a conhecer a conversa
--     com o motorista.
--
-- Idempotente.
-- ---------------------------------------------------------------------

alter table public.conversa
  add column if not exists motorista_id uuid references public.motorista(id) on delete cascade;

comment on column public.conversa.motorista_id is
  'Conversa direta da secretaria com este motorista (sem estudante).';

alter table public.conversa drop constraint if exists conversa_direta_tem_estudante;
alter table public.conversa drop constraint if exists conversa_direta_tem_participante;
alter table public.conversa
  add constraint conversa_direta_tem_participante
  check (tipo <> 'direta'
         or (destino is not null and (estudante_id is not null or motorista_id is not null)));

create index if not exists idx_conversa_motorista
  on public.conversa (motorista_id) where motorista_id is not null;


-- O motorista participa tambem da conversa enderecada a ele.
create or replace function public.participa_da_conversa(p_conversa_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.conversa c
     where c.id = p_conversa_id
       and (
         public.eh_staff()
         or c.estudante_id = public.meu_estudante_id()
         or c.motorista_id = public.meu_motorista_id()
         or exists (
              select 1 from public.rota r
               where r.id = c.rota_id and r.motorista_id = public.meu_motorista_id()
            )
         or (c.tipo = 'grupo' and public.estudante_validado() and exists (
              select 1 from public.alocacao_estudante a
               where a.rota_id = c.rota_id and a.ativa
                 and a.estudante_id = public.meu_estudante_id()
            ))
       )
  );
$$;


-- ---------------------------------------------------------------------
-- Envio em lote
-- ---------------------------------------------------------------------
create or replace function public.enviar_mensagem_direta(
  p_estudante_ids uuid[],
  p_motorista_ids uuid[],
  p_assunto       text,
  p_mensagem      text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_assunto text := coalesce(nullif(trim(p_assunto), ''), 'Mensagem da secretaria');
  v_corpo   text := trim(coalesce(p_mensagem, ''));
  v_alvo    uuid;
  v_id      uuid;
  v_total   int := 0;
begin
  if not public.eh_staff() then
    raise exception 'Apenas a secretaria pode enviar mensagens diretas.';
  end if;
  if length(v_corpo) = 0 then
    raise exception 'Escreva a mensagem.';
  end if;
  if coalesce(cardinality(p_estudante_ids), 0) + coalesce(cardinality(p_motorista_ids), 0) = 0 then
    raise exception 'Escolha ao menos um destinatario.';
  end if;
  if coalesce(cardinality(p_estudante_ids), 0) + coalesce(cardinality(p_motorista_ids), 0) > 2000 then
    raise exception 'No maximo 2000 destinatarios por envio.';
  end if;

  for v_alvo in
    select distinct e.id from public.estudante e where e.id = any(coalesce(p_estudante_ids, '{}'))
  loop
    select c.id into v_id
      from public.conversa c
     where c.tipo = 'direta' and c.destino = 'secretaria'
       and c.estudante_id = v_alvo and c.assunto = v_assunto
       and c.situacao <> 'encerrada'
     order by c.ultima_em desc
     limit 1;

    if v_id is null then
      insert into public.conversa (tipo, destino, estudante_id, assunto, situacao)
           values ('direta', 'secretaria', v_alvo, v_assunto, 'humano')
        returning id into v_id;
    end if;

    insert into public.conversa_mensagem (conversa_id, autor_id, corpo)
         values (v_id, auth.uid(), v_corpo);
    v_total := v_total + 1;
    v_id := null;
  end loop;

  for v_alvo in
    select distinct m.id from public.motorista m where m.id = any(coalesce(p_motorista_ids, '{}'))
  loop
    select c.id into v_id
      from public.conversa c
     where c.tipo = 'direta' and c.destino = 'secretaria'
       and c.motorista_id = v_alvo and c.assunto = v_assunto
       and c.situacao <> 'encerrada'
     order by c.ultima_em desc
     limit 1;

    if v_id is null then
      insert into public.conversa (tipo, destino, motorista_id, assunto, situacao)
           values ('direta', 'secretaria', v_alvo, v_assunto, 'humano')
        returning id into v_id;
    end if;

    insert into public.conversa_mensagem (conversa_id, autor_id, corpo)
         values (v_id, auth.uid(), v_corpo);
    v_total := v_total + 1;
    v_id := null;
  end loop;

  perform public.registrar_log('mensagem_direta', 'conversa', null,
    jsonb_build_object('assunto', v_assunto, 'destinatarios', v_total));

  return v_total;
end;
$$;

revoke all on function public.enviar_mensagem_direta(uuid[], uuid[], text, text) from public, anon;
grant execute on function public.enviar_mensagem_direta(uuid[], uuid[], text, text) to authenticated;


-- ---------------------------------------------------------------------
-- Caixa da secretaria: ganha as conversas com motoristas
-- (o retorno muda, entao a funcao e recriada)
-- ---------------------------------------------------------------------
drop function if exists public.conversas_atendimento(conversa_destino);
create function public.conversas_atendimento(
  p_destino conversa_destino default 'secretaria'
)
returns table (
  id              uuid,
  tipo            conversa_tipo,
  destino         conversa_destino,
  situacao        conversa_situacao,
  assunto         text,
  estudante_id    uuid,
  estudante_nome  text,
  prontuario      text,
  motorista_id    uuid,
  rota            text,
  motorista       text,
  criado_em       timestamptz,
  ultima_em       timestamptz,
  ultima_msg      text,
  aguardando      boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.eh_staff() then
    raise exception 'Sem permissao.';
  end if;

  return query
  select c.id, c.tipo, c.destino, c.situacao, c.assunto,
         e.id, e.nome, e.prontuario,
         c.motorista_id,
         case when r.id is null then null else r.codigo || ' — ' || r.nome end,
         coalesce(mc.nome, m.nome),
         c.criado_em, c.ultima_em,
         ult.corpo,
         -- a ultima fala e do estudante ou do motorista: esperando resposta
         coalesce(ult.autor_id = coalesce(e.perfil_id, mc.perfil_id), false)
    from public.conversa c
    left join public.estudante e  on e.id = c.estudante_id
    left join public.motorista mc on mc.id = c.motorista_id
    left join public.rota r       on r.id = c.rota_id
    left join public.motorista m  on m.id = r.motorista_id
    left join lateral (
      select cm.corpo, cm.autor_id from public.conversa_mensagem cm
       where cm.conversa_id = c.id order by cm.criado_em desc limit 1
    ) ult on true
   where (p_destino is null and c.tipo = 'grupo')
      or (c.tipo = 'direta' and c.destino = p_destino)
   order by c.ultima_em desc
   limit 500;
end;
$$;

revoke all on function public.conversas_atendimento(conversa_destino) from public;
grant execute on function public.conversas_atendimento(conversa_destino) to authenticated;


-- ---------------------------------------------------------------------
-- Lista do motorista: diretas dos alunos, grupos e a conversa com a
-- secretaria (com_secretaria = true; sem rota).
-- ---------------------------------------------------------------------
drop function if exists public.conversas_do_motorista();
create function public.conversas_do_motorista()
returns table (
  id              uuid,
  tipo            conversa_tipo,
  situacao        conversa_situacao,
  titulo          text,
  assunto         text,
  rota_id         uuid,
  rota            text,
  ultima_em       timestamptz,
  ultima_msg      text,
  aguardando      boolean,
  com_secretaria  boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_motorista uuid := public.meu_motorista_id();
begin
  if v_motorista is null then
    return;
  end if;

  return query
  select c.id, c.tipo, c.situacao,
         case when c.tipo = 'grupo' then 'Grupo ' || r.codigo
              when c.motorista_id is not null then 'Secretaria'
              else coalesce(e.nome, 'Estudante') end,
         c.assunto,
         c.rota_id,
         case when r.id is null then null else r.codigo || ' — ' || r.nome end,
         c.ultima_em,
         ult.corpo,
         coalesce(ult.autor_id is distinct from auth.uid() and ult.autor_id is not null, false),
         c.motorista_id is not null
    from public.conversa c
    left join public.rota r on r.id = c.rota_id
    left join public.estudante e on e.id = c.estudante_id
    left join lateral (
      select cm.corpo, cm.autor_id from public.conversa_mensagem cm
       where cm.conversa_id = c.id order by cm.criado_em desc limit 1
    ) ult on true
   where c.motorista_id = v_motorista
      or (r.motorista_id = v_motorista and (c.tipo = 'grupo' or c.destino = 'motorista'))
   order by c.ultima_em desc;
end;
$$;

revoke all on function public.conversas_do_motorista() from public;
grant execute on function public.conversas_do_motorista() to authenticated;


-- ---------------------------------------------------------------------
-- Notificacao: a mensagem da secretaria chega ao estudante e ao motorista
-- ---------------------------------------------------------------------
create or replace function public.tg_notifica_mensagem()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  c        public.conversa;
  v_autor  public.perfil;
  v_aluno  uuid;
  v_mot    uuid;
  v_staff  boolean;
  v_trecho text := left(new.corpo, 140);
begin
  if new.eh_bot or new.autor_id is null then
    return new;
  end if;

  select * into c from public.conversa where id = new.conversa_id;
  select * into v_autor from public.perfil where id = new.autor_id;
  v_staff := v_autor.tipo in ('admin', 'operador');
  select e.perfil_id into v_aluno from public.estudante e where e.id = c.estudante_id;
  select m.perfil_id into v_mot
    from public.motorista m
   where m.id = coalesce(c.motorista_id,
                         (select r.motorista_id from public.rota r where r.id = c.rota_id));

  if c.tipo = 'direta' and c.motorista_id is not null then
    -- conversa secretaria <-> motorista: so a fala da secretaria avisa
    if v_staff then
      perform public.notificar(v_mot, 'mensagem',
        'Mensagem da secretaria' || coalesce(' · ' || c.assunto, ''),
        v_trecho, 'mensagens', false);
    end if;
  elsif c.tipo = 'direta' then
    if new.autor_id is distinct from v_aluno then
      -- secretaria ou motorista escrevendo para o aluno
      perform public.notificar(v_aluno, 'mensagem',
        case when v_staff then 'Mensagem da secretaria' else 'Mensagem do motorista' end
          || coalesce(' · ' || c.assunto, ''),
        v_trecho, 'feedback', false);
    elsif c.destino = 'motorista' then
      perform public.notificar(v_mot, 'mensagem',
        'Mensagem de ' || coalesce(v_autor.nome, 'estudante') || coalesce(' · ' || c.assunto, ''),
        v_trecho, 'mensagens', false);
    end if;
  elsif c.tipo = 'grupo' and v_autor.tipo = 'motorista' then
    -- recado do motorista no grupo chega a todos os alunos da rota
    insert into public.notificacao (perfil_id, tipo, titulo, corpo, destino)
    select distinct e.perfil_id, 'mensagem', 'Motorista no grupo da rota', v_trecho, 'feedback'
      from public.alocacao_estudante a
      join public.estudante e on e.id = a.estudante_id
     where a.rota_id = c.rota_id and a.ativa and a.situacao = 'alocado'
       and e.perfil_id is not null and e.status_documental = 'aprovado';
  end if;

  return new;
end;
$$;
