-- Regressão da 0039. Execute em um banco com o seed do GTPorte.
begin;

do $$
declare
  v_estudante uuid;
  v_rota uuid;
  v_alocacao uuid;
  v_fila uuid;
begin
  select id into strict v_rota from public.rota where codigo = 'R02';
  select id into strict v_estudante from public.estudante order by id limit 1;
  update public.estudante set situacao = 'ativo' where id = v_estudante;
  update public.alocacao_estudante set ativa = false, encerrado_em = now()
  where estudante_id = v_estudante and ativa;
  insert into public.alocacao_estudante (estudante_id, rota_id, situacao, dia_semana)
  values (v_estudante, v_rota, 'alocado', 1)
  returning id into v_alocacao;

  update public.estudante set situacao = 'inativo' where id = v_estudante;
  update public.estudante set situacao = 'pendente' where id = v_estudante;
  if exists (select 1 from public.alocacao_estudante where estudante_id = v_estudante and ativa) then
    raise exception 'Um estudante pendente entrou na fila.';
  end if;
  update public.estudante set situacao = 'ativo' where id = v_estudante;

  select id into strict v_fila
  from public.alocacao_estudante
  where estudante_id = v_estudante and ativa and situacao = 'fila_espera'
    and rota_id is null and origem = 'automatica';
  if not exists (select 1 from public.alocacao_estudante where id = v_alocacao and not ativa) then
    raise exception 'A alocação anterior deve permanecer no histórico.';
  end if;

  update public.estudante set situacao = 'ativo' where id = v_estudante;
  if (select count(*) from public.alocacao_estudante where estudante_id = v_estudante and ativa) <> 1
     or not exists (select 1 from public.alocacao_estudante where id = v_fila and ativa) then
    raise exception 'Salvar um cadastro já ativo duplicou ou substituiu a fila.';
  end if;

  delete from public.alocacao_estudante where estudante_id = v_estudante;
  update public.estudante set situacao = 'inativo' where id = v_estudante;
  update public.estudante set situacao = 'ativo' where id = v_estudante;
  if exists (select 1 from public.alocacao_estudante where estudante_id = v_estudante and ativa) then
    raise exception 'Um estudante sem histórico de rota entrou na fila.';
  end if;
end;
$$;

rollback;
