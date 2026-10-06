"""Gera os diagramas entidade-relacionamento (07 a 09) a partir do banco criado pelas migrations.

1. Aplique supabase/migrations/*.sql num PostgreSQL local (com os esquemas auth e storage simulados).
2. Exporte os metadados para uma pasta, separados por "|":
     cols.psv  tabela|coluna|tipo|anulavel|posicao  (information_schema.columns)
     pks.psv   tabela|coluna                        (chaves primárias)
     fks.psv   tabela|coluna|tabela_referenciada    (chaves estrangeiras)
     uniq.psv  tabela|coluna                        (restrições e índices únicos)
3. python docs/diagramas/gerar_der.py <pasta-dos-psv> docs/diagramas
"""
import sys, os
pg, saida = sys.argv[1], sys.argv[2]
def ler(n): return [l.rstrip('\n').split('|') for l in open(os.path.join(pg,n),encoding='utf-8') if l.strip()]
cols={}
for t,c,ty,nul,pos in ler('cols.psv'): cols.setdefault(t,[]).append((c,ty,nul=='YES'))
pks={}
for t,c in ler('pks.psv'): pks.setdefault(t,set()).add(c)
fks=[(t,c,r) for t,c,r in ler('fks.psv')]
fkcols={(t,c) for t,c,r in fks}
uniq={(t,u) for t,u in ler('uniq.psv') if ',' not in u}

GRUPOS={
 '07-der-cadastros': ('DER — pessoas, acesso e cadastros',
   ['perfil','permissao_pagina','estudante','motorista','documento','documento_motorista','motorista_curso',
    'motorista_contato_emergencia','universidade','cidade','grade_horaria','alteracao_cadastral','alteracao_grade',
    'organizacao','organizacao_universidade','organizacao_abrangencia','configuracao_sistema'], 8),
 '08-der-operacao': ('DER — rotas, alocação e presença',
   ['rota','veiculo','parada_rota','rota_universidade','alocacao_estudante','presenca','localizacao_rota',
    'passagem_universidade','solicitacao_volta','troca_rota','feedback'], 12),
 '09-der-comunicacao': ('DER — comunicação, notificações e auditoria',
   ['conversa','conversa_mensagem','conversa_leitura','motivo_conversa','mensagem','mensagem_modelo','comunicado',
    'aviso_rota','notificacao','push_inscricao','log_administrativo'], 10),
}
IGNORAR={'criado_em','atualizado_em'}
ESCOLHA={
 'perfil':'nome email login tipo ativo','estudante':'nome prontuario cpf curso perfil_uso status_documental periodo_tipo periodo_numero ativo',
 'motorista':'nome cpf cnh categoria_cnh validade_cnh vinculo situacao status_documental','documento':'tipo storage_path status observacao revisado_em',
 'documento_motorista':'tipo storage_path validade status','motorista_curso':'tipo descricao validade','motorista_contato_emergencia':'nome parentesco telefone',
 'universidade':'nome latitude longitude raio_aviso_m ativa','cidade':'nome uf','grade_horaria':'dia_semana hora_inicio hora_fim',
 'alteracao_cadastral':'campo valor_anterior valor_novo status','alteracao_grade':'grade status',
 'organizacao':'razao_social cnpj contrato_numero periodo_letivo_inicio periodo_letivo_fim','organizacao_universidade':'convenio vigencia_inicio vigencia_fim',
 'organizacao_abrangencia':'observacao','configuracao_sistema':'valor descricao',
 'rota':'codigo nome horario_partida horario_retorno status situacao_operacional','veiculo':'placa modelo capacidade_maxima status',
 'parada_rota':'ordem nome latitude longitude minutos_partida','alocacao_estudante':'dia_semana situacao origem ativa',
 'presenca':'data checkin_aluno_ida_em checkin_aluno_volta_em embarque_ida_em embarque_volta_em cancelou_ida cancelou_volta motivo_tipo_ida motivo_tipo_volta',
 'localizacao_rota':'latitude longitude registrado_em','passagem_universidade':'data trecho entrou_em saiu_em avisou_a_caminho',
 'solicitacao_volta':'data justificativa status','troca_rota':'data trecho status','feedback':'nota comentario',
 'conversa':'tipo destino situacao ultima_em','conversa_mensagem':'corpo eh_bot criado_em','conversa_leitura':'lida_ate',
 'motivo_conversa':'destino titulo ordem','mensagem':'tipo motivo status assunto expira_em','mensagem_modelo':'titulo automatica evento',
 'comunicado':'titulo alcance prioridade expira_em','aviso_rota':'mensagem','notificacao':'tipo titulo urgente lida_em',
 'push_inscricao':'endpoint','log_administrativo':'acao entidade detalhe criado_em'}
for nome,(titulo,tabs,maxcols) in GRUPOS.items():
    refs=sorted({r for t,c,r in fks if t in tabs and r not in tabs} | {t for t,c,r in fks if r in tabs and t not in tabs and nome=='x'})
    L=['@startuml '+nome.split('-',1)[1],'!include estilo.iuml','hide circle','hide empty members','left to right direction',
       'skinparam linetype ortho','skinparam nodesep 28','skinparam ranksep 45',
       'skinparam entity {','  BackgroundColor<<ref>> #EDEDED','  BorderColor<<ref>> #A6A6A6','  HeaderBackgroundColor<<ref>> #EDEDED','}','']
    for t in tabs:
        L.append(f'entity {t} {{')
        cs=cols[t]; pk=pks.get(t,set())
        for c,ty,nul in cs:
            if c in pk: L.append(f'  * <b>{c}</b> : {ty} <<PK>>')
        L.append('  --')
        n=0; resto=0
        for c,ty,nul in cs:
            if c in pk: continue
            if (t,c) in fkcols:
                L.append(f'  {"" if nul else "* "}{c} : {ty} <<FK>>'); continue
        esc=ESCOLHA.get(t,'').split()
        tipos={c:(ty,nul) for c,ty,nul in cs}
        for c in esc:
            ty,nul=tipos[c]; L.append(f'  {"" if nul else "* "}{c} : {ty}')
        resto=sum(1 for c,ty,nul in cs if c not in pk and (t,c) not in fkcols and c not in esc)
        if resto: L.append(f'  <i>… mais {resto} colunas</i>')
        L.append('}')
    for r in refs:
        L.append(f'entity {r} <<ref>> {{\n  * <b>id</b> : uuid <<PK>>\n}}')
    L.append('')
    for t,c,r in fks:
        if t not in tabs: continue
        if r not in tabs and r not in refs: continue
        nul=[x for x in cols[t] if x[0]==c][0][2]
        um=(t,c) in uniq or (pks.get(t)=={c})
        lado_t = ('|o' if um else '}o')
        lado_r = ('o|' if nul else '||')
        L.append(f'{t} {lado_t}--{lado_r} {r}')
    L.append('@enduml')
    open(os.path.join(saida,nome+'.puml'),'w',encoding='utf-8').write('\n'.join(L)+'\n')
    print(nome, len(tabs), 'tabelas,', len(refs),'refs')
