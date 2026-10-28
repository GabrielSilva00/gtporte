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
