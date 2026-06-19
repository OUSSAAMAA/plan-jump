import Phaser from 'phaser';
// HandTracker is imported lazily in solo mode (keeps MediaPipe out of the initial load)

// image assets (Vite resolves these to served URLs)
import urlFalling from '../assets/falling.png';
import urlParach from '../assets/fall_parach.png';
import urlPlane from '../assets/plan.png';
import urlBoom from '../assets/boom.png';
import urlLogo from '../assets/logo.png';

// =====================================================================
//  PLAN-JAMP
// =====================================================================

// ---- layout / tuning constants ----
const WIDTH = 960;
const HEIGHT = 600;
const WORLD_HEIGHT = 3000;
const GROUND_Y = WORLD_HEIGHT - 60;
const LANE_DIV = WIDTH / 2;

const JUMP_WINDOW = 3000;
const FALL_GRAVITY = 480;
const TERMINAL_VELOCITY = 360;   // calmer fall -> more reaction time
const MOVE_SPEED = 400;          // keyboard dodge speed (fast enough to clear a lane)
const CAM_MAX_SPEED = 850;   // how fast the diver can chase your fingertip (camera mode)

const SAFE_LINE_Y = GROUND_Y - 450;
const CANOPY_SPEED = 95;
const CANOPY_GRAVITY = 140;

// asset display scales (source images are ~960x1080)
const DIVER_SCALE = 0.06;
const PARACH_SCALE = 0.12;
const PLANE_SCALE = 0.085;
const BOOM_SCALE = 0.13;

// ---- design tokens (clean modern / flat) ----
const UI = {
  font: 'Arial, Helvetica, sans-serif',
  fontBold: '"Arial Black", Arial, sans-serif',
  text: '#ffffff',
  textDim: '#c7d4e6',
  primary: { bg: 0x18b673, hover: 0x21cf86, press: 0x149c61 },   // green
  secondary: { bg: 0x2b6cff, hover: 0x4d86ff, press: 0x2056d6 }, // blue
  danger: 0xff4d4d,
  panel: 0x0b2a5b,
};

// ---- depth layers ----
const DEPTH = { bg: -100, world: 0, obstacle: 1, player: 5, chute: 6, fx: 20, hud: 1000, modal: 2000 };

// =====================================================================
//  Best-records storage (solo = fastest safe landing)
// =====================================================================
const SOLO_KEY = 'planjamp_solo_top';
function getSoloTimes() { try { return JSON.parse(localStorage.getItem(SOLO_KEY)) || []; } catch { return []; } }
function getSoloBest() { const t = getSoloTimes(); return t.length ? t[0] : null; }
function saveSoloTime(time) {
  const times = getSoloTimes();
  const prevBest = times.length ? times[0] : Infinity;
  times.push(time);
  times.sort((a, b) => a - b);
  const top = times.slice(0, 5);
  localStorage.setItem(SOLO_KEY, JSON.stringify(top));
  return { best: top[0], isNew: time < prevBest };
}

// =====================================================================
//  Reusable rounded button
// =====================================================================
function createButton(scene, x, y, label, onClick, palette = UI.secondary, minWidth = 180, fontSize = '22px') {
  const padX = 28, padY = 14;
  const txt = scene.add.text(0, 0, label, { fontFamily: UI.fontBold, fontSize, color: UI.text }).setOrigin(0.5);
  const w = Math.max(minWidth, txt.width + padX * 2), h = txt.height + padY * 2, r = h / 2;
  const g = scene.add.graphics();
  // `lift` raises the face for a subtle flat-design hover; the HIT AREA never moves,
  // so clicks always register (the old version scaled down and lost the pointer-up).
  const paint = (fill, lift = 0) => {
    g.clear();
    g.fillStyle(0x000000, 0.25); g.fillRoundedRect(-w / 2, -h / 2 + 6, w, h, r);     // shadow
    g.fillStyle(fill, 1); g.fillRoundedRect(-w / 2, -h / 2 - lift, w, h, r);          // face
    txt.y = -lift;
  };
  paint(palette.bg);
  const c = scene.add.container(x, y, [g, txt]).setSize(w, h).setScrollFactor(0).setDepth(DEPTH.hud);
  c.setInteractive(new Phaser.Geom.Rectangle(-w / 2, -h / 2, w, h), Phaser.Geom.Rectangle.Contains);
  c.input.cursor = 'pointer';
  let armed = false;
  c.on('pointerover', () => paint(palette.hover, 3));
  c.on('pointerout', () => { armed = false; paint(palette.bg, 0); });
  c.on('pointerdown', () => { armed = true; paint(palette.press, 0); });
  c.on('pointerup', () => { if (armed) { armed = false; paint(palette.hover, 3); onClick(); } });
  return c;
}

// One persistent music instance owned by the global sound manager — it survives scene
// changes (menu -> game -> restart), so the track plays continuously across the whole app.
function ensureMusic(scene) {
  if (!scene.cache.audio.exists('music')) return null;
  let m = scene.sound.get('music');
  if (!m) m = scene.sound.add('music', { loop: true, volume: 0.35 });
  if (!m.isPlaying) m.play();
  return m;
}

function panel(scene, x, y, w, h, color = UI.panel, alpha = 0.55, radius = 14) {
  const g = scene.add.graphics();
  g.fillStyle(color, alpha);
  g.fillRoundedRect(x, y, w, h, radius);
  return g;
}

// =====================================================================
//  TEXTURE GENERATION (art painted in code, once)
// =====================================================================
function drawCloudField(g, size, alpha, clusters) {
  g.fillStyle(0xffffff, alpha);
  for (let i = 0; i < clusters; i++) {
    const cx = Phaser.Math.Between(100, size - 100);
    const cy = Phaser.Math.Between(100, size - 100);
    const blobs = Phaser.Math.Between(4, 6);
    for (let b = 0; b < blobs; b++) {
      g.fillCircle(cx + Phaser.Math.Between(-44, 44), cy + Phaser.Math.Between(-14, 14), Phaser.Math.Between(18, 34));
    }
  }
}
function genDiver(g, key, color) {
  g.clear();
  g.fillStyle(color, 1); g.fillRoundedRect(11, 15, 14, 21, 5);
  g.fillRoundedRect(2, 17, 11, 5, 2); g.fillRoundedRect(23, 17, 11, 5, 2);
  g.fillRoundedRect(12, 34, 5, 10, 2); g.fillRoundedRect(19, 34, 5, 10, 2);
  g.fillStyle(0xffd9b3, 1); g.fillCircle(18, 10, 7);
  g.fillStyle(0x2a2a2a, 1); g.fillRoundedRect(11, 2, 14, 7, 3);
  g.generateTexture(key, 36, 48);
}
function genChute(g, key, color) {
  g.clear();
  g.lineStyle(2, 0xeaeaea, 0.9);
  g.lineBetween(8, 36, 44, 64); g.lineBetween(82, 36, 46, 64); g.lineBetween(45, 36, 45, 64);
  g.fillStyle(color, 1);
  g.slice(45, 38, 40, Phaser.Math.DegToRad(180), Phaser.Math.DegToRad(360), false); g.fillPath();
  g.fillStyle(0xffffff, 0.18);
  g.slice(45, 38, 40, Phaser.Math.DegToRad(200), Phaser.Math.DegToRad(250), false); g.fillPath();
  g.generateTexture(key, 90, 66);
}
function genDrone(g) {
  g.clear();
  g.fillStyle(0x2a2f36, 1); g.fillRoundedRect(6, 28, 68, 6, 3);
  g.fillStyle(0x4d86ff, 0.45); g.fillCircle(12, 31, 12); g.fillCircle(68, 31, 12);
  g.fillStyle(0x37404a, 1); g.fillRoundedRect(26, 22, 28, 20, 7);
  g.fillStyle(0xff5a5a, 1); g.fillCircle(40, 42, 3);
  g.generateTexture('obs_drone', 80, 50);
}
function genBalloon(g) {
  g.clear();
  g.lineStyle(1.5, 0x6b5234, 1); g.lineBetween(24, 60, 20, 40); g.lineBetween(44, 60, 48, 40);
  g.fillStyle(0x8a5a2b, 1); g.fillRoundedRect(24, 60, 20, 14, 3);
  g.fillStyle(0xff6b6b, 1); g.fillCircle(34, 32, 30);
  g.fillStyle(0xffd93b, 1); g.slice(34, 32, 30, Phaser.Math.DegToRad(110), Phaser.Math.DegToRad(160), false); g.fillPath();
  g.fillStyle(0x4dd0e1, 1); g.slice(34, 32, 30, Phaser.Math.DegToRad(20), Phaser.Math.DegToRad(70), false); g.fillPath();
  g.generateTexture('obs_balloon', 68, 78);
}
function genBird(g) {
  g.clear();
  g.fillStyle(0x37404a, 1);
  g.fillTriangle(4, 22, 24, 4, 24, 18);
  g.fillTriangle(44, 22, 24, 4, 24, 18);
  g.fillCircle(24, 13, 5);
  g.fillStyle(0xffb300, 1); g.fillTriangle(24, 11, 30, 13, 24, 15);
  g.generateTexture('obs_bird', 48, 28);
}
function genHeli(g) {
  g.clear();
  g.fillStyle(0x46556b, 1); g.fillRoundedRect(96, 28, 64, 8, 4);
  g.fillTriangle(150, 16, 170, 30, 150, 38);
  g.fillStyle(0x5a7fb5, 1); g.fillRoundedRect(18, 22, 96, 32, 16);
  g.fillStyle(0xbfe6ff, 0.95); g.fillCircle(42, 40, 13);
  g.fillStyle(0x2a2a2a, 1);
  g.fillRect(30, 60, 78, 4); g.fillRect(40, 54, 4, 8); g.fillRect(94, 54, 4, 8);
  g.fillRoundedRect(8, 12, 156, 5, 2); g.fillCircle(86, 14, 5);
  g.generateTexture('heli', 180, 70);
}

// =====================================================================
//  BOOT SCENE
// =====================================================================
class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }
  preload() {
    this.load.image('man', urlFalling);
    this.load.image('man_chute', urlParach);
    this.load.image('plane', urlPlane);
    this.load.image('boom', urlBoom);
    this.load.image('logo', urlLogo);

    // audio (served from /public/audio). Missing files are ignored — the game just stays quiet.
    this.load.audio('chut_mus', '/audio/chut_mus.wav');
    this.load.audio('music', '/audio/music.mp3');


    // add a 3rd here if you want, e.g.: this.load.audio('crash', '/audio/crash.wav');
    this.load.on('loaderror', (file) => console.warn('asset missing (ok):', file.key));
  }
  create() {
    const g = this.make.graphics({ add: false });
    const top = Phaser.Display.Color.ValueToColor(0x1d4e89);
    const bot = Phaser.Display.Color.ValueToColor(0xbfe9ff);
    for (let y = 0; y < HEIGHT; y++) {
      const c = Phaser.Display.Color.Interpolate.ColorWithColor(top, bot, HEIGHT, y);
      g.fillStyle(Phaser.Display.Color.GetColor(c.r, c.g, c.b), 1);
      g.fillRect(0, y, WIDTH, 1);
    }
    g.generateTexture('sky', WIDTH, HEIGHT);
    g.clear(); drawCloudField(g, 512, 0.45, 9); g.generateTexture('cloud_far', 512, 512);
    g.clear(); drawCloudField(g, 512, 0.8, 6); g.generateTexture('cloud_near', 512, 512);
    // motion speed-lines (tiled vertically while falling)
    g.clear();
    for (let i = 0; i < 16; i++) {
      const len = Phaser.Math.Between(50, 130);
      g.fillStyle(0xffffff, Phaser.Math.FloatBetween(0.05, 0.16));
      g.fillRect(Phaser.Math.Between(0, 256), Phaser.Math.Between(0, 256 - len), Phaser.Math.Between(1, 2), len);
    }
    g.generateTexture('streaks', 256, 256);
    genHeli(g);
    g.destroy();
    this.scene.start('Menu');
  }
}

// =====================================================================
//  MENU SCENE
// =====================================================================
class MenuScene extends Phaser.Scene {
  constructor() { super('Menu'); }
  create() {
    ensureMusic(this); // start the game-wide music here (begins on first click if autoplay is blocked)
    this.add.image(WIDTH / 2, HEIGHT / 2, 'sky');
    for (let i = 0; i < 5; i++) {
      const cl = this.add.image(Phaser.Math.Between(0, WIDTH), Phaser.Math.Between(60, HEIGHT - 120), 'cloud_near')
        .setScale(0.5).setAlpha(0.5);
      this.tweens.add({ targets: cl, x: cl.x + 40, duration: 6000 + i * 800, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    }
    const diver = this.add.image(WIDTH / 2 + 250, -40, 'man').setScale(0.09);
    this.tweens.add({ targets: diver, y: HEIGHT + 60, duration: 5000, repeat: -1 });

    // main logo (771x768) scaled to ~150px tall
    this.add.image(WIDTH / 2, 120, 'logo').setOrigin(0.5).setScale(150 / 768);
    this.add.text(WIDTH / 2, 210, 'jump  ·  dodge  ·  open late  ·  win', { fontFamily: UI.font, fontSize: '20px', color: UI.textDim })
      .setOrigin(0.5);

    const best = getSoloBest();
    const chip = best ? ('★  Best solo landing: ' + best.toFixed(2) + 's') : '★  No solo record yet';
    const ct = this.add.text(WIDTH / 2, 248, chip, { fontFamily: UI.fontBold, fontSize: '18px', color: '#ffe08a' }).setOrigin(0.5);
    panel(this, ct.x - ct.width / 2 - 18, 234, ct.width + 36, 30, 0x000000, 0.3, 15).setDepth(-1);

    createButton(this, WIDTH / 2, 330, 'SOLO', () => this.scene.start('Game', { mode: 'solo' }), UI.primary);
    createButton(this, WIDTH / 2, 400, '2 PLAYERS', () => this.scene.start('Game', { mode: 'versus' }), UI.secondary);

    panel(this, WIDTH / 2 - 360, 470, 720, 86, UI.panel, 0.45);
    this.add.text(WIDTH / 2, 500, 'P1:  A / D  move    W  jump + parachute        P2:  ← / →  move    ↑  jump + parachute',
      { fontFamily: UI.font, fontSize: '15px', color: UI.text }).setOrigin(0.5);
    this.add.text(WIDTH / 2, 528, 'Solo uses P2 controls (arrows + ↑).   In-game:  R restart    ESC menu   ·   keys 1 / 2 to start',
      { fontFamily: UI.font, fontSize: '14px', color: UI.textDim }).setOrigin(0.5);

    this.input.keyboard.on('keydown-ONE', () => this.scene.start('Game', { mode: 'solo' }));
    this.input.keyboard.on('keydown-TWO', () => this.scene.start('Game', { mode: 'versus' }));
  }
}

// =====================================================================
//  GAME SCENE  (split-screen: each player has its own camera)
// =====================================================================
class GameScene extends Phaser.Scene {
  constructor() { super('Game'); }
  init(data) { this.mode = (data && data.mode) || 'versus'; }

  // add to the WORLD layer (rendered by the per-player cameras)
  world(o) { this.worldLayer.add(o); return o; }
  // add to the HUD layer (rendered once, on top, by the HUD camera)
  hud(o) { this.hudLayer.add(o); return o; }

  create() {
    this.physics.world.setBounds(0, 0, WIDTH, WORLD_HEIGHT);

    // two render layers so we can split world vs HUD across cameras
    this.worldLayer = this.add.layer();
    this.hudLayer = this.add.layer();

    // --- background as WORLD objects (so each camera renders its own slice) ---
    this.world(this.add.image(WIDTH / 2, WORLD_HEIGHT / 2, 'sky').setDisplaySize(WIDTH, WORLD_HEIGHT).setDepth(DEPTH.bg));
    for (let i = 0; i < 20; i++) {
      const far = Math.random() < 0.5;
      const cloud = this.world(this.add.image(
        Phaser.Math.Between(0, WIDTH), Phaser.Math.Between(180, GROUND_Y - 180), far ? 'cloud_far' : 'cloud_near')
        .setScale(Phaser.Math.FloatBetween(far ? 0.35 : 0.55, far ? 0.6 : 0.95))
        .setAlpha(Phaser.Math.FloatBetween(0.3, far ? 0.5 : 0.75))
        .setDepth(DEPTH.bg + 1));
      const drift = Phaser.Math.Between(20, 60) * (Math.random() < 0.5 ? 1 : -1);
      this.tweens.add({ targets: cloud, x: cloud.x + drift, duration: Phaser.Math.Between(4000, 8000), yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    }

    // danger zone + safe line
    this.world(this.add.rectangle(WIDTH / 2, (SAFE_LINE_Y + GROUND_Y) / 2, WIDTH, GROUND_Y - SAFE_LINE_Y, UI.danger, 0.07));
    this.world(this.add.rectangle(WIDTH / 2, SAFE_LINE_Y, WIDTH, 3, UI.danger, 0.7));

    // ground
    this.ground = this.add.rectangle(WIDTH / 2, GROUND_Y + 30, WIDTH, 60, 0x3f7d3a);
    this.world(this.ground);
    this.world(this.add.rectangle(WIDTH / 2, GROUND_Y + 2, WIDTH, 6, 0x6fbf52));
    this.physics.add.existing(this.ground, true);

    this.buildPlayers();

    // per-lane "open above" labels
    for (const p of this.players) {
      const cx = (p.lane.min + p.lane.max) / 2;
      this.world(this.add.text(cx, SAFE_LINE_Y - 16, 'open chute above', { fontFamily: UI.fontBold, fontSize: '13px', color: '#ffd6d6' }).setOrigin(0.5));
    }

    // obstacles
    this.obstacles = [];
    for (const p of this.players) {
      for (let y = 560; y < SAFE_LINE_Y - 160; y += 330) this.spawnObstacle(p.lane, y);
    }
    for (const p of this.players) this.physics.add.overlap(p, this.obstacles, () => this.hitObstacle(p));

    // phase
    this.phase = 'jump';
    this.jumpTimeLeft = JUMP_WINDOW;
    this.fallStartTime = 0;

    this.buildHud();
    this.setupCameras();
    this.setupAudio();

    if (this.mode === 'solo') this.setupHandControl();

    this.input.keyboard.on('keydown-R', () => this.scene.restart({ mode: this.mode }));
    this.input.keyboard.on('keydown-ESC', () => this.scene.start('Menu'));
  }

  // ---------- audio ----------
  setupAudio() {
    // background music: one persistent instance for the WHOLE game — never stopped here
    ensureMusic(this);

    // helicopter: per-round, starts loud, fades to silence over the first 5s
    if (this.cache.audio.exists('chut_mus')) {
      this.heli = this.sound.add('chut_mus', { loop: true, volume: 0.6 });
      this.heli.play();
      this.tweens.add({
        targets: this.heli, volume: 0, duration: 5000, ease: 'Sine.in',
        onComplete: () => { if (this.heli) { this.heli.destroy(); this.heli = null; } },
      });
    }
    // only the per-round helicopter stops when the scene ends; music keeps playing
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      if (this.heli) { this.heli.destroy(); this.heli = null; }
    });
  }

  playSfx(key, volume = 0.5) {
    if (this.cache.audio.exists(key)) this.sound.play(key, { volume });
  }

  // ---------- webcam hand control (solo only) ----------
  async setupHandControl() {
    this._previewAttached = false;
    this._ending = false;

    // status chip in the HUD (shown immediately while the module/camera load)
    this.camStatus = this.hud(this.add.text(WIDTH / 2, HEIGHT - 38,
      'Starting camera…   (move hand to steer · SPACE to jump / open chute)',
      { fontFamily: UI.font, fontSize: '14px', color: '#ffe08a' })
      .setOrigin(0.5, 1).setScrollFactor(0).setDepth(DEPTH.hud));

    // stop the camera + remove preview whenever this scene ends (restart / menu)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this._ending = true;
      if (this.tracker) this.tracker.stop();
      if (this._preview && this._preview.remove) this._preview.remove();
    });

    // load the heavy hand-tracking module only when actually needed
    const { HandTracker } = await import('./handTracker.js');
    if (this._ending) return; // scene already left while the module was loading
    this.tracker = new HandTracker();
    this.tracker.start();
    this.p1.body.setMaxVelocity(CAM_MAX_SPEED, TERMINAL_VELOCITY); // chase the finger fast
  }

  camActive() { return this.mode === 'solo' && this.tracker && this.tracker.ready; }

  updateHandControl() {
    if (!this.tracker) return;

    // show the webcam feed (mirrored) in a small corner preview, once it's live
    if (this.tracker.ready && !this._previewAttached) {
      const v = this.tracker.video;
      Object.assign(v.style, {
        position: 'fixed', top: '12px', right: '12px', width: '180px', height: '135px',
        transform: 'scaleX(-1)', objectFit: 'cover', borderRadius: '10px',
        border: '3px solid #21cf86', boxShadow: '0 4px 14px rgba(0,0,0,0.4)',
        zIndex: '50', pointerEvents: 'none', opacity: '0.92',
      });
      document.body.appendChild(v);
      this._preview = v;
      this._previewAttached = true;
    }

    // update status text + preview border (green when pinching)
    let msg;
    if (this.tracker.error) msg = 'Camera unavailable — use ← / → + SPACE instead';
    else if (!this.tracker.ready) msg = 'Starting camera…';
    else if (!this.tracker.active) msg = 'Show your hand to the camera   ·   SPACE to jump / open chute';
    else msg = 'Move your hand to steer   ·   SPACE to jump / open chute';
    if (this.camStatus.text !== msg) this.camStatus.setText(msg); // only re-render when it changes
    if (this._preview) this._preview.style.borderColor = this.tracker.active ? '#21cf86' : '#ff8c42';
  }

  // ---------- cameras ----------
  setupCameras() {
    const main = this.cameras.main;
    main.ignore(this.hudLayer);
    if (this.mode === 'solo') {
      main.setViewport(0, 0, WIDTH, HEIGHT);
      main.setBounds(0, 0, WIDTH, WORLD_HEIGHT);
      main.startFollow(this.p1, true, 0.12, 0.12);
    } else {
      main.setViewport(0, 0, WIDTH / 2, HEIGHT);
      main.setBounds(0, 0, LANE_DIV, WORLD_HEIGHT);
      main.startFollow(this.p1, true, 0.12, 0.12);
      this.camR = this.cameras.add(WIDTH / 2, 0, WIDTH / 2, HEIGHT);
      this.camR.setBounds(LANE_DIV, 0, LANE_DIV, WORLD_HEIGHT);
      this.camR.startFollow(this.p2, true, 0.12, 0.12);
      this.camR.ignore(this.hudLayer);
    }
    // HUD camera renders last (on top), world-ignored
    this.hudCam = this.cameras.add(0, 0, WIDTH, HEIGHT);
    this.hudCam.ignore(this.worldLayer);
  }

  // ---------- setup ----------
  buildPlayers() {
    this.players = [];
    const KB = Phaser.Input.Keyboard.KeyCodes;
    if (this.mode === 'solo') {
      this.p1 = this.makePlayer(WIDTH / 2, 'You', { min: 40, max: WIDTH - 40 });
      this.p2 = null;
      this.assignKeys(this.p1, KB.SPACE, KB.LEFT, KB.RIGHT);
      this.world(this.add.image(this.p1.x, 60, 'heli'));
    } else {
      this.p1 = this.makePlayer(LANE_DIV / 2, 'Player 1', { min: 30, max: LANE_DIV - 20 });
      this.p2 = this.makePlayer(LANE_DIV + LANE_DIV / 2, 'Player 2', { min: LANE_DIV + 20, max: WIDTH - 30 });
      this.assignKeys(this.p1, KB.W, KB.A, KB.D);
      this.assignKeys(this.p2, KB.UP, KB.LEFT, KB.RIGHT);
      this.world(this.add.image(this.p1.x, 60, 'heli'));
      this.world(this.add.image(this.p2.x, 60, 'heli'));
    }
  }

  makePlayer(x, name, lane) {
    const p = this.add.image(x, 110, 'man').setScale(DIVER_SCALE).setDepth(DEPTH.player);
    this.world(p);
    this.physics.add.existing(p);
    p.body.setMaxVelocity(MOVE_SPEED, TERMINAL_VELOCITY);
    p.body.setSize(p.width * 0.5, p.height * 0.7); // tighter than the sprite
    this.physics.add.collider(p, this.ground);
    p.name = name; p.lane = lane;
    p.jumped = false; p.alive = true;
    p.chuteOpen = false; p.safeDeploy = false; p.resolved = false;
    this.players.push(p);
    return p;
  }

  assignKeys(p, action, left, right) {
    p.actionKey = this.input.keyboard.addKey(action);
    p.leftKey = this.input.keyboard.addKey(left);
    p.rightKey = this.input.keyboard.addKey(right);
  }

  spawnObstacle(lane, y) {
    const obs = this.add.image(0, y, 'plane').setScale(PLANE_SCALE).setDepth(DEPTH.obstacle);
    this.world(obs);
    const half = obs.displayWidth / 2;
    obs.x = Phaser.Math.Between(lane.min + half, lane.max - half);
    // dynamic body that never moves (scales predictably with the sprite, unlike a static one)
    this.physics.add.existing(obs);
    obs.body.setAllowGravity(false);
    obs.body.moves = false;
    // tighten the hitbox to the visible plane (source px × sprite scale)
    obs.body.setSize(obs.width * 0.55, obs.height * 0.4);
    // gentle banking motion for life (rotation doesn't move the AABB body)
    this.tweens.add({ targets: obs, angle: { from: -6, to: 6 }, duration: 1700, yoyo: true, repeat: -1, ease: 'Sine.inOut' });
    this.obstacles.push(obs);
  }

  // ---------- HUD ----------
  buildHud() {
    // full-screen motion streaks (intensity scales with fall speed)
    this.streaks = this.hud(this.add.tileSprite(WIDTH / 2, HEIGHT / 2, WIDTH, HEIGHT, 'streaks')
      .setScrollFactor(0).setDepth(DEPTH.hud - 1).setAlpha(0));

    this.ringG = this.hud(this.add.graphics().setScrollFactor(0).setDepth(DEPTH.hud));
    this.jumpLabel = this.hud(this.add.text(WIDTH / 2, 58, 'JUMP!', { fontFamily: UI.fontBold, fontSize: '22px', color: UI.text })
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.hud).setShadow(0, 2, 'rgba(0,0,0,0.45)', 4));
    this.timerText = this.hud(this.add.text(WIDTH / 2, 112, '', { fontFamily: UI.fontBold, fontSize: '34px', color: UI.text })
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.hud).setShadow(0, 2, 'rgba(0,0,0,0.45)', 4));

    this.gTop = 90; this.gBot = HEIGHT - 70;
    if (this.mode === 'solo') {
      this.buildGauge(this.p1, WIDTH - 30, 'right', 0x2b6cff);
    } else {
      this.buildGauge(this.p1, 30, 'left', 0x2b6cff);
      this.buildGauge(this.p2, WIDTH - 30, 'right', 0xff7a3c);
      // seam between the two viewports
      this.hud(this.add.rectangle(WIDTH / 2, HEIGHT / 2, 3, HEIGHT, 0xffffff, 0.5).setScrollFactor(0).setDepth(DEPTH.hud));
    }

    // restart button (top-left) + hint
    this.hud(createButton(this, 76, 26, '↻ Restart',
      () => this.scene.restart({ mode: this.mode }), UI.secondary, 0, '16px'));
    this.hud(this.add.text(WIDTH / 2, HEIGHT - 14, 'Press R to restart      ·      ESC: menu',
      { fontFamily: UI.font, fontSize: '14px', color: UI.text })
      .setOrigin(0.5, 1).setScrollFactor(0).setDepth(DEPTH.hud).setAlpha(0.75));
  }

  buildGauge(p, x, side, color) {
    const g = this.hud(this.add.graphics().setScrollFactor(0).setDepth(DEPTH.hud));
    g.fillStyle(0x000000, 0.35); g.fillRoundedRect(x - 6, this.gTop - 6, 12, this.gBot - this.gTop + 12, 6);
    g.fillStyle(0x6fbf52, 1); g.fillRoundedRect(x - 6, this.gBot - 4, 12, 8, 3);
    g.fillStyle(UI.danger, 0.9); g.fillRect(x - 9, this.gaugeY(SAFE_LINE_Y), 18, 2);
    p.gaugeX = x;
    p.marker = this.hud(this.add.circle(x, this.gTop, 6, color).setScrollFactor(0).setDepth(DEPTH.hud).setStrokeStyle(2, 0xffffff));
    const ox = side === 'left' ? 16 : -16;
    p.altText = this.hud(this.add.text(x + ox, this.gTop, '', { fontFamily: UI.fontBold, fontSize: '13px', color: UI.text })
      .setOrigin(side === 'left' ? 0 : 1, 0.5).setScrollFactor(0).setDepth(DEPTH.hud).setShadow(0, 1, 'rgba(0,0,0,0.5)', 2));
    p.nameText = this.hud(this.add.text(x + ox, this.gTop - 22, p.name, { fontFamily: UI.fontBold, fontSize: '14px', color: '#ffffff' })
      .setOrigin(side === 'left' ? 0 : 1, 0.5).setScrollFactor(0).setDepth(DEPTH.hud).setShadow(0, 1, 'rgba(0,0,0,0.5)', 2));
  }

  gaugeY(worldY) {
    const t = Phaser.Math.Clamp(worldY / GROUND_Y, 0, 1);
    return this.gTop + t * (this.gBot - this.gTop);
  }

  // ---------- main loop ----------
  update(time, delta) {
    this.updateHandControl();

    if (this.phase === 'jump') {
      this.jumpTimeLeft -= delta;
      const frac = Phaser.Math.Clamp(this.jumpTimeLeft / JUMP_WINDOW, 0, 1);
      this.drawCountdownRing(frac);
      this.timerText.setText(Math.max(0, this.jumpTimeLeft / 1000).toFixed(1));

      for (const p of this.players) {
        if (p.alive && !p.jumped && Phaser.Input.Keyboard.JustDown(p.actionKey)) this.jump(p);
      }
      if (this.players.every(p => p.jumped)) {
        this.phase = 'freefall';
        this.fallStartTime = this.time.now;
        this.ringG.clear(); this.jumpLabel.setVisible(false); this.timerText.setVisible(false);
        return;
      }
      if (this.jumpTimeLeft <= 0) {
        const slackers = this.players.filter(p => !p.jumped);
        slackers.forEach(p => this.explode(p, false)); // no boom at the helicopter
        if (this.mode === 'solo') this.endRound('You missed it!', 'never jumped');
        else if (slackers.length === 2) this.endRound('DRAW', 'neither jumped in time');
        else this.endRound(this.players.find(p => p.jumped).name + ' wins!', 'the other never jumped');
      }
    }
    else if (this.phase === 'freefall') {
      for (const p of this.players) {
        if (this.phase === 'over') break;
        if (!p.alive) continue;
        this.handleHorizontal(p);
        if (Phaser.Input.Keyboard.JustDown(p.actionKey)) this.openChute(p);
        if (!p.resolved && p.body.blocked.down) this.resolveLanding(p);
      }
      // motion streaks: scroll + fade in with fall speed
      const vy = this.p1.body.velocity.y;
      this.streaks.tilePositionY += vy * delta / 1000;
      this.streaks.setAlpha(Phaser.Math.Clamp(vy / TERMINAL_VELOCITY, 0, 1) * 0.5);
    } else {
      this.streaks.setAlpha(0);
    }
    this.updateGauges();
  }

  drawCountdownRing(frac) {
    const c = Phaser.Display.Color.Interpolate.ColorWithColor(
      Phaser.Display.Color.ValueToColor(UI.danger),
      Phaser.Display.Color.ValueToColor(0x21cf86), 100, Math.floor(frac * 100));
    const color = Phaser.Display.Color.GetColor(c.r, c.g, c.b);
    this.ringG.clear();
    this.ringG.lineStyle(8, 0xffffff, 0.2); this.ringG.strokeCircle(WIDTH / 2, 112, 40);
    this.ringG.lineStyle(8, color, 1);
    this.ringG.beginPath();
    this.ringG.arc(WIDTH / 2, 112, 40, Phaser.Math.DegToRad(-90), Phaser.Math.DegToRad(-90 + 360 * frac), false);
    this.ringG.strokePath();
  }

  updateGauges() {
    for (const p of this.players) {
      if (!p.marker) continue;
      const gy = this.gaugeY(p.y);
      p.marker.y = gy; p.altText.y = gy;
      const alt = Math.max(0, Math.round((GROUND_Y - p.y) / 3));
      let s = alt + ' m';
      if (p.chuteOpen) s = p.safeDeploy ? 'CHUTE ✓' : 'CHUTE ✗';
      else if (!p.alive) s = 'OUT';
      p.altText.setText(s);
    }
  }

  // ---------- actions ----------
  jump(p) { p.jumped = true; p.body.setGravityY(FALL_GRAVITY); }

  handleHorizontal(p) {
    const half = p.displayWidth / 2;
    let vx = 0;
    if (this.camActive() && this.tracker.active) {
      // absolute steering: drive hard toward where the fingertip points.
      // (the body's max X velocity caps the speed; proportional term eases near the target)
      const tx = p.lane.min + this.tracker.x * (p.lane.max - p.lane.min);
      vx = (tx - p.x) * 18;
    } else {
      if (p.leftKey.isDown) vx = -MOVE_SPEED;
      else if (p.rightKey.isDown) vx = MOVE_SPEED;
    }
    if (vx < 0 && p.x <= p.lane.min + half) vx = 0;
    if (vx > 0 && p.x >= p.lane.max - half) vx = 0;
    p.body.setVelocityX(vx);
  }

  openChute(p) {
    if (this.phase === 'over' || !p.alive || p.chuteOpen) return;
    p.chuteOpen = true;
    p.safeDeploy = p.y <= SAFE_LINE_Y;
    // the chute ALWAYS visibly deploys when you press the button...
    p.setTexture('man_chute').setScale(DIVER_SCALE);
    p.body.setSize(p.width * 0.5, p.height * 0.55); // re-tighten for the new (square) frame
    this.tweens.add({ targets: p, scale: PARACH_SCALE, duration: 260, ease: 'Back.out' });
    if (p.safeDeploy) {
      // ...and actually slows you to a safe landing if opened above the line
      p.body.setGravityY(CANOPY_GRAVITY);
      p.body.setMaxVelocity(this.mode === 'solo' ? CAM_MAX_SPEED : MOVE_SPEED, CANOPY_SPEED);
    } else {
      // opened too late — it can't slow you enough, so you'll still crash
      p.setTint(0xff8888);
    }
  }

  resolveLanding(p) {
    if (this.phase === 'over') return;
    p.resolved = true;
    if (p.chuteOpen && p.safeDeploy) this.onSafeLanding(p);
    else this.crash(p, p.chuteOpen ? 'opened too late' : 'never opened the chute');
  }

  onSafeLanding(p) {
    if (this.phase === 'over') return;
    p.body.setVelocity(0, 0);
    if (this.mode === 'solo') {
      const t = (this.time.now - this.fallStartTime) / 1000;
      const rec = saveSoloTime(t);
      this.endRound('Safe landing — ' + t.toFixed(2) + 's', rec.isNew ? '★ NEW RECORD ★' : 'best: ' + rec.best.toFixed(2) + 's');
    } else {
      this.endRound(p.name + ' wins!', 'landed safely first');
    }
  }

  hitObstacle(p) { this.crash(p, 'hit an obstacle'); }

  crash(p, reason) {
    if (this.phase === 'over' || !p.alive) return;
    this.explode(p, true);
    if (this.mode === 'solo') this.endRound('You crashed!', reason + ' — no record');
    else {
      const other = this.players.find(x => x !== p && x.alive);
      if (other) this.endRound(other.name + ' wins!', p.name + ' ' + reason);
      else this.endRound('DRAW', 'both crashed');
    }
  }

  explode(p, fx = true) {
    p.alive = false;
    p.body.setVelocity(0, 0); p.body.setGravityY(0);
    if (!fx) {
      // quiet failure (e.g. missed the jump on the helicopter): just grey out & fade
      p.setTint(0x9aa3ad);
      this.tweens.add({ targets: p, alpha: 0.35, duration: 300 });
      return;
    }
    // boom.png effect at the point of impact
    const boom = this.world(this.add.image(p.x, p.y, 'boom').setDepth(DEPTH.fx).setScale(0.02));
    this.tweens.add({ targets: boom, scale: BOOM_SCALE, duration: 240, ease: 'Quad.out' });
    this.tweens.add({ targets: boom, alpha: 0, duration: 450, delay: 220, onComplete: () => boom.destroy() });
    p.setTint(0xff7733); p.setAlpha(0.5);
    // impact shake + sound
    this.cameras.main.shake(220, 0.012);
    if (this.camR) this.camR.shake(220, 0.012);
    this.playSfx('crash', 0.6);
  }

  endRound(title, subtitle) {
    if (this.phase === 'over') return;
    this.phase = 'over';
    const cx = WIDTH / 2, cy = HEIGHT / 2;
    this.hud(this.add.rectangle(cx, cy, WIDTH, HEIGHT, 0x000000, 0.45).setScrollFactor(0).setDepth(DEPTH.modal));
    this.hud(panel(this, cx - 280, cy - 130, 560, 250, UI.panel, 0.92, 20).setScrollFactor(0).setDepth(DEPTH.modal));
    this.hud(this.add.text(cx, cy - 78, title, { fontFamily: UI.fontBold, fontSize: '40px', color: UI.text, align: 'center', wordWrap: { width: 500 } })
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.modal));
    this.hud(this.add.text(cx, cy - 24, subtitle, { fontFamily: UI.font, fontSize: '20px', color: UI.textDim, align: 'center', wordWrap: { width: 500 } })
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.modal));
    this.hud(createButton(this, cx - 130, cy + 60, 'Play Again', () => this.scene.restart({ mode: this.mode }), UI.primary).setDepth(DEPTH.modal));
    this.hud(createButton(this, cx + 130, cy + 60, 'Menu', () => this.scene.start('Menu'), UI.secondary).setDepth(DEPTH.modal));
  }
}

// =====================================================================
//  BOOT
// =====================================================================
const config = {
  type: Phaser.AUTO,
  backgroundColor: '#1d4e89',
  roundPixels: true,
  scale: {
    mode: Phaser.Scale.FIT,            // scales to fit any window, keeps aspect
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: WIDTH,
    height: HEIGHT,
  },
  physics: { default: 'arcade', arcade: { gravity: { y: 0 }, debug: false } },
  scene: [BootScene, MenuScene, GameScene]
};

const game = new Phaser.Game(config);
