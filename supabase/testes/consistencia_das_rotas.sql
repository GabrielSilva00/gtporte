-- Regressões da migration 0038. Executar no banco de desenvolvimento com o seed.
begin;

do $$
declare
  v_rota uuid;
  v_outra uuid;
  v_motorista uuid;
  v_motorista_perfil uuid := gen_random_uuid();
  v_estudante uuid;
  v_estudante_perfil uuid := gen_random_uuid();
  v_alocacao uuid;
  v_grupo uuid;
  v_admin uuid := gen_random_uuid();
  v_resultado jsonb;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_dia smallint := extract(dow from v_hoje);
  v_bloqueado boolean;
begin
  select id, motorista_id into strict v_rota, v_motorista from public.rota where codigo = 'R02';
  select id into strict v_outra from public.rota where codigo = 'R03';
  select id into strict v_estudante from public.estudante order by id limit 1;

  insert into auth.users(id, email, raw_user_meta_data) values
    (v_motorista_perfil, v_motorista_perfil || '@example.test', '{"nome":"Motorista de teste"}'),
    (v_estudante_perfil, v_estudante_perfil || '@example.test', '{"nome":"Estudante de teste"}'),
    (v_admin, v_admin || '@example.test', '{"nome":"Admin de teste"}');
  update public.perfil set tipo = 'admin' where id = v_admin;
  update public.perfil set tipo = 'motorista' where id = v_motorista_perfil;
  update public.motorista set perfil_id = v_motorista_perfil where id = v_motorista;
  update public.estudante set perfil_id = v_estudante_perfil, situacao = 'ativo'
    where id = v_estudante;
  update public.alocacao_estudante set ativa = false where estudante_id = v_estudante and ativa;

  insert into public.alocacao_estudante(estudante_id, rota_id, situacao)
    values (v_estudante, v_outra, 'alocado');
  insert into public.alocacao_estudante(estudante_id, rota_id, dia_semana, situacao)
    values (v_estudante, v_rota, v_dia, 'alocado') returning id into v_alocacao;

  perform set_config('request.jwt.claim.sub', v_motorista_perfil::text, true);
  if (select count(*) from public.manifesto_motorista(v_rota, v_hoje) where estudante_id = v_estudante) <> 1
     or exists (select 1 from public.manifesto_motorista(v_rota, v_hoje + 1) where estudante_id = v_estudante) then
    raise exception 'O manifesto precisa respeitar o dia e não repetir o estudante.';
  end if;
  update public.estudante set perfil_uso = 'ida_volta' where id = v_estudante;
  perform public.checkin_motorista(v_alocacao, 'ida', v_hoje);
  if not exists (select 1 from public.presenca where alocacao_id = v_alocacao and data = v_hoje and confirmou_ida) then
    raise exception 'O check-in não gravou a presença da alocação do dia.';
  end if;

  insert into public.conversa(tipo, rota_id, situacao) values ('grupo', v_rota, 'humano')
    on conflict (rota_id) where tipo = 'grupo' do update set ultima_em = now()
    returning id into v_grupo;
  insert into public.conversa_mensagem(conversa_id, autor_id, corpo)
    values (v_grupo, v_estudante_perfil, 'Mensagem de teste');
  if not exists (
    select 1 from public.notificacao
    where perfil_id = v_motorista_perfil and destino = 'mensagens' and corpo = 'Mensagem de teste'
  ) then
    raise exception 'A mensagem do grupo não gerou notificação para o motorista.';
  end if;

  perform public.atualizar_situacao_rota(v_rota, 'em_rota');
  perform public.atualizar_situacao_rota(v_rota, 'em_rota');
  if (select count(*) from public.notificacao where perfil_id = v_estudante_perfil and titulo = 'Ônibus em rota') <> 1 then
    raise exception 'O início da rota deve gerar um único aviso para o estudante.';
  end if;

  v_bloqueado := false;
  begin
    update public.estudante set situacao = 'inativo' where id = v_estudante;
  exception when raise_exception then
    if sqlerrm not like 'Conclua a viagem%' then raise; end if;
    v_bloqueado := true;
  end;
  if not v_bloqueado then raise exception 'Estudante inativado durante a viagem.'; end if;

  v_bloqueado := false;
  begin
    update public.perfil set ativo = false where id = v_motorista_perfil;
  exception when raise_exception then
    if sqlerrm not like 'Conclua a viagem%' then raise; end if;
    v_bloqueado := true;
  end;
  if not v_bloqueado then raise exception 'Acesso bloqueado durante a viagem.'; end if;

  v_bloqueado := false;
  begin
    update public.motorista set situacao = 'inativo' where id = v_motorista;
  exception when raise_exception then
    if sqlerrm not like 'Conclua a viagem%' then raise; end if;
    v_bloqueado := true;
  end;
  if not v_bloqueado then raise exception 'Motorista inativado durante a viagem.'; end if;

  perform public.atualizar_situacao_rota(v_rota, 'concluida');
  update public.estudante set situacao = 'inativo' where id = v_estudante;
  if exists (select 1 from public.alocacao_estudante where estudante_id = v_estudante and ativa) then
    raise exception 'Restou uma alocação ativa após inativar o estudante.';
  end if;
  if not exists (select 1 from public.presenca where alocacao_id = v_alocacao and confirmou_ida) then
    raise exception 'A inativação apagou o histórico da presença.';
  end if;

  update public.perfil set ativo = false where id = v_motorista_perfil;
  if not exists (select 1 from public.rota where id = v_rota and motorista_id is null and status = 'inativa') then
    raise exception 'A rota precisa ficar indisponível sem o motorista.';
  end if;

  v_bloqueado := false;
  begin
    update public.rota set status = 'ativa' where id = v_rota;
  exception when raise_exception then
    if sqlerrm not like 'Vincule um motorista%' then raise; end if;
    v_bloqueado := true;
  end;
  if not v_bloqueado then raise exception 'Uma rota sem motorista foi ativada.'; end if;

  update public.perfil set ativo = true where id = v_motorista_perfil;
  update public.rota set motorista_id = v_motorista, status = 'ativa' where id = v_rota;
  update public.estudante e
     set situacao = 'ativo', status_documental = 'aprovado', cidade_id = r.cidade_origem_id,
         universidade_id = coalesce((select ru.universidade_id from public.rota_universidade ru where ru.rota_id = r.id limit 1), e.universidade_id), perfil_uso = 'somente_ida'
    from public.rota r where r.id = v_rota and e.id = v_estudante;
  update public.estudante set situacao = 'pendente' where id <> v_estudante;
  delete from public.grade_horaria where estudante_id in (v_estudante);
  insert into public.grade_horaria(estudante_id, dia_semana, hora_inicio, hora_fim)
    select v_estudante, dia, r.horario_partida, r.horario_partida + interval '10 minutes'
    from public.rota r cross join generate_series(1, 5) dia where r.id = v_rota;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_resultado := public.executar_distribuicao(array[v_rota]);
  if (v_resultado->>'alocados')::int <> 1 or
     (select count(*) from public.alocacao_estudante where estudante_id = v_estudante and ativa
       and rota_id = v_rota and situacao = 'alocado') <> 5 then
    raise exception 'A distribuição deve contar um estudante com cinco alocações. Resultado: %', v_resultado;
  end if;

  update public.motorista set situacao = 'inativo' where id = v_motorista;
  if not exists (select 1 from public.rota where id = v_rota and motorista_id is null and status = 'inativa') then
    raise exception 'A inativação do motorista precisa desfazer o vínculo com a rota.';
  end if;
end;
$$;

rollback;
