-- Regressão da 0040. Execute em um banco com o seed do GTPorte.
begin;

do $$
declare
  v_estudante uuid;
  v_rota uuid;
  v_admin uuid := gen_random_uuid();
  v_segunda uuid;
  v_generica uuid;
begin
  select id into strict v_rota from public.rota where codigo = 'R02';
  select id into strict v_estudante from public.estudante order by id limit 1;
  insert into auth.users(id, email, raw_user_meta_data)
  values (v_admin, v_admin || '@example.test', '{"nome":"Admin de teste"}');
  update public.perfil set tipo = 'admin' where id = v_admin;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  update public.estudante set situacao = 'ativo' where id = v_estudante;
  update public.alocacao_estudante set ativa = false, encerrado_em = now()
  where estudante_id = v_estudante and ativa;

  insert into public.alocacao_estudante (estudante_id, rota_id, situacao, origem, dia_semana)
  values (v_estudante, v_rota, 'alocado', 'automatica', 1)
  returning id into v_segunda;
  insert into public.alocacao_estudante (estudante_id, rota_id, situacao, origem, dia_semana)
  values (v_estudante, v_rota, 'alocado', 'manual', 2);

  if public.definir_rotas_estudante(v_estudante, '{"1":null}') <> 1
     or public.definir_rotas_estudante(v_estudante, '{"1":null}') <> 0 then
    raise exception 'O desligamento automático deve ser repetível.';
  end if;
  if not exists (select 1 from public.alocacao_estudante where id = v_segunda and not ativa and encerrado_em is not null)
     or not exists (select 1 from public.alocacao_estudante where estudante_id = v_estudante and ativa and dia_semana = 2) then
    raise exception 'A segunda-feira deve ficar no histórico e a terça-feira deve permanecer ativa.';
  end if;
  perform public.definir_rotas_estudante(v_estudante, '{"2":null}');
  if exists (select 1 from public.alocacao_estudante where estudante_id = v_estudante and ativa) then
    raise exception 'O vínculo manual da terça-feira deve ser encerrado.';
  end if;

  insert into public.alocacao_estudante (estudante_id, rota_id, situacao)
  values (v_estudante, v_rota, 'alocado')
  returning id into v_generica;
  update public.rota set status = 'inativa' where id = v_rota;
  perform public.definir_rotas_estudante(v_estudante, '{"3":null}');
  if exists (select 1 from public.alocacao_estudante where id = v_generica and ativa)
     or exists (select 1 from public.alocacao_estudante where estudante_id = v_estudante and ativa and dia_semana = 3)
     or (select count(*) from public.alocacao_estudante where estudante_id = v_estudante and ativa and rota_id = v_rota) <> 6 then
    raise exception 'Desvincular um dia da rota genérica suspensa deve preservar os demais.';
  end if;
end;
$$;

rollback;
