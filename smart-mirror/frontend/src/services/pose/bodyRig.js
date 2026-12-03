/**
 * Pure 3D body rig & orientation math derived from MediaPipe PoseLandmarker
 * landmarks and worldLandmarks.
 *
 * Maps normalized image-space points (mirrored when preview is mirrored) into
 * centered 3D scene pixel-equivalent coordinates aligned with `videoRect`, and
 * estimates continuous yaw (`front` / `left` / `right` / `back`) for 360°
 * 3D garment alignment.
 */

export const RIG_LM = {
  NOSE: 0,
  L_EYE: 2,
  R_EYE: 5,
  L_EAR: 7,
  R_EAR: 8,
  L_SHOULDER: 11,
  R_SHOULDER: 12,
  L_ELBOW: 13,
  R_ELBOW: 14,
  L_WRIST: 15,
  R_WRIST: 16,
  L_HIP: 23,
  R_HIP: 24,
  L_KNEE: 25,
  R_KNEE: 26,
  L_ANKLE: 27,
  R_ANKLE: 28,
};

export const ORIENTATION = {
  FRONT: 'front',
  LEFT: 'left',
  RIGHT: 'right',
  BACK: 'back',
};

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const isVis = (p, minVis = 0.35) => Boolean(p) && (p.visibility ?? 1) >= minVis;

function wrapAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Estimate facing direction and continuous torso yaw (radians, 0 = front,
 * +PI/2 = facing screen right, -PI/2 = facing screen left, ±PI = back).
 */
export function estimateBodyOrientation(landmarks, worldLandmarks, { mirrored = true } = {}) {
  if (!Array.isArray(landmarks) || landmarks.length < 25) {
    return { orientation: ORIENTATION.FRONT, yawRad: 0, faceVisible: false };
  }

  const ls = landmarks[RIG_LM.L_SHOULDER];
  const rs = landmarks[RIG_LM.R_SHOULDER];
  const wls = worldLandmarks?.[RIG_LM.L_SHOULDER];
  const wrs = worldLandmarks?.[RIG_LM.R_SHOULDER];

  const facePoints = [landmarks[RIG_LM.NOSE], landmarks[RIG_LM.L_EYE], landmarks[RIG_LM.R_EYE]];
  const faceVisible = facePoints.some((p) => isVis(p, 0.45));

  // In raw camera coordinates (facing camera): person's LEFT shoulder is on the RIGHT (ls.x > rs.x).
  // After CSS mirroring (`mirrored: true`), screen X = 1 - rawX, so person's LEFT shoulder moves to screen LEFT (lsX < rsX).
  const lsX = mirrored ? 1 - ls.x : ls.x;
  const rsX = mirrored ? 1 - rs.x : rs.x;
  const shoulderSpanX = lsX - rsX;

  // Use world z when available, otherwise normalized landmark z.
  // MediaPipe z < 0 is closer to the camera.
  const zDiff = wls && wrs ? wls.z - wrs.z : (ls.z ?? 0) - (rs.z ?? 0);
  // Scale against true 3D shoulder vector in worldLandmarks when available so orientation
  // remains invariant to distance/framing; fall back to normalized image span otherwise.
  const refSpan = wls && wrs ? Math.hypot(wls.x - wrs.x, wls.z - wrs.z) || 0.36 : 0.22;
  const normX = wls && wrs
    ? clamp((wls.x - wrs.x) / refSpan, -1.5, 1.5)
    : clamp((mirrored ? -shoulderSpanX : shoulderSpanX) / refSpan, -1.5, 1.5);
  const normZ = clamp(zDiff / refSpan, -1.5, 1.5);

  // atan2(depthDelta, frontSpan): 0 when facing front, ±PI when shoulders swap (back).
  let yawRad = Math.atan2(normZ, Math.max(-1.5, Math.min(1.5, normX)));
  if (mirrored) yawRad = -yawRad;

  // Disambiguate pure front vs back if shoulders look flat and face isn't visible.
  if (!faceVisible && Math.abs(yawRad) < Math.PI * 0.45 && Math.abs(shoulderSpanX) < 0.08) {
    yawRad = yawRad >= 0 ? Math.PI * 0.85 : -Math.PI * 0.85;
  } else if (!faceVisible && Math.abs(yawRad) < Math.PI * 0.35 && (mirrored ? shoulderSpanX > 0 : shoulderSpanX < 0)) {
    yawRad = Math.PI;
  }

  yawRad = wrapAngle(yawRad);
  const absYaw = Math.abs(yawRad);
  let orientation = ORIENTATION.FRONT;
  if (absYaw > (3 * Math.PI) / 4) orientation = ORIENTATION.BACK;
  else if (absYaw > Math.PI / 4) orientation = yawRad > 0 ? ORIENTATION.RIGHT : ORIENTATION.LEFT;

  return { orientation, yawRad, faceVisible };
}

function estimateMaskChestSpan(mask, shoulderMidXNorm, shoulderMidYNorm, torsoHNorm, trueShoulderW, { mirrored = true, viewportWidth = 1280 } = {}) {
  if (!mask?.data || !mask.width || !mask.height) return null;
  const { data, width, height } = mask;
  const cxNorm = clamp(shoulderMidXNorm, 0.08, 0.92);
  // Sample across upper-mid chest (below outstretched arms) to gauge clothing width
  const sampleYNorm = clamp(shoulderMidYNorm + torsoHNorm * 0.26, 0.08, 0.92);
  const py = Math.min(height - 1, Math.max(0, Math.round(sampleYNorm * (height - 1))));
  const rawCenterX = mirrored ? 1 - cxNorm : cxNorm;
  const pxCenter = Math.min(width - 1, Math.max(0, Math.round(rawCenterX * (width - 1))));
  const rowOffset = py * width;
  if (data[rowOffset + pxCenter] < 100) return null;

  const maxHalfPx = Math.max(8, Math.round(((trueShoulderW * 0.62) / Math.max(1, viewportWidth)) * width));
  let leftX = pxCenter;
  while (leftX > 0 && pxCenter - leftX < maxHalfPx && data[rowOffset + leftX - 1] >= 110) leftX -= 1;
  let rightX = pxCenter;
  while (rightX < width - 1 && rightX - pxCenter < maxHalfPx && data[rowOffset + rightX + 1] >= 110) rightX += 1;

  const maskPxWidth = ((rightX - leftX + 1) / width) * viewportWidth;
  return clamp(maskPxWidth, trueShoulderW, trueShoulderW * 1.12);
}

/**
 * Convert MediaPipe landmarks + worldLandmarks into a 3D scene body rig
 * aligned to `viewport` ({ width, height } in scene/CSS pixel units).
 */
export function extractBodyRig(
  landmarks,
  worldLandmarks,
  { mirrored = true, viewport = { width: 1280, height: 720 }, mask = null } = {},
) {
  if (!Array.isArray(landmarks) || landmarks.length < 25) return null;

  const ls = landmarks[RIG_LM.L_SHOULDER];
  const rs = landmarks[RIG_LM.R_SHOULDER];
  const lh = landmarks[RIG_LM.L_HIP];
  const rh = landmarks[RIG_LM.R_HIP];
  if (!isVis(ls, 0.35) || !isVis(rs, 0.35)) return null;

  const shoulderMidYNorm = (ls.y + rs.y) * 0.5;
  const hipsReliable =
    isVis(lh, 0.55) &&
    isVis(rh, 0.55) &&
    lh.y < 0.92 &&
    rh.y < 0.92 &&
    (lh.y + rh.y) * 0.5 > shoulderMidYNorm + 0.12;

  const vw = Math.max(1, viewport.width || 1280);
  const vh = Math.max(1, viewport.height || 720);

  const wls = worldLandmarks?.[RIG_LM.L_SHOULDER];
  const wrs = worldLandmarks?.[RIG_LM.R_SHOULDER];
  const wlh = worldLandmarks?.[RIG_LM.L_HIP];
  const wrh = worldLandmarks?.[RIG_LM.R_HIP];

  const toScene = (index) => {
    const p = landmarks[index];
    if (!p) return null;
    const xNorm = mirrored ? 1 - p.x : p.x;
    const yNorm = p.y;
    return {
      x: (xNorm - 0.5) * vw,
      y: (0.5 - yNorm) * vh,
      z: -(p.z ?? 0) * vw * 0.45,
      visible: isVis(p, 0.35),
      visibility: p.visibility ?? 1,
    };
  };

  const sL = toScene(RIG_LM.L_SHOULDER);
  const sR = toScene(RIG_LM.R_SHOULDER);
  const shoulderMid = { x: (sL.x + sR.x) / 2, y: (sL.y + sR.y) / 2, z: (sL.z + sR.z) / 2 };
  const shoulderWidth2d = Math.hypot(sL.x - sR.x, sL.y - sR.y);

  let hipMid;
  let torsoHeight;
  let worldScale = vw * 0.45;
  let hL = hipsReliable ? toScene(RIG_LM.L_HIP) : null;
  let hR = hipsReliable ? toScene(RIG_LM.R_HIP) : null;

  if (hipsReliable) {
    hipMid = { x: (hL.x + hR.x) / 2, y: (hL.y + hR.y) / 2, z: (hL.z + hR.z) / 2 };
    torsoHeight = Math.max(24, Math.hypot(shoulderMid.x - hipMid.x, shoulderMid.y - hipMid.y));
    if (wls && wrs && wlh && wrh) {
      const worldTorsoH = Math.hypot((wls.x + wrs.x) / 2 - (wlh.x + wrh.x) / 2, (wls.y + wrs.y) / 2 - (wlh.y + wrh.y) / 2);
      if (worldTorsoH > 0.15) worldScale = torsoHeight / worldTorsoH;
    }
  } else {
    // Upper-body close-up (hips off-frame): anchor reliably from shoulder span & anatomical gravity
    if (wls && wrs) {
      const worldShoulderW = Math.hypot(wls.x - wrs.x, wls.z - wrs.z);
      if (worldShoulderW > 0.12) worldScale = Math.max(shoulderWidth2d, 40) / worldShoulderW;
    }
    const estShoulderW = wls && wrs
      ? Math.max(shoulderWidth2d, Math.hypot(wls.x - wrs.x, wls.z - wrs.z) * worldScale)
      : shoulderWidth2d;
    torsoHeight = Math.max(48, estShoulderW * 1.30);

    // Compute downward perpendicular vector to shoulder axis in 2D scene coords
    const sdx = sR.x - sL.x;
    const sdy = sR.y - sL.y;
    const slen = Math.hypot(sdx, sdy) || 1;
    let downX = sdy / slen;
    let downY = -sdx / slen;
    if (downY > 0) {
      downX = -downX;
      downY = -downY;
    }
    hipMid = {
      x: shoulderMid.x + downX * torsoHeight,
      y: shoulderMid.y + downY * torsoHeight,
      z: shoulderMid.z,
    };
    const halfHip = estShoulderW * 0.39;
    hL = { x: hipMid.x - halfHip, y: hipMid.y, z: hipMid.z, visible: false, visibility: 0.2 };
    hR = { x: hipMid.x + halfHip, y: hipMid.y, z: hipMid.z, visible: false, visibility: 0.2 };
  }

  const withWorldZ = (index) => {
    const pt = toScene(index);
    const wp = worldLandmarks?.[index];
    if (pt && wp) {
      pt.z = -wp.z * worldScale;
    }
    return pt;
  };

  const clampLimbZ = (pt, anchorPt) => {
    if (!pt || !anchorPt) return pt;
    const maxDelta = Math.max(40, torsoHeight * 0.48);
    pt.z = anchorPt.z + clamp((pt.z - anchorPt.z) * 0.45, -maxDelta, maxDelta);
    return pt;
  };

  const leftShoulder = withWorldZ(RIG_LM.L_SHOULDER);
  const rightShoulder = withWorldZ(RIG_LM.R_SHOULDER);

  const joints = {
    nose: withWorldZ(RIG_LM.NOSE),
    leftShoulder,
    rightShoulder,
    leftElbow: clampLimbZ(withWorldZ(RIG_LM.L_ELBOW), leftShoulder),
    rightElbow: clampLimbZ(withWorldZ(RIG_LM.R_ELBOW), rightShoulder),
    leftWrist: clampLimbZ(withWorldZ(RIG_LM.L_WRIST), leftShoulder),
    rightWrist: clampLimbZ(withWorldZ(RIG_LM.R_WRIST), rightShoulder),
    leftHip: hipsReliable ? withWorldZ(RIG_LM.L_HIP) : hL,
    rightHip: hipsReliable ? withWorldZ(RIG_LM.R_HIP) : hR,
    leftKnee: withWorldZ(RIG_LM.L_KNEE),
    rightKnee: withWorldZ(RIG_LM.R_KNEE),
    leftAnkle: withWorldZ(RIG_LM.L_ANKLE),
    rightAnkle: withWorldZ(RIG_LM.R_ANKLE),
  };

  const hipWidth2d = Math.hypot(joints.leftHip.x - joints.rightHip.x, joints.leftHip.y - joints.rightHip.y);

  // Use world 3D shoulder span scaled to pixels so turning sideways does not shrink torso width to zero.
  let trueShoulderWidth = shoulderWidth2d;
  let trueHipWidth = hipWidth2d;
  if (wls && wrs) {
    trueShoulderWidth = Math.max(shoulderWidth2d, Math.hypot(wls.x - wrs.x, wls.z - wrs.z) * worldScale);
    if (hipsReliable && wlh && wrh) {
      trueHipWidth = Math.max(hipWidth2d, Math.hypot(wlh.x - wrh.x, wlh.z - wrh.z) * worldScale);
    }
  }
  trueShoulderWidth = Math.max(trueShoulderWidth, torsoHeight * 0.56);
  trueHipWidth = hipsReliable ? Math.max(trueHipWidth, torsoHeight * 0.42) : Math.max(trueShoulderWidth * 0.74, torsoHeight * 0.42);

  const shoulderMidXNorm = ((mirrored ? 1 - ls.x : ls.x) + (mirrored ? 1 - rs.x : rs.x)) * 0.5;
  const silhouetteWidth =
    estimateMaskChestSpan(mask, shoulderMidXNorm, shoulderMidYNorm, torsoHeight / vh, trueShoulderWidth, {
      mirrored,
      viewportWidth: vw,
    }) ?? trueShoulderWidth;

  const { orientation, yawRad, faceVisible } = estimateBodyOrientation(landmarks, worldLandmarks, { mirrored });
  const spineDx = shoulderMid.x - hipMid.x;
  const spineDy = shoulderMid.y - hipMid.y;
  const tiltZ = -Math.atan2(spineDx, Math.max(1, spineDy));

  const coreVis = hipsReliable
    ? [ls, rs, lh, rh].reduce((s, p) => s + (p.visibility ?? 1), 0) / 4
    : ((ls.visibility ?? 1) + (rs.visibility ?? 1)) / 2;

  return {
    confidence: clamp(coreVis, 0, 1),
    orientation,
    yawRad,
    faceVisible,
    upperBodyOnly: !hipsReliable,
    torso: {
      center: {
        x: (shoulderMid.x + hipMid.x) / 2,
        y: (shoulderMid.y + hipMid.y) / 2,
        z: (shoulderMid.z + hipMid.z) / 2,
      },
      shoulderMid,
      hipMid,
      width: trueShoulderWidth,
      silhouetteWidth,
      hipWidth: trueHipWidth,
      height: torsoHeight,
      tiltZ,
    },
    joints,
  };
}

/**
 * Smooths rig coordinates & yaw over time and estimates torso velocity for
 * secondary cloth/hem motion.
 */
export function createBodyRigSmoother({ alpha = 0.58, angleAlpha = 0.45 } = {}) {
  let prev = null;
  let prevTime = 0;

  const lerp = (a, b, t) => a + (b - a) * t;
  const lerpVec = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) });

  return {
    push(raw, nowMs = performance.now()) {
      if (!raw) {
        prev = null;
        return null;
      }
      if (!prev) {
        prev = {
          ...raw,
          velocity: { x: 0, y: 0, yaw: 0 },
        };
        prevTime = nowMs;
        return prev;
      }

      const dt = Math.max(0.016, Math.min(0.25, (nowMs - prevTime) / 1000));
      prevTime = nowMs;

      const joints = {};
      for (const [key, pt] of Object.entries(raw.joints)) {
        const old = prev.joints[key];
        joints[key] =
          pt && old
            ? {
                ...lerpVec(old, pt, alpha),
                visible: pt.visible,
                visibility: pt.visibility,
              }
            : pt;
      }

      const dYaw = wrapAngle(raw.yawRad - prev.yawRad);
      const yawRad = wrapAngle(prev.yawRad + dYaw * angleAlpha);
      const center = lerpVec(prev.torso.center, raw.torso.center, alpha);
      const velocity = {
        x: clamp((center.x - prev.torso.center.x) / dt, -2000, 2000),
        y: clamp((center.y - prev.torso.center.y) / dt, -2000, 2000),
        yaw: clamp(dYaw / dt, -10, 10),
      };

      const next = {
        confidence: raw.confidence,
        orientation: raw.orientation,
        yawRad,
        faceVisible: raw.faceVisible,
        torso: {
          center,
          shoulderMid: lerpVec(prev.torso.shoulderMid, raw.torso.shoulderMid, alpha),
          hipMid: lerpVec(prev.torso.hipMid, raw.torso.hipMid, alpha),
          width: lerp(prev.torso.width, raw.torso.width, alpha),
          silhouetteWidth: lerp(prev.torso.silhouetteWidth ?? raw.torso.width, raw.torso.silhouetteWidth ?? raw.torso.width, alpha),
          hipWidth: lerp(prev.torso.hipWidth, raw.torso.hipWidth, alpha),
          height: lerp(prev.torso.height, raw.torso.height, alpha),
          tiltZ: lerp(prev.torso.tiltZ, raw.torso.tiltZ, alpha),
        },
        joints,
        velocity,
      };
      prev = next;
      return next;
    },
    reset() {
      prev = null;
      prevTime = 0;
    },
  };
}
