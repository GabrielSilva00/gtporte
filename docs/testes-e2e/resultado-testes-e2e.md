# Testes end-to-end com IA e Playwright: GTPorte

**Disciplina:** Testes de Software, trabalho final (B2)
**Sistema testado:** GTPorte, Gestão do Transporte Universitário (TCC)
**Dupla:** Caio Vinicius de Souza Feltrin e Gabriel Ferreira da Silva
**Execução:** 19/11/2026, 20h44 (horário de Brasília)
**Resultado geral:** **3 de 3 testes passaram** (2 min 31 s no total). Durante a execução, a IA encontrou **5 defeitos** e registrou 1 observação de usabilidade.

---

## 1. Como a IA testou o sistema

A ferramenta de IA foi o **Claude Code**. Ele comandou um navegador Chromium por meio do **Playwright** (versão 1.63). O trabalho teve duas etapas.

1. **Exploração visual.** A IA abriu cada tela num navegador comandado pelo Playwright e tirou uma captura de imagem a cada passo. Olhando a imagem, decidiu onde clicar e o que digitar, como uma pessoa faria. Às vezes clicou pela posição na tela, às vezes pelo texto do botão. Foi assim que percorreu os três requisitos principais do zero:
   - cadastrar a universidade e a rota;
   - cadastrar a estudante, validar os documentos e alocá-la;
   - conduzir a viagem com check-in e aviso.

   Nessa etapa a IA descobriu, olhando as telas, coisas que o código sozinho não mostra:
   - a regra de senha forte no cadastro;
   - o motivo obrigatório para desfazer um check-in;
   - os defeitos visuais da seção 5.
2. **Testes automatizados.** Com o caminho validado, a IA escreveu os três testes em Playwright (pasta `e2e/` do repositório). Eles rodam num banco zerado, gravam vídeo e salvam uma captura em cada ponto de verificação. O vídeo entregue mostra essa execução, com a explicação de cada passo ao lado da tela.

### Ambiente

O teste não usa o Supabase de produção, para não sujar os dados reais. Ele roda numa cópia local montada em Docker com os serviços do Supabase:
- Postgres 17;
- GoTrue (login);
- PostgREST (API);
- Storage (arquivos).

As **38 migrations do projeto** são aplicadas do zero antes de cada execução. Os três apps (painel, estudante e motorista) rodam com o código atual do repositório.

| Item | Valor |
|---|---|
| Painel da secretaria | navegador desktop 1440×810 |
| Apps do estudante e do motorista | celular 390×844 (toque) |
| Fuso e idioma do navegador | America/Sao_Paulo, pt-BR |
| Contas de teste | secretaria (admin) e motorista João Pereira; a estudante é criada pelo próprio teste |
| Fora do ambiente de teste | Realtime (atualização ao vivo), mapas do OpenStreetMap e câmera do celular |

---

## 2. Teste 1: a secretaria cadastra universidade e rota

**Arquivo:** `e2e/01-secretaria-cadastra-universidade-e-rota.e2e.ts`
**Requisitos:** RF06 Universidades, RF08 Rotas, RF21 Autenticação
**Resultado:** ✅ **PASSOU** em 45,0 s

| # | Passo | O que foi verificado | Resultado |
|---|---|---|---|
| 1 | Login da secretaria no painel | Painel abre na Visão geral | ✅ |
| 2 | Universidades → Nova: nome, cidade, endereço e CEP; pino no mapa | Formulário aceita os dados e marca o campus | ✅ |
| 3 | Salvar | Toast "Universidade cadastrada." e a UniSALESIANO Araçatuba aparece na busca | ✅ |
| 4 | Rotas → Nova rota: Birigui → Araçatuba, atende a UniSALESIANO | Universidade recém-criada já aparece como opção | ✅ |
| 5 | Veículo GTP1E23 (28 lugares), motorista João Pereira, 18:00 / 22:40 | Selects e horários preenchidos | ✅ |
| 6 | Salvar rota | Toast "Rota cadastrada."; card **R07, ATIVA**, com motorista, veículo, horários, universidade e ocupação **0/28** | ✅ |

**Evidências:** `evidencias/Teste1-painel-01` a `04`.

---

## 3. Teste 2: cadastro do estudante, validação, alocação e QR Code

**Arquivo:** `e2e/02-estudante-cadastro-validacao-e-rota.e2e.ts`
**Requisitos:** RF01 Cadastro, RF02 Upload de documentos, RF03 Validação, RF09 Distribuição automática, RF11 Rotas do estudante, RF13 Presença
**Resultado:** ✅ **PASSOU** em 69,8 s

| # | Passo | O que foi verificado | Resultado |
|---|---|---|---|
| 1 | App do estudante → Criar conta. Passo 1: nome, CPF, nascimento, telefone, cidade, endereço | Avança para o passo 2 | ✅ |
| 2 | Passo 2: UniSALESIANO, Engenharia de Software, 5º semestre, aulas de seg a sáb das 19:00 às 22:30 | Cada dia marcado abre os campos de horário (12 campos) | ✅ |
| 3 | Passo 3: anexar RG, CPF, matrícula e residência (PDF) | "4 de 4 anexado(s). Faltam 0." | ✅ |
| 4 | Passo 4: e-mail e senha forte → Criar conta | O app **volta ao login com o e-mail já preenchido** | ✅ |
| 5 | Login da estudante | "Documentação em análise"; "Minha Rota" bloqueada ("Liberado após a validação") | ✅ |
| 6 | Painel → Documentos → Ana Beatriz Moreira | Os 4 documentos aparecem como pendentes | ✅ |
| 7 | Aprovar tudo | Toast "Todos os documentos aprovados." e os 4 viram "aprovado" | ✅ |
| 8 | Alocação → Executar alocação | R07 com **1/28** ("restam 27"): a aluna foi para a rota compatível com a grade dela | ✅ |
| 9 | App do estudante, novo login | Tela inicial mostra "R07 · Birigui → UniSALESIANO", 18:00 / 22:40 | ✅ |
| 10 | Minha Rota → dia de hoje (destacado "Hoje") | Detalhe com motorista João Pereira e veículo GTP1E23 | ✅ |
| 11 | Confirmar ida | Toast "Presença confirmada!" e o **QR Code de embarque** com o código da aluna | ✅ |

**Evidências:** `evidencias/Teste2-estudante-*` e `evidencias/Teste2-painel-*`.

---

## 4. Teste 3: o motorista conduz a viagem e avisa os estudantes

**Arquivo:** `e2e/03-motorista-viagem-checkin-e-aviso.e2e.ts`
**Requisitos:** RF12 Passageiros do motorista, RF13 Presença, RF15 Acompanhamento da viagem, RF16 Comunicação motorista → estudante
**Resultado:** ✅ **PASSOU** em 35,9 s

| # | Passo | O que foi verificado | Resultado |
|---|---|---|---|
| 1 | Login do motorista com o login curto `joao.pereira` (sem e-mail) | Login aceito; a R07 do dia aparece "Aguardando" | ✅ |
| 2 | Check-in | A Ana aparece com a ida já confirmada (pelo QR do teste 2) e o código dela na lista | ✅ |
| 3 | Desfazer o check-in | O app **exige um motivo**; toast de cancelamento e a aluna volta a "Pendente" (0/1) | ✅ |
| 4 | Digitar o código da aluna (caminho de quando a câmera não lê o QR) | Toast "Ana: Presença de ida confirmada" e **1/1** | ✅ |
| 5 | Viagem → "Em rota" | Toast "Situação: Em rota" | ✅ |
| 6 | Avisos → Novo → enviar | Toast "Aviso enviado" e o aviso na lista da rota | ✅ |
| 7 | App da estudante, login | Tela inicial mostra **"Motorista a caminho"** | ✅ |
| 8 | Minha Rota → hoje | Situação "Em rota" e o aviso em **"Avisos do motorista"** | ✅ |

**Evidências:** `evidencias/Teste3-motorista-*` e `evidencias/Teste3-estudante-*`.

---

## 5. Defeitos encontrados pela IA olhando as telas

Os testes verificam os requisitos funcionais, e todos funcionam. Ao comparar cada captura com o que a tela deveria mostrar, a IA anotou estes defeitos:

| # | Onde | O que aparece | O que deveria aparecer | Causa provável | Gravidade |
|---|---|---|---|---|---|
| D1 | Painel → Alocação, após "Executar alocação" | "95 estudantes alocados" | 19 estudantes; o card ao lado mostra 19 | A mensagem conta as alocações por dia (19 alunos × 5 dias), não os alunos (`src/pages/Alocacao.tsx`) | Média: informa um número errado à secretaria |
| D2 | App do motorista → Viagem | "5/28 vagas" com 1 aluno na rota | "1/28 vagas", como no painel | A contagem de passageiros soma as linhas de alocação de todos os dias da semana (`count(*)` em `alocacao_estudante`) | Média: o motorista vê a lotação errada |
| D3 | App do estudante → Minha Rota | "Birigui → Araç…" | "Birigui → Araçatuba" | A seta foi escrita como `→` direto no JSX, que não interpreta o escape (`estudante-app/src/pages/MinhaRota.tsx:58`) | Baixa: visual |
| D4 | App do estudante → Minha Rota → "Ida confirmada" | "2026-" no lugar do horário | O horário da confirmação, ex.: "20:23" | `fmtHora` corta os 5 primeiros caracteres de uma data completa (`MinhaRota.tsx:42`) | Baixa: visual |
| D5 | Apps do estudante e do motorista | "Presenca de hoje", "Solicitar so a volta", "Presenca cancelada", "Presenca de ida confirmada", "Comprovante de matricula/residencia" | Com acento: Presença, só, matrícula, residência | Textos escritos sem acento no app e em mensagens do banco | Baixa: ortografia |

**Observação (usabilidade, não é defeito):** o aviso do motorista aparece só dentro de "Minha Rota". Ele não entra no sino de notificações da estudante, que mostrou apenas "Cadastro validado". Quem não abrir a tela da rota pode não ver o aviso.

**Limites do ambiente (não são defeitos do sistema):**
- os mapas aparecem cinza, porque o OpenStreetMap não é acessível no ambiente de teste;
- a pré-visualização dos PDFs fica em branco no Chromium sem interface;
- o tempo real (Realtime) não sobe no ambiente local, por isso a estudante entra de novo para ver as mudanças.

---

## 6. Síntese

| Teste | Fluxo | Telas | Resultado | Tempo |
|---|---|---|---|---|
| 1 | Secretaria cadastra universidade e rota | Painel | ✅ Passou | 45,0 s |
| 2 | Estudante se cadastra; secretaria valida e aloca; estudante vê a rota e o QR Code | App do estudante + painel | ✅ Passou | 69,8 s |
| 3 | Motorista registra o embarque, inicia a viagem e avisa; estudante acompanha | App do motorista + app do estudante | ✅ Passou | 35,9 s |

Os três testes juntos percorrem o caminho principal do GTPorte de ponta a ponta. Os três perfis atuam (secretaria, estudante e motorista) e cobrem 12 requisitos funcionais, com os dados passando de um app para o outro pelo mesmo banco. Todos os requisitos testados funcionaram.

O ganho de usar uma IA que enxerga a tela foram os defeitos D1 a D5. Nenhum deles quebra o fluxo, por isso um teste que só confere se o botão funciona não os pegaria. Mas todos aparecem para o usuário, e D1 e D2 mostram números errados à secretaria e ao motorista.

## 7. Como repetir

```bash
cd e2e
npm install
./ambiente/resetar.sh            # Supabase local em Docker, migrations e contas de teste
./ambiente/subir-apps.sh &       # painel :5173, estudante :5180, motorista :5190
./rodar.sh                       # zera o banco, roda os 3 testes e monta o vídeo
```

A saída fica em `e2e/resultados/`:
- relatório HTML do Playwright;
- `resultado.json`;
- capturas de evidência;
- o vídeo `testes-e2e-gtporte.mp4`.
