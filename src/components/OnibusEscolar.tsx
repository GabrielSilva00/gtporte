/**
 * Ônibus escolar amarelo, de lado, em SVG — usado na tela de carregamento do
 * painel. Os apps têm a versão 3D (Three.js); aqui um desenho leve basta.
 */
export function OnibusEscolar({ largura = 132, andando = true }: { largura?: number; andando?: boolean }) {
  return (
    <svg
      width={largura}
      height={largura * 0.5}
      viewBox="0 0 160 80"
      role="img"
      aria-label="Ônibus escolar"
      className={andando ? 'animate-balanco motion-reduce:animate-none' : undefined}
    >
      {/* carroceria */}
      <rect x="6" y="10" width="146" height="52" rx="8" fill="#F2B705" />
      <rect x="6" y="54" width="146" height="8" rx="3" fill="#1B1B1D" />
      {/* janelas */}
      {[14, 36, 58, 80, 102].map((x) => (
        <rect key={x} x={x} y="17" width="18" height="15" rx="2.5" fill="#1F2937" />
      ))}
      {/* para-brisa e porta */}
      <path d="M126 17 h14 a5 5 0 0 1 5 5 v14 h-19 Z" fill="#1F2937" />
      <rect x="128" y="38" width="10" height="16" rx="1.5" fill="#1F2937" opacity="0.85" />
      {/* faixa ESCOLAR */}
      <rect x="10" y="37" width="110" height="1.6" fill="#1B1B1D" />
      <rect x="10" y="49" width="110" height="1.6" fill="#1B1B1D" />
      <text
        x="65"
        y="47.2"
        textAnchor="middle"
        fontFamily="Montserrat, Arial, sans-serif"
        fontWeight="800"
        fontSize="8.5"
        letterSpacing="1.5"
        fill="#1B1B1D"
      >
        ESCOLAR
      </text>
      {/* farol e lanterna */}
      <rect x="146" y="44" width="6" height="5" rx="1.5" fill="#FFE8A3" />
      <rect x="6" y="40" width="3.5" height="8" rx="1" fill="#C8141E" />
      {/* rodas */}
      {[36, 122].map((cx) => (
        <g key={cx} className={andando ? 'animate-girar motion-reduce:animate-none' : undefined} style={{ transformOrigin: `${cx}px 64px` }}>
          <circle cx={cx} cy="64" r="10" fill="#1B1B1D" />
          <circle cx={cx} cy="64" r="4.5" fill="#B9BDC1" />
          <rect x={cx - 0.9} y="56" width="1.8" height="16" fill="#1B1B1D" opacity="0.5" />
        </g>
      ))}
    </svg>
  )
}
