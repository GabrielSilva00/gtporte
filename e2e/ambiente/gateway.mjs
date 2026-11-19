// Gateway local no lugar do Kong/Envoy do Supabase: encaminha
// /auth/v1 -> GoTrue, /rest/v1 -> PostgREST e /storage/v1 -> Storage.
// Realtime não sobe no ambiente de teste: o app segue sem atualização ao vivo.
import http from 'node:http'

const ALVOS = {
  '/auth/v1': 'http://localhost:9999',
  '/rest/v1': 'http://localhost:3000',
  '/storage/v1': 'http://localhost:5000',
}
const PORTA = Number(process.env.PORTA ?? 54321)

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD',
  'access-control-expose-headers': 'content-range,content-length,x-total-count',
  'access-control-max-age': '86400',
}

http
  .createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors)
      return res.end()
    }
    const prefixo = Object.keys(ALVOS).find((p) => req.url.startsWith(p))
    if (!prefixo) {
      res.writeHead(404, cors)
      return res.end('{"message":"rota não existe no ambiente de teste"}')
    }
    const destino = new URL(ALVOS[prefixo] + (req.url.slice(prefixo.length) || '/'))
    const headers = { ...req.headers, host: destino.host }
    // O Storage monta URLs públicas com este prefixo
    if (prefixo === '/storage/v1') headers['x-forwarded-prefix'] = '/storage/v1'
    const proxy = http.request(destino, { method: req.method, headers }, (r) => {
      const h = { ...r.headers }
      for (const k of Object.keys(h)) if (k.startsWith('access-control-')) delete h[k]
      res.writeHead(r.statusCode ?? 502, { ...h, ...cors })
      r.pipe(res)
    })
    proxy.on('error', (e) => {
      res.writeHead(502, cors)
      res.end(JSON.stringify({ message: String(e) }))
    })
    req.pipe(proxy)
  })
  .listen(PORTA, () => console.log(`gateway em http://localhost:${PORTA}`))
