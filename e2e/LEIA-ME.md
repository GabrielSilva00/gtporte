# Testes end-to-end (Playwright)

Três testes que percorrem o GTPorte de ponta a ponta, nos três perfis:

| Arquivo | O que testa |
|---|---|
| `01-secretaria-cadastra-universidade-e-rota.e2e.ts` | Painel: universidade e rota R07 |
| `02-estudante-cadastro-validacao-e-rota.e2e.ts` | Cadastro do estudante, validação dos documentos, alocação, rota e QR Code |
| `03-motorista-viagem-checkin-e-aviso.e2e.ts` | Check-in, viagem em rota e aviso do motorista lido pelo estudante |

Eles contam uma história só e rodam em ordem, num **Supabase local em
Docker**: nada toca o banco de produção.

## Rodar

```bash
cd e2e
npm install
./ambiente/resetar.sh        # sobe Postgres, GoTrue, PostgREST e Storage; aplica as migrations; cria as contas
./ambiente/subir-apps.sh     # em outro terminal: gateway :54321, painel :5173, estudante :5180, motorista :5190
./rodar.sh                   # zera o banco, roda os testes e monta o vídeo
```

`rodar.sh` sempre zera o banco antes: o teste 1 cria a universidade e a
rota, e não pode encontrá-las já cadastradas. Os testes precisam rodar de
segunda a sábado (a grade da estudante não tem domingo, então domingo não
tem "rota de hoje").

## Saída (`resultados/`, fora do git)

- `relatorio-html/`: relatório do Playwright (`npx playwright show-report resultados/relatorio-html`)
- `resultado.json`: resultado de cada teste
- `evidencias/`: captura de cada ponto verificado
- `testes-e2e-gtporte.mp4`: as gravações de todas as cenas num vídeo só,
  com a legenda do passo ao lado (montado por `montar-video.mjs`)

O relatório entregue na disciplina está em `docs/testes-e2e/`.

## Contas de teste

Só existem no Supabase local, criadas por `ambiente/preparar.sh`:

| Perfil | Login | Senha |
|---|---|---|
| Secretaria (admin) | secretaria@gtporte.local | secretaria123 |
| Motorista | joao.pereira | motorista123 |
| Estudante | criada pelo teste 2: ana.moreira@aluno.test | Estudante@123 |
