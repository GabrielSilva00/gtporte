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
