// Turing Penguin — Gray–Scott reaction–diffusion texture on an OBJ model,
// rendered with a hand-written Phong shader (ambient + diffuse + specular).
//
// Reaction–diffusion (Karl Sims' formulation of Gray–Scott):
//   A' = A + (dA ∇²A − A·B² + f·(1 − A)) Δt
//   B' = B + (dB ∇²B + A·B² − (k + f)·B) Δt
// The simulation runs on the CPU in UV space and is written into a p5.Image
// every frame, which the shader samples as the body's texture.

// ---------------------------------------------------------------- settings
const PRESETS = {
  Spots:       { f: 0.0367, k: 0.0649 },
  Stripes:     { f: 0.0300, k: 0.0565 },
  Maze:        { f: 0.0290, k: 0.0570 },
  Coral:       { f: 0.0545, k: 0.0620 },
  Fingerprint: { f: 0.0370, k: 0.0600 },
  Holes:       { f: 0.0390, k: 0.0580 },
  Dots:        { f: 0.0250, k: 0.0600 },
  Chaos:       { f: 0.0260, k: 0.0510 },
};

const PALETTES = {
  Penguin: ['#f4f1ea', '#13203a'],
  Tiger:   ['#f08a24', '#1a1208'],
  Leopard: ['#e6c27a', '#3b2312'],
  Reef:    ['#ff7a59', '#1b4b6b'],
  Neon:    ['#121426', '#39ffb6'],
  Giraffe: ['#f6e3b4', '#8a4b1c'],
};

const DA = 1.0, DB = 0.5, DT = 1.0;

const state = {
  f: PRESETS.Spots.f,
  k: PRESETS.Spots.k,
  speed: 14,
  N: 256,
  paused: false,
  colA: PALETTES.Penguin[0],
  colB: PALETTES.Penguin[1],
  mode: 1,
};

// ---------------------------------------------------------------- RD grid
let N, A, B, A2, B2;
let rdImg;              // p5.Image used as the texture
let palLUT;             // 256-entry RGB lookup (A−B → color)

function allocGrid(n) {
  N = n;
  A = new Float32Array(N * N).fill(1);
  B = new Float32Array(N * N);
  A2 = new Float32Array(N * N);
  B2 = new Float32Array(N * N);
  rdImg = createImage(N, N);
  rdImg.loadPixels();
  previewCanvas.width = previewCanvas.height = N;
  previewData = previewCtx.createImageData(N, N);
}

function seedRandom() {
  A.fill(1); B.fill(0);
  const blobs = Math.round((N * N) / 2200);
  for (let i = 0; i < blobs; i++) {
    const cx = Math.floor(Math.random() * N), cy = Math.floor(Math.random() * N);
    dropB(cx, cy, 2 + Math.random() * 4);
  }
  // a little noise breaks symmetry so stripes/mazes form
  for (let i = 0; i < N * N; i++) if (Math.random() < 0.002) B[i] = 1;
}

function dropB(cx, cy, r) {
  const r2 = r * r;
  for (let dy = -Math.ceil(r); dy <= r; dy++) {
    for (let dx = -Math.ceil(r); dx <= r; dx++) {
      if (dx * dx + dy * dy > r2) continue;
      const x = (cx + dx + N) % N, y = (cy + dy + N) % N;
      B[y * N + x] = 1;
      A[y * N + x] = 0.5;
    }
  }
}

// One Gray–Scott step, 3×3 Laplacian (center −1, edges .2, corners .05), wrapping edges.
function stepRD() {
  const f = state.f, k = state.k, kf = k + f;
  for (let y = 0; y < N; y++) {
    const ym = ((y - 1 + N) % N) * N, y0 = y * N, yp = ((y + 1) % N) * N;
    for (let x = 0; x < N; x++) {
      const xm = (x - 1 + N) % N, xp = (x + 1) % N;
      const i = y0 + x;
      const a = A[i], b = B[i];
      const lapA =
        -a +
        0.2 * (A[y0 + xm] + A[y0 + xp] + A[ym + x] + A[yp + x]) +
        0.05 * (A[ym + xm] + A[ym + xp] + A[yp + xm] + A[yp + xp]);
      const lapB =
        -b +
        0.2 * (B[y0 + xm] + B[y0 + xp] + B[ym + x] + B[yp + x]) +
        0.05 * (B[ym + xm] + B[ym + xp] + B[yp + xm] + B[yp + xp]);
      const abb = a * b * b;
      let na = a + (DA * lapA - abb + f * (1 - a)) * DT;
      let nb = b + (DB * lapB + abb - kf * b) * DT;
      A2[i] = na < 0 ? 0 : na > 1 ? 1 : na;
      B2[i] = nb < 0 ? 0 : nb > 1 ? 1 : nb;
    }
  }
  let t = A; A = A2; A2 = t;
  t = B; B = B2; B2 = t;
}

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function buildLUT() {
  const ca = hexToRgb(state.colA), cb = hexToRgb(state.colB);
  palLUT = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    // smoothstep gives crisp edges between the two "chemicals"
    let t = i / 255;
    t = Math.min(1, Math.max(0, (t - 0.25) / 0.5));
    t = t * t * (3 - 2 * t);
    for (let c = 0; c < 3; c++) palLUT[i * 3 + c] = Math.round(cb[c] + (ca[c] - cb[c]) * t);
  }
}

// Write colors into the texture (p5.Image) and the 2D preview canvas.
function paintTexture() {
  const px = rdImg.pixels, pd = previewData.data;
  for (let i = 0, j = 0; i < N * N; i++, j += 4) {
    let v = A[i] - B[i];
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    const l = ((v * 255) | 0) * 3;
    px[j] = pd[j] = palLUT[l];
    px[j + 1] = pd[j + 1] = palLUT[l + 1];
    px[j + 2] = pd[j + 2] = palLUT[l + 2];
    px[j + 3] = pd[j + 3] = 255;
  }
  rdImg.updatePixels();
  previewCtx.putImageData(previewData, 0, 0);
}

// ---------------------------------------------------------------- Phong shader
const VERT = `
precision highp float;
attribute vec3 aPosition;
attribute vec3 aNormal;
attribute vec2 aTexCoord;
uniform mat4 uModelViewMatrix;
uniform mat4 uProjectionMatrix;
uniform mat3 uNormalMatrix;
varying vec3 vPos;      // eye-space position
varying vec3 vNormal;   // eye-space normal
varying vec2 vUV;
void main() {
  vec4 p = uModelViewMatrix * vec4(aPosition, 1.0);
  vPos = p.xyz;
  vNormal = normalize(uNormalMatrix * aNormal);
  vUV = aTexCoord;
  gl_Position = uProjectionMatrix * p;
}`;

const FRAG = `
precision highp float;
varying vec3 vPos;
varying vec3 vNormal;
varying vec2 vUV;

uniform sampler2D uAlbedo;   // original painted texture of this part
uniform sampler2D uPattern;  // reaction-diffusion texture
uniform sampler2D uAO;       // ambient occlusion (body only)
uniform float uUsePattern;   // 1 for the body
uniform float uUseAO;
uniform float uMode;         // 0 whole body, 1 back only, 2 tint

uniform vec3  uLightPos;     // eye space
uniform vec3  uLightColor;
uniform float uKa, uKd, uKs, uShininess;
uniform vec3  uEnable;       // ambient, diffuse, specular on/off

void main() {
  vec3 base = texture2D(uAlbedo, vUV).rgb;
  vec3 albedo = base;

  if (uUsePattern > 0.5) {
    vec3 rd = texture2D(uPattern, vUV).rgb;
    float lum = dot(base, vec3(0.299, 0.587, 0.114));
    if (uMode < 0.5) {
      albedo = rd;
    } else if (uMode < 1.5) {
      float back = 1.0 - smoothstep(0.35, 0.6, lum);   // dark feathers get the pattern
      albedo = mix(base, rd, back);
    } else {
      albedo = rd * (0.35 + 0.9 * lum);
    }
  }

  float ao = uUseAO > 0.5 ? mix(1.0, texture2D(uAO, vUV).r, 0.6) : 1.0;

  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 L = normalize(uLightPos - vPos);
  vec3 V = normalize(-vPos);
  vec3 R = reflect(-L, N);              // Phong: mirror of L about N

  float diff = max(dot(N, L), 0.0);
  float spec = diff > 0.0 ? pow(max(dot(R, V), 0.0), uShininess) : 0.0;

  vec3 ambient  = uEnable.x * uKa * albedo * ao;
  vec3 diffuse  = uEnable.y * uKd * diff * albedo * uLightColor;
  vec3 specular = uEnable.z * uKs * spec * uLightColor;

  vec3 color = ambient + diffuse + specular;
  color = pow(color, vec3(1.0 / 1.1));   // slight lift
  gl_FragColor = vec4(color, 1.0);
}`;

// ---------------------------------------------------------------- p5
const PART_NAMES = ['body', 'eaves', 'beak', 'eyes', 'feet'];
const parts = {};
const albedo = {};
let aoTex, phong;
let previewCanvas, previewCtx, previewData;
let spinAngle = 0, lightAngle = 0;

function preload() {
  for (const p of PART_NAMES) {
    parts[p] = loadModel(`model/k_${p}.obj`, false);
    albedo[p] = loadImage(`textures/${p}_albedo.jpg`);
  }
  aoTex = loadImage('textures/body_ao.jpg');
}

// Phong + view parameters, written by the control panel (ui.js).
const view = {
  ka: 0.35, kd: 1.05, ks: 0.55, sh: 32,
  enable: [1, 1, 1],
  angle: -40, height: 0.55,
  lightCol: [1, 0.957, 0.902],
  orbit: false,
  spin: !matchMedia('(prefers-reduced-motion: reduce)').matches,
};

let orbitArmed = false, overCanvas = false;

function setup() {
  pixelDensity(Math.min(2, window.devicePixelRatio || 1));
  createCanvas(windowWidth, windowHeight, WEBGL).parent('stage');
  setAttributes('antialias', true);
  phong = createShader(VERT, FRAG);
  noStroke();

  // Only orbit when the gesture starts on the 3D view, never when dragging a slider.
  const el = drawingContext.canvas;
  el.addEventListener('pointerdown', () => {
    orbitArmed = true;
    document.body.classList.add('touched');
  });
  window.addEventListener('pointerup', () => { orbitArmed = false; });
  el.addEventListener('pointerenter', () => { overCanvas = true; });
  el.addEventListener('pointerleave', () => { overCanvas = false; });

  previewCanvas = document.getElementById('preview');
  previewCtx = previewCanvas.getContext('2d');

  allocGrid(state.N);
  seedRandom();
  buildLUT();
  for (let i = 0; i < 400; i++) stepRD();   // start with a grown pattern
  paintTexture();

  setupTextureCard();
  lightAngle = view.angle;

  window.sketchReady = true;
  if (window.mountUI) window.mountUI();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}

function draw() {
  if (!state.paused) for (let i = 0; i < state.speed; i++) stepRD();
  paintTexture();

  clear();   // page gradient shows through
  if (orbitArmed || (overCanvas && !mouseIsPressed)) orbitControl(1.5, 1.5, 0.15);

  if (view.orbit) lightAngle = ((((lightAngle + 0.6 + 180) % 360) + 360) % 360) - 180;
  else lightAngle = view.angle;
  if (view.spin) spinAngle += 0.006;

  // Light lives in eye space: orbit around the model's center (which is at z = −camera distance).
  const camDist = (height / 2) / Math.tan(PI / 6);
  const a = radians(lightAngle);
  const r = 520;
  const lightEye = [Math.sin(a) * r, -view.height * 420, -camDist + Math.cos(a) * r];

  shader(phong);
  phong.setUniform('uLightPos', lightEye);
  phong.setUniform('uLightColor', view.lightCol);
  phong.setUniform('uKa', view.ka);
  phong.setUniform('uKd', view.kd);
  phong.setUniform('uKs', view.ks);
  phong.setUniform('uShininess', view.sh);
  phong.setUniform('uEnable', view.enable);
  phong.setUniform('uPattern', rdImg);
  phong.setUniform('uAO', aoTex);
  phong.setUniform('uMode', state.mode);

  push();
  const s = min(width, height) * 0.34;
  rotateY(spinAngle);
  rotateZ(PI);           // model is Y-up, p5 is Y-down
  scale(s);
  for (const p of PART_NAMES) {
    phong.setUniform('uAlbedo', albedo[p]);
    phong.setUniform('uUsePattern', p === 'body' ? 1 : 0);
    phong.setUniform('uUseAO', p === 'body' ? 1 : 0);
    model(parts[p]);
  }
  pop();
  resetShader();
}

// ---------------------------------------------------------------- texture card
function setupTextureCard() {
  document.getElementById('save').onclick = () => {
    const a = document.createElement('a');
    a.download = 'reaction-diffusion-texture.png';
    a.href = previewCanvas.toDataURL('image/png');
    a.click();
  };

  // paint chemical B onto the texture by dragging on the preview
  let painting = false;
  const paintAt = (e) => {
    const r = previewCanvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * N);
    const y = Math.floor(((e.clientY - r.top) / r.height) * N);
    dropB(x, y, Math.max(2, N / 64));
  };
  previewCanvas.addEventListener('pointerdown', (e) => {
    painting = true;
    previewCanvas.setPointerCapture(e.pointerId);
    paintAt(e);
  });
  previewCanvas.addEventListener('pointermove', (e) => { if (painting) paintAt(e); });
  previewCanvas.addEventListener('pointerup', () => { painting = false; });
  previewCanvas.addEventListener('pointercancel', () => { painting = false; });
}

function updateReadout() {
  document.getElementById('fk').textContent = `f ${state.f.toFixed(4)} · k ${state.k.toFixed(4)}`;
}

// ---------------------------------------------------------------- API for ui.js
window.sketchAPI = {
  state, view, PRESETS, PALETTES, hexToRgb,
  setFeedKill(f, k) { state.f = f; state.k = k; updateReadout(); },
  setResolution(n) { if (n !== N) { allocGrid(n); seedRandom(); } },
  seedRandom: () => seedRandom(),
  clear: () => { A.fill(1); B.fill(0); },
  setColors(a, b) { state.colA = a; state.colB = b; buildLUT(); },
  getLightAngle: () => lightAngle,
};
