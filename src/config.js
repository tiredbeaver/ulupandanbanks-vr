/** Hardware preferences are requests, not promises of measured headset performance. */
export const XR_CONFIG = Object.freeze({
  requestedFrameRate: 72,
  framebufferScale: 0.90,
  fixedFoveation: 0.5,
  flyNear: 0.04,
  flyFar: 2500,
  birdNear: 0.01,
  minimumBirdFar: 24,
  requiredFeatures: ['local-floor'],
  optionalFeatures: ['bounded-floor']
});
