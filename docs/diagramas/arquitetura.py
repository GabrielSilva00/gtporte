"""Gera os diagramas de arquitetura do RT-TDS (contexto, containers e componentes) em SVG.

Uso: python docs/diagramas/arquitetura.py   (grava os .svg ao lado deste arquivo)
Para PNG: node docs/diagramas/renderizar.mjs
"""
from pathlib import Path
from html import escape

AQUI = Path(__file__).resolve().parent
FONTE = "'Liberation Sans', Arial, Helvetica, sans-serif"

AZUL = ('#1F4E79', '#DEEAF6', '#F3F7FB')
VERDE = ('#385723', '#E2EFDA', '#F4F9F0')
LARANJA = ('#9C5700', '#FCE4D0', '#FEF5EE')
CINZA = ('#595959', '#EDEDED', '#F7F7F7')
ESCURO = ('#163A5C', '#1F4E79', '#1F4E79')


class Svg:
    def __init__(self, w, h):
        self.w, self.h, self.p = w, h, []

    def add(self, s):
        self.p.append(s)

    def texto(self, x, y, s, tam=14, peso='normal', cor='#222', ancora='middle', estilo='normal'):
        self.add(f'<text x="{x}" y="{y}" font-size="{tam}" font-weight="{peso}" font-style="{estilo}" '
                 f'fill="{cor}" text-anchor="{ancora}">{escape(s)}</text>')

    def linhas(self, x, y, lst, tam=13, cor='#333', ancora='middle', entre=None, peso='normal', estilo='normal'):
        entre = entre or tam * 1.32
        for i, s in enumerate(lst):
            self.texto(x, y + i * entre, s, tam, peso, cor, ancora, estilo)
        return y + len(lst) * entre

    def caixa(self, x, y, w, h, cores, titulo=None, sub=None, corpo=(), tam_titulo=16, raio=8, borda=2,
              tracejada=False, alinhar='middle', tam_corpo=13, fundo=None):
        borda_cor, cab, fd = cores
        dash = ' stroke-dasharray="7 5"' if tracejada else ''
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{raio}" fill="{fundo or fd}" '
                 f'stroke="{borda_cor}" stroke-width="{borda}"{dash}/>')
        cy = y + 24
        if titulo:
            cor_t = '#fff' if cores is ESCURO else borda_cor
            self.texto(x + w / 2, cy, titulo, tam_titulo, 'bold', cor_t)
            cy += 19
        if sub:
            cor_s = '#DCE6F0' if cores is ESCURO else '#666'
            self.texto(x + w / 2, cy, sub, 12, 'normal', cor_s)
            cy += 20
        if corpo:
            cor_c = '#fff' if cores is ESCURO else '#333'
            xa = x + w / 2 if alinhar == 'middle' else x + 14
            self.linhas(xa, cy + 2, corpo, tam_corpo, cor_c, alinhar)

    def pessoa(self, x, y, w, nome, desc):
        h = 74
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="37" fill="#F2F2F2" stroke="#404040" stroke-width="2"/>')
        cx = x + 34
        self.add(f'<circle cx="{cx}" cy="{y + 25}" r="9" fill="#404040"/>')
        self.add(f'<path d="M{cx - 15},{y + 56} q0,-20 15,-20 q15,0 15,20 z" fill="#404040"/>')
        self.texto(x + w / 2 + 14, y + 31, nome, 16, 'bold', '#111')
        self.texto(x + w / 2 + 14, y + 52, desc, 12, 'normal', '#555')

    def seta(self, pts, rotulo=None, pos=None, cor='#44546A', tracejada=False, dupla=False, tam=12, lado='middle'):
        d = 'M' + ' L'.join(f'{a},{b}' for a, b in pts)
        dash = ' stroke-dasharray="7 5"' if tracejada else ''
        ini = ' marker-start="url(#ini)"' if dupla else ''
        self.add(f'<path d="{d}" fill="none" stroke="{cor}" stroke-width="1.8"{dash}{ini} marker-end="url(#fim)"/>')
        if rotulo:
            if pos is None:
                (x1, y1), (x2, y2) = pts[len(pts) // 2 - 1], pts[len(pts) // 2]
                pos = ((x1 + x2) / 2, (y1 + y2) / 2)
            lst = rotulo if isinstance(rotulo, (list, tuple)) else [rotulo]
            larg = max(len(s) for s in lst) * tam * 0.53 + 12
            alt = len(lst) * tam * 1.3 + 6
            px, py = pos
            rx = px - larg / 2 if lado == 'middle' else (px if lado == 'start' else px - larg)
            self.add(f'<rect x="{rx}" y="{py - alt / 2}" width="{larg}" height="{alt}" rx="4" fill="#fff" opacity="0.94"/>')
            self.linhas(rx + larg / 2, py - alt / 2 + tam + 2, lst, tam, '#44546A', 'middle', estilo='italic')

    def salvar(self, nome):
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}" height="{self.h}" '
               f'viewBox="0 0 {self.w} {self.h}" font-family="{FONTE}">'
               '<defs>'
               '<marker id="fim" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">'
               '<path d="M0,0 L10,5 L0,10 z" fill="#44546A"/></marker>'
               '<marker id="ini" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">'
               '<path d="M0,0 L10,5 L0,10 z" fill="#44546A"/></marker>'
               '</defs>'
               f'<rect width="{self.w}" height="{self.h}" fill="#fff"/>' + ''.join(self.p) + '</svg>')
        (AQUI / nome).write_text(svg, encoding='utf-8')


def cabecalho(s, titulo, sub):
    s.texto(s.w / 2, 38, titulo, 24, 'bold', '#1F4E79')
    s.texto(s.w / 2, 62, sub, 14, 'normal', '#555')


def contexto():
    s = Svg(1000, 700)
    cabecalho(s, 'GTPORTE — Diagrama de Contexto', 'Quem usa o sistema e com quais serviços externos ele se comunica')
    s.pessoa(30, 95, 290, 'Estudante', 'Universitário que usa o ônibus')
    s.pessoa(355, 95, 290, 'Motorista', 'Conduz o ônibus da rota')
    s.pessoa(680, 95, 290, 'Secretaria de Transporte', 'Operadores e administradores')
    s.caixa(280, 300, 440, 112, ESCURO, 'GTPORTE', '[Sistema de transporte acadêmico]',
            ['Painel web da secretaria e aplicativos (PWA)', 'do estudante e do motorista sobre o Supabase'], tam_titulo=22, tam_corpo=14)
    s.caixa(30, 545, 290, 110, CINZA, 'Serviço de push', '[Google, Apple, Mozilla]',
            ['Entrega as notificações', 'mesmo com o app fechado'])
    s.caixa(355, 545, 290, 110, CINZA, 'OpenStreetMap', '[Mapas abertos]',
            ['Fornece as imagens do mapa', 'das rotas e paradas'])
    s.caixa(680, 545, 290, 110, CINZA, 'GPS e câmera do celular', '[APIs do navegador]',
            ['Posição do ônibus e leitura', 'do QR Code do estudante'])
    s.seta([(175, 169), (175, 230), (360, 230), (360, 296)],
           ['Cadastro, documentos, presença,', 'ônibus no mapa e conversas'], pos=(215, 230))
    s.seta([(500, 169), (500, 296)], ['Embarques, localização', 'e situação da rota'], pos=(500, 230))
    s.seta([(825, 169), (825, 230), (640, 230), (640, 296)],
           ['Validação, distribuição,', 'comunicados e relatórios'], pos=(785, 230))
    s.seta([(360, 416), (360, 490), (175, 490), (175, 541)], 'Envia Web Push (VAPID)', pos=(240, 490))
    s.seta([(500, 416), (500, 541)], 'Busca os mapas', pos=(500, 490))
    s.seta([(640, 416), (640, 490), (825, 490), (825, 541)], 'Lê posição e QR Code', pos=(760, 490), dupla=True)
    s.salvar('13-contexto.svg')


def containers():
    s = Svg(1000, 1010)
    cabecalho(s, 'GTPORTE — Diagrama de Containers',
              'Três aplicações web publicadas na Vercel; dados, regras e autenticação no Supabase')
    s.pessoa(30, 88, 290, 'Estudante', 'Celular, app instalado')
    s.pessoa(355, 88, 290, 'Motorista', 'Celular no ônibus')
    s.pessoa(680, 88, 290, 'Secretaria', 'Computador do setor')
    for x in (175, 500, 825):
        s.seta([(x, 162), (x, 206)])
    s.caixa(30, 210, 290, 220, VERDE, 'App do Estudante', '[PWA — React 18, Vite, Tailwind]',
            ['Rota do dia e da semana, ônibus', 'no mapa (Leaflet), QR Code de', 'embarque, presença, documentos,',
             'conversas e comunicados.', '', 'SQLite local (sql.js): cache das', 'consultas e fila de presenças e',
             'mensagens; recebe o push.'], tam_corpo=12.5)
    s.caixa(355, 210, 290, 220, VERDE, 'App do Motorista', '[PWA — React 18, Vite, Tailwind]',
            ['Viagem com GPS a cada 15 s,', 'check-in por QR Code (jsQR),', 'avisos, conversas e histórico.', '',
             'Sem internet: SQLite local', '(sql.js) com a lista de', 'passageiros em cache e a fila', 'de check-ins a enviar.'],
            tam_corpo=12.5)
    s.caixa(680, 210, 290, 220, AZUL, 'Painel Administrativo', '[SPA — React 18 e TanStack Query]',
            ['Cadastros, validação documental,', 'distribuição e alocação, presença,',
             'comunicados, central de mensagens,', 'relatórios em PDF (jsPDF) e', 'Excel (xlsx), permissões por página',
             'e links de instalação dos apps.', 'No celular, abre em modo consulta.'],
            tam_corpo=12.5)
    s.caixa(30, 520, 940, 330, AZUL, None, borda=2.5)
    s.texto(50, 552, 'Supabase', 20, 'bold', '#1F4E79', 'start')
    s.texto(150, 552, '[plataforma gerenciada: PostgreSQL, autenticação, arquivos e tempo real]', 13, 'normal', '#666', 'start')
    caixas = [
        (50, 'API REST', '[PostgREST]', ['Consultas e chamadas de', 'função (RPC) com o JWT']),
        (282, 'Auth', '[GoTrue]', ['Login por e-mail ou', 'login, sessão e perfil']),
        (514, 'Realtime', '[WebSocket]', ['Posições, mensagens', 'e notificações ao vivo']),
        (746, 'Storage', '[Buckets]', ['Documentos dos alunos', 'e dos motoristas']),
    ]
    for x, t, sub, c in caixas:
        s.caixa(x, 575, 204, 120, AZUL, t, sub, c, tam_titulo=15, fundo='#fff', borda=1.5)
    s.caixa(50, 720, 640, 112, VERDE, 'Banco de dados PostgreSQL',
            '38 tabelas · 6 views · 73 funções de negócio · 23 gatilhos',
            ['Row Level Security em todas as tabelas (94 políticas, mais 8 no Storage):', 'a permissão é decidida pelo banco, não pelo aplicativo.'],
            tam_titulo=15, fundo='#fff', borda=1.5)
    s.caixa(710, 720, 240, 112, LARANJA, 'Edge Function', '[Deno — enviar-push]',
            ['Disparada por webhook a cada', 'notificação nova; envia o push'], tam_titulo=15, fundo='#fff', borda=1.5)
    s.seta([(175, 434), (175, 516)], ['HTTPS/JSON', '+ WebSocket'], pos=(175, 476))
    s.seta([(500, 434), (500, 516)], ['HTTPS/JSON', '+ WebSocket'], pos=(500, 476))
    s.seta([(825, 434), (825, 516)], ['HTTPS/JSON', '+ WebSocket'], pos=(825, 476))
    s.seta([(692, 776), (706, 776)])
    s.caixa(380, 900, 290, 90, CINZA, 'Serviço de push', '[Google, Apple, Mozilla]', ['Entrega ao service worker'])
    s.caixa(700, 900, 270, 90, CINZA, 'OpenStreetMap', '[Imagens do mapa]', ['Mapas dos dois apps'])
    s.seta([(830, 836), (830, 870), (525, 870), (525, 896)], 'Web Push (VAPID)', pos=(680, 870))
    s.seta([(376, 945), (14, 945), (14, 320), (26, 320)], 'notificação no celular', pos=(190, 945), tracejada=True)
    s.add('<text x="335" y="1004" font-size="12" fill="#666" text-anchor="middle" font-style="italic">'
          'O push com o app fechado chega ao app do estudante</text>')
    s.salvar('14-containers.svg')


def componentes_banco():
    s = Svg(1000, 1005)
    cabecalho(s, 'GTPORTE — Componentes do backend (Supabase)',
              'A lógica de negócio fica no banco, em camadas com responsabilidades distintas')
    s.caixa(30, 85, 940, 120, AZUL, None)
    s.texto(48, 110, 'Camada de acesso', 17, 'bold', '#1F4E79', 'start')
    for i, (t, d) in enumerate([('API REST (PostgREST)', 'Tabelas, views e RPC'), ('Auth (GoTrue)', 'Login, sessão e JWT'),
                                ('Realtime', 'Mudanças ao vivo por WebSocket'), ('Row Level Security', '94 políticas nas tabelas')]):
        s.caixa(48 + i * 230, 125, 214, 64, AZUL, t, None, [d], tam_titulo=14, fundo='#fff', borda=1.5, tam_corpo=12)
    s.seta([(500, 207), (500, 231)])
    s.caixa(30, 235, 940, 330, CINZA, None)
    s.texto(48, 260, 'Dados — 38 tabelas por domínio', 17, 'bold', '#333', 'start')
    grupos = [
        ('Identidade e acesso', ['perfil', 'permissao_pagina', 'push_inscricao', 'organizacao (+2)', 'configuracao_sistema']),
        ('Cadastro e documentos', ['estudante', 'motorista (+2)', 'documento', 'documento_motorista', 'alteracao_cadastral',
                                   'alteracao_grade', 'universidade', 'cidade']),
        ('Operação', ['rota', 'veiculo', 'parada_rota', 'rota_universidade', 'grade_horaria', 'alocacao_estudante']),
        ('Presença e viagem', ['presenca', 'solicitacao_volta', 'troca_rota', 'localizacao_rota', 'passagem_universidade',
                               'feedback']),
        ('Comunicação', ['conversa', 'conversa_mensagem', 'motivo_conversa', 'mensagem (+modelo)',
                         'comunicado', 'aviso_rota', 'notificacao', 'log_administrativo']),
    ]
    for i, (t, itens) in enumerate(grupos):
        x = 44 + i * 186
        s.caixa(x, 275, 174, 276, CINZA, None, fundo='#fff', borda=1.5)
        s.texto(x + 87, 298, t, 13.5, 'bold', '#222')
        for j, it in enumerate(itens):
            s.add(f'<rect x="{x + 10}" y="{310 + j * 26}" width="154" height="22" rx="4" fill="#F2F2F2"/>')
            s.texto(x + 87, 326 + j * 26, it, 12, 'normal', '#333')
    s.seta([(500, 567), (500, 591)])
    s.caixa(30, 595, 940, 250, VERDE, None)
    s.texto(48, 620, 'Regras de negócio — funções SQL (security definer) e gatilhos', 17, 'bold', '#385723', 'start')
    funcs = [
        ('executar_distribuicao()', ['Cruza a grade de aulas com as', 'rotas, por dia, respeitando a', 'capacidade (RN02, RN03)']),
        ('confirmar_presenca()', ['Confirmação do aluno ou check-in', 'feito pelo motorista; ida e', 'volta independentes (RN04)']),
        ('decidir_troca_rota() e', ['decidir_solicitacao_volta():', 'pedidos do aluno aprovados', 'pelo motorista ou secretaria']),
        ('aprovar_documento()', ['e rejeitar_documento(): libera', 'o aluno para usar o transporte', '(RN01, RN07)']),
        ('tg_geofence_universidade', ['A cada posição do ônibus, mede', 'a distância às universidades e', 'avisa os alunos ("chegando")']),
        ('tg_notifica_mensagem e _validacao', ['Notificam o aluno de mensagem', 'nova e da validação do', 'cadastro (tempo real e push)']),
        ('trg_log_* (auditoria)', ['Registram em log_administrativo', 'as mudanças em rotas, veículos,', 'alocações e documentos']),
        ('trg_rota_status_veiculo', ['Põe o veículo "em rota" ao ligá-lo', 'a uma rota ativa e "disponível"', 'ao sair da última (RN18)']),
    ]
    for i, (t, c) in enumerate(funcs):
        x = 44 + (i % 4) * 230
        y = 635 + (i // 4) * 102
        s.caixa(x, y, 216, 94, VERDE, None, fundo='#fff', borda=1.5)
        s.texto(x + 108, y + 21, t, 12.5, 'bold', '#385723')
        s.linhas(x + 108, y + 41, c, 11.5, '#333')
    s.caixa(30, 865, 300, 120, LARANJA, 'Storage', '[buckets documentos e institucional]',
            ['Uma pasta por estudante ou', 'motorista; acesso restrito ao', 'dono e à secretaria (RLS)'])
    s.caixa(350, 865, 300, 120, LARANJA, 'Edge Function enviar-push', '[Deno]',
            ['Webhook de INSERT em notificacao;', 'envia Web Push (VAPID) às', 'inscrições do destinatário'])
    s.caixa(670, 865, 300, 120, LARANJA, 'Migrations versionadas', '[supabase/migrations]',
            ['28 arquivos SQL com tabelas,', 'políticas, funções e gatilhos;', 'testes SQL em supabase/testes'])
    s.salvar('15-componentes-backend.svg')


def componentes_apps():
    s = Svg(1000, 900)
    cabecalho(s, 'GTPORTE — Componentes dos aplicativos',
              'Organização interna das três aplicações React; todas falam com o Supabase pelo supabase-js')
    cols = [
        ('Painel Administrativo', AZUL, [
            ('Páginas (18)', ['Visão geral, Estudantes, Motoristas,', 'Veículos, Universidades, Rotas,', 'Pontos de parada, Alocação,',
                              'Presença, Documentos, Alterações,', 'Solicitações, Mensagens, Conversas,', 'Comunicados, Relatórios,',
                              'Funcionários, Configurações', '(no celular: modo consulta)']),
            ('Estado e dados', ['TanStack Query (cache e', 'revalidação), React Router,', 'rotas protegidas por perfil', 'e por página (minhas_paginas)']),
            ('Bibliotecas', ['exportar: PDF (jsPDF) e', 'Excel (xlsx); qrcode (links', 'dos apps); manifesto (lista de', 'passageiros); validarSenha']),
        ]),
        ('App do Estudante (PWA)', VERDE, [
            ('Telas (11)', ['Início (atalhos), Minha Rota', '(mapa ao vivo), Rotas da semana,', 'Documentos, Conversas, Histórico,',
                            'Feedback, Perfil, Completar', 'cadastro, Login, Instalar']),
            ('Hooks', ['useEstudante, useRotasSemana,', 'useConversas, useComunicados,', 'useGrade, useAlteracoes,',
                       'useAcesso, useNotificacoes,', 'useFilaOffline']),
            ('Bibliotecas', ['offline (SQLite sql.js: cache', 'e fila), cpf, push, instalacao,', 'TelaCarregamento (Three.js)']),
            ('Service worker', ['Precache do app e do SQLite', '(wasm); API em NetworkFirst', '(5 min); push-sw.js']),
        ]),
        ('App do Motorista (PWA)', VERDE, [
            ('Telas (10)', ['Viagem (GPS, situação), Check-in,', 'Avisos, Mensagens, Conversas,', 'Histórico, Documentos, Perfil,',
                            'Login, Instalar']),
            ('Hooks', ['useMotorista (rotas, passageiros,', 'avisos, conversas, histórico,', 'mapa), useAuth, useFilaOffline']),
            ('Bibliotecas', ['offline (SQLite sql.js: cache', 'e fila de check-ins), qr (jsQR),', 'instalacao, supabase']),
            ('Service worker', ['Precache do app e do SQLite', '(wasm); API em NetworkFirst', '(5 min)']),
        ]),
    ]
    alturas = [sum(34 + len(l) * 16.5 + 12 for _, l in b) for _, _, b in cols]
    alt_col = max(alturas) + 52
    base = 85 + alt_col + 25
    s.h = int(base + 100)
    for i, (titulo, cor, blocos) in enumerate(cols):
        x = 30 + i * 320
        s.caixa(x, 85, 300, alt_col, cor, titulo, None, tam_titulo=16)
        y = 125
        for t, linhas in blocos:
            h = 34 + len(linhas) * 16.5
            s.caixa(x + 12, y, 276, h, cor, None, fundo='#fff', borda=1.3)
            s.texto(x + 150, y + 20, t, 13, 'bold', cor[0])
            s.linhas(x + 150, y + 39, linhas, 12, '#333', entre=16.5)
            y += h + 12
    s.caixa(30, base, 940, 76, AZUL, 'Cliente supabase-js', None,
            ['Autenticação com JWT, consultas, RPC, upload ao Storage e assinatura do Realtime.',
             'Nos PWAs, o fetch é instrumentado para detectar queda de rede e acionar o modo off-line.'], tam_titulo=15)
    for x in (180, 500, 820):
        s.seta([(x, 85 + alt_col + 2), (x, base - 4)])
    s.salvar('16-componentes-apps.svg')


def no3d(s, x, y, w, h, titulo, sub=None, cor=AZUL, fundo='#F3F7FB', prof=10):
    b = cor[0]
    s.add(f'<path d="M{x},{y} l{prof},{-prof} h{w} v{h} l{-prof},{prof}" fill="#E4ECF5" stroke="{b}" stroke-width="1.6"/>')
    s.add(f'<path d="M{x + w},{y} l{prof},{-prof}" stroke="{b}" stroke-width="1.6"/>')
    s.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fundo}" stroke="{b}" stroke-width="1.8"/>')
    s.texto(x + w / 2, y + 20, titulo, 14, 'bold', b)
    if sub:
        s.texto(x + w / 2, y + 37, sub, 11.5, 'normal', '#666')


def artefato(s, x, y, w, h, nome, sub=None, cor='#44546A', banco=False):
    if banco:
        s.add(f'<path d="M{x},{y + 8} v{h - 16} a{w / 2},8 0 0 0 {w},0 v{-(h - 16)}" fill="#E2EFDA" stroke="#385723" stroke-width="1.4"/>')
        s.add(f'<ellipse cx="{x + w / 2}" cy="{y + 8}" rx="{w / 2}" ry="8" fill="#E2EFDA" stroke="#385723" stroke-width="1.4"/>')
        ty = y + h / 2 + 2 if sub else y + (h + 8) / 2 + 5
    else:
        s.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="3" fill="#fff" stroke="{cor}" stroke-width="1.3"/>')
        s.add(f'<path d="M{x + w - 16},{y + 5} h7 l5,5 v9 h-12 z" fill="#fff" stroke="{cor}" stroke-width="1"/>')
        ty = y + h / 2 + (-2 if sub else 5)
    s.texto(x + w / 2, ty, nome, 12.5, 'normal' if banco and not sub else 'bold', '#222')
    if sub:
        s.texto(x + w / 2, ty + 16, sub, 11, 'normal', '#555')


def implantacao():
    s = Svg(1000, 860)
    cabecalho(s, 'GTPORTE — Diagrama de Implantação', 'Onde cada parte do sistema roda em produção')
    no3d(s, 30, 100, 290, 195, 'Celular do estudante', '«Android ou iPhone»')
    s.add('<rect x="45" y="148" width="260" height="135" rx="6" fill="#fff" stroke="#8497B0" stroke-dasharray="5 4"/>')
    s.texto(175, 166, 'Navegador (Chrome / Safari)', 12, 'normal', '#555')
    artefato(s, 58, 176, 120, 48, 'App do', 'Estudante (PWA)')
    artefato(s, 188, 176, 106, 48, 'Service', 'worker')
    artefato(s, 58, 232, 236, 42, 'SQLite (sql.js): cache e fila', banco=True)
    no3d(s, 30, 315, 290, 235, 'Celular do motorista', '«Android ou iPhone»')
    s.add('<rect x="45" y="363" width="260" height="128" rx="6" fill="#fff" stroke="#8497B0" stroke-dasharray="5 4"/>')
    s.texto(175, 381, 'Navegador (Chrome / Safari)', 12, 'normal', '#555')
    artefato(s, 58, 392, 120, 46, 'App do', 'Motorista (PWA)')
    artefato(s, 188, 392, 106, 46, 'Service', 'worker')
    artefato(s, 58, 444, 236, 42, 'SQLite (sql.js): cache e fila', banco=True)
    artefato(s, 58, 498, 236, 40, 'GPS e câmera do aparelho')
    no3d(s, 30, 580, 290, 105, 'Computador da secretaria')
    s.add('<rect x="45" y="608" width="260" height="67" rx="6" fill="#fff" stroke="#8497B0" stroke-dasharray="5 4"/>')
    s.texto(175, 625, 'Navegador', 12, 'normal', '#555')
    artefato(s, 75, 630, 200, 38, 'Painel Administrativo (SPA)')

    no3d(s, 420, 100, 330, 470, 'Supabase Cloud', '«plataforma gerenciada»', fundo='#F7FAFD')
    s.add('<rect x="436" y="150" width="298" height="170" rx="6" fill="#fff" stroke="#1F4E79" stroke-width="1.3"/>')
    s.texto(585, 170, 'API Gateway (HTTPS e WSS)', 12.5, 'bold', '#1F4E79')
    for i, (n, d) in enumerate([('PostgREST', 'API REST'), ('GoTrue', 'autenticação'), ('Realtime', 'WebSocket'), ('Storage', 'arquivos')]):
        artefato(s, 448 + (i % 2) * 142, 184 + (i // 2) * 66, 132, 56, n, d)
    artefato(s, 470, 340, 230, 90, 'PostgreSQL', '38 tabelas, RLS, funções', banco=True)
    s.add('<rect x="436" y="450" width="298" height="104" rx="6" fill="#fff" stroke="#9C5700" stroke-width="1.3"/>')
    s.texto(585, 470, 'Edge Runtime (Deno)', 12.5, 'bold', '#9C5700')
    artefato(s, 490, 482, 190, 56, 'enviar-push', 'Edge Function')
    s.seta([(585, 322), (585, 336)])
    s.seta([(585, 432), (585, 446)], None)

    s.caixa(800, 395, 175, 110, CINZA, 'Serviços de push', '[Google, Apple, Mozilla]', ['Entregam ao app', 'do estudante'], tam_titulo=14, tam_corpo=12)
    s.caixa(800, 160, 175, 100, CINZA, 'OpenStreetMap', '[servidores de tiles]', ['Mapas dos apps'], tam_titulo=14, tam_corpo=12)
    no3d(s, 420, 640, 330, 175, 'Vercel', '«CDN — três projetos»', cor=('#404040', '', ''), fundo='#FAFAFA')
    for i, (n, d) in enumerate([('gtporte', 'painel (raiz)'), ('estudante-app', 'PWA'), ('motorista-app', 'PWA')]):
        artefato(s, 432 + i * 106, 690, 98, 60, n, d)
    s.texto(585, 790, 'Arquivos estáticos do vite build', 11.5, 'normal', '#666')
    no3d(s, 800, 640, 175, 175, 'GitHub', None, cor=('#404040', '', ''), fundo='#FAFAFA')
    artefato(s, 815, 672, 145, 50, 'Repositório', 'código e migrations')
    artefato(s, 815, 742, 145, 58, 'GitHub Actions', 'testes e build (CI)')
    s.seta([(887, 724), (887, 738)])

    s.seta([(322, 209), (416, 209)], ['HTTPS + WSS', '(JWT)'], pos=(369, 190))
    s.seta([(322, 415), (416, 415)], ['HTTPS + WSS', '(JWT)'], pos=(369, 396))
    s.seta([(322, 640), (360, 640), (360, 552), (416, 552)], ['HTTPS + WSS', '(JWT)'], pos=(369, 600))
    s.seta([(175, 688), (175, 738), (416, 738)], 'baixam os apps (/instalar)', pos=(290, 738), tracejada=True)
    s.seta([(682, 510), (796, 470)], 'Web Push', pos=(745, 470))
    s.seta([(796, 727), (752, 727)], None)
    s.texto(774, 718, 'publica', 11, 'normal', '#44546A', estilo='italic')
    s.salvar('17-implantacao.svg')


if __name__ == '__main__':
    contexto()
    containers()
    componentes_banco()
    componentes_apps()
    implantacao()
    print('ok')
