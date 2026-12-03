import { describe, expect, test } from 'vitest';
import { createBodyRigSmoother, estimateBodyOrientation, extractBodyRig, ORIENTATION, RIG_LM } from './bodyRig.js';

function syntheticLandmarks({ mirroredFacingFront = true, back = false, turnSide = null, dx = 0 } = {}) {
  const pts = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
  const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.9 }));

  const assign = (idx, ix, iy, iz, wx, wy, wz) => {
    pts[idx] = { x: ix + dx, y: iy, z: iz, visibility: 0.95 };
    world[idx] = { x: wx, y: wy, z: wz, visibility: 0.95 };
  };

  if (back) {
    pts[RIG_LM.NOSE] = { x: 0.5, y: 0.2, z: 0.1, visibility: 0.1 };
    pts[RIG_LM.L_EYE] = { x: 0.5, y: 0.18, z: 0.1, visibility: 0.1 };
    pts[RIG_LM.R_EYE] = { x: 0.5, y: 0.18, z: 0.1, visibility: 0.1 };
    assign(RIG_LM.L_SHOULDER, 0.42, 0.32, 0, -0.18, -0.3, 0);
    assign(RIG_LM.R_SHOULDER, 0.58, 0.32, 0, 0.18, -0.3, 0);
    assign(RIG_LM.L_HIP, 0.45, 0.55, 0, -0.12, 0.2, 0);
    assign(RIG_LM.R_HIP, 0.55, 0.55, 0, 0.12, 0.2, 0);
  } else if (turnSide === 'right') {
    assign(RIG_LM.NOSE, 0.52, 0.2, -0.05, 0.02, -0.45, -0.05);
    assign(RIG_LM.L_SHOULDER, 0.5, 0.32, -0.15, 0.02, -0.3, -0.18);
    assign(RIG_LM.R_SHOULDER, 0.5, 0.32, 0.15, 0.02, -0.3, 0.18);
    assign(RIG_LM.L_HIP, 0.5, 0.55, -0.1, 0.02, 0.2, -0.1);
    assign(RIG_LM.R_HIP, 0.5, 0.55, 0.1, 0.02, 0.2, 0.1);
  } else {
    const lsx = mirroredFacingFront ? 0.58 : 0.42;
    const rsx = mirroredFacingFront ? 0.42 : 0.58;
    assign(RIG_LM.NOSE, 0.5, 0.2, -0.1, 0, -0.45, -0.1);
    assign(RIG_LM.L_SHOULDER, lsx, 0.32, 0, 0.18, -0.3, 0);
    assign(RIG_LM.R_SHOULDER, rsx, 0.32, 0, -0.18, -0.3, 0);
    assign(RIG_LM.L_ELBOW, lsx + 0.04, 0.44, 0, 0.24, -0.08, 0);
    assign(RIG_LM.R_ELBOW, rsx - 0.04, 0.44, 0, -0.24, -0.08, 0);
    assign(RIG_LM.L_WRIST, lsx + 0.06, 0.56, -0.05, 0.26, 0.15, -0.05);
    assign(RIG_LM.R_WRIST, rsx - 0.06, 0.56, -0.05, -0.26, 0.15, -0.05);
    assign(RIG_LM.L_HIP, 0.55, 0.55, 0, 0.12, 0.2, 0);
    assign(RIG_LM.R_HIP, 0.45, 0.55, 0, -0.12, 0.2, 0);
    assign(RIG_LM.L_KNEE, 0.55, 0.72, 0, 0.12, 0.55, 0);
    assign(RIG_LM.R_KNEE, 0.45, 0.72, 0, -0.12, 0.55, 0);
    assign(RIG_LM.L_ANKLE, 0.55, 0.88, 0, 0.12, 0.9, 0);
    assign(RIG_LM.R_ANKLE, 0.45, 0.88, 0, -0.12, 0.9, 0);
  }
  return { pts, world };
}

describe('bodyRig', () => {
  test('extractBodyRig maps mirrored coordinates and world depth into viewport space', () => {
    const { pts, world } = syntheticLandmarks({ dx: 0.1 });
    const rig = extractBodyRig(pts, world, { mirrored: true, viewport: { width: 1000, height: 800 } });

    expect(rig).not.toBeNull();
    expect(rig.orientation).toBe(ORIENTATION.FRONT);
    expect(Math.abs(rig.yawRad)).toBeLessThan(0.2);
    // Raw x shifted +0.1 -> mirrored screen x shifts -0.1 => negative scene x.
    expect(rig.torso.center.x).toBeCloseTo(-100, 0);
    expect(rig.torso.width).toBeGreaterThan(100);
    expect(rig.torso.height).toBeCloseTo(0.23 * 800, 1);
    expect(rig.joints.leftWrist).not.toBeNull();
    expect(rig.joints.rightAnkle).not.toBeNull();
  });

  test('returns null when core torso landmarks are missing or invisible', () => {
    expect(extractBodyRig(null, null)).toBeNull();
    const { pts, world } = syntheticLandmarks();
    pts[RIG_LM.L_SHOULDER].visibility = 0.05;
    expect(extractBodyRig(pts, world)).toBeNull();
  });

  test('estimateBodyOrientation distinguishes front, side, and back views', () => {
    const front = syntheticLandmarks();
    expect(estimateBodyOrientation(front.pts, front.world, { mirrored: true }).orientation).toBe(ORIENTATION.FRONT);

    const side = syntheticLandmarks({ turnSide: 'right' });
    const sideRes = estimateBodyOrientation(side.pts, side.world, { mirrored: true });
    expect([ORIENTATION.LEFT, ORIENTATION.RIGHT]).toContain(sideRes.orientation);
    expect(Math.abs(sideRes.yawRad)).toBeGreaterThan(Math.PI / 4);

    const back = syntheticLandmarks({ back: true });
    const backRes = estimateBodyOrientation(back.pts, back.world, { mirrored: true });
    expect(backRes.orientation).toBe(ORIENTATION.BACK);
    expect(Math.abs(backRes.yawRad)).toBeGreaterThan((3 * Math.PI) / 4);

    // Distance invariance: user standing far back (small normalized shoulder span) facing camera stays FRONT.
    const zoomedOut = syntheticLandmarks();
    zoomedOut.pts[RIG_LM.L_SHOULDER] = { x: 0.53, y: 0.35, z: 0, visibility: 0.95 };
    zoomedOut.pts[RIG_LM.R_SHOULDER] = { x: 0.47, y: 0.35, z: 0, visibility: 0.95 };
    zoomedOut.world[RIG_LM.L_SHOULDER] = { x: 0.17, y: -0.3, z: -0.05, visibility: 0.95 };
    zoomedOut.world[RIG_LM.R_SHOULDER] = { x: -0.17, y: -0.3, z: 0.05, visibility: 0.95 };
    expect(estimateBodyOrientation(zoomedOut.pts, zoomedOut.world, { mirrored: true }).orientation).toBe(ORIENTATION.FRONT);
  });

  test('createBodyRigSmoother filters position/angle changes and computes velocity', () => {
    const smoother = createBodyRigSmoother({ alpha: 0.5, angleAlpha: 0.5 });
    const f1 = syntheticLandmarks({ dx: 0 });
    const f2 = syntheticLandmarks({ dx: 0.1 });
    const r1 = extractBodyRig(f1.pts, f1.world, { mirrored: true, viewport: { width: 1000, height: 800 } });
    const r2 = extractBodyRig(f2.pts, f2.world, { mirrored: true, viewport: { width: 1000, height: 800 } });

    const s1 = smoother.push(r1, 1000);
    expect(s1.velocity).toEqual({ x: 0, y: 0, yaw: 0 });

    const s2 = smoother.push(r2, 1100);
    // Smoothed halfway between 0 and -100.
    expect(s2.torso.center.x).toBeCloseTo(-50, 0);
    expect(s2.velocity.x).toBeLessThan(0);

    expect(smoother.push(null)).toBeNull();
  });

  test('synthesizes stable upper-body rig when hips are cropped off-frame & reads mask width', () => {
    const { pts, world } = syntheticLandmarks();
    // Simulate close-up laptop camera where hips are off-frame below y = 0.92 and noisy in X
    pts[RIG_LM.L_HIP] = { x: 0.9, y: 1.05, z: 0, visibility: 0.35 };
    pts[RIG_LM.R_HIP] = { x: 0.2, y: 1.05, z: 0, visibility: 0.35 };

    const mw = 64;
    const mh = 64;
    const maskData = new Uint8Array(mw * mh);
    for (let y = 16; y < 56; y += 1) {
      for (let x = 22; x < 42; x += 1) maskData[y * mw + x] = 220;
    }

    const rig = extractBodyRig(pts, world, {
      mirrored: true,
      viewport: { width: 1000, height: 800 },
      mask: { width: mw, height: mh, data: maskData },
    });
    expect(rig).not.toBeNull();
    expect(rig.upperBodyOnly).toBe(true);
    // Center X must stay anchored near shoulder midpoint (0), NOT dragged off-center by noisy hips!
    expect(Math.abs(rig.torso.center.x)).toBeLessThan(15);
    expect(rig.torso.silhouetteWidth).toBeGreaterThan(rig.torso.width);
  });
});
