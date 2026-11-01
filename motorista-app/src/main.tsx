import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
// Fonte dentro do app (e no cache do service worker). Vinda do Google, a folha
// de estilo bloqueava a tela inteira enquanto a rede não respondia: sem
// internet de verdade o app nem chegava a abrir.
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import '@fontsource/inter/latin-800.css'
import './index.css'
import { capturarInstalacao } from './lib/instalacao'
import { iniciarSincronizacao } from './lib/offline'

// Antes do React: o Chrome dispara o convite de instalação logo no início.
capturarInstalacao()
// Envia a fila do SQLite local (check-ins, mensagens) quando a internet voltar.
iniciarSincronizacao()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
