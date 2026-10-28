-- ============================================================================
-- GTPORTE — MIGRATIONS 0030 E 0031 (rodar no Supabase → SQL Editor)
--
-- Contém, nesta ordem:
--   0030_distribuicao_por_horario_do_dia   (rota de cada dia pela cidade,
--                                           universidade e horário daquele dia)
--   0031_mensagem_direta_da_secretaria     (secretaria escreve direto no chat
--                                           de estudantes e motoristas)
--
-- Precisa das migrations até a 0029 já aplicadas (arquivo 1).
-- As duas são idempotentes: rodar de novo não causa erro nem duplica nada.
-- Cole o arquivo inteiro e execute uma vez. Depois, em Alocação, clique em
-- "Executar distribuição" para refazer as rotas de cada dia.
-- ============================================================================

-- ########## 0030_distribuicao_por_horario_do_dia.sql ##########
-- ---------------------------------------------------------------------
-- Distribuicao: a rota de cada dia e a que melhor encaixa no horario
-- daquele dia
--
-- A 0022 passou a criar uma alocacao por dia, mas a escolha da rota
-- continuou assim:
--
--   where horario_partida <= inicio_aula and horario_retorno >= fim_aula
--   order by horario_partida desc
--
-- So o horario de partida decidia. Com duas rotas que saem no mesmo
-- horario e voltam as 22h40 e as 23h40, a de 23h40 tambem "cobre" quem
-- sai as 22h30, e o empate era resolvido ao acaso: o estudante que sai
-- as 22h30 na segunda e as 23h30 na terca ficava na rota das 23h40 nos
-- dois dias, esperando uma hora a toa na segunda.
--
-- Agora, para cada estudante e cada dia com aula:
--   * cidade: a rota tem de passar pela cidade do estudante (origem ou
--     destino da rota);
--   * universidade: a rota tem de atender a universidade dele;
--   * horario, conforme o perfil de uso:
--       ida_volta     -> partida <= inicio das aulas e retorno >= fim
--       somente_ida   -> so a partida
--       somente_volta -> so o retorno
--   * entre as compativeis com vaga, fica a de menor espera somada:
--     (inicio das aulas - partida) + (retorno - fim das aulas).
--
-- Assim cada dia pode cair numa rota diferente. Assinatura e retorno
-- iguais aos da 0022; o painel nao muda.
-- Idempotente.
-- ---------------------------------------------------------------------

-- Sem a 0022 nao existe alocacao por dia, e a distribuicao voltaria a
-- dar uma rota so para a semana inteira.
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'alocacao_estudante'
                    and column_name = 'dia_semana') then
    raise exception 'Aplique antes a migration 0022_alocacao_por_dia.sql (alocacao por dia da semana).';
  end if;
end;
$$;

create or replace function public.executar_distribuicao(p_rota_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r_dia        record;
  v_rota       uuid;
  v_vagas      int;
  v_ida        boolean;
  v_volta      boolean;
  v_alocados   int := 0;
  v_espera     int := 0;
  v_sem_rota   int := 0;
  v_mensagens  jsonb := '[]'::jsonb;
  v_inicio     timestamptz := clock_timestamp();
  v_lotadas    text[] := '{}';
begin
  if not public.eh_staff() then
    raise exception 'Apenas administradores e operadores podem executar a distribuicao';
  end if;

  -- Capacidade por rota e por dia: a vaga e disputada dentro do dia.
  drop table if exists _cap;
  create temp table _cap on commit drop as
  select r.id  as rota_id,
         r.codigo,
         r.cidade_origem_id,
         r.cidade_destino_id,
         r.horario_partida,
         r.horario_retorno,
         d.dia  as dia_semana,
         v.capacidade_maxima
           - coalesce((select count(*)
                         from public.alocacao_estudante a
                        where a.rota_id = r.id and a.ativa
                          and a.origem = 'manual' and a.situacao = 'alocado'
                          and (a.dia_semana is null or a.dia_semana = d.dia)), 0)
           as vagas
    from public.rota r
    join public.veiculo v on v.id = r.veiculo_id
    cross join generate_series(1, 6) as d(dia)
   where r.status in ('ativa', 'lotada')
     and (p_rota_ids is null or r.id = any(p_rota_ids));

  -- Limpa apenas o que foi distribuido automaticamente; alocacao manual
  -- feita pela secretaria permanece.
  update public.alocacao_estudante
     set ativa = false, encerrado_em = now()
   where ativa
     and origem = 'automatica'
     and (p_rota_ids is null or rota_id is null or rota_id = any(p_rota_ids));

  -- Uma linha por estudante e por dia com aula. Quem se cadastrou antes
  -- escolhe antes, como na 0006.
  for r_dia in
    select e.id               as estudante_id,
           e.universidade_id,
           e.cidade_id,
           e.perfil_uso,
           g.dia_semana,
           min(g.hora_inicio) as inicio_aula,
           max(g.hora_fim)    as fim_aula
      from public.estudante e
      join public.grade_horaria g on g.estudante_id = e.id
     where e.ativo
       and e.status_documental = 'aprovado'
       and g.dia_semana between 1 and 6
       and not exists (
             select 1 from public.alocacao_estudante a
              where a.estudante_id = e.id and a.ativa and a.origem = 'manual'
                and (a.dia_semana is null or a.dia_semana = g.dia_semana)
           )
     group by e.id, e.universidade_id, e.cidade_id, e.perfil_uso, e.criado_em, g.dia_semana
     order by e.criado_em, e.id, g.dia_semana
  loop
    v_ida   := r_dia.perfil_uso in ('ida_volta', 'somente_ida');
    v_volta := r_dia.perfil_uso in ('ida_volta', 'somente_volta');

    -- A melhor rota compativel do dia; com vaga primeiro. Se a melhor
    -- encontrada nao tem vaga, nenhuma compativel tem: fila de espera.
    select c.rota_id, c.vagas into v_rota, v_vagas
      from _cap c
     where c.dia_semana = r_dia.dia_semana
       and r_dia.cidade_id in (c.cidade_origem_id, c.cidade_destino_id)
       and public.rota_atende_universidade(c.rota_id, r_dia.universidade_id)
       and (not v_ida   or c.horario_partida <= r_dia.inicio_aula)
       and (not v_volta or c.horario_retorno >= r_dia.fim_aula)
     order by (c.vagas > 0) desc,
              (case when v_ida   then r_dia.inicio_aula - c.horario_partida else interval '0' end
             + case when v_volta then c.horario_retorno - r_dia.fim_aula   else interval '0' end),
              c.codigo
     limit 1;

    if v_rota is not null and v_vagas > 0 then
      insert into public.alocacao_estudante
             (estudante_id, rota_id, dia_semana, situacao, origem, ativa)
      values (r_dia.estudante_id, v_rota, r_dia.dia_semana, 'alocado', 'automatica', true);

      update _cap set vagas = vagas - 1
       where rota_id = v_rota and dia_semana = r_dia.dia_semana;

      v_alocados := v_alocados + 1;

      if v_vagas = 1 then
        select array_append(v_lotadas, codigo || ' (dia ' || r_dia.dia_semana || ')')
          into v_lotadas
          from _cap where rota_id = v_rota and dia_semana = r_dia.dia_semana;
      end if;
    elsif v_rota is not null then
      insert into public.alocacao_estudante
             (estudante_id, rota_id, dia_semana, situacao, origem, ativa, motivo)
      values (r_dia.estudante_id, null, r_dia.dia_semana, 'fila_espera', 'automatica', true,
              'Veiculo excedeu capacidade neste dia');
      v_espera := v_espera + 1;
    else
      insert into public.alocacao_estudante
             (estudante_id, rota_id, dia_semana, situacao, origem, ativa, motivo)
      values (r_dia.estudante_id, null, r_dia.dia_semana, 'sem_rota', 'automatica', true,
              'Sem rota da cidade e universidade do estudante no horario deste dia');
      v_sem_rota := v_sem_rota + 1;
    end if;

    v_rota  := null;
    v_vagas := null;
  end loop;

  update public.rota r
     set status = case
                    when public.ocupacao_rota(r.id) >= v.capacidade_maxima then 'lotada'::status_rota
                    else 'ativa'::status_rota
                  end
    from public.veiculo v
   where v.id = r.veiculo_id
     and r.status in ('ativa', 'lotada')
     and (p_rota_ids is null or r.id = any(p_rota_ids))
     and r.status is distinct from case
                    when public.ocupacao_rota(r.id) >= v.capacidade_maxima then 'lotada'::status_rota
                    else 'ativa'::status_rota
                  end;

  if array_length(v_lotadas, 1) > 0 then
    v_mensagens := v_mensagens || to_jsonb('Rotas que atingiram a capacidade: ' ||
                                           array_to_string(v_lotadas, ', '));
  end if;
  if v_espera > 0 then
    v_mensagens := v_mensagens || to_jsonb(v_espera || ' alocacao(oes) em fila de espera.');
  end if;
  if v_sem_rota > 0 then
    v_mensagens := v_mensagens || to_jsonb(v_sem_rota || ' dia(s) sem rota compativel.');
  end if;

  perform public.registrar_log('distribuicao_automatica', 'alocacao_estudante', null,
    jsonb_build_object('alocados', v_alocados, 'fila_espera', v_espera, 'sem_rota', v_sem_rota));

  return jsonb_build_object(
    'alocados', v_alocados,
    'fila_espera', v_espera,
    'sem_rota', v_sem_rota,
    'mensagens', v_mensagens,
    'duracao_ms', round(extract(epoch from clock_timestamp() - v_inicio) * 1000)
  );
end;
$$;

revoke all on function public.executar_distribuicao(uuid[]) from public, anon;
grant execute on function public.executar_distribuicao(uuid[]) to authenticated;


-- ########## 0031_mensagem_direta_da_secretaria.sql ##########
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


