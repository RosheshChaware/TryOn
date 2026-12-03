// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { blockExternalTelemetry, installKioskGuards } from './kioskGuards.js';

let remove;
afterEach(() => remove?.());

const fire = (target, event) => {
  target.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('installKioskGuards', () => {
  test('blocks context menu, ctrl+wheel zoom and ctrl +/-/0', () => {
    remove = installKioskGuards();
    expect(fire(window, new MouseEvent('contextmenu', { cancelable: true }))).toBe(true);
    expect(fire(window, new WheelEvent('wheel', { ctrlKey: true, cancelable: true }))).toBe(true);
    for (const key of ['+', '=', '-', '0']) {
      expect(fire(window, new KeyboardEvent('keydown', { key, ctrlKey: true, cancelable: true }))).toBe(true);
    }
  });

  test('leaves normal scrolling and typing alone', () => {
    remove = installKioskGuards();
    expect(fire(window, new WheelEvent('wheel', { cancelable: true }))).toBe(false);
    expect(fire(window, new KeyboardEvent('keydown', { key: '0', cancelable: true }))).toBe(false);
    expect(fire(window, new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, cancelable: true }))).toBe(false);
  });

  test('can be removed', () => {
    installKioskGuards()();
    expect(fire(window, new MouseEvent('contextmenu', { cancelable: true }))).toBe(false);
  });
});

describe('blockExternalTelemetry', () => {
  test('short-circuits MediaPipe telemetry requests locally and forwards app requests', async () => {
    const innerFetch = vi.fn(async (url) => ({ ok: true, url }));
    const scope = { fetch: innerFetch, location: { href: 'http://127.0.0.1:5173/' } };
    const restore = blockExternalTelemetry(scope);

    const telemetry = await scope.fetch('https://odml.pa.googleapis.com/v1/log', { method: 'POST' });
    expect(telemetry.ok).toBe(true);
    expect(innerFetch).not.toHaveBeenCalled();

    const local = await scope.fetch('/api/config');
    expect(local.url).toBe('/api/config');
    expect(innerFetch).toHaveBeenCalledTimes(1);

    restore();
    expect(scope.fetch).toBe(innerFetch);
  });
});
