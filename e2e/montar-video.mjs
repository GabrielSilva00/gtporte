/**
 * Junta as gravações dos testes num vídeo só: resultados/testes-e2e-gtporte.mp4
 *
 * Abre com um cartão de apresentação, cada teste ganha um cartão de título
 * e cada cena (painel, app do estudante, app do motorista) aparece com a
 * legenda do passo em execução ao lado. Fecha com o resultado de cada teste,
 * lido de resultados/resultado.json.
 *
 * Uso: node montar-video.mjs   (depois de npx playwright test)
 */
import { chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const DIR = path.join(import.meta.dirname, 'resultados')
const TMP = path.join(DIR, 'montagem')
const SAIDA = path.join(DIR, 'testes-e2e-gtporte.mp4')
const L = 1440
const A = 900
const FONTE = '/usr/share/fonts/opentype/inter/Inter-Regular.otf'
const FONTE_B = '/usr/share/fonts/opentype/inter/Inter-Bold.otf'
const FUNDO = '0x0B1B3A'
const NOME_TELA = { painel: 'Painel da secretaria', estudante: 'App do estudante', motorista: 'App do motorista' }

const cenas = JSON.parse(fs.readFileSync(path.join(DIR, 'cenas.json'), 'utf8'))
const resultado = JSON.parse(fs.readFileSync(path.join(DIR, 'resultado.json'), 'utf8'))
fs.rmSync(TMP, { recursive: true, force: true })
fs.mkdirSync(TMP, { recursive: true })

const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args])
const duracao = (arq) =>
  Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', arq]).toString())

function quebrar(texto, largura) {
  const linhas = []
  let atual = ''
  for (const p of texto.split(' ')) {
    if ((atual + ' ' + p).trim().length > largura) {
      linhas.push(atual)
      atual = p
    } else atual = (atual + ' ' + p).trim()
  }
  if (atual) linhas.push(atual)
  return linhas.join('\n')
}

let nTexto = 0
function arquivoTexto(texto) {
  const arq = path.join(TMP, `t${++nTexto}.txt`)
  fs.writeFileSync(arq, texto)
  return arq
}

function texto(t, { x, y, tamanho, cor = 'white', fonte = FONTE, de, ate, espaco = 12 }) {
  const quando = de === undefined ? '' : `:enable='between(t,${de.toFixed(2)},${ate.toFixed(2)})'`
  return `drawtext=fontfile=${fonte}:textfile=${arquivoTexto(t)}:x=${x}:y=${y}:fontsize=${tamanho}:fontcolor=${cor}:line_spacing=${espaco}${quando}`
}

// ---------- cartões (HTML renderizado pelo próprio Chromium) ----------
const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: L, height: A } })
async function cartao(nome, html, segundos) {
  await pagina.setContent(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>
    body{margin:0;width:${L}px;height:${A}px;background:radial-gradient(circle at 80% 20%,#17366F,#0B1B3A 65%);
      color:#F3F6FB;font-family:Inter,'Plus Jakarta Sans',Arial,sans-serif;display:flex;flex-direction:column;justify-content:center;padding:0 120px;box-sizing:border-box}
    .tag{color:#F5B700;font-size:24px;font-weight:700;letter-spacing:4px;text-transform:uppercase}
    h1{font-size:68px;line-height:1.05;margin:18px 0 22px;letter-spacing:-1.5px}
    p{font-size:28px;line-height:1.45;color:#A8B6CF;margin:0 0 10px;max-width:1100px}
    .faixa{position:absolute;left:0;bottom:70px;width:100%;height:8px;background:repeating-linear-gradient(90deg,#F5B700 0 56px,transparent 56px 96px);opacity:.85}
    table{border-collapse:collapse;font-size:26px;margin-top:10px} td{padding:12px 28px 12px 0;border-bottom:1px solid #22345A} td.n{white-space:nowrap}
    .ok{color:#3DDC97;font-weight:700} .falha{color:#FF6B6B;font-weight:700}
  </style></head><body>${html}<div class="faixa"></div></body></html>`)
  const png = path.join(TMP, `${nome}.png`)
  await pagina.screenshot({ path: png })
  const mp4 = path.join(TMP, `${nome}.mp4`)
  ff(['-loop', '1', '-t', String(segundos), '-i', png, '-f', 'lavfi', '-t', String(segundos), '-i', 'anullsrc=r=44100:cl=stereo',
    '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-shortest', mp4])
  return mp4
}

const partes = []
partes.push(
  await cartao(
    '00-abertura',
    `<div class="tag">GTPorte · Testes de Software · B2</div>
     <h1>Testes end-to-end com IA<br>e Playwright</h1>
     <p>A IA (Claude Code) abriu o sistema num navegador comandado pelo Playwright, olhou cada tela por captura
     de imagem e decidiu onde clicar e o que digitar. Com o caminho validado, escreveu os três testes que você vê
     rodando agora, em um banco zerado.</p>
     <p>Painel da secretaria, app do estudante e app do motorista, em sequência.</p>`,
    7,
  ),
)

// ---------- cenas ----------
const testes = [...new Set(cenas.map((c) => c.teste))]
const descricao = {
  'Teste 1': 'A secretaria cadastra a universidade e a rota R07 (Birigui → UniSALESIANO), com motorista, veículo e horários.',
  'Teste 2': 'A estudante cria a conta e envia os documentos; a secretaria aprova e distribui; a rota e o QR Code aparecem no celular.',
  'Teste 3': 'O motorista registra o embarque, coloca a viagem em rota e publica um aviso; a estudante acompanha e lê.',
}
for (const [i, teste] of testes.entries()) {
  const [rotulo, titulo] = teste.split(': ')
  partes.push(
    await cartao(
      `${String(i + 1).padStart(2, '0')}-titulo`,
      `<div class="tag">${rotulo} de 3</div><h1>${titulo.charAt(0).toUpperCase() + titulo.slice(1)}</h1><p>${descricao[rotulo] ?? ''}</p>`,
      4.5,
    ),
  )
  for (const [j, cena] of cenas.filter((c) => c.teste === teste).entries()) {
    const total = duracao(cena.video)
    const leg = cena.legendas
    const filtros = []
    const celular = cena.tela !== 'painel'
    let base
    if (celular) {
      // Celular à esquerda, explicação do passo à direita
      const x = 170
      const y = 28
      base = `[0:v]fps=30,setpts=PTS-STARTPTS[v];color=c=${FUNDO}:s=${L}x${A}:r=30:d=${total}[bg];` +
        `[bg]drawbox=x=${x - 10}:y=${y - 10}:w=410:h=864:color=0x22345A:t=fill[bg2];[bg2][v]overlay=${x}:${y}:shortest=1`
      filtros.push(texto(`${rotulo} · cena ${j + 1}`, { x: 660, y: 150, tamanho: 26, cor: '0xF5B700', fonte: FONTE_B }))
      filtros.push(texto(NOME_TELA[cena.tela], { x: 660, y: 195, tamanho: 50, fonte: FONTE_B }))
      leg.forEach((l, k) => {
        const ate = k + 1 < leg.length ? leg[k + 1].t : total
        filtros.push(texto(`Passo ${k + 1} de ${leg.length}`, { x: 660, y: 310, tamanho: 26, cor: '0x93A4C3', de: l.t, ate }))
        filtros.push(texto(quebrar(l.texto, 30), { x: 660, y: 360, tamanho: 42, de: l.t, ate, espaco: 18 }))
      })
    } else {
      // Painel em cima, faixa de legenda embaixo
      base = `[0:v]fps=30,setpts=PTS-STARTPTS[v];color=c=${FUNDO}:s=${L}x${A}:r=30:d=${total}[bg];[bg][v]overlay=0:0:shortest=1`
      filtros.push(`drawbox=x=0:y=810:w=${L}:h=6:color=0xF5B700:t=fill`)
      filtros.push(texto(`${rotulo} · ${NOME_TELA[cena.tela]}`, { x: 40, y: 830, tamanho: 22, cor: '0xF5B700', fonte: FONTE_B }))
      leg.forEach((l, k) => {
        const ate = k + 1 < leg.length ? leg[k + 1].t : total
        filtros.push(texto(l.texto, { x: 40, y: 860, tamanho: 30, de: l.t, ate }))
        filtros.push(texto(`passo ${k + 1}/${leg.length}`, { x: L - 190, y: 830, tamanho: 22, cor: '0x93A4C3', de: l.t, ate }))
      })
    }
    const saida = path.join(TMP, `${String(i + 1).padStart(2, '0')}-cena-${j + 1}.mp4`)
    ff(['-i', cena.video, '-f', 'lavfi', '-t', String(total), '-i', 'anullsrc=r=44100:cl=stereo',
      '-filter_complex', `${base},${filtros.join(',')},format=yuv420p[out]`,
      '-map', '[out]', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-shortest', saida])
    partes.push(saida)
  }
}

// ---------- resultado ----------
const linhas = resultado.suites
  .flatMap((s) => s.specs)
  .map((s) => {
    const r = s.tests[0].results.at(-1)
    const ok = s.ok
    return `<tr><td class="n">${s.title.split(': ')[0]}</td><td>${s.title.split(': ')[1]}</td>
      <td class="n ${ok ? 'ok' : 'falha'}">${ok ? 'PASSOU' : 'FALHOU'}</td><td class="n">${(r.duration / 1000).toFixed(1).replace('.', ',')} s</td></tr>`
  })
  .join('')
partes.push(
  await cartao(
    '99-resultado',
    `<div class="tag">Resultado</div><h1>${resultado.stats.expected} de ${resultado.stats.expected + resultado.stats.unexpected} testes passaram</h1>
     <table>${linhas}</table>
     <p style="margin-top:28px">Os defeitos visuais que a IA encontrou olhando as telas estão no relatório (resultado-testes-e2e.md).</p>`,
    8,
  ),
)
await navegador.close()

fs.writeFileSync(path.join(TMP, 'lista.txt'), partes.map((p) => `file '${p}'`).join('\n'))
ff(['-f', 'concat', '-safe', '0', '-i', path.join(TMP, 'lista.txt'), '-c', 'copy', '-movflags', '+faststart', SAIDA])
console.log(`vídeo: ${SAIDA} (${duracao(SAIDA).toFixed(1)} s)`)
