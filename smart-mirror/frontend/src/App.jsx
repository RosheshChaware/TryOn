import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppConfig } from './context/AppConfigContext.jsx';
import { useCamera } from './hooks/useCamera.js';
import { useCatalogue } from './hooks/useCatalogue.js';
import { useTryOn } from './hooks/useTryOn.js';
import { useIdleTimer } from './hooks/useIdleTimer.js';
import { useServerHealth } from './hooks/useServerHealth.js';
import { TopBar } from './components/layout/TopBar.jsx';
import { BottomBar } from './components/layout/BottomBar.jsx';
import { MirrorStage } from './components/mirror/MirrorStage.jsx';
import { CataloguePanel } from './components/catalogue/CataloguePanel.jsx';
import { IdleScreen } from './components/session/IdleScreen.jsx';
import { IdleWarning } from './components/session/IdleWarning.jsx';
import { ServerOffline } from './components/session/ServerOffline.jsx';

const IDLE_TIMEOUT_MS = Number(import.meta.env.VITE_IDLE_TIMEOUT_MS) || 120_000;
const IDLE_WARNING_MS = Number(import.meta.env.VITE_IDLE_WARNING_MS) || 20_000;
const ABSENT_TIMEOUT_MS = Number(import.meta.env.VITE_ABSENT_TIMEOUT_MS) || 20_000;

export default function App() {
  const { config, loading, error, retry } = useAppConfig();

  if (!config) return <ServerOffline loading={loading} error={error} onRetry={retry} />;
  return <Mirror config={config} />;
}

function Mirror({ config }) {
  const [phase, setPhase] = useState('idle'); // 'idle' | 'active'
  const [sessionStartedAt, setSessionStartedAt] = useState(null);
  const [selected, setSelected] = useState(null);
  const [presence, setPresence] = useState(null);

  const camera = useCamera();
  const catalogue = useCatalogue();
  const tryOn = useTryOn({ stream: camera.stream });
  const serverOnline = useServerHealth();

  const startSession = useCallback(() => {
    setPresence(null);
    setPhase('active');
    setSessionStartedAt(Date.now());
    camera.start();
  }, [camera]);

  /** End = clear 3D garment, release camera, forget everything, return home. */
  const endSession = useCallback(() => {
    tryOn.reset();
    camera.stop();
    catalogue.resetFilters();
    setSelected(null);
    setPresence(null);
    setSessionStartedAt(null);
    setPhase('idle');
  }, [camera, catalogue, tryOn]);

  const resetTryOn = useCallback(() => {
    tryOn.reset();
    tryOn.clearError();
    setSelected(null);
  }, [tryOn]);

  const selectProduct = useCallback(
    (product) => {
      setSelected(product);
      tryOn.tryOn(product);
    },
    [tryOn],
  );

  const { secondsLeft, touch } = useIdleTimer({
    enabled: phase === 'active',
    timeoutMs: IDLE_TIMEOUT_MS,
    absentTimeoutMs: ABSENT_TIMEOUT_MS,
    warningMs: IDLE_WARNING_MS,
    present: presence,
    onIdle: endSession,
  });

  // Keep the selected product object fresh if the list reloads.
  useEffect(() => {
    if (!selected) return;
    const fresh = catalogue.products.find((p) => p.id === selected.id);
    if (fresh && fresh !== selected) setSelected(fresh);
  }, [catalogue.products, selected]);

  const wearingProduct = useMemo(
    () => (tryOn.activeProductId === selected?.id ? selected : catalogue.products.find((p) => p.id === tryOn.activeProductId)) ?? null,
    [catalogue.products, selected, tryOn.activeProductId],
  );

  if (phase === 'idle') {
    return (
      <IdleScreen
        storeName={config.storeName}
        privacyNotice={config.privacy.notice}
        onStart={startSession}
      />
    );
  }

  return (
    <div className="flex h-full animate-fade-in flex-col">
      <TopBar
        storeName={config.storeName}
        serverOnline={serverOnline}
        cameraStatus={camera.status}
        cameraReconnecting={camera.reconnecting}
        tryOnStatus={tryOn.status}
        sessionStartedAt={sessionStartedAt}
      />

      <main className="grid min-h-0 flex-1 gap-4 p-4 portrait:grid-rows-[minmax(0,1.3fr)_minmax(0,1fr)] landscape:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <MirrorStage
          camera={camera}
          tryOn={tryOn}
          wearingProduct={wearingProduct}
          privacyNotice={config.privacy.notice}
          onPresence={setPresence}
        />
        <CataloguePanel
          catalogue={catalogue}
          selectedProduct={selected}
          onSelect={selectProduct}
          onDeselect={resetTryOn}
          activeProductId={tryOn.activeProductId}
          tryOnStatus={tryOn.status}
        />
      </main>

      <BottomBar
        catalogue={catalogue}
        camera={camera}
        canReset={Boolean(selected || tryOn.activeProduct || tryOn.error || tryOn.status !== 'idle')}
        onReset={resetTryOn}
        onEnd={endSession}
      />

      {secondsLeft !== null && <IdleWarning secondsLeft={secondsLeft} onStay={touch} onEnd={endSession} />}
    </div>
  );
}
