/**
 * Local real-time Verlet cloth solver for smart-mirror 3D garments.
 *
 * Simulates a 16x7 radial fabric lattice across the chest, waist, and hem
 * using gravity, 3D linear & angular movement inertia, vertical bounce,
 * raised-arm ribcage pull tension, structural/shear/bend constraints, and
 * hip-capsule push-out. Drives both per-vertex mesh deformation (`sampleField`)
 * and bottom control bones (`HemFront`, `HemBack`, `HemLeft`, `HemRight`).
 */

const DEFAULT_COLS = 16;
const DEFAULT_ROWS = 7;

export function createClothSolver({
  cols = DEFAULT_COLS,
  rows = DEFAULT_ROWS,
  fabric = 'cotton',
  stiffness,
  damping = 0.945,
} = {}) {
  const count = cols * rows;
  const pos = new Float32Array(count * 3);
  const prev = new Float32Array(count * 3);
  const rest = new Float32Array(count * 3);

  const fabricStiffness =
    stiffness ?? (fabric === 'leather' ? 0.86 : fabric === 'denim' ? 0.78 : fabric === 'fleece' ? 0.68 : 0.56);
  const restStepY = 0.062;

  const initGrid = (rx = 0.175, rz = 0.095) => {
    for (let r = 0; r < rows; r += 1) {
      const flare = 1 + (r / (rows - 1)) * 0.07;
      const y = -r * restStepY;
      for (let c = 0; c < cols; c += 1) {
        const theta = (c / cols) * Math.PI * 2;
        const x = Math.cos(theta) * rx * flare;
        const z = Math.sin(theta) * rz * flare;
        const idx = (r * cols + c) * 3;
        pos[idx] = prev[idx] = rest[idx] = x;
        pos[idx + 1] = prev[idx + 1] = rest[idx + 1] = y;
        pos[idx + 2] = prev[idx + 2] = rest[idx + 2] = z;
      }
    }
  };
  initGrid();

  // Precompute structural + shear + bend constraints: [a, b, restLen, weight]
  const constraints = [];
  const distBetween = (a, b) =>
    Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i = r * cols + c;
      const right = r * cols + ((c + 1) % cols);
      constraints.push([i, right, distBetween(i, right), fabricStiffness * 0.82]);

      if (r + 1 < rows) {
        const down = (r + 1) * cols + c;
        const downRight = (r + 1) * cols + ((c + 1) % cols);
        constraints.push([i, down, distBetween(i, down), 0.94]); // warp stiffness
        constraints.push([i, downRight, distBetween(i, downRight), fabricStiffness * 0.55]);
      }
      if (r + 2 < rows) {
        const skip = (r + 2) * cols + c;
        constraints.push([i, skip, distBetween(i, skip), fabricStiffness * 0.42]); // bend resistance
      }
    }
  }

  let time = 0;

  return {
    step({ dt = 0.016, velocity = null, hipRx = 0.165, hipRz = 0.092, armLift = null } = {}) {
      const safeDt = Math.max(0.004, Math.min(0.033, dt));
      time += safeDt;

      // Responsive pixel-velocity & rotational twist forces + vertical step bounce
      const vx = Math.max(-2.8, Math.min(2.8, -(velocity?.x ?? 0) * 0.0085));
      const vy = Math.max(-2.2, Math.min(2.2, -(velocity?.y ?? 0) * 0.0075));
      const vyaw = Math.max(-2.8, Math.min(2.8, (velocity?.yaw ?? 0) * 0.95));
      const liftL = Math.max(0, Math.min(1, armLift?.left ?? 0));
      const liftR = Math.max(0, Math.min(1, armLift?.right ?? 0));
      const ay = -9.8;

      for (let r = 1; r < rows; r += 1) {
        const depthFactor = r / (rows - 1);
        for (let c = 0; c < cols; c += 1) {
          const i = (r * cols + c) * 3;
          const x = pos[i];
          const y = pos[i + 1];
          const z = pos[i + 2];

          const dx = (x - prev[i]) * damping;
          const dy = (y - prev[i + 1]) * damping;
          const dz = (z - prev[i + 2]) * damping;

          prev[i] = x;
          prev[i + 1] = y;
          prev[i + 2] = z;

          const theta = (c / cols) * Math.PI * 2;
          const cos = Math.cos(theta);
          const sin = Math.sin(theta);

          // Multi-frequency air ripple + arm-lift ribcage pull tension
          const ripple =
            (Math.sin(time * 2.8 + c * 1.1 + r * 0.6) * 0.34 + Math.cos(time * 1.9 - c * 1.6 + r * 0.9) * 0.20) *
            depthFactor;
          const armPullX = (liftR * Math.max(0, cos) - liftL * Math.max(0, -cos)) * 0.45 * (1 - depthFactor * 0.4);
          const armPullY = (liftR * Math.max(0, cos) + liftL * Math.max(0, -cos)) * 1.15;

          const swirlX = vx * (1.25 + depthFactor * 0.9) + sin * vyaw * 0.85 + armPullX;
          const swirlZ = cos * vyaw * 0.9 + ripple;

          pos[i] = x + dx + swirlX * safeDt * safeDt * 24;
          pos[i + 1] = y + dy + (ay * 0.14 + vy * 1.8 + armPullY) * safeDt * safeDt * 1.2;
          pos[i + 2] = z + dz + swirlZ * safeDt * safeDt * 22;
        }
      }

      // Pin top ring cleanly & run Gauss-Seidel constraint relaxation + body hip collision
      for (let iter = 0; iter < 4; iter += 1) {
        for (let c = 0; c < cols; c += 1) {
          const idx = c * 3;
          pos[idx] = rest[idx];
          pos[idx + 1] = rest[idx + 1];
          pos[idx + 2] = rest[idx + 2];
        }

        for (let k = 0; k < constraints.length; k += 1) {
          const [a, b, restL, stiff] = constraints[k];
          const ia = a * 3;
          const ib = b * 3;
          const dx = pos[ib] - pos[ia];
          const dy = pos[ib + 1] - pos[ia + 1];
          const dz = pos[ib + 2] - pos[ia + 2];
          const dist = Math.hypot(dx, dy, dz) || 1e-6;
          const diff = ((dist - restL) / dist) * stiff;
          const pinnedA = a < cols;
          const wa = pinnedA ? 0 : 0.5;
          const wb = pinnedA ? 1 : 0.5;
          pos[ia] += dx * diff * wa;
          pos[ia + 1] += dy * diff * wa;
          pos[ia + 2] += dz * diff * wa;
          pos[ib] -= dx * diff * wb;
          pos[ib + 1] -= dy * diff * wb;
          pos[ib + 2] -= dz * diff * wb;
        }

        // Keep cloth particles outside hip/pelvis collision capsule
        const safeRx = Math.max(0.12, hipRx);
        const safeRz = Math.max(0.075, hipRz);
        for (let r = 1; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            const idx = (r * cols + c) * 3;
            const norm = Math.hypot(pos[idx] / safeRx, pos[idx + 2] / safeRz);
            if (norm > 1e-4 && norm < 1.0) {
              const push = 1.0 / norm;
              pos[idx] *= push;
              pos[idx + 2] *= push;
            }
          }
        }
      }

      // Summarize bottom-ring displacement relative to rest for HemFront/Back/Left/Right bones
      const sampleQuadrant = (targetCos, targetSin) => {
        let sumDx = 0;
        let sumDy = 0;
        let sumDz = 0;
        let wSum = 0;
        const r = rows - 1;
        for (let c = 0; c < cols; c += 1) {
          const theta = (c / cols) * Math.PI * 2;
          const align = Math.max(0, Math.cos(theta) * targetCos + Math.sin(theta) * targetSin);
          if (align <= 0.1) continue;
          const idx = (r * cols + c) * 3;
          sumDx += (pos[idx] - rest[idx]) * align;
          sumDy += (pos[idx + 1] - rest[idx + 1]) * align;
          sumDz += (pos[idx + 2] - rest[idx + 2]) * align;
          wSum += align;
        }
        const inv = wSum > 0 ? 1 / wSum : 1;
        return {
          dx: Math.max(-0.07, Math.min(0.07, sumDx * inv)),
          dy: Math.max(-0.03, Math.min(0.03, sumDy * inv)),
          dz: Math.max(-0.07, Math.min(0.07, sumDz * inv)),
        };
      };

      return {
        front: sampleQuadrant(0, 1),
        back: sampleQuadrant(0, -1),
        right: sampleQuadrant(1, 0),
        left: sampleQuadrant(-1, 0),
      };
    },

    /**
     * Bilinearly sample continuous displacement `(dx, dy, dz)` across `(theta, rowFrac)`
     * where `theta` wraps `[0, 2π)` around the garment circumference and `rowFrac` spans `[0, 1]` waist -> hem.
     */
    sampleField(theta, rowFrac, out = { dx: 0, dy: 0, dz: 0 }) {
      const twoPi = Math.PI * 2;
      const wrapped = ((theta % twoPi) + twoPi) % twoPi;
      const cf = (wrapped / twoPi) * cols;
      const c0 = Math.floor(cf) % cols;
      const c1 = (c0 + 1) % cols;
      const fc = cf - Math.floor(cf);

      const clampedR = Math.max(0, Math.min(1, rowFrac));
      const rf = clampedR * (rows - 1);
      const r0 = Math.min(rows - 1, Math.floor(rf));
      const r1 = Math.min(rows - 1, r0 + 1);
      const fr = rf - r0;

      const i00 = (r0 * cols + c0) * 3;
      const i10 = (r0 * cols + c1) * 3;
      const i01 = (r1 * cols + c0) * 3;
      const i11 = (r1 * cols + c1) * 3;

      const bilerp = (axis) => {
        const d00 = pos[i00 + axis] - rest[i00 + axis];
        const d10 = pos[i10 + axis] - rest[i10 + axis];
        const d01 = pos[i01 + axis] - rest[i01 + axis];
        const d11 = pos[i11 + axis] - rest[i11 + axis];
        const top = d00 + (d10 - d00) * fc;
        const bot = d01 + (d11 - d01) * fc;
        return top + (bot - top) * fr;
      };

      out.dx = Math.max(-0.08, Math.min(0.08, bilerp(0)));
      out.dy = Math.max(-0.035, Math.min(0.035, bilerp(1)));
      out.dz = Math.max(-0.08, Math.min(0.08, bilerp(2)));
      return out;
    },

    reset() {
      time = 0;
      initGrid();
    },
  };
}
