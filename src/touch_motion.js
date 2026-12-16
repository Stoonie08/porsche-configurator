// Track only frames during a touch gesture. A slow first load or a tap
// without movement should never reduce image quality.
export function createTouchMotion() {
  let lastMove = -Infinity;
  let lastFrame = null;
  let slowFrames = 0;
  let reduced = false;

  function reset() {
    lastMove = -Infinity;
    lastFrame = null;
    slowFrames = 0;
    reduced = false;
  }

  return {
    reset,
    move(now) {
      // A blocked frame can delay both input and rendering beyond the idle
      // timeout. Preserve the frame history if movement was still continuous.
      if (now - lastMove >= 200 && lastFrame - lastMove > 1000 / 30) reset();
      lastMove = now;
    },
    reduceEffects(now, touching) {
      if (now - lastMove >= 200) {
        reset();
        return false;
      }
      if (touching && lastFrame !== null) {
        slowFrames = now - lastFrame > 1000 / 30 ? slowFrames + 1 : 0;
        if (slowFrames >= 2) reduced = true;
      }
      lastFrame = touching ? now : null;
      return reduced;
    },
  };
}
