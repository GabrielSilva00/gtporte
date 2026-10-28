-- ============================================================================
-- ZERAR ESTUDANTES — PASSO 2 DE 3: CONFERIR (não altera nada)
--
-- Rode no Supabase → SQL Editor ANTES do passo 3. Mostra quantas linhas serão
-- apagadas em cada tabela e quais pastas do Storage precisarão ser removidas
-- à mão (o Supabase não deixa apagar o arquivo real por SQL).
--
-- Também serve depois do passo 3: tudo deve aparecer com 0.
-- ============================================================================

with perfis_aluno as (
  select id from public.perfil where tipo = 'estudante'
),
itens as (
  select 1 as ordem, 'Estudantes (cadastro)'                       as item, count(*) as quantidade from public.estudante
  union all select 2,  'Contas de login de estudantes (auth.users)',        count(*) from perfis_aluno
  union all select 3,  'Documentos enviados',                               count(*) from public.documento
  union all select 4,  'Grade de aulas',                                    count(*) from public.grade_horaria
  union all select 5,  'Alocações em rotas (por dia da semana)',            count(*) from public.alocacao_estudante
  union all select 6,  'Presenças (confirmações, check-ins, cancelamentos)', count(*) from public.presenca
  union all select 7,  'Pedidos de volta avulsa',                           count(*) from public.solicitacao_volta
  union all select 8,  'Pedidos de troca de rota',                          count(*) from public.troca_rota
  union all select 9,  'Alterações cadastrais pendentes/revisadas',         count(*) from public.alteracao_cadastral
  union all select 10, 'Alterações de grade pendentes/revisadas',           count(*) from public.alteracao_grade
  union all select 11, 'Feedbacks',                                         count(*) from public.feedback
  union all select 12, 'Conversas diretas de alunos',                       count(*) from public.conversa where estudante_id is not null
  union all select 13, 'Mensagens escritas por alunos (conversas e grupos)', count(*) from public.conversa_mensagem m
                                                                             where m.autor_id in (select id from perfis_aluno)
  union all select 14, 'Mensagens antigas (tabela mensagem) de/para alunos', count(*) from public.mensagem
                                                                             where remetente_id in (select id from perfis_aluno)
                                                                                or destinatario_id in (select id from perfis_aluno)
  union all select 15, 'Notificações de alunos',                            count(*) from public.notificacao
                                                                             where perfil_id in (select id from perfis_aluno)
  union all select 16, 'Notificações geradas por alunos p/ motoristas e secretaria', count(*) from public.notificacao
                                                                             where tipo in ('mensagem', 'onibus', 'cadastro')
                                                                               and perfil_id not in (select id from perfis_aluno)
  union all select 17, 'Inscrições de push de alunos',                      count(*) from public.push_inscricao
                                                                             where perfil_id in (select id from perfis_aluno)
  union all select 18, 'Registros de log (alocações e documentos)',         count(*) from public.log_administrativo
                                                                             where entidade in ('alocacao_estudante', 'documento')
  union all select 19, 'Avisos de "ônibus chegando" de hoje',               count(*) from public.passagem_universidade
                                                                             where data = current_date
  union all
  -- Pastas do bucket "documentos" que NÃO são de motorista: são as dos alunos.
  -- Os arquivos dos motoristas ficam em documentos/motorista/<id>/ e nunca entram aqui.
  select 20, 'Storage → documentos/' || coalesce((storage.foldername(name))[1], '(raiz)') || '/ (apagar pelo painel)',
         count(*)
    from storage.objects
   where bucket_id = 'documentos'
     and coalesce((storage.foldername(name))[1], '') <> 'motorista'
     and coalesce((storage.foldername(name))[1], '') not in (select id::text from public.motorista)
   group by (storage.foldername(name))[1]
  union all
  -- O que NÃO será apagado (para você conferir que está tudo aí).
  select 90, 'FICA: funcionários (admin/operador)',      count(*) from public.perfil where tipo in ('admin', 'operador')
  union all select 91, 'FICA: motoristas',               count(*) from public.motorista
  union all select 92, 'FICA: rotas',                    count(*) from public.rota
  union all select 93, 'FICA: veículos',                 count(*) from public.veiculo
  union all select 94, 'FICA: universidades',            count(*) from public.universidade
  union all select 95, 'FICA: cidades',                  count(*) from public.cidade
)
select item, quantidade from itens order by ordem, item;
