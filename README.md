# Gogun - Weight-Space Programming

**Live demo:** [gogun.run](https://gogun.run/) (play it yourself, or watch v1 & v2 with a live weight inspector)

An experiment in **weight-space programming** (built with 6.3 Astra): playing and clearing the 6-stage Flash platformer *Gogun* with **zero training** (no RL, no gradient descent, and no weight search).

*Gogun* is controlled with a single mouse button: tap to jump, press again in midair to fire a grappling hook, and hold or release to control swing height. Instead of training a policy, the game's collision geometry and projectile physics are compiled directly into neural network weights and biases. No game logic or `if/else` heuristics are hidden in preprocessing; all decisions run inside fixed weight tensors and export directly to standard ONNX.

## Models

- **v1 (`1,507` active parameters):** A 5-layer feed-forward threshold network (`21 -> 249 -> 107 -> 12 -> 5 -> 2`, `1,132` non-zero weights + `375` biases). Sees only 6 terrain slots and motion state, ignoring coins completely. Clears **994 / 1,000** randomized courses (avg. **47,706** pts).
- **v2 (Coin collector):** Adds shifted box-filter convolutions over the coin grid and 7 recurrent memory cells to score multi-tick jump/swing trajectories and complete gold-coin sets for group bonuses, keeping v1 as a fallback circuit. Clears **1,000 / 1,000** matched courses (avg. **82,357** pts, **+72.6%**).

| Version | Live | Weight construction | Weights | ONNX |
| --- | --- | --- | --- | --- |
| **v1** | [Watch v1](https://gogun.run/?mode=v1) | [models/v1/program.mjs](models/v1/program.mjs) | [weights.json](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v1/weights.json) | [model.onnx](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v1/model.onnx) |
| **v2** | [Watch v2](https://gogun.run/?mode=v2) | [models/v2/program.mjs](models/v2/program.mjs) / [kernels.mjs](models/v2/kernels.mjs) | [weights.json](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v2/weights.json) | [model.onnx](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v2/model.onnx) |

More details: [Architecture & math (`MODEL.md`)](MODEL.md) / [ONNX usage](models/README.md) / [1,000-course benchmark](evidence/README.md)

## Verify & Run Locally

Run the verification suite and course comparison (Node.js 20.12+, no SWF required):

```sh
npm test
npm run compare
```

To run the local web player, place your own `Gogun.swf` in the repo root (game binaries are excluded from this repo; *Gogun* (c) NHN Corp.):

```sh
npm ci
npm start
```
