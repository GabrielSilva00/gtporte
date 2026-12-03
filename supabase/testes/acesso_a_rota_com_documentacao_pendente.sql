-- Regressão da 0041. Execute em um banco com o seed do GTPorte.
begin;

do $$
declare
  v_estudante uuid;
  v_perfil uuid := gen_random_uuid();
  v_motorista_perfil uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_motorista uuid;
  v_rota uuid;
  v_outra uuid;
  v_alocacao uuid;
  v_data date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select id, motorista_id into strict v_rota, v_motorista from public.rota where codigo = 'R02';
  select id into strict v_outra from public.rota where codigo = 'R03';
  select id into strict v_estudante from public.estudante order by id limit 1;
  insert into auth.users(id, email, raw_user_meta_data) values
    (v_perfil, v_perfil || '@example.test', '{"nome":"Estudante de teste"}'),
    (v_motorista_perfil, v_motorista_perfil || '@example.test', '{"nome":"Motorista de teste"}'),
    (v_admin, v_admin || '@example.test', '{"nome":"Admin de teste"}');
  update public.perfil set tipo = 'motorista' where id = v_motorista_perfil;
  update public.perfil set tipo = 'admin' where id = v_admin;
  update public.motorista set perfil_id = v_motorista_perfil where id = v_motorista;
  update public.estudante set perfil_id = v_perfil, situacao = 'pendente',
    status_documental = 'pendente', perfil_uso = 'ida_volta' where id = v_estudante;
  update public.alocacao_estudante set ativa = false, encerrado_em = now()
    where estudante_id = v_estudante and ativa;

  perform set_config('request.jwt.claim.sub', v_perfil::text, true);
  if (select acesso_liberado from public.minha_situacao_acesso()) then
    raise exception 'A documentação pendente sem vínculo não libera o acesso à rota.';
  end if;

  insert into public.alocacao_estudante (estudante_id, rota_id, situacao, origem)
    values (v_estudante, v_rota, 'alocado', 'automatica') returning id into v_alocacao;

  if not (select acesso_liberado and tem_rota and status_documental = 'pendente' from public.minha_situacao_acesso())
     or (public.minha_rota(v_data)->'rota'->>'id') is distinct from v_rota::text
     or not exists (select 1 from public.minhas_rotas_semana() where rota_id = v_rota)
     or not public.pode_ver_rota(v_rota) or public.pode_ver_rota(v_outra) then
    raise exception 'O estudante deve consultar a rota vinculada mesmo com os documentos em análise.';
  end if;

  perform public.confirmar_presenca(null, 'ida', v_data);
  perform set_config('request.jwt.claim.sub', v_motorista_perfil::text, true);
  if not exists (
    select 1 from public.manifesto_motorista(v_rota, v_data)
    where estudante_id = v_estudante and confirmou_ida
  ) then
    raise exception 'O estudante vinculado deve aparecer na lista do motorista com a presença confirmada.';
  end if;

  perform public.atualizar_situacao_rota(v_rota, 'em_rota');
  if not exists (select 1 from public.notificacao where perfil_id = v_perfil and titulo = 'Ônibus em rota') then
    raise exception 'O estudante vinculado também deve receber o aviso de saída.';
  end if;
  perform public.atualizar_situacao_rota(v_rota, 'concluida');

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.executar_distribuicao(array[v_rota]);
  if not exists (select 1 from public.alocacao_estudante where id = v_alocacao and ativa)
     or (select count(*) from public.alocacao_estudante where estudante_id = v_estudante and ativa) <> 1 then
    raise exception 'A distribuição precisa preservar o vínculo atual sem criar novos para documentação pendente.';
  end if;

  update public.estudante set situacao = 'inativo' where id = v_estudante;
  perform set_config('request.jwt.claim.sub', v_perfil::text, true);
  if (select acesso_liberado from public.minha_situacao_acesso()) then
    raise exception 'O estudante inativo não pode acessar os dados da rota.';
  end if;
end;
$$;

rollback;
