import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { DialogHost } from './lib/dialog'
import './i18n'
import './lib/pwa'
import './lib/formValidity'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <DialogHost />
  </StrictMode>,
)
