// =====================================================================
//  HandTracker — webcam hand tracking via MediaPipe HandLandmarker
//
//  Exposes, updated continuously off its own requestAnimationFrame loop:
//    .ready   — model + camera are up
//    .active  — a hand is currently visible
//    .x       — smoothed index-fingertip X, 0..1, already mirrored (selfie)
//    .pinch   — thumb tip + index tip currently touching
//    .error   — a human-readable error string if startup failed
//    consumePinch() — returns true once per pinch (rising edge), then resets
// =====================================================================
import { HandLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export class HandTracker {
  constructor() {
    this.ready = false;
    this.active = false;
    this.x = 0.5;          // smoothed, mirrored fingertip x
    this.pinch = false;
    this.error = null;

    this.video = null;
    this.stream = null;
    this.landmarker = null;
    this._raf = null;
    this._lastTs = 0;
    this._lastDetect = 0;
    this._wasPinch = false;
    this._pinchLatch = false;
  }

  async start() {
    try {
      const vision = await FilesetResolver.forVisionTasks(WASM_URL);
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL },
        numHands: 1,
        runningMode: 'VIDEO',
      });

      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: 'user' }, audio: false,
      });

      this.video = document.createElement('video');
      this.video.autoplay = true;
      this.video.playsInline = true;
      this.video.muted = true;
      this.video.srcObject = this.stream;
      await this.video.play();

      this.ready = true;
      this._loop();
    } catch (e) {
      this.error = (e && e.message) ? e.message : String(e);
      console.error('HandTracker failed:', e);
    }
  }

  _loop() {
    const DETECT_INTERVAL = 33; // ~30 detections/sec is plenty and ~halves CPU/GPU load
    const tick = (now) => {
      this._raf = requestAnimationFrame(tick);
      if (!this.landmarker || !this.video || this.video.readyState < 2) return;
      if (now - this._lastDetect < DETECT_INTERVAL) return; // throttle
      this._lastDetect = now;

      // timestamps must strictly increase
      let ts = performance.now();
      if (ts <= this._lastTs) ts = this._lastTs + 1;
      this._lastTs = ts;

      let hands;
      try {
        const res = this.landmarker.detectForVideo(this.video, ts);
        hands = res && res.landmarks;
      } catch (e) {
        return; // skip a bad frame instead of killing the loop
      }

      if (hands && hands.length > 0) {
        const lm = hands[0];
        const tip = lm[8];    // index fingertip
        const thumb = lm[4];  // thumb tip

        this.active = true;
        const mx = 1 - tip.x; // mirror for selfie view
        this.x = this.x * 0.25 + mx * 0.75; // light smoothing — stays responsive

        const dist = Math.hypot(tip.x - thumb.x, tip.y - thumb.y);
        const pinch = dist < 0.06;
        if (pinch && !this._wasPinch) this._pinchLatch = true; // rising edge
        this._wasPinch = pinch;
        this.pinch = pinch;
      } else {
        this.active = false;
        this._wasPinch = false;
      }
    };
    this._raf = requestAnimationFrame(tick);
  }

  // true at most once per pinch
  consumePinch() {
    if (this._pinchLatch) { this._pinchLatch = false; return true; }
    return false;
  }

  stop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    if (this.landmarker && this.landmarker.close) this.landmarker.close();
    if (this.video) { this.video.srcObject = null; if (this.video.remove) this.video.remove(); }
    this.ready = false;
    this.active = false;
  }
}
