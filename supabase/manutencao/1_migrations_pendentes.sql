-- ============================================================================
-- GTPORTE — MIGRATIONS PENDENTES (rodar PRIMEIRO, no Supabase → SQL Editor)
--
-- Contém, nesta ordem:
--   0028_status_veiculo_automatico  (status do veículo acompanha as rotas)
--   0029_links_dos_apps             (endereços dos apps para o link /instalar)
--
-- As duas são idempotentes: se alguma já foi aplicada, rodar de novo não causa erro
-- nem duplica nada. Cole o arquivo inteiro e execute uma vez.
-- ============================================================================

-- ########## 0028_status_veiculo_automatico.sql ##########
-- ---------------------------------------------------------------------
-- Status do veiculo acompanha o vinculo com rotas
--
-- Ate aqui o status do veiculo ('disponivel', 'em_rota', 'manutencao')
-- era so o que alguem escolhia no cadastro da frota. Vincular o veiculo
-- a uma rota nao mudava nada, e a tela de Veiculos mostrava como
-- "Disponivel" um onibus que ja estava escalado.
--
-- Regra, aplicada por gatilho em toda mudanca de rota:
--   * veiculo com alguma rota nao inativa      -> 'em_rota'
--   * veiculo sem nenhuma rota nao inativa     -> 'disponivel'
--   * veiculo em 'manutencao' nao e alterado: a manutencao e uma decisao
--     da secretaria e vale mais que o vinculo. Ao tirar da manutencao, o
--     status volta a ser calculado pelo vinculo.
--
-- Idempotente: pode ser reexecutada.
-- ---------------------------------------------------------------------

create or replace function public.sincronizar_status_veiculo(p_veiculo_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_veiculo_id is null then
    return;
  end if;

  update public.veiculo v
     set status = case
                    when exists (
                      select 1 from public.rota r
                       where r.veiculo_id = v.id and r.status <> 'inativa'
                    ) then 'em_rota'::status_veiculo
                    else 'disponivel'::status_veiculo
                  end
   where v.id = p_veiculo_id
     and v.status <> 'manutencao';
end;
$$;

-- Uso interno do gatilho; nao e exposta na API.
revoke execute on function public.sincronizar_status_veiculo(uuid) from public, anon, authenticated;

create or replace function public.trg_rota_status_veiculo()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.sincronizar_status_veiculo(new.veiculo_id);
  end if;
  -- Troca de veiculo ou rota apagada: o veiculo antigo pode ter ficado livre
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.veiculo_id is distinct from new.veiculo_id) then
    perform public.sincronizar_status_veiculo(old.veiculo_id);
  end if;
  return null;
end;
$$;

drop trigger if exists trg_rota_status_veiculo on public.rota;
create trigger trg_rota_status_veiculo
  after insert or delete or update of veiculo_id, status on public.rota
  for each row execute function public.trg_rota_status_veiculo();

-- Quem edita o veiculo na tela de Veiculos tambem nao consegue deixar o
-- status em desacordo com as rotas: so 'manutencao' e escolha livre.
create or replace function public.trg_veiculo_status_coerente()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status <> 'manutencao' then
    new.status := case
                    when exists (
                      select 1 from public.rota r
                       where r.veiculo_id = new.id and r.status <> 'inativa'
                    ) then 'em_rota'::status_veiculo
                    else 'disponivel'::status_veiculo
                  end;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_veiculo_status_coerente on public.veiculo;
create trigger trg_veiculo_status_coerente
  before insert or update of status on public.veiculo
  for each row execute function public.trg_veiculo_status_coerente();

-- Acerta a frota que ja existe
select public.sincronizar_status_veiculo(id) from public.veiculo;


-- ########## 0029_links_dos_apps.sql ##########
-- ---------------------------------------------------------------------
-- Endereços publicados dos aplicativos do estudante e do motorista.
--
-- Configurações → Acessos usava links para o login do próprio painel
-- (/login?publico=...), que não é o app de ninguém. Agora a secretaria
-- informa onde cada app está publicado e o painel monta o link de
-- instalação (<endereço>/instalar) e o QR code a partir daqui.
--
-- Leitura: qualquer usuário autenticado (policy config_select, 0002).
-- Escrita: só administrador (config_write_admin).
-- Idempotente.
-- ---------------------------------------------------------------------
insert into public.configuracao_sistema (chave, valor, descricao) values
  ('app_estudante_url', '', 'Endereço publicado do aplicativo do estudante (ex.: https://estudante.gtporte.com.br)'),
  ('app_motorista_url', '', 'Endereço publicado do aplicativo do motorista (ex.: https://motorista.gtporte.com.br)')
on conflict (chave) do nothing;
