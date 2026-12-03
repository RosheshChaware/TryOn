import { describe, expect, test } from 'vitest';
import { createClothSolver } from './clothSolver.js';

describe('clothSolver', () => {
  test('simulates gravity drape and inertial swing under horizontal motion', () => {
    const cotton = createClothSolver({ fabric: 'cotton' });
    const rest = cotton.step({ dt: 0.016, velocity: { x: 0, yaw: 0 } });
    expect(Math.abs(rest.front.dx)).toBeLessThan(0.01);

    let sway = null;
    for (let i = 0; i < 15; i += 1) {
      sway = cotton.step({ dt: 0.016, velocity: { x: 350, yaw: 0.6 } });
    }
    expect(Math.abs(sway.front.dx)).toBeGreaterThan(0.01);

    cotton.reset();
    const afterReset = cotton.step({ dt: 0.016, velocity: { x: 0, yaw: 0 } });
    expect(Math.abs(afterReset.front.dx)).toBeLessThan(Math.abs(sway.front.dx));
  });

  test('enforces hip collision push-out and keeps leather stiffer than cotton', () => {
    const cotton = createClothSolver({ fabric: 'cotton' });
    const leather = createClothSolver({ fabric: 'leather' });

    let cCol;
    for (let i = 0; i < 6; i += 1) {
      cCol = cotton.step({ dt: 0.016, velocity: { x: 0, yaw: 0 }, hipRx: 0.26, hipRz: 0.14 });
    }
    expect(cCol.right.dx).toBeGreaterThan(0.03);

    cotton.reset();
    let cRes;
    let lRes;
    for (let i = 0; i < 10; i += 1) {
      cRes = cotton.step({ dt: 0.016, velocity: { x: 300, yaw: 0 } });
      lRes = leather.step({ dt: 0.016, velocity: { x: 300, yaw: 0 } });
    }
    expect(Math.abs(lRes.front.dx)).toBeLessThanOrEqual(0.07);
    expect(Math.abs(cRes.front.dx)).toBeGreaterThan(0.005);

    const fieldMid = cotton.sampleField(0, 0.6);
    const fieldTop = cotton.sampleField(0, 0);
    expect(Math.abs(fieldTop.dx)).toBe(0);
    expect(Math.abs(fieldMid.dx)).toBeGreaterThan(0.001);

    cotton.reset();
    let raised;
    for (let i = 0; i < 12; i += 1) {
      raised = cotton.step({ dt: 0.016, velocity: { x: 0, yaw: 0 }, armLift: { left: 1.0, right: 0 } });
    }
    expect(raised.left.dy).toBeGreaterThan(0);
  });
});
