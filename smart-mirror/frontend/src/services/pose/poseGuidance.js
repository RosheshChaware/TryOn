/**
 * Turns MediaPipe Pose landmarks into customer positioning guidance.
 * Pure functions, no browser APIs: unit-tested in poseGuidance.test.js.
 *
 * Landmarks are MediaPipe's 33-point BlazePose set, normalised to the RAW
 * (un-mirrored) camera frame: x 0 = left edge of the image, y 0 = top.
 * https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker
 */

export const LM = {
  NOSE: 0,
  L_SHOULDER: 11,
  R_SHOULDER: 12,
  L_HIP: 23,
  R_HIP: 24,
  L_KNEE: 25,
  R_KNEE: 26,
  L_ANKLE: 27,
  R_ANKLE: 28,
};

export const GUIDANCE = {
  NO_PERSON: 'no-person',
  PARTIAL: 'partial',
  STEP_BACK: 'step-back',
  COME_CLOSER: 'come-closer',
  MOVE_LEFT: 'move-left', // towards the left side of the SCREEN (the customer's left)
  MOVE_RIGHT: 'move-right',
  GOOD: 'good',
};

export const GUIDANCE_TEXT = {
  [GUIDANCE.NO_PERSON]: 'Step into view',
  [GUIDANCE.PARTIAL]: 'Stand fully in frame',
  [GUIDANCE.STEP_BACK]: 'Step back',
  [GUIDANCE.COME_CLOSER]: 'Step a little closer',
  [GUIDANCE.MOVE_LEFT]: 'Move to the centre',
  [GUIDANCE.MOVE_RIGHT]: 'Move to the centre',
  [GUIDANCE.GOOD]: 'Good positioning',
};

export const THRESHOLDS = {
  minVisibility: 0.5,
  edgeMargin: 0.02, // a point this close to the frame edge counts as cut off
  maxShoulderWidth: 0.42, // fraction of frame width: closer than this = too close
  minBodyHeight: 0.3, // nose→ankle as fraction of frame height: smaller = too far
  maxCentreOffset: 0.14, // |body centre − 0.5| in frame widths
};

const visible = (p, t) =>
  Boolean(p) &&
  (p.visibility ?? 1) >= t.minVisibility &&
  p.x >= t.edgeMargin &&
  p.x <= 1 - t.edgeMargin &&
  p.y >= t.edgeMargin &&
  p.y <= 1 - t.edgeMargin;

/**
 * @param {Array<{x:number,y:number,visibility?:number}>|null} landmarks
 * @param {{ mirrored?: boolean, thresholds?: object }} [opts]
 *   mirrored: the preview is shown mirrored (the normal mirror case)
 * @returns {{ state: string, text: string, metrics?: object }}
 */
export function evaluatePose(landmarks, { mirrored = true, thresholds } = {}) {
  const t = { ...THRESHOLDS, ...thresholds };
  const out = (state, metrics) => ({ state, text: GUIDANCE_TEXT[state], metrics });
  if (!Array.isArray(landmarks) || landmarks.length < 29) return out(GUIDANCE.NO_PERSON);

  const v = (i) => visible(landmarks[i], t);
  const head = v(LM.NOSE);
  const shoulders = v(LM.L_SHOULDER) && v(LM.R_SHOULDER);
  const hips = v(LM.L_HIP) && v(LM.R_HIP);
  const feet = v(LM.L_ANKLE) && v(LM.R_ANKLE);
  const anyCore = [LM.NOSE, LM.L_SHOULDER, LM.R_SHOULDER, LM.L_HIP, LM.R_HIP].some(v);
  if (!anyCore) return out(GUIDANCE.NO_PERSON);

  const ls = landmarks[LM.L_SHOULDER];
  const rs = landmarks[LM.R_SHOULDER];
  const shoulderWidth = Math.abs(ls.x - rs.x);
  const coreIdx = [LM.L_SHOULDER, LM.R_SHOULDER, LM.L_HIP, LM.R_HIP].filter(v);
  const centreRaw = coreIdx.length
    ? coreIdx.reduce((s, i) => s + landmarks[i].x, 0) / coreIdx.length
    : landmarks[LM.NOSE].x;
  // Where the customer appears on screen (0 = left edge of the display).
  const centre = mirrored ? 1 - centreRaw : centreRaw;
  const bodyHeight = feet
    ? Math.max(landmarks[LM.L_ANKLE].y, landmarks[LM.R_ANKLE].y) - landmarks[LM.NOSE].y
    : null;
  const metrics = { head, shoulders, hips, feet, shoulderWidth, centre, bodyHeight };

  // Head or torso cut off: the person is at the frame edge or too tall for it.
  if (!head || !shoulders || (!hips && !feet)) {
    // Very wide shoulders with no hips means they're simply too close.
    if (shoulders && shoulderWidth > t.maxShoulderWidth) return out(GUIDANCE.STEP_BACK, metrics);
    return out(GUIDANCE.PARTIAL, metrics);
  }
  if (!feet || shoulderWidth > t.maxShoulderWidth) return out(GUIDANCE.STEP_BACK, metrics);
  if (centre < 0.5 - t.maxCentreOffset) return out(GUIDANCE.MOVE_RIGHT, metrics);
  if (centre > 0.5 + t.maxCentreOffset) return out(GUIDANCE.MOVE_LEFT, metrics);
  if (bodyHeight !== null && bodyHeight < t.minBodyHeight) return out(GUIDANCE.COME_CLOSER, metrics);
  return out(GUIDANCE.GOOD, metrics);
}

/**
 * Hysteresis so the message doesn't flicker: a new state must be seen on
 * `frames` consecutive evaluations before it is shown ("no person" needs
 * `absentFrames`, so a single missed detection doesn't flash a message).
 */
export function createGuidanceSmoother({ frames = 3, absentFrames = 6 } = {}) {
  let shown = null;
  let candidate = null;
  let count = 0;
  return {
    push(result) {
      if (shown === null) {
        shown = result;
        return shown;
      }
      if (result.state === shown.state) {
        shown = result;
        candidate = null;
        count = 0;
        return shown;
      }
      if (candidate?.state === result.state) count += 1;
      else {
        candidate = result;
        count = 1;
      }
      const need = result.state === GUIDANCE.NO_PERSON ? absentFrames : frames;
      if (count >= need) {
        shown = result;
        candidate = null;
        count = 0;
      }
      return shown;
    },
    reset() {
      shown = null;
      candidate = null;
      count = 0;
    },
  };
}
