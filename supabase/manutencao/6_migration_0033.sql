-- ============================================================================
-- GTPORTE — MIGRATION 0033 (rodar no Supabase → SQL Editor)
--
--   0033_fila_manual_volta_para_distribuicao  (estudante posto na fila de
--   espera pela secretaria volta a ser alocado pela distribuição automática)
--
-- Precisa das migrations até a 0032 já aplicadas (arquivo 5).
-- Idempotente. Depois de rodar, clique em "Executar alocação".
-- ============================================================================

-- ---------------------------------------------------------------------
-- Fila de espera manual nao prende mais o estudante
--
-- "Remover da rota" e "Tirar de todas as rotas" (mover_alocacao_manual
-- com rota nula) deixam o estudante na fila de espera com origem
-- 'manual'. A distribuicao automatica pulava qualquer alocacao manual,
-- entao esse estudante nunca mais era alocado, mesmo com vaga e rota
-- compativel.
--
-- Agora o ajuste manual que a distribuicao respeita e so a rota escolhida
-- pela secretaria (situacao 'alocado'). Fila de espera e sem rota manuais
-- entram de novo na distribuicao. Quem ainda nao pode ser distribuido
-- (inativo, documentacao pendente ou sem grade) continua na fila.
--
-- definir_rotas_estudante (0032) tambem deixa de desdobrar uma fila de
-- espera "todos os dias" em uma fila manual por dia.
-- Idempotente.
-- ---------------------------------------------------------------------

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

  -- Limpa o que foi distribuido automaticamente. Do manual, so a rota
  -- escolhida pela secretaria permanece; fila de espera e sem rota manuais
  -- voltam para a distribuicao (se o estudante puder entrar nela: ativo,
  -- documentacao aprovada e grade; senao continua na fila e nao some).
  update public.alocacao_estudante a
     set ativa = false, encerrado_em = now()
   where a.ativa
     and (p_rota_ids is null or a.rota_id is null or a.rota_id = any(p_rota_ids))
     and (a.origem = 'automatica'
          or (a.situacao <> 'alocado' and exists (
                select 1
                  from public.estudante e
                  join public.grade_horaria g on g.estudante_id = e.id
                 where e.id = a.estudante_id and e.ativo
                   and e.status_documental = 'aprovado'
                   and g.dia_semana between 1 and 6)));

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
                and a.situacao = 'alocado'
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


create or replace function public.definir_rotas_estudante(
  p_estudante_id uuid,
  p_rotas        jsonb
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_generica   public.alocacao_estudante;
  v_dia        smallint;
  v_valor      jsonb;
  v_rota       uuid;
  v_capacidade int;
  v_codigo     text;
  v_ocupados   int;
  v_alterados  int := 0;
begin
  if not public.eh_staff() then
    raise exception 'Apenas administradores e operadores podem ajustar a distribuicao';
  end if;
  if not exists (select 1 from public.estudante where id = p_estudante_id) then
    raise exception 'Estudante nao encontrado';
  end if;
  if jsonb_typeof(p_rotas) is distinct from 'object' then
    raise exception 'Informe as rotas por dia da semana';
  end if;

  -- Desdobra a alocacao generica nos dias de aula (ou de segunda a sabado,
  -- se a grade estiver vazia), mantendo rota, situacao e origem.
  select * into v_generica
    from public.alocacao_estudante
   where estudante_id = p_estudante_id and ativa and dia_semana is null
   limit 1;

  if found then
    update public.alocacao_estudante
       set ativa = false, encerrado_em = now()
     where id = v_generica.id;
  end if;

  -- So uma rota "todos os dias" e desdobrada; fila de espera e sem rota
  -- nao viram uma fila por dia: os outros dias ficam para a distribuicao.
  if found and v_generica.situacao = 'alocado' then

    insert into public.alocacao_estudante
           (estudante_id, rota_id, dia_semana, situacao, origem, ativa, motivo)
    select p_estudante_id, v_generica.rota_id, d.dia, v_generica.situacao,
           v_generica.origem, true, v_generica.motivo
      from (
        select distinct g.dia_semana as dia from public.grade_horaria g
         where g.estudante_id = p_estudante_id and g.dia_semana between 1 and 6
        union
        select generate_series(1, 6)::smallint
         where not exists (select 1 from public.grade_horaria g
                            where g.estudante_id = p_estudante_id and g.dia_semana between 1 and 6)
      ) d
     where not exists (
             select 1 from public.alocacao_estudante a
              where a.estudante_id = p_estudante_id and a.ativa and a.dia_semana = d.dia
           );
  end if;

  for v_dia, v_valor in
    select k::smallint, v from jsonb_each(p_rotas) as e(k, v)
     order by k::smallint
  loop
    if v_dia not between 1 and 6 then
      raise exception 'Dia da semana invalido: %', v_dia;
    end if;

    if v_valor is null or jsonb_typeof(v_valor) = 'null' then
      -- Volta para a distribuicao automatica
      update public.alocacao_estudante
         set ativa = false, encerrado_em = now()
       where estudante_id = p_estudante_id and ativa
         and dia_semana = v_dia and origem = 'manual';
      v_alterados := v_alterados + 1;
      continue;
    end if;

    v_rota := (v_valor #>> '{}')::uuid;

    -- Ja esta nesta rota por ajuste manual: nada a fazer
    if exists (select 1 from public.alocacao_estudante a
                where a.estudante_id = p_estudante_id and a.ativa and a.dia_semana = v_dia
                  and a.rota_id = v_rota and a.situacao = 'alocado' and a.origem = 'manual') then
      continue;
    end if;

    select v.capacidade_maxima, r.codigo into v_capacidade, v_codigo
      from public.rota r
      join public.veiculo v on v.id = r.veiculo_id
     where r.id = v_rota and r.status <> 'inativa';
    if v_capacidade is null then
      raise exception 'Rota nao encontrada ou inativa';
    end if;

    -- RN03 por dia: estudantes distintos naquela rota naquele dia
    select count(distinct a.estudante_id) into v_ocupados
      from public.alocacao_estudante a
     where a.rota_id = v_rota and a.ativa and a.situacao = 'alocado'
       and (a.dia_semana = v_dia or a.dia_semana is null)
       and a.estudante_id <> p_estudante_id;
    if v_ocupados >= v_capacidade then
      raise exception 'Rota % sem vaga na % (%/% assentos)', v_codigo,
        (array['domingo','segunda','terca','quarta','quinta','sexta','sabado'])[v_dia + 1],
        v_ocupados, v_capacidade;
    end if;

    update public.alocacao_estudante
       set ativa = false, encerrado_em = now()
     where estudante_id = p_estudante_id and ativa and dia_semana = v_dia;

    insert into public.alocacao_estudante
           (estudante_id, rota_id, dia_semana, situacao, origem, ativa, motivo)
    values (p_estudante_id, v_rota, v_dia, 'alocado', 'manual', true,
            'Ajuste manual do administrador');
    v_alterados := v_alterados + 1;
  end loop;

  perform public.registrar_log('ajuste_rotas_por_dia', 'estudante', p_estudante_id, p_rotas);

  return v_alterados;
end;
$$;

revoke all on function public.definir_rotas_estudante(uuid, jsonb) from public, anon;
grant execute on function public.definir_rotas_estudante(uuid, jsonb) to authenticated;
