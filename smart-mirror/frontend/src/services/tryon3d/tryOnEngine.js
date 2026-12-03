/**
 * Local Three.js/WebGL 3D Virtual Try-On engine using real GLTF/GLB SkinnedMesh
 * assets, RoomEnvironment IBL studio lighting, skeletal pose retargeting,
 * real-time Verlet cloth simulation, and anatomical + segmentation depth occlusion.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildGarmentSpec } from './garmentSpec.js';
import { createGltfGarmentLoader } from './gltfGarmentLoader.js';

const FOV_DEG = 38;

export function detectWebGLSupport() {
  if (typeof document === 'undefined') return false;
  try {
    const testCanvas = document.createElement('canvas');
    return Boolean(testCanvas.getContext('webgl2') || testCanvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function createMaskOccluder() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMask: { value: null },
      uHasMask: { value: 0 },
      uMirrored: { value: 1 },
      uTexel: { value: new THREE.Vector2(1 / 256, 1 / 256) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.999, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMask;
      uniform float uHasMask;
      uniform float uMirrored;
      uniform vec2 uTexel;
      varying vec2 vUv;
      void main() {
        if (uHasMask < 0.5) discard;
        vec2 uv = vec2(uMirrored > 0.5 ? 1.0 - vUv.x : vUv.x, 1.0 - vUv.y);
        // Dilated sample preserves loose shirttail / collar edges cleanly around body silhouette.
        float m = texture2D(uMask, uv).r;
        m = max(m, texture2D(uMask, uv + vec2(uTexel.x * 2.5, 0.0)).r);
        m = max(m, texture2D(uMask, uv - vec2(uTexel.x * 2.5, 0.0)).r);
        m = max(m, texture2D(uMask, uv + vec2(0.0, uTexel.y * 2.5)).r);
        m = max(m, texture2D(uMask, uv - vec2(0.0, uTexel.y * 2.5)).r);
        if (m >= 0.14) discard;
        gl_FragColor = vec4(0.0);
      }
    `,
    colorWrite: false,
    depthWrite: true,
    depthTest: false,
  });

  const geometry = new THREE.PlaneGeometry(2, 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'segmentation-depth-mask';
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;

  let maskTex = null;
  let texW = 0;
  let texH = 0;

  return {
    mesh,
    update(mask, mirrored = true) {
      material.uniforms.uMirrored.value = mirrored ? 1 : 0;
      if (!mask || !mask.data || !mask.width || !mask.height) {
        material.uniforms.uHasMask.value = 0;
        return;
      }
      if (!maskTex || texW !== mask.width || texH !== mask.height) {
        maskTex?.dispose();
        maskTex = new THREE.DataTexture(mask.data, mask.width, mask.height, THREE.RedFormat, THREE.UnsignedByteType);
        maskTex.unpackAlignment = 1;
        maskTex.minFilter = THREE.LinearFilter;
        maskTex.magFilter = THREE.LinearFilter;
        maskTex.needsUpdate = true;
        texW = mask.width;
        texH = mask.height;
        material.uniforms.uMask.value = maskTex;
        material.uniforms.uTexel.value.set(1 / mask.width, 1 / mask.height);
      } else {
        maskTex.image.data.set(mask.data);
        maskTex.needsUpdate = true;
      }
      material.uniforms.uHasMask.value = 1;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      maskTex?.dispose();
      maskTex = null;
    },
  };
}

export function createLocalTryOnEngine({
  canvas,
  width = 1280,
  height = 720,
  mirrored = true,
  createRenderer,
  garmentLoader,
  onContextLost,
  onContextRestored,
} = {}) {
  const renderer = createRenderer
    ? createRenderer({ canvas, width, height })
    : new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
      });

  renderer.setPixelRatio(Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 1.5));
  renderer.setSize(width, height, false);
  if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
  if ('toneMapping' in renderer) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
  }
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV_DEG, width / Math.max(1, height), 10, 10000);

  // Offline procedural studio IBL environment so cotton weaves, folds, seams, and buttons shade naturally.
  let pmrem = null;
  let envRT = null;
  if (!createRenderer && typeof renderer.getContext === 'function') {
    pmrem = new THREE.PMREMGenerator(renderer);
    envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
  }

  if ('environmentIntensity' in scene) scene.environmentIntensity = 0.25;
  const updateCameraCalibration = (w, h) => {
    const safeW = Math.max(1, w);
    const safeH = Math.max(1, h);
    camera.aspect = safeW / safeH;
    camera.position.set(0, 0, safeH / 2 / Math.tan(THREE.MathUtils.degToRad(FOV_DEG / 2)));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  };
  updateCameraCalibration(width, height);

  // Directional key light + cool shadow bounce so cloth creases & sides shade like real studio lighting
  const hemiLight = new THREE.HemisphereLight(0xf6f8fc, 0x242833, 0.38);
  const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.65);
  keyLight.position.set(340, 420, 560);
  const rimLight = new THREE.DirectionalLight(0xdce8ff, 0.24);
  rimLight.position.set(-340, 180, -360);
  scene.add(hemiLight, keyLight, rimLight);

  const maskOccluder = createMaskOccluder();
  scene.add(maskOccluder.mesh);

  const loader = garmentLoader ?? createGltfGarmentLoader();
  let currentGarment = null;
  let currentProductId = null;
  let lastRig = null;
  let disposed = false;
  let loadSeq = 0;

  const onLost = (e) => {
    e?.preventDefault?.();
    onContextLost?.();
  };
  const onRestored = () => {
    onContextRestored?.();
  };
  canvas?.addEventListener?.('webglcontextlost', onLost);
  canvas?.addEventListener?.('webglcontextrestored', onRestored);

  const renderFrame = (dt = 0.016) => {
    if (disposed) return;
    if (currentGarment) {
      currentGarment.update(lastRig, dt);
    }
    renderer.render(scene, camera);
  };

  return {
    get activeProductId() {
      return currentProductId;
    },

    resize(nextW, nextH) {
      if (disposed) return;
      renderer.setSize(nextW, nextH, false);
      updateCameraCalibration(nextW, nextH);
    },

    async setProduct(product) {
      if (disposed) return;
      const seq = ++loadSeq;

      if (!product) {
        if (currentGarment) {
          scene.remove(currentGarment.group);
          currentGarment.dispose();
          currentGarment = null;
        }
        currentProductId = null;
        renderFrame(0);
        return;
      }

      if (currentProductId === product.id && currentGarment) return;

      const spec = buildGarmentSpec(product);
      const nextGarment = await loader.instantiateGarment(spec, { mirrored });

      // Cancel cleanly if superseded by a newer tap or disposed while GLB fetched
      if (disposed || seq !== loadSeq) {
        nextGarment?.dispose?.();
        return;
      }

      if (currentGarment) {
        scene.remove(currentGarment.group);
        currentGarment.dispose();
        currentGarment = null;
      }

      currentGarment = nextGarment;
      currentProductId = product.id;
      scene.add(currentGarment.group);
      renderFrame(0);
    },

    updateTracking({ rig = null, mask = null, dt = 0.016 } = {}) {
      if (disposed) return;
      lastRig = rig;
      maskOccluder.update(mask, mirrored);
      renderFrame(dt);
    },

    setCameraAmbient({ luminance = 0.55, r = 1, g = 1, b = 1, dirX } = {}) {
      if (disposed) return;
      const lum = THREE.MathUtils.clamp(luminance, 0.25, 0.95);
      const lumFactor = THREE.MathUtils.clamp(0.68 + (lum - 0.55) * 0.72, 0.48, 1.22);
      const cr = THREE.MathUtils.clamp(r, 0.75, 1.25);
      const cg = THREE.MathUtils.clamp(g, 0.75, 1.25);
      const cb = THREE.MathUtils.clamp(b, 0.75, 1.25);
      hemiLight.intensity = 0.38 * lumFactor;
      keyLight.intensity = 1.65 * lumFactor;
      rimLight.intensity = 0.24 * lumFactor;
      keyLight.color.setRGB(cr, cg, cb);
      hemiLight.color.setRGB(cr, cg, cb);
      if (typeof dirX === 'number' && Number.isFinite(dirX)) {
        keyLight.position.x = THREE.MathUtils.clamp(dirX, -480, 480);
        rimLight.position.x = -keyLight.position.x;
      }
    },

    clear() {
      lastRig = null;
      maskOccluder.update(null, mirrored);
      return this.setProduct(null);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      loadSeq += 1;
      canvas?.removeEventListener?.('webglcontextlost', onLost);
      canvas?.removeEventListener?.('webglcontextrestored', onRestored);
      if (currentGarment) {
        scene.remove(currentGarment.group);
        currentGarment.dispose();
        currentGarment = null;
      }
      currentProductId = null;
      loader.disposeAll?.();
      maskOccluder.dispose();
      envRT?.dispose?.();
      pmrem?.dispose?.();
      hemiLight.dispose?.();
      keyLight.dispose?.();
      rimLight.dispose?.();
      renderer.dispose?.();
    },
  };
}
