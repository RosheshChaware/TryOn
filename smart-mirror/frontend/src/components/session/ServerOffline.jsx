import { RefreshCw, ServerCrash } from 'lucide-react';
import { Button } from '../ui/Button.jsx';
import { Spinner } from '../ui/Spinner.jsx';

export function ServerOffline({ loading, error, onRetry }) {
  if (loading) {
    return (
      <div className="flex h-full items-center justify-center" role="status" aria-label="Loading">
        <Spinner className="size-8" />
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
      <ServerCrash className="size-10 text-faint" strokeWidth={1.25} aria-hidden />
      <h1 className="font-display text-4xl text-bone">Mirror is offline</h1>
      <p className="max-w-sm text-sm text-mute">
        {error?.message ?? 'Cannot reach the mirror server.'} Staff: make sure the backend is running.
      </p>
      <Button variant="primary" size="lg" icon={RefreshCw} onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}
