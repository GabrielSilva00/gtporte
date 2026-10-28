/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_ANON_KEY: string
  /** Endereços padrão dos apps; Configurações → Acessos tem precedência. */
  readonly VITE_URL_APP_ESTUDANTE?: string
  readonly VITE_URL_APP_MOTORISTA?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
