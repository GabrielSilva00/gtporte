-- Teste da 0042 em um banco de desenvolvimento com o seed do GTPorte.
begin;

do $$
declare
  v_rota uuid;
  v_motorista uuid;
  v_estudante uuid;
  v_perfil_motorista uuid := gen_random_uuid();
  v_perfil_estudante uuid := gen_random_uuid();
  v_data date := (now() at time zone 'America/Sao_Paulo')::date;
  v_situacao public.situacao_operacional;
  v_gps bigint;
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rota'
      and attnames @> array['id', 'situacao_operacional']::name[]
  ) then
    raise exception 'O estado da rota precisa estar disponível no Realtime.';
  end if;

  select id, motorista_id into strict v_rota, v_motorista from public.rota where codigo = 'R02';
  select id into strict v_estudante from public.estudante order by id limit 1;
  insert into auth.users(id, email, raw_user_meta_data) values
    (v_perfil_estudante, v_perfil_estudante || '@example.test', '{"nome":"Estudante de teste"}'),
    (v_perfil_motorista, v_perfil_motorista || '@example.test', '{"nome":"Motorista de teste"}');
  update public.perfil set tipo = 'motorista' where id = v_perfil_motorista;
  update public.motorista set perfil_id = v_perfil_motorista where id = v_motorista;
  update public.estudante set perfil_id = v_perfil_estudante, situacao = 'ativo',
    status_documental = 'aprovado' where id = v_estudante;
  update public.alocacao_estudante set ativa = false, encerrado_em = now()
  where estudante_id = v_estudante and ativa;
  insert into public.alocacao_estudante (estudante_id, rota_id, situacao)
  values (v_estudante, v_rota, 'alocado');
  select count(*) into v_gps from public.localizacao_rota where rota_id = v_rota;

  foreach v_situacao in array array['aguardando', 'em_rota', 'concluida']::public.situacao_operacional[] loop
    perform set_config('request.jwt.claim.sub', v_perfil_motorista::text, true);
    perform public.atualizar_situacao_rota(v_rota, v_situacao);
    perform set_config('request.jwt.claim.sub', v_perfil_estudante::text, true);
    if public.minha_rota(v_data)->'rota'->>'situacao_operacional' is distinct from v_situacao::text then
      raise exception 'A consulta do estudante não refletiu a situação %.', v_situacao;
    end if;
  end loop;

  if (select count(*) from public.notificacao where perfil_id = v_perfil_estudante and titulo = 'Ônibus em rota') <> 1
     or (select count(*) from public.localizacao_rota where rota_id = v_rota) <> v_gps then
    raise exception 'A simulação deve avisar a saída sem gravar posição de GPS.';
  end if;
end;
$$;

rollback;
