import { describe, expect, test } from 'vitest';
import { fitRect, visibleFraction, resolveMirrorFit } from './fitRect.js';

const HD = { width: 1280, height: 720 };

describe('fitRect', () => {
  test('16:9 camera in a portrait stage (contain) is letterboxed top and bottom, fully visible', () => {
    const r = fitRect({ width: 1080, height: 1200 }, HD, 'contain');
    expect(r.width).toBe(1080);
    expect(r.height).toBeCloseTo(607.5);
    expect(r.x).toBe(0);
    expect(r.y).toBeCloseTo((1200 - 607.5) / 2);
    expect(visibleFraction({ width: 1080, height: 1200 }, HD, 'contain')).toBe(1);
  });

  test('cover crops the sides of a 16:9 camera in portrait (what the old layout did)', () => {
    const box = { width: 1080, height: 1200 };
    const r = fitRect(box, HD, 'cover');
    expect(r.height).toBe(1200);
    expect(r.width).toBeCloseTo(2133.33, 1);
    expect(r.x).toBeLessThan(0);
    // Only ~half of the camera width is visible → people at the edges get cut off.
    expect(visibleFraction(box, HD, 'cover')).toBeCloseTo(1080 / 2133.33, 2);
  });

  test.each([
    ['4:3 camera', { width: 640, height: 480 }],
    ['9:16 portrait camera', { width: 720, height: 1280 }],
    ['1:1 camera', { width: 1080, height: 1080 }],
  ])('%s always fits inside the box with contain', (_, media) => {
    for (const box of [{ width: 1080, height: 1920 }, { width: 1920, height: 1080 }, { width: 768, height: 700 }]) {
      const r = fitRect(box, media, 'contain');
      expect(r.x).toBeGreaterThanOrEqual(-1e-9);
      expect(r.y).toBeGreaterThanOrEqual(-1e-9);
      expect(r.x + r.width).toBeLessThanOrEqual(box.width + 1e-9);
      expect(r.y + r.height).toBeLessThanOrEqual(box.height + 1e-9);
      expect(r.width / r.height).toBeCloseTo(media.width / media.height, 6);
      // touches at least one pair of edges
      expect(Math.min(Math.abs(r.width - box.width), Math.abs(r.height - box.height))).toBeLessThan(1e-6);
    }
  });

  test('unknown sizes fall back to the full box', () => {
    expect(fitRect({ width: 500, height: 300 }, { width: 0, height: 0 })).toEqual({ x: 0, y: 0, width: 500, height: 300, scale: 1 });
    expect(fitRect({ width: 0, height: 0 }, HD).width).toBe(0);
  });
});

describe('resolveMirrorFit', () => {
  test('defaults to contain, accepts cover', () => {
    expect(resolveMirrorFit(undefined)).toBe('contain');
    expect(resolveMirrorFit('')).toBe('contain');
    expect(resolveMirrorFit('COVER ')).toBe('cover');
    expect(resolveMirrorFit('stretch')).toBe('contain');
  });
});
