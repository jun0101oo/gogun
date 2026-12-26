# Gogun: Weight-Space Programming

[![Gogun Weight-Space Programming](src/preview.png)](https://gogun.run/)

**Live Demo:** [gogun.run](https://gogun.run/) &nbsp;|&nbsp; [Watch v1](https://gogun.run/?mode=v1) &nbsp;|&nbsp; [Watch v2](https://gogun.run/?mode=v2)

Two neural networks that play and clear the 6-stage Flash platformer *Gogun* with **zero training** (no RL, no gradient descent, no weight search), built with 6.3 Astra.

Every game tick (30 Hz), the model reads game state and outputs two binary actions: `[Start, Mouse Down]`. Collision geometry, hook trajectories, and route timing are compiled directly into the weight matrices and biases. No game logic or `if/else` heuristics are hidden in preprocessing, and both models run as self-contained ONNX graphs.

## Models

Evaluated across [1,000 matched random courses](evidence/README.md):

| Model | Architecture | Size / Params | Clear Rate | Avg. Score | Code & Artifacts |
| --- | --- | --- | ---: | ---: | --- |
| **v1**<br>Stage clearer | 5-layer threshold MLP<br>`21 -> 249 -> 107 -> 12 -> 5 -> 2` | **1,507** active params<br>(`1,132` W + `375` b) | **99.4%**<br>(994 / 1,000) | 47,706 | [program.mjs](models/v1/program.mjs) · [JSON](models/v1/weights.json) · [ONNX (270 KB)](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v1/model.onnx) |
| **v2**<br>Coin collector | Shifted 1D box-conv + maxout<br>+ **7** recurrent memory cells | `3x12x60` coin grid<br>(includes v1 fallback) | **100.0%**<br>(1,000 / 1,000) | **82,357**<br>(+72.6%) | [program.mjs](models/v2/program.mjs) · [kernels.mjs](models/v2/kernels.mjs) · [JSON](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v2/weights.json) · [ONNX (28 MB)](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v2/model.onnx) |

## How Rules Become Weights

Each physical boundary is written directly as a threshold neuron `H(Wx + b >= 0)`:

```text
Next tile support check:   x + 150 - v >= 100   -->   1*x - 1*v + 50 >= 0   (weights: [+1, -1], bias: +50)
```

Actual final mouse-button neuron from [`models/v1/weights.json`](models/v1/weights.json):

```json
{"name": "button", "bias": -1.5, "w": {"live": 1, "rope": 1, "takeoff": 1, "fire": 1}}
```

- **v1** checks roof edges and hook intersections across 6 visible terrain slots, ignoring coins.
- **v2** projects candidate jump/swing arcs onto the coin lattice via prefix-sum intervals, scores gold-group completion bonuses, and tracks execution timing in 7 recurrent countdown cells.
- Full equations and tensor specs: **[MODEL.md](MODEL.md)** · ONNX inference snippet: **[models/README.md](models/README.md)**

## Quick Start

**1. Regenerate weights & run verification** (Node.js 20.12+, no SWF or `npm install` needed):

```sh
npm run weights      # build v1 & v2 weights.json from source formulas
npm test             # verify hashes, recorded traces, and recurrent states
npm run compare      # compare v1 vs v2 on matched simulated courses
```

**2. Verify ONNX graphs** (Python 3.10+):

```sh
pip install -r requirements.txt
python models/export_onnx.py --check-only
```

**3. Run the web player locally** (place your own `Gogun.swf` in the repo root; game binaries are excluded, *Gogun* (c) NHN Corp.):

```sh
npm ci && npm start
```

## Repository Structure

- [`models/`](models/) - Hand-programmed weight builders (`v1`, `v2`), `weights.json`, and `model.onnx`
- [`src/`](src/) - Web player, live neural circuit inspector, and runtime English SWF patcher
- [`checks/`](checks/) & [`evidence/`](evidence/) - Zero-dependency verification tests, recorded traces, and 1,000-course benchmark
- [`MODEL.md`](MODEL.md) - Mathematical specification of all layers, filters, and recurrent states
