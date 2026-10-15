import * as THREE from 'three'

/**
 * Transforma a van do transporte num ônibus escolar: carroceria amarela,
 * corpo mais comprido entre os eixos e a faixa "ESCOLAR" nas laterais.
 *
 * O alongamento é por partes, não uma escala: só o trecho entre as rodas
 * estica; o que fica à frente e atrás dele apenas se desloca. Assim rodas,
 * para-choques e lanternas continuam com a forma original.
 */

// Amarelo de ônibus escolar. Mais escuro e saturado que o #FFD800 de referência
// porque o tone mapping ACES e o reflexo do ambiente clareiam a carroceria.
const AMARELO_ESCOLAR = '#D98500'
const PRETO = '#1B1B1D'
const COR_PINTURA_ORIGINAL = 'f2f3f0'

// Trecho entre os eixos que estica (coordenadas do modelo, em metros).
const INICIO_TRECHO = -1.45
const FIM_TRECHO = 1.2
// Quantos metros o ônibus ganha de comprimento.
export const ACRESCIMO_COMPRIMENTO = 2.6

const fator = ACRESCIMO_COMPRIMENTO / (FIM_TRECHO - INICIO_TRECHO)
const meio = (INICIO_TRECHO + FIM_TRECHO) / 2

/** Posição x depois do alongamento. */
export function esticarX(x: number): number {
  const c = Math.min(Math.max(x, INICIO_TRECHO), FIM_TRECHO)
  return x + fator * (c - meio)
}

/** Pinta a carroceria de amarelo e o disco do pictograma de preto. Chamar antes do pictograma. */
export function pintarOnibusEscolar(modelo: THREE.Object3D) {
  modelo.traverse((o) => {
    const malha = o as THREE.Mesh
    if (!malha.isMesh) return
    const material = malha.material as THREE.MeshPhysicalMaterial
    if (material.color?.getHexString() === COR_PINTURA_ORIGINAL) {
      material.color.set(AMARELO_ESCOLAR)
      // Menos verniz: o reflexo branco do clearcoat desbotava o amarelo.
      material.clearcoat = 0.35
      material.envMapIntensity = 0.55
    }
    if (malha.name === 'Student transport decal') material.color.set(PRETO)
  })
}

function texturaFaixa(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 146
  const g = c.getContext('2d')!
  // Faixa do Código de Trânsito: listras pretas acima e abaixo, texto preto ao centro.
  g.fillStyle = PRETO
  g.fillRect(0, 6, c.width, 14)
  g.fillRect(0, c.height - 20, c.width, 14)
  g.font = '900 96px Inter, Arial Black, Arial, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('ESCOLAR', c.width / 2, c.height / 2 + 3)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

/**
 * Alonga as peças já fundidas (filhas diretas do modelo, em coordenadas do
 * modelo), desloca as rodas e acrescenta a faixa "ESCOLAR" dos dois lados.
 * `rodas` são os pivôs que giram; `pictograma` é a malha que só se desloca.
 */
export function montarOnibusEscolar(modelo: THREE.Object3D, rodas: THREE.Object3D[]) {
  for (const filho of modelo.children) {
    const malha = filho as THREE.Mesh
    if (!malha.isMesh) continue
    const posicoes = malha.geometry.getAttribute('position') as THREE.BufferAttribute
    // O pictograma (único material com textura) só se desloca, para não virar elipse.
    const soDesloca = !!(malha.material as THREE.MeshStandardMaterial).map
    if (soDesloca) {
      malha.geometry.computeBoundingBox()
      const caixa = malha.geometry.boundingBox!
      const centro = (caixa.min.x + caixa.max.x) / 2
      malha.geometry.translate(esticarX(centro) - centro, 0, 0)
      continue
    }
    for (let i = 0; i < posicoes.count; i++) posicoes.setX(i, esticarX(posicoes.getX(i)))
    posicoes.needsUpdate = true
    malha.geometry.computeVertexNormals()
    malha.geometry.computeBoundingBox()
    malha.geometry.computeBoundingSphere()
  }

  for (const roda of rodas) {
    const mundo = new THREE.Vector3()
    roda.getWorldPosition(mundo)
    roda.position.x += esticarX(mundo.x) - mundo.x
  }

  // Mais colunas entre as janelas: o vidro alongado vira a fileira de janelas do ônibus.
  const coluna = new THREE.BoxGeometry(0.07, 0.92, 0.012)
  const materialColuna = new THREE.MeshStandardMaterial({ color: PRETO, roughness: 0.68 })
  for (const xc of [-3.55, -2.2, -1.55, -0.25, 0.4]) {
    for (const z of [0.986, -0.986]) {
      const c = new THREE.Mesh(coluna, materialColuna)
      c.position.set(xc, 1.95, z)
      modelo.add(c)
    }
  }

  // Faixa "ESCOLAR" entre a saia e as janelas, centrada no trecho alongado.
  const textura = texturaFaixa()
  const material = new THREE.MeshStandardMaterial({
    map: textura,
    transparent: true,
    roughness: 0.45,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  })
  const largura = 3.4
  const geometria = new THREE.PlaneGeometry(largura, largura / 7)
  const x = esticarX(0.15)
  const direita = new THREE.Mesh(geometria, material)
  direita.position.set(x, 1.13, 0.99)
  const esquerda = new THREE.Mesh(geometria, material)
  esquerda.position.set(x, 1.13, -0.99)
  esquerda.rotation.y = Math.PI
  modelo.add(direita, esquerda)
}
