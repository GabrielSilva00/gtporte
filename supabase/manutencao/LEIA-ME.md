# Manutenção do banco: rodar em ordem no Supabase → SQL Editor

| # | Arquivo | O que faz |
|---|---|---|
| 1 | `1_migrations_pendentes.sql` | Aplica as migrations 0028 (status automático do veículo) e 0029 (links dos apps). Idempotente: pode rodar de novo sem erro. |
| 2 | `2_zerar_estudantes_conferir.sql` | Só conta o que o passo 3 apagaria e lista as pastas do Storage. Não altera nada. |
| 3 | `3_zerar_estudantes_apagar.sql` | **Apaga** todos os estudantes e o que depende deles. Sem volta: faça backup antes. Aborta sozinho se funcionários, motoristas, rotas, veículos ou universidades mudarem. |

Depois do passo 3, apague pelo painel (Storage → bucket `documentos`) as pastas dos alunos listadas no passo 2.
