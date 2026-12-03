-- A reativação abre uma nova entrada na fila, mantendo as alocações anteriores no histórico.
create or replace function public.tg_recolocar_estudante_na_fila()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.alocacao_estudante (estudante_id, situacao, origem, motivo)
  select new.id, 'fila_espera', 'automatica', 'Estudante reativado. Aguardando distribuição.'
  where not exists (
    select 1 from public.alocacao_estudante a where a.estudante_id = new.id and a.ativa
  ) and exists (
    select 1 from public.alocacao_estudante a
    where a.estudante_id = new.id and a.situacao = 'alocado' and a.rota_id is not null
  )
  on conflict do nothing;

  return new;
end;
$$;

revoke all on function public.tg_recolocar_estudante_na_fila() from public, anon, authenticated;

drop trigger if exists recolocar_estudante_na_fila on public.estudante;
create trigger recolocar_estudante_na_fila
after update on public.estudante
for each row when (old.situacao <> 'ativo' and new.situacao = 'ativo')
execute function public.tg_recolocar_estudante_na_fila();

-- Corrige reativações anteriores à 0039 quando o último encerramento tinha
-- vínculo com uma rota, o cadastro voltou a ser atualizado e a fila ficou vazia.
insert into public.alocacao_estudante (estudante_id, situacao, origem, motivo)
select e.id, 'fila_espera', 'automatica', 'Estudante reativado. Aguardando distribuição.'
from public.estudante e
cross join lateral (
  select a.encerrado_em
  from public.alocacao_estudante a
  where a.estudante_id = e.id and not a.ativa and a.encerrado_em is not null
  order by a.encerrado_em desc
  limit 1
) ultimo
where e.situacao = 'ativo'
  and e.atualizado_em > ultimo.encerrado_em
  and exists (
    select 1 from public.alocacao_estudante a
    where a.estudante_id = e.id and not a.ativa and a.encerrado_em = ultimo.encerrado_em
      and a.situacao = 'alocado' and a.rota_id is not null
  )
  and not exists (
    select 1 from public.alocacao_estudante a where a.estudante_id = e.id and a.ativa
  )
on conflict do nothing;
