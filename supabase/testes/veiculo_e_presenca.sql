-- ---------------------------------------------------------------------
-- Teste: status automatico do veiculo (0028) e presenca com alocacao por
-- dia (0022).
--
-- Roda dentro de uma transacao desfeita no fim (ROLLBACK): pode ser
-- executado no SQL Editor do Supabase sem deixar rastro.
-- Cada verificacao imprime "OK ..." ou aborta com "FALHOU ...".
-- Requer as migrations ate 0036.
-- ---------------------------------------------------------------------
begin;

-- ---- Cenario (como dono do banco) ----------------------------------
-- Desde a 0036 o tipo do perfil (admin, operador ou motorista) depende de
-- autorizacao previa da secretaria; sem ela o acesso nasce estudante.
insert into public.cadastro_autorizado (email, tipo) values
  ('secretaria.veic@gtporte.local', 'admin'),
  ('motorista.veic@gtporte.local', 'motorista');

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000000102', 'secretaria.veic@gtporte.local', '{"nome":"Secretaria Teste","tipo":"admin"}'),
  ('00000000-0000-4000-a000-000000000103', 'motorista.veic@gtporte.local',  '{"nome":"Motorista Teste","tipo":"motorista"}');

insert into public.cidade (id, nome, uf) values
  ('00000000-0000-4000-b000-000000000101', 'Cidade Veiculo GT', 'SP');

insert into public.universidade (id, nome, cidade_id) values
  ('00000000-0000-4000-b000-000000000111', 'Universidade (teste veiculo)', '00000000-0000-4000-b000-000000000101');

insert into public.motorista (id, perfil_id, nome, cnh) values
  ('00000000-0000-4000-b000-000000000121', '00000000-0000-4000-a000-000000000103', 'Motorista Teste', '00000000001');

insert into public.veiculo (id, placa, modelo, capacidade_maxima) values
  ('00000000-0000-4000-b000-000000000131', 'VEI1A00', 'Ônibus A', 40),
  ('00000000-0000-4000-b000-000000000132', 'VEI2B00', 'Ônibus B', 40);


-- ---- 1. Vincular veiculo a uma rota muda o status ------------------
do $$
declare v_status status_veiculo;
begin
  select status into v_status from public.veiculo where id = '00000000-0000-4000-b000-000000000131';
  if v_status <> 'disponivel' then raise exception 'FALHOU 1a: veiculo novo deveria estar disponivel'; end if;

  insert into public.rota (id, nome, cidade_origem_id, cidade_destino_id, veiculo_id, motorista_id,
                           horario_partida, horario_retorno) values
    ('00000000-0000-4000-b000-000000000141', 'Rota Veiculo', '00000000-0000-4000-b000-000000000101',
     '00000000-0000-4000-b000-000000000101', '00000000-0000-4000-b000-000000000131',
     '00000000-0000-4000-b000-000000000121', '00:00', '23:59');

  select status into v_status from public.veiculo where id = '00000000-0000-4000-b000-000000000131';
  if v_status <> 'em_rota' then raise exception 'FALHOU 1b: vinculado a rota, ficou %', v_status; end if;

  update public.rota set status = 'inativa' where id = '00000000-0000-4000-b000-000000000141';
  select status into v_status from public.veiculo where id = '00000000-0000-4000-b000-000000000131';
  if v_status <> 'disponivel' then raise exception 'FALHOU 1c: rota inativa, veiculo ficou %', v_status; end if;

  update public.rota set status = 'ativa' where id = '00000000-0000-4000-b000-000000000141';
  select status into v_status from public.veiculo where id = '00000000-0000-4000-b000-000000000131';
  if v_status <> 'em_rota' then raise exception 'FALHOU 1d: rota reativada, veiculo ficou %', v_status; end if;

  raise notice 'OK 1: vincular, inativar e reativar a rota atualizam o status do veiculo';
end;
$$;


-- ---- 2. Troca de veiculo, manutencao e edicao manual ---------------
do $$
declare v_a status_veiculo; v_b status_veiculo;
begin
  update public.rota set veiculo_id = '00000000-0000-4000-b000-000000000132'
   where id = '00000000-0000-4000-b000-000000000141';
  select status into v_a from public.veiculo where id = '00000000-0000-4000-b000-000000000131';
  select status into v_b from public.veiculo where id = '00000000-0000-4000-b000-000000000132';
  if v_a <> 'disponivel' or v_b <> 'em_rota' then
    raise exception 'FALHOU 2a: apos troca, A=% B=%', v_a, v_b;
  end if;

  -- Manutencao e escolha da secretaria e nao e sobrescrita pelo vinculo
  update public.veiculo set status = 'manutencao' where id = '00000000-0000-4000-b000-000000000132';
  update public.rota set status = 'ativa' where id = '00000000-0000-4000-b000-000000000141';
  select status into v_b from public.veiculo where id = '00000000-0000-4000-b000-000000000132';
  if v_b <> 'manutencao' then raise exception 'FALHOU 2b: manutencao foi sobrescrita: %', v_b; end if;

  -- Saindo da manutencao, o status volta a seguir o vinculo
  update public.veiculo set status = 'disponivel' where id = '00000000-0000-4000-b000-000000000132';
  select status into v_b from public.veiculo where id = '00000000-0000-4000-b000-000000000132';
  if v_b <> 'em_rota' then raise exception 'FALHOU 2c: saiu da manutencao e ficou %', v_b; end if;

  -- Marcar "em rota" a mao um veiculo sem rota nao cola
  update public.veiculo set status = 'em_rota' where id = '00000000-0000-4000-b000-000000000131';
  select status into v_a from public.veiculo where id = '00000000-0000-4000-b000-000000000131';
  if v_a <> 'disponivel' then raise exception 'FALHOU 2d: sem rota, aceitou %', v_a; end if;

  raise notice 'OK 2: troca de veiculo, manutencao e edicao manual coerentes';
end;
$$;


-- ---- 3. Presenca com alocacao por dia ------------------------------
-- O aluno tem a alocacao generica (todos os dias) e a do dia de hoje na
-- mesma rota, como a distribuicao automatica cria desde a 0022. O
-- manifesto precisa listar a MESMA alocacao em que confirmar_presenca grava.
insert into public.estudante (id, nome, cpf, universidade_id, cidade_id, status_documental) values
  ('00000000-0000-4000-b000-000000000151', 'Aluno Dia', '00000000272',
   '00000000-0000-4000-b000-000000000111', '00000000-0000-4000-b000-000000000101', 'aprovado'),
  ('00000000-0000-4000-b000-000000000152', 'Aluno Outra Rota', '00000000353',
   '00000000-0000-4000-b000-000000000111', '00000000-0000-4000-b000-000000000101', 'aprovado');

insert into public.rota (id, nome, cidade_origem_id, cidade_destino_id, veiculo_id, motorista_id,
                         horario_partida, horario_retorno) values
  ('00000000-0000-4000-b000-000000000142', 'Rota Dois', '00000000-0000-4000-b000-000000000101',
   '00000000-0000-4000-b000-000000000101', '00000000-0000-4000-b000-000000000131',
   '00000000-0000-4000-b000-000000000121', '00:00', '23:59');

insert into public.alocacao_estudante (id, estudante_id, rota_id, situacao, ativa, dia_semana) values
  ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-b000-000000000151',
   '00000000-0000-4000-b000-000000000141', 'alocado', true, null),
  ('00000000-0000-4000-c000-000000000002', '00000000-0000-4000-b000-000000000151',
   '00000000-0000-4000-b000-000000000141', 'alocado', true, extract(dow from current_date)::smallint),
  -- generica na Rota Veiculo, mas hoje viaja na Rota Dois
  ('00000000-0000-4000-c000-000000000003', '00000000-0000-4000-b000-000000000152',
   '00000000-0000-4000-b000-000000000141', 'alocado', true, null),
  ('00000000-0000-4000-c000-000000000004', '00000000-0000-4000-b000-000000000152',
   '00000000-0000-4000-b000-000000000142', 'alocado', true, extract(dow from current_date)::smallint);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000102', true);

do $$
declare
  v_gravada uuid;
  v_manifesto uuid[];
begin
  perform public.confirmar_presenca('00000000-0000-4000-b000-000000000151', 'ida', current_date);

  select alocacao_id into v_gravada from public.presenca
   where data = current_date and confirmou_ida
     and alocacao_id in ('00000000-0000-4000-c000-000000000001', '00000000-0000-4000-c000-000000000002');
  if v_gravada is distinct from '00000000-0000-4000-c000-000000000002' then
    raise exception 'FALHOU 3a: presenca gravada na alocacao %, esperava a do dia', v_gravada;
  end if;

  -- Mesma regra de src/lib/manifesto.ts: alocacoes validas hoje, uma por
  -- estudante (a do dia vence a generica), so as da rota pedida.
  select array_agg(id order by id) into v_manifesto from (
    select distinct on (a.estudante_id) a.id, a.rota_id
      from public.alocacao_estudante a
     where a.ativa and a.situacao = 'alocado'
       and (a.dia_semana = extract(dow from current_date)::smallint or a.dia_semana is null)
       and a.estudante_id in ('00000000-0000-4000-b000-000000000151', '00000000-0000-4000-b000-000000000152')
     order by a.estudante_id, a.dia_semana nulls last
  ) x where x.rota_id = '00000000-0000-4000-b000-000000000141';

  if v_manifesto is distinct from array['00000000-0000-4000-c000-000000000002'::uuid] then
    raise exception 'FALHOU 3b: manifesto da Rota Veiculo listou %', v_manifesto;
  end if;
  if not v_gravada = any (v_manifesto) then
    raise exception 'FALHOU 3c: a tela nao enxergaria a confirmacao';
  end if;

  raise notice 'OK 3: confirmar ida grava na alocacao do dia, que e a listada no manifesto';
end;
$$;

rollback;
