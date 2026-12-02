import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import SaveBusyOverlay from './SaveBusyOverlay.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <SaveBusyOverlay />
  </StrictMode>,
)
