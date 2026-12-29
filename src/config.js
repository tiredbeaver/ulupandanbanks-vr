/** Hardware preferences are requests, not promises of measured headset performance. */
export const XR_CONFIG = Object.freeze({
  requestedFrameRate: 72,
  // 1 = the browser-recommended eye-buffer size, NOT physical panel/native resolution.
  framebufferScale: 1.0,
  // Architectural edges/text must not be deliberately subsampled at the periphery.
  fixedFoveation: 0.0,
  flyNear: 0.04,
  flyFar: 2500,
  birdNear: 0.01,
  minimumBirdFar: 24,
  requiredFeatures: ['local-floor'],
  optionalFeatures: ['bounded-floor']
});
