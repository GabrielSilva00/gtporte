-- =====================================================================
-- 0038 - Fuso horário do banco: America/Sao_Paulo
--
-- O Supabase cria o banco em UTC. As funções usam current_date e
-- extract(dow from current_date) para saber qual é "hoje" (rota do dia,
-- rotas da semana, presença, passagem pela universidade). Em UTC, depois
-- das 21h no Brasil o banco já está no dia seguinte: na quarta à noite o
-- app do estudante mostrava a rota de quinta, e a presença e o aviso de
-- chegada iam para a data errada.
--
-- Com o fuso do banco em America/Sao_Paulo, current_date, now()::date e o
-- dia da semana passam a seguir o horário local. Colunas timestamptz não
-- mudam: o instante gravado é o mesmo, só a exibição passa a ser local.
-- Vale para as conexões abertas depois desta migration.
-- =====================================================================

do $$
begin
  execute format('alter database %I set timezone to %L', current_database(), 'America/Sao_Paulo');
end;
$$;

-- Papéis usados pela API: se algum tiver fuso próprio, ele venceria o do
-- banco. Ajusta os que existirem; sem permissão, segue só com o do banco.
do $$
declare
  r text;
begin
  foreach r in array array['authenticator', 'authenticated', 'anon', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      begin
        execute format('alter role %I set timezone to %L', r, 'America/Sao_Paulo');
      exception when insufficient_privilege then
        raise notice 'sem permissão para ajustar o papel %, mantido o fuso do banco', r;
      end;
    end if;
  end loop;
end;
$$;

-- Esta sessão também, para quem rodar consultas logo em seguida.
set timezone to 'America/Sao_Paulo';
