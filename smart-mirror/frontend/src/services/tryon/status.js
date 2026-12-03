/** Local 3D try-on engine states exposed to the UI. */
export const TRYON_STATUS = Object.freeze({
  IDLE: 'idle',
  LOADING: 'loading', // lazy-loading Three.js & compiling shaders
  ACTIVE: 'active', // 3D garment rendering over live mirror
  UNAVAILABLE: 'unavailable', // WebGL unavailable on device
  ERROR: 'error',
});
