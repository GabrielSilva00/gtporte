-- Publica o estado da viagem sem depender de atualizações de GPS.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rota'
     ) then
    alter publication supabase_realtime add table public.rota (id, situacao_operacional);
  end if;
end;
$$;
