import { describe, expect, test } from 'vitest';
import { evaluatePose, createGuidanceSmoother, GUIDANCE, LM } from './poseGuidance.js';

/** Build a 33-point pose. Defaults: a centred, full-body person at a good distance. */
function pose({ dx = 0, scale = 1, cy = 0.5, hide = [], vis = 0.95 } = {}) {
  const base = {
    [LM.NOSE]: [0.5, 0.2],
    [LM.L_SHOULDER]: [0.56, 0.32],
    [LM.R_SHOULDER]: [0.44, 0.32],
    [LM.L_HIP]: [0.54, 0.55],
    [LM.R_HIP]: [0.46, 0.55],
    [LM.L_KNEE]: [0.54, 0.7],
    [LM.R_KNEE]: [0.46, 0.7],
    [LM.L_ANKLE]: [0.54, 0.86],
    [LM.R_ANKLE]: [0.46, 0.86],
  };
  return Array.from({ length: 33 }, (_, i) => {
    const [x, y] = base[i] ?? [0.5, 0.5];
    return {
      x: 0.5 + (x - 0.5) * scale + dx,
      y: cy + (y - 0.5) * scale,
      visibility: hide.includes(i) ? 0.1 : vis,
    };
  });
}

describe('evaluatePose', () => {
  test('centred full body → good positioning', () => {
    const r = evaluatePose(pose());
    expect(r.state).toBe(GUIDANCE.GOOD);
    expect(r.text).toBe('Good positioning');
  });

  test('no landmarks → step into view', () => {
    expect(evaluatePose(null).state).toBe(GUIDANCE.NO_PERSON);
    expect(evaluatePose([]).state).toBe(GUIDANCE.NO_PERSON);
    expect(evaluatePose(pose({ vis: 0.1 })).state).toBe(GUIDANCE.NO_PERSON);
  });

  test('feet out of frame (too close) → step back', () => {
    const r = evaluatePose(pose({ scale: 1.6, cy: 0.62 }));
    expect(r.state).toBe(GUIDANCE.STEP_BACK);
    expect(r.text).toBe('Step back');
  });

  test('very wide shoulders → step back even if feet are flagged visible', () => {
    const p = pose();
    p[LM.L_SHOULDER].x = 0.76;
    p[LM.R_SHOULDER].x = 0.24;
    expect(evaluatePose(p).state).toBe(GUIDANCE.STEP_BACK);
  });

  test('head cut off at the top → stand fully in frame', () => {
    const r = evaluatePose(pose({ cy: 0.31 }));
    expect(r.state).toBe(GUIDANCE.PARTIAL);
    expect(r.text).toBe('Stand fully in frame');
  });

  test('torso hidden at the side → stand fully in frame', () => {
    expect(evaluatePose(pose({ dx: 0.46 })).state).toBe(GUIDANCE.PARTIAL);
  });

  test('off-centre → move to the centre, direction respects the mirror', () => {
    // Person on the LEFT of the raw image appears on the RIGHT of a mirrored screen.
    const leftRaw = pose({ dx: -0.25 });
    expect(evaluatePose(leftRaw, { mirrored: true }).state).toBe(GUIDANCE.MOVE_LEFT);
    expect(evaluatePose(leftRaw, { mirrored: false }).state).toBe(GUIDANCE.MOVE_RIGHT);
    expect(evaluatePose(leftRaw).text).toBe('Move to the centre');
  });

  test('small offsets are tolerated', () => {
    expect(evaluatePose(pose({ dx: 0.08 })).state).toBe(GUIDANCE.GOOD);
  });

  test('tiny figure far away → step a little closer', () => {
    expect(evaluatePose(pose({ scale: 0.35 })).state).toBe(GUIDANCE.COME_CLOSER);
  });

  test('low-visibility ankles count as not visible', () => {
    expect(evaluatePose(pose({ hide: [LM.L_ANKLE] })).state).toBe(GUIDANCE.STEP_BACK);
  });
});

describe('createGuidanceSmoother', () => {
  const r = (state) => ({ state, text: state });

  test('first result shows immediately, changes need consecutive frames', () => {
    const s = createGuidanceSmoother({ frames: 3, absentFrames: 5 });
    expect(s.push(r('good')).state).toBe('good');
    expect(s.push(r('step-back')).state).toBe('good');
    expect(s.push(r('step-back')).state).toBe('good');
    expect(s.push(r('step-back')).state).toBe('step-back');
  });

  test('a single flicker is ignored', () => {
    const s = createGuidanceSmoother({ frames: 3 });
    s.push(r('good'));
    s.push(r('partial'));
    s.push(r('good'));
    s.push(r('partial'));
    expect(s.push(r('good')).state).toBe('good');
  });

  test('"no person" needs more frames', () => {
    const s = createGuidanceSmoother({ frames: 2, absentFrames: 4 });
    s.push(r('good'));
    for (let i = 0; i < 3; i += 1) expect(s.push(r('no-person')).state).toBe('good');
    expect(s.push(r('no-person')).state).toBe('no-person');
  });

  test('reset clears state', () => {
    const s = createGuidanceSmoother();
    s.push(r('good'));
    s.reset();
    expect(s.push(r('partial')).state).toBe('partial');
  });
});
