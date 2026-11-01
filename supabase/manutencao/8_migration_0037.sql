-- ============================================================================
-- GTPORTE — MIGRATION 0037 (rodar no Supabase → SQL Editor)
--
--   0037_situacao_do_estudante   campo Situação do estudante (ativo, pendente,
--                                inativo) e proteção dos campos da secretaria
--
-- Precisa das migrations até a 0036 já aplicadas (arquivo 7).
-- Idempotente. Rode ANTES de publicar o painel novo: o cadastro de estudante
-- passa a gravar a coluna "situacao".
-- ============================================================================

-- ---------------------------------------------------------------------
-- Situacao do estudante: ativo, pendente ou inativo
--
-- O cadastro tinha so "ativo" (sim/nao). A secretaria passa a informar a
-- situacao:
--   * pendente: cadastro ainda nao liberado (padrao de quem se cadastra);
--   * ativo:    usa o transporte e entra na distribuicao;
--   * inativo:  saiu do transporte; o historico continua.
-- A coluna antiga `ativo` continua existindo e acompanha a nova
-- (ativo = situacao <> 'inativo'), entao as telas e funcoes antigas
-- seguem funcionando. Pendente que tem a documentacao aprovada vira ativo
-- sozinho. Quem ja existia: inativo se ativo = false; ativo se a
-- documentacao esta aprovada; pendente nos outros casos.
--
-- A distribuicao automatica passa a considerar so a situacao "ativo".
--
-- SEGURANCA: a policy estudante_update_proprio (0002) deixava o proprio
-- estudante gravar qualquer coluna da linha dele pela API, inclusive
-- status_documental = 'aprovado'. O gatilho abaixo devolve os campos da
-- secretaria (situacao, ativo, status_documental, prontuario, perfil_id)
-- ao valor anterior quando quem grava nao e da secretaria. As funcoes do
-- sistema (security definer, como o recalculo da documentacao) nao sao
-- afetadas.
-- Idempotente.
-- ---------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'estudante'
                    and column_name = 'situacao') then
    alter table public.estudante
      add column situacao text not null default 'pendente'
      check (situacao in ('ativo', 'pendente', 'inativo'));

    update public.estudante
       set situacao = case
                        when not ativo then 'inativo'
                        when status_documental = 'aprovado' then 'ativo'
                        else 'pendente'
                      end;
  end if;
end;
$$;

comment on column public.estudante.situacao is
  'ativo: usa o transporte; pendente: cadastro ainda nao liberado; inativo: saiu do transporte.';

create index if not exists idx_estudante_situacao on public.estudante (situacao);


-- Sem security definer de proposito: current_user precisa ser quem grava
-- (authenticated pela API; o dono do banco dentro das funcoes do sistema).
create or replace function public.tg_estudante_situacao()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_api_sem_permissao boolean :=
    current_user in ('authenticated', 'anon') and not public.eh_staff();
begin
  if tg_op = 'INSERT' then
    if v_api_sem_permissao then
      -- Autocadastro: sempre comeca pendente, sem documentacao aprovada
      new.situacao := 'pendente';
      new.status_documental := 'pendente';
    end if;
  else
    if v_api_sem_permissao then
      new.situacao          := old.situacao;
      new.ativo             := old.ativo;
      new.status_documental := old.status_documental;
      new.prontuario        := old.prontuario;
      new.perfil_id         := old.perfil_id;
    elsif new.ativo is distinct from old.ativo and new.situacao is not distinct from old.situacao then
      -- Quem ainda grava so a coluna antiga
      new.situacao := case
                        when not new.ativo then 'inativo'
                        when new.status_documental = 'aprovado' then 'ativo'
                        else 'pendente'
                      end;
    end if;

    -- Documentacao aprovada libera quem estava pendente
    if new.status_documental = 'aprovado' and old.status_documental is distinct from 'aprovado'
       and new.situacao = 'pendente' then
      new.situacao := 'ativo';
    end if;
  end if;

  new.ativo := new.situacao <> 'inativo';
  return new;
end;
$$;

drop trigger if exists trg_estudante_situacao on public.estudante;
create trigger trg_estudante_situacao
  before insert or update on public.estudante
  for each row execute function public.tg_estudante_situacao();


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
                 where e.id = a.estudante_id and e.situacao = 'ativo'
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
     where e.situacao = 'ativo'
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
