-- Permite desvincular uma rota manual ou automática no dia escolhido.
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
  perform 1 from public.estudante where id = p_estudante_id for no key update;
  if not found then
    raise exception 'Estudante nao encontrado';
  end if;
  if jsonb_typeof(p_rotas) is distinct from 'object' then
    raise exception 'Informe as rotas por dia da semana';
  end if;

  -- Ao desvincular um dia de uma rota genérica, preserva os demais dias.
  -- Nos outros ajustes, mantém o desdobramento existente pelos dias de aula.
  select * into v_generica
    from public.alocacao_estudante
   where estudante_id = p_estudante_id and ativa and dia_semana is null
   limit 1;

  if found then
    insert into public.alocacao_estudante
           (estudante_id, rota_id, dia_semana, situacao, origem, ativa, motivo)
    select p_estudante_id, v_generica.rota_id, d.dia, v_generica.situacao,
           v_generica.origem, true, v_generica.motivo
      from (
        select distinct g.dia_semana as dia from public.grade_horaria g
         where g.estudante_id = p_estudante_id and g.dia_semana between 1 and 6
        union
        select generate_series(0, 6)::smallint
         where v_generica.situacao = 'alocado'
           and exists (select 1 from jsonb_each(p_rotas) as ajuste(dia, valor) where valor = 'null'::jsonb)
        union
        select generate_series(1, 6)::smallint
         where not exists (select 1 from public.grade_horaria g
                            where g.estudante_id = p_estudante_id and g.dia_semana between 1 and 6)
      ) d
     where (v_generica.situacao <> 'alocado' OR (p_rotas->d.dia::text) is distinct from 'null'::jsonb)
       and not exists (
             select 1 from public.alocacao_estudante a
              where a.estudante_id = p_estudante_id and a.ativa and a.dia_semana = d.dia
           );

    update public.alocacao_estudante
       set ativa = false, encerrado_em = now()
     where id = v_generica.id;
  end if;

  for v_dia, v_valor in
    select k::smallint, v from jsonb_each(p_rotas) as e(k, v)
     order by k::smallint
  loop
    if v_dia not between 1 and 6 then
      raise exception 'Dia da semana invalido: %', v_dia;
    end if;

    if v_valor is null or jsonb_typeof(v_valor) = 'null' then
      -- Encerra apenas o vínculo do dia. A próxima distribuição pode recolocá-lo.
      update public.alocacao_estudante
         set ativa = false, encerrado_em = now()
       where estudante_id = p_estudante_id and ativa and dia_semana = v_dia
         and (situacao = 'alocado' or origem = 'manual');
      if found then
        v_alterados := v_alterados + 1;
      elsif v_generica.situacao = 'alocado' then
        v_alterados := v_alterados + 1;
      end if;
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

create or replace function public.tg_validar_alocacao_ativa()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_situacao public.estudante.situacao%type;
begin
  select situacao into v_situacao from public.estudante where id = new.estudante_id for share;
  if v_situacao = 'inativo' then
    raise exception 'Um estudante inativo não pode receber alocação.';
  end if;
  if new.situacao = 'alocado' then
    perform 1 from public.rota
    where id = new.rota_id and status in ('ativa', 'lotada') and motorista_id is not null
    for share;
    -- Um registro por dia pode preservar o vínculo genérico já existente,
    -- inclusive se a rota ficou indisponível depois da alocação.
    if not found and not (
      tg_op = 'INSERT' and new.dia_semana is not null and exists (
        select 1 from public.alocacao_estudante a
        where a.estudante_id = new.estudante_id and a.rota_id = new.rota_id
          and a.ativa and a.situacao = 'alocado' and a.dia_semana is null
          and a.origem = new.origem
      )
    ) then
      raise exception 'A rota precisa estar ativa e ter um motorista vinculado.';
    end if;
  end if;
  return new;
end;
$$;