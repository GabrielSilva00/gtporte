import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { IconeBusca, IconePino } from './icons'

export interface Coordenada {
  lat: number
  lng: number
}

interface Props {
  /** Ponto marcado; nulo enquanto ninguém escolheu o lugar. */
  valor: Coordenada | null
  onMudar: (c: Coordenada) => void
  /** Desenha o círculo do raio de aviso em volta do ponto, em metros. */
  raio?: number | null
  /** Endereço usado por "Localizar no mapa" (rua, número, cidade…). */
  endereco?: string
  /** Onde o mapa abre quando ainda não há ponto (ex.: a universidade). */
  centroInicial?: Coordenada | null
  altura?: number
}

const PADRAO: Coordenada = { lat: -21.2089, lng: -50.4328 }

// O ícone padrão do Leaflet procura imagens por caminho relativo e some no
// build do Vite; um pino desenhado em CSS não depende de arquivo nenhum.
const PINO = L.divIcon({
  className: '',
  html: '<span style="display:block;width:22px;height:22px;border-radius:50% 50% 50% 0;background:rgb(var(--c-primary));border:3px solid #fff;transform:rotate(-45deg);box-shadow:0 2px 6px rgba(0,0,0,.35)"></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 22],
})

/**
 * Mapa para escolher um ponto: clicar no mapa ou arrastar o pino marca o
 * lugar, e o círculo mostra o raio de aviso. "Localizar no mapa" busca o
 * endereço no OpenStreetMap e centraliza o pino nele.
 */
export function MapaPonto({ valor, onMudar, raio, endereco, centroInicial, altura = 300 }: Props) {
  const divRef = useRef<HTMLDivElement>(null)
  const mapaRef = useRef<L.Map | null>(null)
  const pinoRef = useRef<L.Marker | null>(null)
  const circuloRef = useRef<L.Circle | null>(null)
  const mudarRef = useRef(onMudar)
  mudarRef.current = onMudar
  const [buscando, setBuscando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)

  useEffect(() => {
    if (!divRef.current || mapaRef.current) return
    const inicio = valor ?? centroInicial ?? PADRAO
    const mapa = L.map(divRef.current, { zoomControl: true }).setView(
      [inicio.lat, inicio.lng],
      valor || centroInicial ? 16 : 12,
    )
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(mapa)
    mapa.on('click', (e: L.LeafletMouseEvent) => mudarRef.current({ lat: e.latlng.lat, lng: e.latlng.lng }))
    mapaRef.current = mapa
    // Dentro de janela com animação o tamanho final só existe depois de abrir
    const t = setTimeout(() => mapa.invalidateSize(), 250)
    return () => {
      clearTimeout(t)
      mapa.remove()
      mapaRef.current = null
      pinoRef.current = null
      circuloRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Pino e círculo acompanham o valor e o raio
  useEffect(() => {
    const mapa = mapaRef.current
    if (!mapa) return
    if (!valor) {
      pinoRef.current?.remove()
      circuloRef.current?.remove()
      pinoRef.current = null
      circuloRef.current = null
      return
    }
    const pos: L.LatLngExpression = [valor.lat, valor.lng]
    if (!pinoRef.current) {
      pinoRef.current = L.marker(pos, { draggable: true, icon: PINO }).addTo(mapa)
      pinoRef.current.on('dragend', () => {
        const p = pinoRef.current!.getLatLng()
        mudarRef.current({ lat: p.lat, lng: p.lng })
      })
    } else {
      pinoRef.current.setLatLng(pos)
    }
    // Ponto vindo de fora (universidade escolhida, endereço) pode estar longe da vista
    if (!mapa.getBounds().contains(pos)) mapa.setView(pos, Math.max(mapa.getZoom(), 15))
    if (raio) {
      if (!circuloRef.current) {
        circuloRef.current = L.circle(pos, {
          radius: raio,
          color: '#EAB308',
          weight: 2,
          fillOpacity: 0.15,
          dashArray: '6 6',
        }).addTo(mapa)
      } else {
        circuloRef.current.setLatLng(pos).setRadius(raio)
      }
    } else {
      circuloRef.current?.remove()
      circuloRef.current = null
    }
  }, [valor, raio])

  // Raio maior que a tela: afasta o mapa para o círculo caber
  useEffect(() => {
    const mapa = mapaRef.current
    if (mapa && circuloRef.current && valor) {
      const limites = circuloRef.current.getBounds()
      if (!mapa.getBounds().contains(limites)) mapa.fitBounds(limites, { padding: [20, 20] })
    }
  }, [raio, valor])

  async function localizar() {
    if (!endereco?.trim()) {
      setAviso('Preencha o endereço para localizar.')
      return
    }
    setBuscando(true)
    setAviso(null)
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(endereco)}`
      const resposta = await fetch(url, { headers: { 'Accept-Language': 'pt-BR' } })
      const lista = (await resposta.json()) as { lat: string; lon: string }[]
      if (!lista.length) {
        setAviso('Endereço não encontrado. Clique no mapa para marcar o lugar.')
        return
      }
      const c = { lat: Number(lista[0].lat), lng: Number(lista[0].lon) }
      mudarRef.current(c)
      mapaRef.current?.setView([c.lat, c.lng], 17)
    } catch {
      setAviso('Sem conexão com o serviço de mapas. Clique no mapa para marcar o lugar.')
    } finally {
      setBuscando(false)
    }
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {endereco !== undefined && (
          <button type="button" onClick={localizar} disabled={buscando} className="btn-ghost px-3 py-1.5 text-[12px]">
            <IconeBusca size={13} />
            {buscando ? 'Localizando…' : 'Localizar pelo endereço'}
          </button>
        )}
        <span className="flex items-center gap-1 text-[11.5px] text-muted">
          <IconePino size={12} />
          {valor
            ? 'Arraste o pino ou clique no mapa para ajustar.'
            : 'Clique no mapa para marcar o lugar.'}
        </span>
      </div>
      <div
        ref={divRef}
        style={{ height: altura }}
        className="z-0 overflow-hidden rounded-field border border-edge"
      />
      {aviso && <div className="mt-1.5 text-[11.5px] text-warn">{aviso}</div>}
    </div>
  )
}
