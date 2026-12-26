# Gogun · Weight-Space Programming

**[Play Gogun or watch the networks at gogun.run](https://gogun.run/)**

I wanted to see if I could get a neural network to beat Gogun with zero training. You play the whole game with one mouse button. I used the game’s physics to work out when to press and release it, then wrote that timing directly into the weights and biases.

**v1** uses **1,507 active parameters** to time jumps and hook shots. It can clear all six stages without seeing a single coin.

I built **v2** for the coins v1 kept sailing past. It plans a route by scoring possible jumps and swings, including the bonus for collecting a full set of gold coins.

On the [994 simulated courses both versions cleared](evidence/benchmark.csv), v2 collected **38.6% more coins** on average.

| Watch | Weight construction | Weights | Model |
| --- | --- | --- | --- |
| [v1](https://gogun.run/?mode=v1) | [Jump and hook timing](models/v1/program.mjs) | [JSON](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v1/weights.json) | [ONNX](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v1/model.onnx) |
| [v2](https://gogun.run/?mode=v2) | [Route selection](models/v2/program.mjs) · [Coin filters](models/v2/kernels.mjs) | [JSON](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v2/weights.json) | [ONNX](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v2/model.onnx) |

[Model details](MODEL.md) · [ONNX example](models/README.md) · [Benchmark](evidence/README.md)

## Try it locally

Replay both runs and compare the networks on the same course (Node.js 20.12 or later).

```sh
npm test
npm run compare
```

To play, put your own `Gogun.swf` in the repo root.

```sh
npm ci
npm start
```
