-- ---------------------------------------------------------------------
-- Pontos de parada separados por trecho: ida e volta
--
-- A rota tinha uma lista so de paradas. Na volta o onibus sai das
-- universidades e passa pelos pontos em outra ordem (e as vezes por
-- outros pontos), entao a secretaria precisa cadastrar os dois trechos.
--
--   * parada_rota.trecho: 'ida' (padrao, vale para o que ja existe) ou
--     'volta'; a ordem passa a ser por rota e trecho.
--   * paradas_da_rota_completa devolve o trecho de cada parada, ida
--     primeiro; a ordem das universidades no aviso de chegada segue a ida.
-- Idempotente.
-- ---------------------------------------------------------------------

alter table public.parada_rota
  add column if not exists trecho text not null default 'ida';

do $$
begin
  alter table public.parada_rota
    add constraint parada_rota_trecho_valido check (trecho in ('ida', 'volta'));
exception when duplicate_object then null;
end;
$$;

alter table public.parada_rota drop constraint if exists parada_rota_rota_id_ordem_key;
alter table public.parada_rota drop constraint if exists parada_rota_rota_trecho_ordem_key;
alter table public.parada_rota
  add constraint parada_rota_rota_trecho_ordem_key unique (rota_id, trecho, ordem);

drop index if exists public.idx_parada_rota;
create index if not exists idx_parada_rota on public.parada_rota (rota_id, trecho, ordem) where ativo;


create or replace function public.paradas_da_rota_completa(p_rota_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'paradas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'ordem', p.ordem, 'nome', p.nome, 'endereco', p.endereco,
               'latitude', p.latitude, 'longitude', p.longitude,
               'universidade', u.nome, 'minutos_partida', p.minutos_partida,
               'trecho', p.trecho
             ) order by p.trecho = 'volta', p.ordem)
        from public.parada_rota p
        left join public.universidade u on u.id = p.universidade_id
       where p.rota_id = p_rota_id and p.ativo
    ), '[]'::jsonb),
    'veiculo', (
      select jsonb_build_object(
               'latitude', l.latitude, 'longitude', l.longitude,
               'registrado_em', l.registrado_em
             )
        from public.localizacao_rota l
       where l.rota_id = p_rota_id
       order by l.registrado_em desc
       limit 1
    ),
    'situacao', (select r.situacao_operacional from public.rota r where r.id = p_rota_id)
  );
$$;

revoke all on function public.paradas_da_rota_completa(uuid) from public, authenticated, anon;


create or replace function public.universidades_da_rota(p_rota_id uuid)
returns table (
  universidade_id uuid,
  nome            text,
  latitude        double precision,
  longitude       double precision,
  raio_m          integer,
  ordem           integer
)
language sql
stable
security definer
set search_path = public
as $$
  with pelas_paradas as (
    select p.universidade_id, min(p.ordem)::int as ordem,
           (array_agg(p.latitude order by p.ordem))[1]  as lat,
           (array_agg(p.longitude order by p.ordem))[1] as lng
      from public.parada_rota p
     where p.rota_id = p_rota_id and p.ativo and p.universidade_id is not null
       and p.trecho = 'ida'
     group by p.universidade_id
  ),
  pelos_alunos as (
    select distinct e.universidade_id
      from public.alocacao_estudante a
      join public.estudante e on e.id = a.estudante_id
     where a.rota_id = p_rota_id and a.ativa and a.situacao = 'alocado'
  ),
  todas as (
    select universidade_id from pelas_paradas
    union
    select universidade_id from pelos_alunos
  )
  select u.id, u.nome,
         coalesce(u.latitude, pp.lat),
         coalesce(u.longitude, pp.lng),
         u.raio_aviso_m,
         coalesce(pp.ordem, 1000)
    from todas t
    join public.universidade u on u.id = t.universidade_id
    left join pelas_paradas pp on pp.universidade_id = u.id
   order by coalesce(pp.ordem, 1000), u.nome;
$$;

revoke all on function public.universidades_da_rota(uuid) from public, authenticated, anon;
