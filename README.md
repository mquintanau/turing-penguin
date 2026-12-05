# Task 3 · Turing reaction–diffusion penguin (p5.js)

Gray–Scott reaction–diffusion (Karl Sims' formulation) generates a texture in UV space
every frame; the texture is applied to a penguin OBJ model and lit with a custom
Phong shader (ambient + diffuse + specular, `R = reflect(-L, N)`).

## Run

```bash
python3 tools/serve.py 8126 .
```

Then open http://localhost:8126/ (needs internet for p5.js from cdnjs).

## Controls
- **Pattern**: presets (Spots, Stripes, Maze, Coral, Fingerprint, Holes, Dots, Chaos),
  feed / kill sliders, simulation speed, pattern scale (grid resolution), reseed / clear / pause.
- **Colors**: palettes, two color pickers, swap, and where to apply it
  (back only, whole body, or tint over the original texture).
- **Texture**: live preview; click or drag on it to drop chemical B; save as PNG.
- **Phong**: toggle ambient/diffuse/specular, k_a, k_d, k_s, shininess, light angle/height/color,
  orbiting light, turntable. Drag the 3D view to rotate, scroll to zoom.

## Model
The downloaded model came as binary FBX (`../kowalski/source`), which p5 can't load.
`tools/fbx2obj.py` is a small pure-Python FBX→OBJ converter that writes one OBJ per material
(body, beak, eyes, eaves, feet) with UVs and normals into `model/`:

```bash
python3 tools/fbx2obj.py ../kowalski/source/Kowalski.fbx model
```

Original albedo textures were downsized to 1024² into `textures/` (`sips -Z 1024`).

## Credits
The penguin model and its textures (`model/`, `textures/`) are a third-party download, not
original work; all rights belong to their author. Everything else (reaction–diffusion
simulation, Phong shader, UI, FBX converter) was written for this assignment.
The control panel uses [Leva](https://github.com/pmndrs/leva).
