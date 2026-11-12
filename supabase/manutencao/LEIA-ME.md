# Manutenção do banco: rodar em ordem no Supabase → SQL Editor

| # | Arquivo | O que faz |
|---|---|---|
| 1 | `1_migrations_pendentes.sql` | Aplica as migrations 0028 (status automático do veículo) e 0029 (links dos apps). Idempotente: pode rodar de novo sem erro. |
| 2 | `2_zerar_estudantes_conferir.sql` | Só conta o que o passo 3 apagaria e lista as pastas do Storage. Não altera nada. |
| 3 | `3_zerar_estudantes_apagar.sql` | **Apaga** todos os estudantes e o que depende deles. Sem volta: faça backup antes. Aborta sozinho se funcionários, motoristas, rotas, veículos ou universidades mudarem. |
| 4 | `4_migrations_0030_0031.sql` | Aplica a 0030 (distribuição escolhe a rota de cada dia pela cidade, universidade e horário daquele dia) e a 0031 (mensagem direta da secretaria para estudantes e motoristas). Idempotente. Não depende dos passos 2 e 3. Depois, rode a distribuição de novo em Alocação. |
| 5 | `5_migration_0032.sql` | Aplica a 0032: na tela de Alocação, a secretaria vincula o estudante a uma rota diferente em cada dia da semana. Idempotente. |
| 6 | `6_migration_0033.sql` | Aplica a 0033: estudante posto na fila de espera pela secretaria ("Remover da rota") volta a ser alocado pela distribuição automática. Idempotente. Depois, rode "Executar alocação". |
| 7 | `7_migrations_0034_0036.sql` | Paradas de ida e volta (0034); motorista escreve para a secretaria, documentos exigidos configuráveis e "fazer outra rota" com motivo (0035); **correção de segurança** no cadastro (ninguém mais vira administrador se cadastrando pelo app), login do estudante criado pela secretaria e redefinição de senha (0036). Idempotente. |
| 8 | `8_migration_0037.sql` | Campo **Situação** do estudante (ativo, pendente, inativo; pendente vira ativo sozinho quando a documentação é aprovada) e proteção: o estudante não consegue mais alterar pela API a própria situação nem a documentação. Rode antes de publicar o painel. Idempotente. |
| 9 | `9_migration_0038.sql` | Coloca o banco no fuso **America/Sao_Paulo**. Sem isso, depois das 21h o banco já estava no dia seguinte: o app do estudante mostrava a rota de amanhã e a presença ia para a data errada. Idempotente. Se o app continuar mostrando o dia errado logo depois, reinicie o projeto em Settings → General → Restart project, para a API abrir conexões novas. |

Depois do passo 3, apague pelo painel (Storage → bucket `documentos`) as pastas dos alunos listadas no passo 2.
