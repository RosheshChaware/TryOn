import { Camera, CameraOff, LogOut, RefreshCw, RotateCcw, SwitchCamera } from 'lucide-react';
import { Button } from '../ui/Button.jsx';
import { CategoryNav } from '../catalogue/CategoryNav.jsx';
import { CAMERA_STATUS } from '../../hooks/useCamera.js';

export function BottomBar({ catalogue, camera, canReset, onReset, onEnd }) {
  const cameraOn = camera.status === CAMERA_STATUS.LIVE || camera.status === CAMERA_STATUS.REQUESTING;
  const canSwitch = camera.devices.length > 1 && camera.status === CAMERA_STATUS.LIVE;

  return (
    <footer className="border-t hairline bg-ink-950 px-5 pb-4 pt-3">
      <CategoryNav categories={catalogue.categories} active={catalogue.category} onChange={catalogue.setCategory} />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2" role="group" aria-label="Camera controls">
          <Button
            icon={cameraOn ? CameraOff : Camera}
            onClick={() => (cameraOn ? camera.stop() : camera.start())}
            aria-pressed={cameraOn}
          >
            {cameraOn ? 'Camera off' : 'Camera on'}
          </Button>
          <Button icon={RefreshCw} onClick={camera.restart} disabled={!camera.supported} aria-label="Restart camera">
            Restart
          </Button>
          <Button
            icon={SwitchCamera}
            onClick={camera.switchDevice}
            disabled={!canSwitch}
            title={canSwitch ? 'Switch to the next camera' : 'Only one camera detected'}
            aria-label="Switch camera"
          >
            Switch
          </Button>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <Button icon={RotateCcw} onClick={onReset} disabled={!canReset}>
            Reset Try-On
          </Button>
          <Button variant="danger" icon={LogOut} onClick={onEnd}>
            End Session
          </Button>
        </div>
      </div>
    </footer>
  );
}
