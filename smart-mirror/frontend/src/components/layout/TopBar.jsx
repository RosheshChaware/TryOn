import { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';
import { Monogram } from '../ui/Monogram.jsx';
import { StatusPill } from '../ui/StatusPill.jsx';
import { CAMERA_STATUS } from '../../hooks/useCamera.js';
import { TRYON_STATUS } from '../../services/tryon/status.js';
import { formatDuration } from '../../utils/format.js';

function cameraPill(status, reconnecting) {
  switch (status) {
    case CAMERA_STATUS.LIVE:
      return { tone: 'ok', value: 'Live' };
    case CAMERA_STATUS.REQUESTING:
      return { tone: 'warn', value: 'Starting', pulse: true };
    case CAMERA_STATUS.OFF:
      return { tone: 'mute', value: 'Off' };
    default:
      return reconnecting ? { tone: 'warn', value: 'Reconnecting', pulse: true } : { tone: 'err', value: 'Issue' };
  }
}

function tryOnPill(status) {
  switch (status) {
    case TRYON_STATUS.ACTIVE:
      return { tone: 'brass', value: '3D Active', pulse: true };
    case TRYON_STATUS.LOADING:
      return { tone: 'warn', value: 'Loading', pulse: true };
    case TRYON_STATUS.UNAVAILABLE:
      return { tone: 'mute', value: 'No WebGL' };
    case TRYON_STATUS.ERROR:
      return { tone: 'err', value: 'Error' };
    default:
      return { tone: 'ok', value: '3D Ready' };
  }
}

function useElapsed(since) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  return since ? (now - since) / 1000 : 0;
}

export function TopBar({ storeName, serverOnline, cameraStatus, cameraReconnecting, tryOnStatus, sessionStartedAt }) {
  const elapsed = useElapsed(sessionStartedAt);
  return (
    <header className="flex items-center justify-between gap-4 border-b hairline px-5 py-3.5">
      <div className="flex min-w-0 items-center gap-3">
        <Monogram />
        <div className="min-w-0 leading-none">
          <p className="font-display text-2xl tracking-tight text-bone">Smart Mirror</p>
          {storeName && storeName.toLowerCase() !== 'smart mirror' && (
            <p className="mt-1 truncate text-[0.65rem] font-medium uppercase tracking-[0.22em] text-faint">{storeName}</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <StatusPill label="Server" tone={serverOnline ? 'ok' : 'err'} value={serverOnline ? 'Online' : 'Offline'} />
        <StatusPill label="Camera" {...cameraPill(cameraStatus, cameraReconnecting)} />
        <StatusPill label="Engine" {...tryOnPill(tryOnStatus)} />
        {sessionStartedAt && <StatusPill label="Session" icon={Timer} value={formatDuration(elapsed)} />}
      </div>
    </header>
  );
}
