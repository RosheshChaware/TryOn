/**
 * Maps MediaPipe `bodyRig` 3D torso/arm/leg landmarks onto the SkinnedMesh
 * garment skeleton and drives cloth hem bones cleanly without anisotropic shear.
 */
import * as THREE from 'three';

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _invMat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _restDir = new THREE.Vector3();
const _targetDir = new THREE.Vector3();

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function cacheRestTransforms(bonesByName) {
  const rest = new Map();
  for (const [name, bone] of Object.entries(bonesByName)) {
    rest.set(name, {
      pos: bone.position.clone(),
      quat: bone.quaternion.clone(),
      scale: bone.scale.clone(),
    });
  }
  return rest;
}

function solveLimbChain(upperBone, midBone, endBone, restState, parentInvMatrix, startWorld, midWorld, endWorld) {
  if (!upperBone || !midBone || !startWorld) return;

  const midBind = restState.get(midBone.name)?.pos;
  const endBind = endBone ? restState.get(endBone.name)?.pos : null;
  if (!midBind) return;

  const sLocal = _v0.copy(startWorld).applyMatrix4(parentInvMatrix);
  const upRest = restState.get(upperBone.name)?.pos;
  if (upRest) {
    // Blend 78% toward actual anatomical shoulder/hip offset while keeping torso weld coherent
    upperBone.position.lerpVectors(upRest, sLocal, 0.78);
  }

  if (midWorld) {
    const mLocal = _v1.copy(midWorld).applyMatrix4(parentInvMatrix);
    _targetDir.subVectors(mLocal, upperBone.position);
    const actualLen = _targetDir.length();
    const bindLen = midBind.length();
    if (actualLen > 1e-3 && bindLen > 1e-4) {
      _targetDir.normalize();
      _restDir.copy(midBind).normalize();
      _quat.setFromUnitVectors(_restDir, _targetDir);
      upperBone.quaternion.copy(_quat);
      const lenRatio = clamp(actualLen / bindLen, 0.76, 1.16);
      midBone.position.copy(midBind).multiplyScalar(lenRatio);
    }
  }

  if (endBone && endBind && endWorld && midWorld) {
    upperBone.updateMatrixWorld(true);
    _invMat.copy(upperBone.matrixWorld).invert();
    const eLocal = _v2.copy(endWorld).applyMatrix4(_invMat);
    _targetDir.subVectors(eLocal, midBone.position);
    const actualForeLen = _targetDir.length();
    const bindForeLen = endBind.length();
    if (actualForeLen > 1e-3 && bindForeLen > 1e-4) {
      _targetDir.normalize();
      _restDir.copy(endBind).normalize();
      midBone.quaternion.setFromUnitVectors(_restDir, _targetDir);
      const foreRatio = clamp(actualForeLen / bindForeLen, 0.76, 1.15);
      endBone.position.copy(endBind).multiplyScalar(foreRatio);
    }
  }
}

export function createPoseRetargeter(root, bonesByName, { slot = 'top' } = {}) {
  const restState = cacheRestTransforms(bonesByName);

  return {
    update(rig, clothOffsets = null) {
      if (!rig) {
        root.visible = false;
        return;
      }
      root.visible = true;

      // Reset skeleton to clean rest bind pose before applying live frame fit
      for (const [name, bone] of Object.entries(bonesByName)) {
        const r = restState.get(name);
        if (!r) continue;
        bone.position.copy(r.pos);
        bone.quaternion.copy(r.quat);
        bone.scale.copy(r.scale);
      }

      const { torso, joints, yawRad } = rig;
      // Exact 1:1 anatomical shoulder-seam span (~0.388 m) and torso span (~0.44 m)
      const coverWidth = Math.max(torso.width, Math.min(torso.width * 1.08, torso.silhouetteWidth ?? torso.width));
      const baseScaleY = Math.max(70, torso.height / 0.44);
      const baseScaleX = Math.max(70, coverWidth / 0.39);
      const isoScale = slot === 'bottom' ? Math.max(70, torso.hipWidth / 0.222) : baseScaleY * 0.45 + baseScaleX * 0.55;

      if (slot === 'bottom') {
        root.position.set(torso.hipMid.x, torso.hipMid.y - isoScale * 0.22, torso.hipMid.z);
        root.rotation.set(0, yawRad, torso.tiltZ * 0.5);
        root.scale.setScalar(isoScale);
        root.updateMatrixWorld(true);

        const hips = bonesByName.Hips ?? root;
        hips.updateMatrixWorld(true);
        const hipsInv = _invMat.copy(hips.matrixWorld).invert().clone();

        const falloff = (idx) => idx;
        void falloff;

        if (joints.leftHip) {
          solveLimbChain(
            bonesByName.HipL,
            bonesByName.KneeL,
            bonesByName.AnkleL,
            restState,
            hipsInv,
            _v0.set(joints.leftHip.x, joints.leftHip.y, joints.leftHip.z),
            joints.leftKnee?.visible ? new THREE.Vector3(joints.leftKnee.x, joints.leftKnee.y, joints.leftKnee.z) : null,
            joints.leftAnkle?.visible ? new THREE.Vector3(joints.leftAnkle.x, joints.leftAnkle.y, joints.leftAnkle.z) : null,
          );
        }
        if (joints.rightHip) {
          solveLimbChain(
            bonesByName.HipR,
            bonesByName.KneeR,
            bonesByName.AnkleR,
            restState,
            hipsInv,
            new THREE.Vector3(joints.rightHip.x, joints.rightHip.y, joints.rightHip.z),
            joints.rightKnee?.visible ? new THREE.Vector3(joints.rightKnee.x, joints.rightKnee.y, joints.rightKnee.z) : null,
            joints.rightAnkle?.visible ? new THREE.Vector3(joints.rightAnkle.x, joints.rightAnkle.y, joints.rightAnkle.z) : null,
          );
        }

        if (clothOffsets) {
          for (const [bName, off] of [
            ['HemLeft', clothOffsets.left],
            ['HemRight', clothOffsets.right],
          ]) {
            const b = bonesByName[bName];
            const br = restState.get(bName);
            if (b && br && off) {
              b.position.set(br.pos.x + off.dx * 0.35, br.pos.y + off.dy * 0.25, br.pos.z + off.dz * 0.35);
            }
          }
        }
        root.updateMatrixWorld(true);
        return;
      }

      // Lock garment anatomical shoulder seam (local y = +0.195) onto tracked shoulderMid so
      // collar & shoulders stay aligned cleanly over the user's clavicles at any camera distance
      const shoulderLocalY = 0.195 * isoScale;
      const sinZ = Math.sin(torso.tiltZ);
      const cosZ = Math.cos(torso.tiltZ);
      const cosY = Math.cos(yawRad);
      // Forward/backward body lean from shoulder-vs-hip Z delta so shirt conforms smoothly to posture
      const leanPitch = clamp(Math.atan2((torso.shoulderMid.z ?? 0) - (torso.hipMid.z ?? 0), Math.max(40, torso.height)) * 0.45, -0.28, 0.28);
      root.position.set(
        torso.shoulderMid.x + sinZ * cosY * shoulderLocalY,
        torso.shoulderMid.y - cosZ * shoulderLocalY,
        torso.shoulderMid.z,
      );
      root.rotation.set(leanPitch, yawRad, torso.tiltZ);
      root.scale.setScalar(isoScale);
      root.updateMatrixWorld(true);

      // Subtle upper-chest follow-through twist during body turns so fabric does not rotate rigidly as one block
      if (bonesByName.Chest && rig.velocity?.yaw) {
        bonesByName.Chest.rotation.y = clamp(rig.velocity.yaw * 0.045, -0.18, 0.18);
      }

      // Adjust lateral hem spread via hem bone positions instead of scaling parent Spine/Chest
      const hipMatch = clamp(torso.hipWidth / 0.36 / isoScale, 0.80, 1.14);
      if (bonesByName.HemLeft && restState.get('HemLeft')) {
        bonesByName.HemLeft.position.x = restState.get('HemLeft').pos.x * hipMatch;
      }
      if (bonesByName.HemRight && restState.get('HemRight')) {
        bonesByName.HemRight.position.x = restState.get('HemRight').pos.x * hipMatch;
      }

      const chest = bonesByName.Chest ?? root;
      chest.updateMatrixWorld(true);
      const chestInv = new THREE.Matrix4().copy(chest.matrixWorld).invert();

      // Solve left & right arms cleanly in Chest local space
      if (joints.leftShoulder) {
        solveLimbChain(
          bonesByName.ShoulderL,
          bonesByName.ElbowL,
          bonesByName.WristL,
          restState,
          chestInv,
          new THREE.Vector3(joints.leftShoulder.x, joints.leftShoulder.y, joints.leftShoulder.z),
          joints.leftElbow?.visible ? new THREE.Vector3(joints.leftElbow.x, joints.leftElbow.y, joints.leftElbow.z) : null,
          joints.leftWrist?.visible ? new THREE.Vector3(joints.leftWrist.x, joints.leftWrist.y, joints.leftWrist.z) : null,
        );
      }
      if (joints.rightShoulder) {
        solveLimbChain(
          bonesByName.ShoulderR,
          bonesByName.ElbowR,
          bonesByName.WristR,
          restState,
          chestInv,
          new THREE.Vector3(joints.rightShoulder.x, joints.rightShoulder.y, joints.rightShoulder.z),
          joints.rightElbow?.visible ? new THREE.Vector3(joints.rightElbow.x, joints.rightElbow.y, joints.rightElbow.z) : null,
          joints.rightWrist?.visible ? new THREE.Vector3(joints.rightWrist.x, joints.rightWrist.y, joints.rightWrist.z) : null,
        );
      }

      // Apply Verlet cloth solver hem dynamics cleanly to skirt/hem control bones
      if (clothOffsets) {
        const hemMap = [
          ['HemFront', clothOffsets.front],
          ['HemBack', clothOffsets.back],
          ['HemLeft', clothOffsets.left],
          ['HemRight', clothOffsets.right],
        ];
        for (const [bName, off] of hemMap) {
          const b = bonesByName[bName];
          const br = restState.get(bName);
          if (b && br && off) {
            const xScale = bName === 'HemLeft' || bName === 'HemRight' ? hipMatch : 1;
            b.position.set(br.pos.x * xScale + off.dx, br.pos.y + off.dy, br.pos.z + off.dz);
          }
        }
      }

      root.updateMatrixWorld(true);
    },
  };
}
