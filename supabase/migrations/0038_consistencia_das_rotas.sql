-- A rota fica indisponível enquanto aguarda um novo motorista.
alter table public.rota alter column motorista_id drop not null;

create function public.motorista_disponivel(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.motorista m left join public.perfil p on p.id = m.perfil_id
    where m.id = p_id and m.situacao = 'ativo'
      and (m.perfil_id is null or p.ativo)
  );
$$;

create or replace function public.meu_motorista_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.motorista
  where perfil_id = auth.uid() and public.motorista_disponivel(id);
$$;

create function public.desvincular_motorista(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform 1 from public.rota where motorista_id = p_id order by id for update;
  if exists (select 1 from public.rota where motorista_id = p_id and situacao_operacional = 'em_rota') then
    raise exception 'Conclua a viagem antes de inativar o motorista ou bloquear seu acesso.';
  end if;
  update public.rota
     set motorista_id = null, status = 'inativa', situacao_operacional = 'aguardando'
   where motorista_id = p_id;
end;
$$;
revoke all on function public.desvincular_motorista(uuid) from public;

create function public.tg_liberar_rota_motorista()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'motorista' then
    perform public.desvincular_motorista(new.id);
  else
    perform public.desvincular_motorista(m.id) from public.motorista m where m.perfil_id = new.id;
  end if;
  return new;
end;
$$;

create trigger liberar_rota_motorista after update of situacao on public.motorista
for each row when (old.situacao is distinct from new.situacao and new.situacao <> 'ativo')
execute function public.tg_liberar_rota_motorista();

create trigger liberar_rota_acesso after update of ativo on public.perfil
for each row when (old.ativo and not new.ativo)
execute function public.tg_liberar_rota_motorista();

create function public.tg_validar_motorista_rota()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.situacao_operacional = 'em_rota'
     and old.motorista_id is distinct from new.motorista_id then
    raise exception 'Conclua a viagem antes de trocar o motorista.';
  end if;
  if new.motorista_id is not null and new.status in ('ativa', 'lotada')
     and not (tg_op = 'UPDATE' and old.situacao_operacional = 'em_rota'
              and new.situacao_operacional = 'concluida'
              and old.motorista_id is not distinct from new.motorista_id) then
    perform 1 from public.motorista where id = new.motorista_id for share;
    perform 1 from public.perfil p join public.motorista m on m.perfil_id = p.id
      where m.id = new.motorista_id for share of p;
    if not public.motorista_disponivel(new.motorista_id) then
      raise exception 'Selecione um motorista ativo com acesso liberado.';
    end if;
  elsif new.motorista_id is null and (new.status in ('ativa', 'lotada') or new.situacao_operacional = 'em_rota') then
    raise exception 'Vincule um motorista ativo para poder usar esta rota.';
  end if;
  if new.situacao_operacional = 'em_rota' and new.status not in ('ativa', 'lotada') then
    raise exception 'Ative a rota antes de iniciar a viagem.';
  end if;
  return new;
end;
$$;

create trigger validar_motorista_rota
before insert or update of motorista_id, status, situacao_operacional on public.rota
for each row execute function public.tg_validar_motorista_rota();

create function public.alocacao_do_dia(p_estudante uuid, p_data date)
returns uuid language sql stable set search_path = public as $$
  select a.id from public.alocacao_estudante a
  where a.estudante_id = p_estudante and a.ativa
    and (a.dia_semana = extract(dow from p_data)::smallint or a.dia_semana is null)
  order by a.dia_semana nulls last, a.id
  limit 1;
$$;

create function public.tg_inativar_estudante()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_situacao public.situacao_operacional;
begin
  select r.situacao_operacional into v_situacao
  from public.rota r join public.alocacao_estudante a on a.rota_id = r.id
  where a.id = public.alocacao_do_dia(new.id, (now() at time zone 'America/Sao_Paulo')::date)
    and a.situacao = 'alocado'
  for update of r;
  if v_situacao = 'em_rota' then
    raise exception 'Conclua a viagem antes de inativar o estudante.';
  end if;

  update public.alocacao_estudante set ativa = false, encerrado_em = now()
  where estudante_id = new.id and ativa;
  return new;
end;
$$;

create trigger inativar_estudante after update on public.estudante
for each row when (old.situacao <> 'inativo' and new.situacao = 'inativo')
execute function public.tg_inativar_estudante();

create function public.manifesto_motorista(p_rota_id uuid, p_data date)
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
    and e.situacao = 'ativo' and a.ativa and a.situacao = 'alocado'
    and a.id = public.alocacao_do_dia(e.id, p_data)
  order by e.nome, e.id;
$$;
revoke all on function public.manifesto_motorista(uuid, date) from public;
grant execute on function public.manifesto_motorista(uuid, date) to authenticated;

create or replace function public.motorista_da_alocacao(p_estudante_id uuid, p_data date default current_date)
returns uuid language sql stable security definer set search_path = public as $$
  select r.motorista_id from public.alocacao_estudante a
  join public.rota r on r.id = a.rota_id
  where a.id = public.alocacao_do_dia(p_estudante_id, p_data)
    and a.situacao = 'alocado' and r.status in ('ativa', 'lotada');
$$;

create function public.tg_notificar_saida_rota()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notificacao (perfil_id, tipo, titulo, corpo, destino, urgente)
  select distinct e.perfil_id, 'onibus', 'Ônibus em rota',
    'O ônibus da rota ' || new.codigo || ' iniciou o trajeto.', 'rota', true
  from public.alocacao_estudante a join public.estudante e on e.id = a.estudante_id
  where a.rota_id = new.id and a.ativa and a.situacao = 'alocado'
    and e.situacao = 'ativo' and e.perfil_id is not null
    and a.id = public.alocacao_do_dia(e.id, (now() at time zone 'America/Sao_Paulo')::date);
  return new;
end;
$$;

create trigger notificar_saida_rota after update of situacao_operacional on public.rota
for each row when (old.situacao_operacional <> 'em_rota' and new.situacao_operacional = 'em_rota')
execute function public.tg_notificar_saida_rota();

create or replace function public.confirmar_presenca(
  p_estudante_id uuid,
  p_trecho text,
  p_data date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_alocacao      uuid;
  v_rota          uuid;
  v_perfil_uso    perfil_uso;
  v_confirmou_ida boolean;
  v_retorno       time;
  v_antecedencia  int;
  v_capacidade    int;
  v_confirmados   int;
  v_estudante     uuid;
  v_eh_estudante  boolean;
  v_eh_motorista  boolean := false;
  v_meu_motorista uuid;
begin
  if p_trecho not in ('ida', 'volta') then
    raise exception 'Trecho invalido: use ida ou volta';
  end if;

  -- RN09: o estudante so confirma a propria presenca
  v_eh_estudante := public.meu_tipo() = 'estudante';
  if v_eh_estudante then
    v_estudante := public.meu_estudante_id();
    if v_estudante is null then
      raise exception 'Cadastro de estudante nao encontrado para este usuario';
    end if;
  elsif public.eh_staff() then
    v_estudante := p_estudante_id;
  else
    -- RN08: o motorista registra a presenca de quem viaja na rota dele
    v_meu_motorista := public.meu_motorista_id();
    if v_meu_motorista is null then
      raise exception 'Perfil sem permissao para registrar presenca';
    end if;
    if public.motorista_da_alocacao(p_estudante_id, p_data) is distinct from v_meu_motorista then
      raise exception 'Este estudante nao viaja em uma rota sob sua responsabilidade';
    end if;
    v_estudante    := p_estudante_id;
    v_eh_motorista := true;
  end if;

  select a.id, a.rota_id, e.perfil_uso
    into v_alocacao, v_rota, v_perfil_uso
    from public.alocacao_estudante a
    join public.estudante e on e.id = a.estudante_id
   where a.id = public.alocacao_do_dia(v_estudante, p_data)
     and a.situacao = 'alocado'
     and exists (select 1 from public.rota r where r.id = a.rota_id
                 and r.status in ('ativa', 'lotada') and r.motorista_id is not null);

  if v_alocacao is null then
    raise exception 'Estudante nao possui alocacao ativa em uma rota';
  end if;

  insert into public.presenca (alocacao_id, data)
  values (v_alocacao, p_data)
  on conflict (alocacao_id, data) do nothing;

  if p_trecho = 'ida' then
    if v_perfil_uso = 'somente_volta' then
      raise exception 'Estudante com perfil somente volta nao confirma ida';
    end if;
    update public.presenca
       set confirmou_ida = true,
           hora_ida = now(),
           cancelou_ida = false,
           motivo_cancelamento_ida = null,
           cancelado_ida_em = null
     where alocacao_id = v_alocacao and data = p_data;
    return jsonb_build_object('mensagem', 'Presença de ida confirmada');
  end if;

  -- Trecho = volta
  if v_perfil_uso = 'somente_ida' then
    raise exception 'Estudante com perfil somente ida nao confirma volta';
  end if;

  select confirmou_ida into v_confirmou_ida
    from public.presenca where alocacao_id = v_alocacao and data = p_data;

  -- RN16: a dependencia da ida so vale para o perfil ida_volta
  if v_perfil_uso = 'ida_volta' and not coalesce(v_confirmou_ida, false) then

    if v_eh_estudante then
      if exists (
        select 1 from public.solicitacao_volta
         where alocacao_id = v_alocacao and data = p_data and status = 'aprovada'
      ) then
        return jsonb_build_object('mensagem', 'Volta ja confirmada pelo motorista');
      end if;

      raise exception 'Confirme a ida ou envie uma justificativa para o motorista aprovar a volta';
    end if;

    select r.horario_retorno, v.capacidade_maxima
      into v_retorno, v_capacidade
      from public.rota r join public.veiculo v on v.id = r.veiculo_id
     where r.id = v_rota;

    -- RN05 nao se aplica ao motorista: ver o cabecalho desta migration
    if not v_eh_motorista then
      select coalesce(valor::int, 2) into v_antecedencia
        from public.configuracao_sistema where chave = 'rn05_antecedencia_horas';

      if now() > (p_data + v_retorno) - make_interval(hours => coalesce(v_antecedencia, 2)) then
        raise exception 'Prazo para confirmacao encerrado';
      end if;
    end if;

    -- RN17: so ha vaga se sobrarem assentos apos os estudantes regulares
    select count(*) into v_confirmados
      from public.presenca p
      join public.alocacao_estudante a on a.id = p.alocacao_id
     where a.rota_id = v_rota and a.ativa and p.data = p_data and p.confirmou_volta;

    if v_confirmados >= v_capacidade then
      raise exception 'Volta disponivel apenas se houver vaga remanescente';
    end if;
  end if;

  update public.presenca
     set confirmou_volta = true,
         hora_volta = now(),
         cancelou_volta = false,
         motivo_cancelamento_volta = null,
         cancelado_volta_em = null
   where alocacao_id = v_alocacao and data = p_data;

  return jsonb_build_object('mensagem', 'Presença de volta confirmada');
end;
$fn$;

create or replace function public.cancelar_presenca(
  p_estudante_id uuid,
  p_trecho text,
  p_motivo text,
  p_data date default current_date,
  p_motivo_tipo motivo_cancelamento default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_estudante     uuid;
  v_alocacao      uuid;
  v_meu_motorista uuid;
begin
  if p_trecho not in ('ida', 'volta') then
    raise exception 'Trecho invalido: use ida ou volta';
  end if;

  if coalesce(trim(p_motivo), '') = '' then
    raise exception 'Informe o motivo do cancelamento';
  end if;

  if public.meu_tipo() = 'estudante' then
    v_estudante := public.meu_estudante_id();
    if v_estudante is null then
      raise exception 'Cadastro de estudante nao encontrado para este usuario';
    end if;
  elsif public.eh_staff() then
    v_estudante := p_estudante_id;
  else
    v_meu_motorista := public.meu_motorista_id();
    if v_meu_motorista is null then
      raise exception 'Perfil sem permissao para cancelar presenca';
    end if;
    if public.motorista_da_alocacao(p_estudante_id, p_data) is distinct from v_meu_motorista then
      raise exception 'Este estudante nao viaja em uma rota sob sua responsabilidade';
    end if;
    v_estudante := p_estudante_id;
  end if;

  select a.id into v_alocacao
    from public.alocacao_estudante a
   where a.id = public.alocacao_do_dia(v_estudante, p_data)
     and a.situacao = 'alocado'
     and exists (select 1 from public.rota r where r.id = a.rota_id
                 and r.status in ('ativa', 'lotada') and r.motorista_id is not null);

  if v_alocacao is null then
    raise exception 'Estudante nao possui alocacao ativa em uma rota';
  end if;

  insert into public.presenca (alocacao_id, data)
  values (v_alocacao, p_data)
  on conflict (alocacao_id, data) do nothing;

  if p_trecho = 'ida' then
    update public.presenca
       set confirmou_ida = false, hora_ida = null,
           cancelou_ida = true,
           motivo_cancelamento_ida = trim(p_motivo),
           motivo_tipo_ida = p_motivo_tipo,
           cancelado_ida_em = now()
     where alocacao_id = v_alocacao and data = p_data;
  else
    update public.presenca
       set confirmou_volta = false, hora_volta = null,
           cancelou_volta = true,
           motivo_cancelamento_volta = trim(p_motivo),
           motivo_tipo_volta = p_motivo_tipo,
           cancelado_volta_em = now()
     where alocacao_id = v_alocacao and data = p_data;

    update public.solicitacao_volta
       set status = 'cancelada', decidido_por = auth.uid(), decidido_em = now()
     where alocacao_id = v_alocacao and data = p_data and status = 'pendente';
  end if;

  perform public.registrar_log('cancelar_presenca', 'presenca', v_alocacao,
                               jsonb_build_object('trecho', p_trecho, 'motivo', p_motivo,
                                                  'data', p_data));

  return jsonb_build_object('mensagem', 'Presença cancelada');
end;
$fn$;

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
  elsif c.tipo = 'grupo' and new.autor_id is distinct from v_mot then
    perform public.notificar(v_mot, 'mensagem',
      'Nova mensagem no grupo da rota', v_trecho, 'mensagens', false);
  end if;

  return new;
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
                        where a.rota_id = r.id and a.ativa
                          and a.origem = 'manual' and a.situacao = 'alocado'
                          and (a.dia_semana is null or a.dia_semana = d.dia)), 0)
           as vagas
    from public.rota r
    join public.veiculo v on v.id = r.veiculo_id
    cross join generate_series(1, 6) as d(dia)
   where r.status in ('ativa', 'lotada')
     and public.motorista_disponivel(r.motorista_id)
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

create or replace function public.atualizar_situacao_rota(
  p_rota_id uuid, p_situacao public.situacao_operacional
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_motorista uuid;
begin
  select motorista_id into v_motorista from public.rota where id = p_rota_id for update;
  if v_motorista is null then
    raise exception 'Vincule um motorista ativo antes de usar esta rota.';
  end if;
  if not public.eh_staff() and v_motorista is distinct from public.meu_motorista_id() then
    raise exception 'Apenas o motorista responsável pela rota pode atualizar a situação.';
  end if;
  update public.rota
     set situacao_operacional = p_situacao, situacao_atualizada_em = now()
   where id = p_rota_id;
  perform public.registrar_log('situacao_operacional', 'rota', p_rota_id,
    jsonb_build_object('situacao', p_situacao));
  return jsonb_build_object('rota_id', p_rota_id, 'situacao', p_situacao);
end;
$$;

-- O check-in salvo no aparelho só pode ser enviado para a alocação em que foi feito.
create function public.checkin_motorista(
  p_alocacao_id uuid, p_trecho text, p_data date, p_motivo text default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_estudante uuid;
begin
  select a.estudante_id into v_estudante
  from public.alocacao_estudante a
  join public.rota r on r.id = a.rota_id
  where a.id = p_alocacao_id and a.ativa and a.situacao = 'alocado'
    and r.status in ('ativa', 'lotada') and r.motorista_id = public.meu_motorista_id()
    and a.id = public.alocacao_do_dia(a.estudante_id, p_data)
  for share of a, r;
  if v_estudante is null then
    raise exception 'Este estudante não está alocado nesta rota na data do check-in.';
  end if;
  if p_motivo is null then
    return public.confirmar_presenca(v_estudante, p_trecho, p_data);
  end if;
  return public.cancelar_presenca(v_estudante, p_trecho, p_motivo, p_data);
end;
$$;
revoke all on function public.checkin_motorista(uuid, text, date, text) from public;
grant execute on function public.checkin_motorista(uuid, text, date, text) to authenticated;

-- Se o destino não aceitar a troca, o cancelamento original também é desfeito.
create function public.cancelar_e_solicitar_troca(
  p_rota_destino_id uuid, p_trecho text, p_motivo text,
  p_motivo_tipo public.motivo_cancelamento, p_data date
)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if public.meu_tipo() is distinct from 'estudante' or p_trecho is distinct from 'volta' then
    raise exception 'A troca de ônibus é reservada à volta do estudante.';
  end if;
  perform public.cancelar_presenca(null, p_trecho, p_motivo, p_data, p_motivo_tipo);
  perform public.solicitar_troca_rota(p_rota_destino_id, p_motivo, p_data);
end;
$$;
revoke all on function public.cancelar_e_solicitar_troca(uuid, text, text, public.motivo_cancelamento, date) from public;
grant execute on function public.cancelar_e_solicitar_troca(uuid, text, text, public.motivo_cancelamento, date) to authenticated;

create function public.tg_validar_alocacao_ativa()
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
    if not found then
      raise exception 'A rota precisa estar ativa e ter um motorista vinculado.';
    end if;
  end if;
  return new;
end;
$$;
create trigger validar_alocacao_ativa
before insert or update of ativa, estudante_id, rota_id, dia_semana, situacao on public.alocacao_estudante
for each row when (new.ativa)
execute function public.tg_validar_alocacao_ativa();

-- Regulariza registros antigos sem interromper viagens em andamento.
update public.rota
   set motorista_id = null, status = 'inativa', situacao_operacional = 'aguardando'
 where situacao_operacional <> 'em_rota'
   and not public.motorista_disponivel(motorista_id);

update public.alocacao_estudante a set ativa = false, encerrado_em = now()
from public.estudante e
where a.ativa and e.id = a.estudante_id and e.situacao = 'inativo'
  and not exists (select 1 from public.rota r where r.id = a.rota_id and r.situacao_operacional = 'em_rota');
