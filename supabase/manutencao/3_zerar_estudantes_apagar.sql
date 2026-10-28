-- ============================================================================
-- ZERAR ESTUDANTES — PASSO 3 DE 3: APAGAR  (DESTRUTIVO E SEM DESFAZER)
--
-- Apaga TODOS os estudantes e tudo que depende deles:
--   cadastro, login (auth.users), documentos, grade, alocações em rotas,
--   presenças, pedidos de volta e de troca, alterações cadastrais, feedbacks,
--   conversas, mensagens, notificações, push, log das alocações/documentos e
--   os avisos de "ônibus chegando" de hoje.
--
-- NÃO apaga: funcionários (admin/operador), motoristas, rotas, veículos,
-- universidades, cidades, paradas, comunicados, configurações.
--
-- Como usar (Supabase → SQL Editor, que roda como o usuário postgres):
--   1. Faça backup (Database → Backups) se houver qualquer dado que importe.
--   2. Rode o passo 2 (conferir) e confira os números.
--   3. Rode este arquivo inteiro. Ele roda numa transação: se qualquer
--      verificação de segurança falhar, nada é apagado.
--   4. Rode o passo 2 (conferir) de novo: tudo deve estar em 0 (e os "FICA" iguais).
--   5. Apague pelo painel as pastas listadas em "Storage" (veja o fim do arquivo).
--
-- Quer só ensaiar? Troque o COMMIT do final por ROLLBACK.
-- ============================================================================

begin;

-- Contagem do que NÃO pode mudar; comparada antes e depois, no fim.
create temp view _contagem as
select 'funcionarios' as chave, count(*) as n from public.perfil where tipo in ('admin', 'operador')
union all select 'motoristas',     count(*) from public.motorista
union all select 'rotas',          count(*) from public.rota
union all select 'veiculos',       count(*) from public.veiculo
union all select 'universidades',  count(*) from public.universidade
union all select 'cidades',        count(*) from public.cidade
union all select 'paradas',        count(*) from public.parada_rota
union all select 'comunicados',    count(*) from public.comunicado;

create temp table _antes on commit drop as select * from _contagem;

-- Quem é aluno: só perfis do tipo 'estudante' (nunca funcionário ou motorista).
create temp table _perfis_aluno on commit drop as
select id from public.perfil where tipo = 'estudante';

-- 1. Mensagens fora do que o cascade alcança ------------------------------------
-- Tabela antiga de mensagens (secretaria <-> aluno): senão ficariam órfãs.
delete from public.mensagem
 where remetente_id    in (select id from _perfis_aluno)
    or destinatario_id in (select id from _perfis_aluno);

-- Mensagens do aluno nos grupos das rotas: senão ficariam sem autor.
delete from public.conversa_mensagem
 where autor_id in (select id from _perfis_aluno);

-- 2. Estudantes -----------------------------------------------------------------
-- O ON DELETE CASCADE leva junto: documento, grade_horaria, alocacao_estudante
-- (e dela presenca e solicitacao_volta), troca_rota, alteracao_cadastral,
-- alteracao_grade, feedback e conversa (com suas mensagens).
delete from public.estudante;

-- 3. Rastros nos motoristas e na secretaria -------------------------------------
-- Avisos "nova mensagem", "cadastro validado" e "ônibus chegando" só existem por
-- causa de alunos; sem eles ficariam contadores apontando para o nada.
delete from public.notificacao
 where tipo in ('mensagem', 'onibus', 'cadastro');

-- Histórico de auditoria das alocações e dos documentos apagados.
delete from public.log_administrativo
 where entidade in ('alocacao_estudante', 'documento');

-- Os avisos de chegada saem uma vez por dia e por trecho: sem isto, um teste
-- feito hoje antes desta limpeza impediria o aviso do teste real.
delete from public.passagem_universidade
 where data = current_date;

-- 4. Contas de login ------------------------------------------------------------
-- Apagar o usuário do Auth leva o perfil (FK em cascata), as inscrições de push,
-- as notificações e as sessões. O aluno precisará se cadastrar de novo.
-- (Para manter os logins e só zerar o cadastro, apague este bloco: o aluno entra
--  e cai direto em "Completar cadastro".)
delete from auth.users
 where id in (select id from _perfis_aluno);

-- 5. Verificações de segurança --------------------------------------------------
-- Qualquer falha aqui cancela a transação inteira: nada é apagado.
do $$
declare
  r record;
begin
  for r in
    select a.chave, a.n as antes, d.n as depois
      from _antes a join _contagem d using (chave)
     where a.n <> d.n
  loop
    raise exception 'ABORTADO: "%" tinha % e agora tem %. Nada foi apagado.', r.chave, r.antes, r.depois;
  end loop;

  if (select n from _contagem where chave = 'funcionarios') = 0 then
    raise exception 'ABORTADO: não há nenhum administrador/operador. Nada foi apagado.';
  end if;

  if exists (select 1 from public.estudante)
     or exists (select 1 from public.perfil where tipo = 'estudante') then
    raise exception 'ABORTADO: ainda restam estudantes. Nada foi apagado.';
  end if;
end $$;

drop view _contagem;

commit;

-- ============================================================================
-- FALTA FAZER À MÃO: os ARQUIVOS dos documentos
--
-- O Supabase bloqueia DELETE em storage.objects por SQL (os arquivos reais
-- ficariam órfãos). Pelo painel: Storage → bucket "documentos" → entre em cada
-- pasta listada no passo 2 em "Storage → documentos/<pasta>/" e apague-a.
-- NÃO apague a pasta "motorista": é onde ficam os documentos dos motoristas
-- (o passo 2 não a lista).
-- Se o passo 2 mostrar linhas "Storage" depois de rodar este passo, as pastas
-- são justamente as que sobraram dos alunos.
-- ============================================================================
