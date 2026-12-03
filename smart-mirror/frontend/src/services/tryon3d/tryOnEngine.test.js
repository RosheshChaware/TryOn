import { describe, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { createLocalTryOnEngine } from './tryOnEngine.js';
import { extractBodyRig, RIG_LM } from '../pose/bodyRig.js';

function makeStubRenderer() {
  return {
    setPixelRatio: vi.fn(),
    setSize: vi.fn(),
    setClearColor: vi.fn(),
    render: vi.fn(),
    dispose: vi.fn(),
  };
}

function makeStubLoader() {
  const created = [];
  return {
    created,
    async instantiateGarment(spec) {
      const group = new THREE.Group();
      group.name = spec.id;
      const inst = {
        group,
        update: vi.fn(),
        dispose: vi.fn(),
      };
      created.push(inst);
      return inst;
    },
    disposeAll: vi.fn(),
  };
}

function sampleRig() {
  const pts = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.95 }));
  pts[RIG_LM.L_SHOULDER] = { x: 0.58, y: 0.32, z: 0, visibility: 0.95 };
  pts[RIG_LM.R_SHOULDER] = { x: 0.42, y: 0.32, z: 0, visibility: 0.95 };
  pts[RIG_LM.L_HIP] = { x: 0.55, y: 0.55, z: 0, visibility: 0.95 };
  pts[RIG_LM.R_HIP] = { x: 0.45, y: 0.55, z: 0, visibility: 0.95 };
  return extractBodyRig(pts, null, { mirrored: true, viewport: { width: 800, height: 600 } });
}

const TEE = {
  id: 'essential-crew-tee-red',
  name: 'Essential Crew Tee',
  category: 't-shirts',
  colors: ['Red'],
  tags: ['cotton'],
};

const SHIRT = {
  id: 'cotton-shirt-white',
  name: 'White Contrast-Button Shirt',
  category: 'shirts',
  colors: ['White'],
  tags: ['formal', 'cotton', 'contrast-buttons', 'pocket'],
};

describe('tryOnEngine', () => {
  test('mounts GLTF garments asynchronously, updates tracking & mask, resizes, and disposes cleanly', async () => {
    const renderer = makeStubRenderer();
    const loader = makeStubLoader();
    const target = new EventTarget();
    const canvas = {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
    };
    const onLost = vi.fn();

    const engine = createLocalTryOnEngine({
      canvas,
      width: 800,
      height: 600,
      createRenderer: () => renderer,
      garmentLoader: loader,
      onContextLost: onLost,
    });

    await engine.setProduct(TEE);
    expect(engine.activeProductId).toBe(TEE.id);
    expect(renderer.render).toHaveBeenCalledTimes(1);

    const rig = sampleRig();
    const mask = { width: 4, height: 4, data: new Uint8Array(16).fill(200) };
    engine.updateTracking({ rig, mask, dt: 0.016 });
    expect(loader.created[0].update).toHaveBeenCalledWith(rig, 0.016);
    expect(renderer.render).toHaveBeenCalledTimes(2);

    await engine.setProduct(SHIRT);
    expect(engine.activeProductId).toBe(SHIRT.id);
    expect(loader.created[0].dispose).toHaveBeenCalledTimes(1);

    engine.resize(1024, 768);
    expect(renderer.setSize).toHaveBeenLastCalledWith(1024, 768, false);

    expect(() => engine.setCameraAmbient({ luminance: 0.3, r: 1.1, g: 0.95, b: 0.9 })).not.toThrow();

    target.dispatchEvent(new Event('webglcontextlost'));
    expect(onLost).toHaveBeenCalledTimes(1);

    await engine.clear();
    expect(engine.activeProductId).toBeNull();
    expect(loader.created[1].dispose).toHaveBeenCalledTimes(1);

    engine.dispose();
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(loader.disposeAll).toHaveBeenCalledTimes(1);
    await engine.setProduct(TEE);
    expect(engine.activeProductId).toBeNull();
  });

  test('cancels superseded slow GLB loads without leaking', async () => {
    const renderer = makeStubRenderer();
    const disposedStale = vi.fn();
    let resolveFirst;
    const loader = {
      instantiateGarment: vi
        .fn()
        .mockImplementationOnce(() => new Promise((res) => { resolveFirst = res; }))
        .mockImplementationOnce(async () => ({ group: new THREE.Group(), update: vi.fn(), dispose: vi.fn() })),
      disposeAll: vi.fn(),
    };

    const engine = createLocalTryOnEngine({
      canvas: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
      createRenderer: () => renderer,
      garmentLoader: loader,
    });

    const p1 = engine.setProduct(TEE);
    const p2 = engine.setProduct(SHIRT);
    await p2;
    expect(engine.activeProductId).toBe(SHIRT.id);

    resolveFirst({ group: new THREE.Group(), update: vi.fn(), dispose: disposedStale });
    await p1;
    expect(engine.activeProductId).toBe(SHIRT.id);
    expect(disposedStale).toHaveBeenCalledTimes(1);
  });
});
