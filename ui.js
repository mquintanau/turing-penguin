// Control panel built with Leva (https://github.com/pmndrs/leva), loaded as ES modules
// from esm.sh so the project still needs no build step. It only writes into the
// objects that sketch.js exposes on window.sketchAPI.
import React from 'https://esm.sh/react@18.3.1';
import { createRoot } from 'https://esm.sh/react-dom@18.3.1/client';
import { Leva, useControls, folder, buttonGroup } from 'https://esm.sh/leva@0.10.0?deps=react@18.3.1,react-dom@18.3.1';

const h = React.createElement;

const theme = {
  colors: {
    elevation1: '#0a0f17',   // title bar, input wells
    elevation2: '#111925',   // panel
    elevation3: '#1b2534',   // inputs
    accent1: '#3b82f6',
    accent2: '#5b9bff',
    accent3: '#93bcff',
    highlight1: '#56657a',
    highlight2: '#9aa8bb',
    highlight3: '#eef3f9',
    vivid1: '#ffc35a',
  },
  radii: { xs: '3px', sm: '6px', lg: '12px' },
  space: { rowGap: '6px', colGap: '8px' },
  fonts: {
    sans: 'system-ui, -apple-system, "Segoe UI", sans-serif',
    mono: 'ui-monospace, "SF Mono", Menlo, monospace',
  },
  fontSizes: { root: '11.5px' },
  sizes: { rootWidth: '316px', controlWidth: '196px', numberInputMinWidth: '56px', titleBarHeight: '36px' },
  shadows: { level1: '0 10px 32px rgba(0,0,0,.45)', level2: '0 4px 14px rgba(0,0,0,.35)' },
};

function pick(obj, keys) {
  const out = {};
  for (const k of keys) out[k] = obj[k];
  return out;
}

function Panel() {
  const S = window.sketchAPI;
  const st = S.state, v = S.view;

  const presetOpts = (names) =>
    Object.fromEntries(names.map((n) => [n, () => {
      set({ feed: S.PRESETS[n].f, kill: S.PRESETS[n].k });
      S.seedRandom();
    }]));

  const paletteOpts = (names) =>
    Object.fromEntries(names.map((n) => [n, () => {
      const [a, b] = S.PALETTES[n];
      set({ base: a, pattern: b });
    }]));

  const names = Object.keys(S.PRESETS);
  const pals = Object.keys(S.PALETTES);
  const rgb = (hex) => S.hexToRgb(hex).map((c) => c / 255);

  const [, set] = useControls(() => ({
    Pattern: folder({
      presets1: buttonGroup({ label: 'preset', opts: presetOpts(names.slice(0, 3)) }),
      presets2: buttonGroup({ label: ' ', opts: presetOpts(names.slice(3, 6)) }),
      presets3: buttonGroup({ label: ' ', opts: presetOpts(names.slice(6)) }),
      feed: {
        value: st.f, min: 0.01, max: 0.08, step: 0.0001, pad: 4,
        onChange: (x) => S.setFeedKill(x, st.k),
      },
      kill: {
        value: st.k, min: 0.04, max: 0.072, step: 0.0001, pad: 4,
        onChange: (x) => S.setFeedKill(st.f, x),
      },
      speed: {
        value: st.speed, min: 0, max: 40, step: 1, label: 'steps/frame',
        onChange: (x) => { st.speed = x; },
      },
      scale: {
        value: st.N, label: 'pattern size',
        options: { 'Large · 128²': 128, 'Medium · 256²': 256, 'Small · 384²': 384 },
        onChange: (x) => S.setResolution(x),
      },
      sim: buttonGroup({
        label: 'simulation',
        opts: { Reseed: () => S.seedRandom(), Clear: () => S.clear() },
      }),
      paused: { value: st.paused, label: 'pause', onChange: (x) => { st.paused = x; } },
    }),

    Colors: folder({
      pal1: buttonGroup({ label: 'palette', opts: paletteOpts(pals.slice(0, 3)) }),
      pal2: buttonGroup({ label: ' ', opts: paletteOpts(pals.slice(3)) }),
      base: { value: st.colA, onChange: (x) => S.setColors(x, st.colB) },
      pattern: { value: st.colB, onChange: (x) => S.setColors(st.colA, x) },
      swap: buttonGroup({ label: ' ', opts: { 'Swap ⇄': () => set({ base: st.colB, pattern: st.colA }) } }),
      apply: {
        value: st.mode, label: 'apply to',
        options: { 'Back only': 1, 'Whole body': 0, 'Tint original': 2 },
        onChange: (x) => { st.mode = x; },
      },
    }),

    'Phong lighting': folder({
      ambient: { value: true, onChange: (x) => { v.enable[0] = x ? 1 : 0; } },
      ka: { value: v.ka, min: 0, max: 1, step: 0.01, label: 'Ka', render: (get) => get('Phong lighting.ambient'), onChange: (x) => { v.ka = x; } },
      diffuse: { value: true, onChange: (x) => { v.enable[1] = x ? 1 : 0; } },
      kd: { value: v.kd, min: 0, max: 1.5, step: 0.01, label: 'Kd', render: (get) => get('Phong lighting.diffuse'), onChange: (x) => { v.kd = x; } },
      specular: { value: true, onChange: (x) => { v.enable[2] = x ? 1 : 0; } },
      ks: { value: v.ks, min: 0, max: 1.5, step: 0.01, label: 'Ks', render: (get) => get('Phong lighting.specular'), onChange: (x) => { v.ks = x; } },
      shininess: { value: v.sh, min: 1, max: 128, step: 1, label: 'shininess α', render: (get) => get('Phong lighting.specular'), onChange: (x) => { v.sh = x; } },
      light: { value: '#fff4e6', label: 'light color', onChange: (x) => { v.lightCol = rgb(x); } },
      angle: { value: v.angle, min: -180, max: 180, step: 1, label: 'light angle', render: (get) => !get('Phong lighting.orbit'), onChange: (x) => { v.angle = x; } },
      height: { value: v.height, min: -1, max: 1, step: 0.01, label: 'light height', onChange: (x) => { v.height = x; } },
      orbit: { value: v.orbit, label: 'orbit light', onChange: (x) => {
        v.orbit = x;
        // hand the animated angle back to the slider so the light doesn't jump
        if (!x) set({ angle: Math.round(S.getLightAngle()) });
      } },
    }),

    View: folder({
      turntable: { value: v.spin, onChange: (x) => { v.spin = x; } },
    }, { collapsed: true }),
  }));

  // Keyboard: Space pauses, R reseeds (ignored while typing in an input).
  React.useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest && e.target.closest('input, textarea, select')) return;
      if (e.code === 'Space') { e.preventDefault(); set({ paused: !st.paused }); }
      else if (e.key === 'r' || e.key === 'R') S.seedRandom();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return null;
}

function mount() {
  createRoot(document.getElementById('leva-root')).render(
    h(React.Fragment, null,
      h(Leva, {
        theme,
        titleBar: { title: 'Controls', filter: false },
        hideCopyButton: true,
        collapsed: window.innerWidth < 760,   // keep the model visible on small screens
      }),
      h(Panel))
  );
}

if (window.sketchReady) mount();
else window.mountUI = mount;
