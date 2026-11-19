-- Dados mínimos para os testes E2E (só no Supabase local).
-- As contas são criadas antes pela API do GoTrue (preparar.sh); aqui elas
-- recebem o tipo certo e o motorista ganha cadastro e veículo.
update public.perfil set tipo = 'admin', nome = 'Secretaria de Transporte'
 where email = 'secretaria@gtporte.local';

update public.perfil set tipo = 'motorista', nome = 'João Pereira', login = 'joao.pereira'
 where email = 'joao.pereira@gtporte.local';

insert into public.motorista (perfil_id, nome, cnh, categoria_cnh, validade_cnh, telefone, email, status)
select p.id, 'João Pereira', '01234567890', 'D', current_date + 900, '(18) 99700-1234', p.email, 'aguardando'
  from public.perfil p
 where p.email = 'joao.pereira@gtporte.local'
   and not exists (select 1 from public.motorista m where m.perfil_id = p.id);

insert into public.veiculo (placa, modelo, ano, capacidade_maxima, status)
values ('GTP1E23', 'Micro-ônibus Volare W9', 2022, 28, 'disponivel')
on conflict do nothing;
