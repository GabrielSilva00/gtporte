/** @type {import('tailwindcss').Config} */
// As cores vivem como variáveis CSS (canais RGB) em src/index.css, uma
// definição por tema (claro / escuro). Assim o mesmo `bg-surface` vira
// branco no tema claro e azul-marinho no escuro, e os modificadores de
// opacidade do Tailwind (`bg-primary/10`) continuam funcionando.
const cor = (nome) => `rgb(var(--c-${nome}) / <alpha-value>)`

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: cor('bg'),
        surface: cor('surface'),
        ink: cor('ink'),
        muted: cor('muted'),
        soft: cor('soft'),
        line: cor('line'),
        edge: cor('edge'),
        'logo-azul': 'rgb(var(--c-logo-azul) / <alpha-value>)',
        'logo-marinho': 'rgb(var(--c-logo-marinho) / <alpha-value>)',
        primary: { DEFAULT: cor('primary'), hover: cor('primary-hover'), fg: cor('primary-fg') },
        accent: cor('accent'),
        success: cor('success'),
        warn: cor('warn'),
        danger: cor('danger'),
        tint: cor('tint'),
        // fundos de badge
        'bg-success': cor('bg-success'),
        'bg-warn': cor('bg-warn'),
        'bg-danger': cor('bg-danger'),
        'bg-accent': cor('bg-accent'),
        'fg-warn': cor('fg-warn'),
        panel: cor('panel'),
        // menu lateral
        nav: cor('nav'),
        'nav-fg': cor('nav-fg'),
        'nav-ativo': cor('nav-ativo'),
        'nav-item-ativo': cor('nav-item-ativo'),
        'nav-item-ativo-fg': cor('nav-item-ativo-fg'),
        'nav-hover': cor('nav-hover'),
        // degradê do banner e do logotipo
        'realce-de': cor('realce-de'),
        'realce-ate': cor('realce-ate'),
      },
      fontFamily: {
        logo: ['Montserrat', 'Sohne', 'Arial', 'sans-serif'],
        sans: ['Sohne', '"Helvetica Neue"', 'Helvetica', 'Arial', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
        mono: ['ui-monospace', '"SF Mono"', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      fontSize: {
        '2xs': '10px',
        '3xs': '9.5px',
      },
      borderRadius: {
        card: '12px',
        field: '8px',
        btn: '9px',
      },
      boxShadow: {
        card: '0 1px 2px rgb(var(--c-sombra) / 0.04), 0 1px 1px rgb(var(--c-sombra) / 0.03)',
        elevado: '0 10px 28px -12px rgb(var(--c-sombra) / 0.22), 0 2px 6px rgb(var(--c-sombra) / 0.06)',
      },
      keyframes: {
        entrada: {
          from: { opacity: '0', transform: 'translateY(8px)' },
          // `none` no fim: transform residual criaria um bloco de contenção e
          // quebraria modais `fixed` renderizados dentro da página.
          to: { opacity: '1', transform: 'none' },
        },
        surgir: {
          from: { opacity: '0', transform: 'scale(0.97) translateY(6px)' },
          to: { opacity: '1', transform: 'none' },
        },
        deslizar: {
          from: { opacity: '0.4', transform: 'translateX(32px)' },
          to: { opacity: '1', transform: 'none' },
        },
        'entrada-lateral': {
          from: { transform: 'translateX(-100%)' },
          to: { transform: 'none' },
        },
        balanco: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-1.5px)' },
        },
        girar: {
          to: { transform: 'rotate(360deg)' },
        },
        estrada: {
          to: { backgroundPosition: '-28px 0' },
        },
        esmaecer: {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        crescer: {
          from: { transform: 'scaleX(0)' },
          to: { transform: 'scaleX(1)' },
        },
        pulsar: {
          '0%': { transform: 'scale(1)' },
          '40%': { transform: 'scale(1.18)' },
          '100%': { transform: 'scale(1)' },
        },
        anel: {
          '0%': { boxShadow: '0 0 0 0 rgb(var(--c-success) / 0.45)' },
          '100%': { boxShadow: '0 0 0 9px rgb(var(--c-success) / 0)' },
        },
        tracejado: {
          to: { strokeDashoffset: '-12' },
        },
        fluir: {
          from: { backgroundPosition: '0 0' },
          to: { backgroundPosition: '16px 0' },
        },
        desenhar: {
          from: { strokeDashoffset: '24' },
          to: { strokeDashoffset: '0' },
        },
      },
      animation: {
        // fill-mode `backwards`: depois de terminar a animação não deixa transform no elemento
        entrada: 'entrada .38s cubic-bezier(.2,.7,.2,1) backwards',
        surgir: 'surgir .22s cubic-bezier(.2,.7,.2,1) backwards',
        deslizar: 'deslizar .26s cubic-bezier(.2,.7,.2,1) backwards',
        'entrada-lateral': 'entrada-lateral .28s cubic-bezier(0.32, 0.72, 0, 1) backwards',
        balanco: 'balanco .45s ease-in-out infinite',
        girar: 'girar .6s linear infinite',
        estrada: 'estrada .45s linear infinite',
        esmaecer: 'esmaecer .2s ease-out both',
        crescer: 'crescer .7s cubic-bezier(.2,.7,.2,1) both',
        pulsar: 'pulsar .35s ease-out',
        anel: 'anel .6s ease-out',
        tracejado: 'tracejado 1s linear infinite',
        fluir: 'fluir .8s linear infinite',
        desenhar: 'desenhar .45s .1s cubic-bezier(.65,0,.35,1) both',
      },
    },
  },
  plugins: [],
}
