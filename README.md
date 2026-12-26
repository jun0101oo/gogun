# Gogun · Weight Space Programming

**[Play at gogun.run](https://gogun.run/)** &nbsp; · &nbsp; [Watch v1 clear the rooftops](https://gogun.run/?mode=v1) &nbsp; · &nbsp; [Watch v2 collect coins](https://gogun.run/?mode=v2)

Two neural networks play a six-stage Flash game using directly programmed weights and biases. Neither model was trained. Both read game state and emit two bits on each tick, **Start** and **mouse down**.

On [gogun.run](https://gogun.run/), try a run yourself, then choose **AI Play v2 → Inspect → Pause**. Click **Mouse output** and step forward to see which inputs change the decision.

## Inspect the models

| Policy | Construction | Weights | ONNX | Recorded run |
| --- | --- | --- | --- | --- |
| **v1** · clear gaps | [Five threshold layers](models/v1/program.mjs) | [JSON](models/v1/weights.json) | [v1 model](models/v1/model.onnx) | [45,480 points](evidence/v1/result.json) |
| **v2** · collect coins | [Gates](models/v2/program.mjs) · [coin filters](models/v2/kernels.mjs) | [JSON](models/v2/weights.json) | [v2 model](models/v2/model.onnx) | [83,310 points](evidence/v2/result.json) |

The two recordings use different courses. The v2 trace is the run in the gameplay demo. GitHub may skip the preview for large files. Use **Download raw file** or clone the repository. All four files are stored directly in Git. [Tensor layouts and examples](models/README.md) · [SHA-256 checksums](models/SHA256SUMS)

## How a rule becomes a weight

Take the second roof tile. If the first center is at `x` and the course moves by `v` pixels per tick, the second center will be at `x + 150 − v`. One support test asks whether it will still be at least 100 pixels from the left edge.

```text
x + 150 − v ≥ 100
1·x − 1·v + 50 ≥ 0
```

That gives a threshold neuron with weights **+1** and **−1**, and bias **+50**. Find `pastHeel1` in [v1’s weight table](models/v1/weights.json) or open **How it works → How does a roof edge become a weight?** during AI play. Other neurons check the far edge and the tile type.

v1 sees six terrain slots and ignores coins. v2 scores possible movements against a coin grid and carries seven values between ticks. Both use internal game observations, including already generated terrain. They have no access to future random choices. [Read the full model specification](MODEL.md).

## Verify without the game

Run from the repository root with Node.js 20.12 or newer. The tests use only built-in modules. No browser, SWF or npm install is required.

```sh
npm test
npm run compare
```

The tests check all four artifact hashes, replay both [recorded runs](evidence/README.md), compare every action and v2 memory value, and count pickups independently. The comparison runs both policies on the demo course in a separate simulator.

To verify the **ONNX files** with the CPU runtime, use Python 3.10 or 3.11 in a fresh environment.

```sh
python -m pip install -r requirements.txt
python models/export_onnx.py --check-only
```

To rebuild the artifacts from the hand-written construction and check for changes, run these commands in order.

```sh
npm run weights
python models/export_onnx.py
npm test
git diff --exit-code -- models/
```

## How much does seeing coins help?

Across [1,000 matched simulations](evidence/benchmark.csv), v2 cleared all 1,000 courses and v1 cleared 994. The averages below use the 994 courses both completed.

| Metric | v1 | v2 |
| --- | ---: | ---: |
| Coins per clear | 2,496.93 | 3,461.11 |
| Points per clear | 47,705.53 | 82,356.96 |

v2 averaged **38.6% more coins** and **72.6% more points** on those courses. The simulator approximates Flash collisions. This experiment cannot guarantee a clear on every layout or prove that the score is globally optimal. [Reproduce the comparison](evidence/README.md).

## Run the website locally

The repository contains the [site](src/index.html), [model evaluator](src/network.mjs), [live inspector](src/instrument.mjs) and [English interface builder](src/locale/english.mjs). **The game and its media are excluded.** Gogun is a Hangame Flash game credited to NHN Corp.

To play locally, supply your own compatible `Gogun.swf` in the repository root or set `GOGUN_SWF` to its location. The supported file has SHA-256 `4a04650b3afcf3fd47038f302d821231b4e4b7b0bed2859e170afa92c27bf741`. The build verifies the hash and leaves the original untouched.

```sh
npm ci
npm start
```

Open the local address printed by the server. Use `npm run test:site` to check the translation and asset list, or `npm run build` to produce a static site in `dist/`. That local build includes a copy of the game. Keep it out of Git.

The browser runs [Ruffle](https://ruffle.rs/) and the networks locally. Scores stay in browser storage. The English labels use [DejaVu Sans Bold](src/locale/LICENSE_DEJAVU.txt).
