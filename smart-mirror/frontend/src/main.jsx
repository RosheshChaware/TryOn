import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import App from './App.jsx';
import { AppConfigProvider } from './context/AppConfigContext.jsx';
import { blockExternalTelemetry, installKioskGuards } from './utils/kioskGuards.js';

// Kiosk hardening: no external SDK telemetry, no context menu or pinch/ctrl zoom.
blockExternalTelemetry();
installKioskGuards();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AppConfigProvider>
      <App />
    </AppConfigProvider>
  </StrictMode>,
);
