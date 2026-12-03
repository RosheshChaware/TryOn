import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { createPoseRetargeter } from './poseRetargeter.js';
import { extractBodyRig, RIG_LM } from '../pose/bodyRig.js';

function makeMockRigSkeleton(slot = 'top') {
  const root = new THREE.Group();
  const makeBone = (name, parent, pos) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(pos[0], pos[1], pos[2]);
    parent.add(b);
    return b;
  };

  if (slot === 'bottom') {
    const hips = makeBone('Hips', root, [0, 0.26, 0]);
    const hipL = makeBone('HipL', hips, [-0.105, -0.05, 0]);
    const kneeL = makeBone('KneeL', hipL, [0, -0.39, 0]);
    const ankleL = makeBone('AnkleL', kneeL, [0, -0.38, 0]);
    const hipR = makeBone('HipR', hips, [0.105, -0.05, 0]);
    const kneeR = makeBone('KneeR', hipR, [0, -0.39, 0]);
    const ankleR = makeBone('AnkleR', kneeR, [0, -0.38, 0]);
    const hemL = makeBone('HemLeft', ankleL, [0, -0.03, 0]);
    const hemR = makeBone('HemRight', ankleR, [0, -0.03, 0]);
    return {
      root,
      bones: { Hips: hips, HipL: hipL, KneeL: kneeL, AnkleL: ankleL, HipR: hipR, KneeR: kneeR, AnkleR: ankleR, HemLeft: hemL, HemRight: hemR },
    };
  }

  const hips = makeBone('Hips', root, [0, -0.24, 0]);
  const spine = makeBone('Spine', hips, [0, 0.24, 0]);
  const chest = makeBone('Chest', spine, [0, 0.16, 0]);
  const neck = makeBone('Neck', chest, [0, 0.13, 0]);
  const shoulderL = makeBone('ShoulderL', chest, [-0.19, 0.03, -0.01]);
  const elbowL = makeBone('ElbowL', shoulderL, [-0.16, -0.15, 0]);
  const wristL = makeBone('WristL', elbowL, [-0.12, -0.17, 0.04]);
  const shoulderR = makeBone('ShoulderR', chest, [0.19, 0.03, -0.01]);
  const elbowR = makeBone('ElbowR', shoulderR, [0.16, -0.15, 0]);
  const wristR = makeBone('WristR', elbowR, [0.12, -0.17, 0.04]);
  const hemF = makeBone('HemFront', hips, [0, -0.11, 0.095]);
  const hemB = makeBone('HemBack', hips, [0, -0.11, -0.095]);
  const hemL = makeBone('HemLeft', hips, [0.19, -0.09, 0]);
  const hemR = makeBone('HemRight', hips, [-0.19, -0.09, 0]);

  return {
    root,
    bones: {
      Root: root,
      Hips: hips,
      Spine: spine,
      Chest: chest,
      Neck: neck,
      ShoulderL: shoulderL,
      ElbowL: elbowL,
      WristL: wristL,
      ShoulderR: shoulderR,
      ElbowR: elbowR,
      WristR: wristR,
      HemFront: hemF,
      HemBack: hemB,
      HemLeft: hemL,
      HemRight: hemR,
    },
  };
}

function makeSampleRig({ raisedArms = false } = {}) {
  const pts = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.95 }));
  const set = (i, x, y) => {
    pts[i] = { x, y, z: 0, visibility: 0.95 };
  };
  set(RIG_LM.NOSE, 0.5, 0.2);
  set(RIG_LM.L_SHOULDER, 0.58, 0.32);
  set(RIG_LM.R_SHOULDER, 0.42, 0.32);
  set(RIG_LM.L_ELBOW, 0.68, raisedArms ? 0.32 : 0.44);
  set(RIG_LM.R_ELBOW, 0.32, raisedArms ? 0.32 : 0.44);
  set(RIG_LM.L_WRIST, 0.78, raisedArms ? 0.31 : 0.56);
  set(RIG_LM.R_WRIST, 0.22, raisedArms ? 0.31 : 0.56);
  set(RIG_LM.L_HIP, 0.55, 0.55);
  set(RIG_LM.R_HIP, 0.45, 0.55);
  set(RIG_LM.L_KNEE, 0.56, 0.72);
  set(RIG_LM.R_KNEE, 0.44, 0.72);
  set(RIG_LM.L_ANKLE, 0.56, 0.88);
  set(RIG_LM.R_ANKLE, 0.44, 0.88);
  return extractBodyRig(pts, null, { mirrored: true, viewport: { width: 1000, height: 1000 } });
}

describe('poseRetargeter', () => {
  test('orients top skeleton bones toward arm targets without negative scale shear', () => {
    const { root, bones } = makeMockRigSkeleton('top');
    const retargeter = createPoseRetargeter(root, bones, { slot: 'top' });

    retargeter.update(null, null);
    expect(root.visible).toBe(false);

    const rig = makeSampleRig({ raisedArms: true });
    retargeter.update(rig, { front: { dx: 0.02, dy: 0, dz: 0.01 }, back: { dx: 0, dy: 0, dz: 0 }, left: { dx: 0, dy: 0, dz: 0 }, right: { dx: 0, dy: 0, dz: 0 } });
    expect(root.visible).toBe(true);
    expect(root.scale.x).toBeGreaterThan(200);
    // Arms lifted horizontally -> wrist world Y should sit near shoulder Y
    const wristWorld = new THREE.Vector3();
    const shoulderWorld = new THREE.Vector3();
    bones.WristL.getWorldPosition(wristWorld);
    bones.ShoulderL.getWorldPosition(shoulderWorld);
    expect(Math.abs(wristWorld.y - shoulderWorld.y)).toBeLessThan(60);
    // Cloth offset moved HemFront
    expect(bones.HemFront.position.x).toBeCloseTo(0.02, 3);
  });

  test('orients bottom leg skeleton chains to hip/knee/ankle targets', () => {
    const { root, bones } = makeMockRigSkeleton('bottom');
    const retargeter = createPoseRetargeter(root, bones, { slot: 'bottom' });
    const rig = makeSampleRig();
    retargeter.update(rig, null);
    expect(root.visible).toBe(true);
    const ankleWorld = new THREE.Vector3();
    bones.AnkleL.getWorldPosition(ankleWorld);
    expect(ankleWorld.y).toBeLessThan(rig.torso.hipMid.y - 100);
  });
});
