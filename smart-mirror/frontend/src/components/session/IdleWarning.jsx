import { Button } from '../ui/Button.jsx';

export function IdleWarning({ secondsLeft, onStay, onEnd }) {
  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in items-center justify-center bg-ink-950/75 p-8 backdrop-blur-sm" role="alertdialog" aria-labelledby="idle-title" aria-describedby="idle-desc">
      <div className="flex w-full max-w-md animate-rise flex-col items-center gap-4 rounded-3xl border hairline bg-ink-900 p-8 text-center">
        <p className="font-display text-7xl tabular-nums leading-none text-brass" aria-hidden>
          {secondsLeft}
        </p>
        <h2 id="idle-title" className="font-display text-3xl text-bone">
          Still there?
        </h2>
        <p id="idle-desc" className="text-sm text-mute">
          Your session will end in {secondsLeft} seconds, and the camera will turn off.
        </p>
        <div className="mt-2 flex w-full gap-2">
          <Button variant="secondary" size="lg" className="flex-1" onClick={onEnd}>
            End now
          </Button>
          <Button variant="primary" size="lg" className="flex-1" onClick={onStay}>
            I’m still here
          </Button>
        </div>
      </div>
    </div>
  );
}
