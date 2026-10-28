import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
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
