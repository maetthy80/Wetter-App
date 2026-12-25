// Berechnet die Bewegungsfelder im Hintergrund, damit Karte und Animation nicht stocken.
import { estimateMotion } from './radar-motion.js';

self.onmessage = ({ data: { frames, w, h } }) => {
  for (let i = 0; i + 1 < frames.length; i++) self.postMessage({ i, field: estimateMotion(frames[i], frames[i + 1], w, h) });
};
