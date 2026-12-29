/** Pure presentation policy; the headset/system passthrough shortcut is not an app input. */
export function birdEnvironment(value) {
  return value === 'immersive' ? 'immersive' : 'passthrough';
}
export function preferredSessionMode({ ar = false, vr = false } = {}) {
  // Start in AR even for Fly, so Bird can reveal the room without a new permission gesture.
  return ar ? 'immersive-ar' : vr ? 'immersive-vr' : null;
}
export function canShowPassthrough(sessionMode, blendMode) {
  // An opaque or additive session cannot provide the Quest-style background toggle.
  return sessionMode === 'immersive-ar' && blendMode === 'alpha-blend';
}
export function showPassthrough(mode, preference, sessionMode, blendMode) {
  return mode === 'bird' && birdEnvironment(preference) === 'passthrough'
    && canShowPassthrough(sessionMode, blendMode);
}
