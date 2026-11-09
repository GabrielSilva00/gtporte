import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

export interface ParadaNoMapa {
  id: string
  ordem: number
  nome: string
  latitude: number | null
  longitude: number | null
}

const PADRAO: L.LatLngExpression = [-21.2089, -50.4328]

/** Marcador numerado, desenhado em CSS (não depende de imagem do Leaflet). */
const marcador = (n: number) =>
  L.divIcon({
    className: '',
    html: `<span style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:rgb(var(--c-primary));color:#fff;font:600 12px/1 system-ui,sans-serif;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35)">${n}</span>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  })

/**
 * Trajeto de um trecho da rota: as paradas numeradas na ordem e a linha
 * que as liga. Paradas sem coordenada ficam de fora do desenho.
 */
export function MapaParadas({ paradas, altura = 320 }: { paradas: ParadaNoMapa[]; altura?: number }) {
  const divRef = useRef<HTMLDivElement>(null)
  const mapaRef = useRef<L.Map | null>(null)
  const camadaRef = useRef<L.LayerGroup | null>(null)

  useEffect(() => {
    if (!divRef.current || mapaRef.current) return
    const mapa = L.map(divRef.current, { zoomControl: true, scrollWheelZoom: false }).setView(PADRAO, 12)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(mapa)
    camadaRef.current = L.layerGroup().addTo(mapa)
    mapaRef.current = mapa
    // O container pode mudar de tamanho depois de montar (animação, painel lateral)
    const obs = new ResizeObserver(() => mapa.invalidateSize())
    obs.observe(divRef.current)
    return () => {
      obs.disconnect()
      mapa.remove()
      mapaRef.current = null
      camadaRef.current = null
    }
  }, [])

  useEffect(() => {
    const mapa = mapaRef.current
    const camada = camadaRef.current
    if (!mapa || !camada) return
    camada.clearLayers()
    const pontos = paradas
      .filter((p) => p.latitude != null && p.longitude != null)
      .sort((a, b) => a.ordem - b.ordem)
    const coords = pontos.map((p) => [p.latitude!, p.longitude!] as L.LatLngTuple)
    if (coords.length > 1) {
      L.polyline(coords, { color: '#2F6FE0', weight: 4, opacity: 0.75 }).addTo(camada)
    }
    pontos.forEach((p, i) => {
      L.marker(coords[i], { icon: marcador(i + 1), title: p.nome }).bindTooltip(`${i + 1}. ${p.nome}`).addTo(camada)
    })
    if (coords.length === 1) mapa.setView(coords[0], 15)
    else if (coords.length > 1) mapa.fitBounds(L.latLngBounds(coords), { padding: [30, 30] })
  }, [paradas])

  return (
    <div
      ref={divRef}
      style={{ height: altura }}
      className="z-0 overflow-hidden rounded-field border border-edge"
      role="img"
      aria-label={`Mapa do trajeto com ${paradas.length} parada(s)`}
    />
  )
}
