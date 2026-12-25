// Berechnet die Bewegungsfelder im Hintergrund, damit Karte und Animation nicht stocken.
import { estimateMotion } from './radar-motion.js';

self.onmessage = ({ data: { frames, w, h, first, step } }) => {
  const steps = frames.length - 1;
  for (let n = 0; n < steps; n++) {
    const i = (first + n) % steps; // zuerst dort, wo das Abspielen beginnt
    self.postMessage({ i, field: estimateMotion(frames[i], frames[i + 1], w, h, step) });
  }
};
