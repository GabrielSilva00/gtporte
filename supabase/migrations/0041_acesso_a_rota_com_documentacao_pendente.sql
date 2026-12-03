-- O vínculo ativo libera o uso da rota enquanto a documentação está pendente.
create or replace function public.estudante_validado()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.estudante e
    where e.id = public.meu_estudante_id() and e.situacao <> 'inativo'
      and (e.status_documental = 'aprovado'
        or (e.status_documental = 'pendente' and exists (
          select 1 from public.alocacao_estudante a
          where a.estudante_id = e.id and a.ativa
            and a.situacao = 'alocado' and a.rota_id is not null
        )))
  );
$$;

create or replace function public.minha_situacao_acesso()
returns table (
  tem_cadastro       boolean,
  status_documental  status_documental,
  documentos_enviados integer,
  tem_rota           boolean,
  acesso_liberado    boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with eu as (
    select public.meu_estudante_id() as id
  ),
  est as (
    select e.id, e.status_documental
      from public.estudante e
      join eu on eu.id = e.id
  )
  select
    (select id is not null from eu)                                    as tem_cadastro,
    (select status_documental from est)                               as status_documental,
    (select count(*)::int from public.documento d
      where d.estudante_id = (select id from eu))                     as documentos_enviados,
    exists (
      select 1 from public.alocacao_estudante a
       where a.estudante_id = (select id from eu)
         and a.ativa
         and a.situacao = 'alocado'
         and a.rota_id is not null
    )                                                                  as tem_rota,
    public.estudante_validado()  as acesso_liberado;
$$;

create or replace function public.manifesto_motorista(p_rota_id uuid, p_data date)
returns table (
  alocacao_id uuid, estudante_id uuid, nome text, prontuario text, curso text,
  universidade text, perfil_uso public.perfil_uso, confirmou_ida boolean,
  hora_ida timestamptz, confirmou_volta boolean, hora_volta timestamptz
)
language sql stable security definer set search_path = public as $$
  select a.id, e.id, e.nome::text, e.prontuario::text, e.curso::text,
    u.nome::text, e.perfil_uso, coalesce(p.confirmou_ida, false), p.hora_ida,
    coalesce(p.confirmou_volta, false), p.hora_volta
  from public.rota r
  join public.alocacao_estudante a on a.rota_id = r.id
  join public.estudante e on e.id = a.estudante_id
  left join public.universidade u on u.id = e.universidade_id
  left join public.presenca p on p.alocacao_id = a.id and p.data = p_data
  where r.id = p_rota_id and r.motorista_id = public.meu_motorista_id()
    and r.status in ('ativa', 'lotada')
    and (e.situacao = 'ativo' or (e.situacao = 'pendente' and e.status_documental = 'pendente')) and a.ativa and a.situacao = 'alocado'
    and a.id = public.alocacao_do_dia(e.id, p_data)
  order by e.nome, e.id;
$$;

create or replace function public.tg_notificar_saida_rota()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notificacao (perfil_id, tipo, titulo, corpo, destino, urgente)
  select distinct e.perfil_id, 'onibus', 'Ônibus em rota',
    'O ônibus da rota ' || new.codigo || ' iniciou o trajeto.', 'rota', true
  from public.alocacao_estudante a join public.estudante e on e.id = a.estudante_id
  where a.rota_id = new.id and a.ativa and a.situacao = 'alocado'
    and (e.situacao = 'ativo' or (e.situacao = 'pendente' and e.status_documental = 'pendente')) and e.perfil_id is not null
    and a.id = public.alocacao_do_dia(e.id, (now() at time zone 'America/Sao_Paulo')::date);
  return new;
end;
$$;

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
       and e.perfil_id is not null and e.situacao <> 'inativo'
       and e.status_documental in ('aprovado', 'pendente');
  elsif c.tipo = 'grupo' and new.autor_id is distinct from v_mot then
    perform public.notificar(v_mot, 'mensagem',
      'Nova mensagem no grupo da rota', v_trecho, 'mensagens', false);
  end if;

  return new;
end;
$$;

create or replace function public.notificar_alunos_universidade(
  p_rota_id uuid,
  p_universidade_id uuid,
  p_trecho text,
  p_titulo text,
  p_corpo  text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dia smallint := extract(dow from current_date)::smallint;
  v_n   int;
begin
  insert into public.notificacao (perfil_id, tipo, titulo, corpo, destino, urgente)
  select distinct e.perfil_id, 'onibus', p_titulo, p_corpo, 'rota', true
    from public.alocacao_estudante a
    join public.estudante e on e.id = a.estudante_id
    left join public.presenca pr on pr.alocacao_id = a.id and pr.data = current_date
   where a.rota_id = p_rota_id and a.ativa and a.situacao = 'alocado'
     and (a.dia_semana = v_dia or a.dia_semana is null)
     and e.universidade_id = p_universidade_id
     and e.situacao <> 'inativo'
     and e.status_documental in ('aprovado', 'pendente')
     and e.perfil_id is not null
     and (p_trecho = 'ida'   and e.perfil_uso in ('ida_volta', 'somente_ida')
       or p_trecho = 'volta' and e.perfil_uso in ('ida_volta', 'somente_volta'))
     -- quem cancelou este trecho hoje nao precisa do aviso
     and not coalesce(case when p_trecho = 'ida' then pr.cancelou_ida else pr.cancelou_volta end, false);
  get diagnostics v_n = row_count;
  return v_n;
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
  v_alocados   uuid[] := '{}';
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
                         join public.estudante e on e.id = a.estudante_id
                        where a.rota_id = r.id and a.ativa
                          and a.situacao = 'alocado'
                          and (a.origem = 'manual'
                            or (e.situacao <> 'inativo' and e.status_documental = 'pendente'))
                          and (a.dia_semana is null or a.dia_semana = d.dia)), 0)
           as vagas
    from public.rota r
    join public.veiculo v on v.id = r.veiculo_id
    cross join generate_series(1, 6) as d(dia)
   where r.status in ('ativa', 'lotada')
     and public.motorista_disponivel(r.motorista_id)
     and (p_rota_ids is null or r.id = any(p_rota_ids));

  -- Preserve a rota existente durante a análise documental, sem distribuir
  -- novos dias até a aprovação. Os ajustes manuais de rota também permanecem.
  update public.alocacao_estudante a
     set ativa = false, encerrado_em = now()
   where a.ativa
     and (p_rota_ids is null or a.rota_id is null or a.rota_id = any(p_rota_ids))
     and not (
       a.situacao = 'alocado' and a.rota_id is not null and exists (
         select 1 from public.estudante e
         where e.id = a.estudante_id and e.situacao <> 'inativo' and e.status_documental = 'pendente'
       )
     )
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

      if not (r_dia.estudante_id = any(v_alocados)) then
        v_alocados := array_append(v_alocados, r_dia.estudante_id);
      end if;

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
    jsonb_build_object('alocados', cardinality(v_alocados), 'fila_espera', v_espera, 'sem_rota', v_sem_rota));

  return jsonb_build_object(
    'alocados', cardinality(v_alocados),
    'fila_espera', v_espera,
    'sem_rota', v_sem_rota,
    'mensagens', v_mensagens,
    'duracao_ms', round(extract(epoch from clock_timestamp() - v_inicio) * 1000)
  );
end;
$$;
