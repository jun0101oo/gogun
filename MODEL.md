# Model specification

## v1 in one tick

The [v1 observation adapter](src/archive-v1/network.mjs) outputs five one-hot or binary flags for title, live play, run, jump and rope. It adds four scalars for left, speed, height and vertical velocity, then six floor indicators and six anchor indicators. The [v1 graph](models/v1/model.onnx) accepts this 21-element vector as `observation` and returns `actions` with two values, Start and mouse down. All tensors use float64. The five feed-forward layers use a threshold at zero with equality counted as active. See [the example](models/README.md#read-a-weight).

## v2 in one tick

[network.mjs](src/network.mjs) and [v2 ONNX](models/v2/model.onnx) evaluate the same fixed recurrent graph. The input is the state of the original Flash movie at a tick boundary. All ports use float64 and have no batch axis. Initialize the seven memory cells to zero at the start of a new movie and feed `state_out` back as `state` each tick.

| Direction | Tensor | Shape | Meaning |
| --- | --- | --- | --- |
| In | `observation` | 48 | Scalar and binary features in the order below |
| In | `coins` | 3 × 12 × 60 | Binary occupancy, channel first |
| In | `state` | 7 | Previous hidden activations |
| Out | `actions` | 2 | Start pulse and desired mouse-button state |
| Out | `state_out` | 7 | Next hidden activations |

The JavaScript API combines the two inputs into the object returned by [input.mjs](src/input.mjs) and stores the recurrence internally. This specification describes AI Play v2. AI Play v1 uses [five threshold matrices](models/v1/weights.json) and has no recurrent state.

```js
import { compile } from "./src/network.mjs";
import { encoder } from "./src/input.mjs";
import { readFileSync } from "node:fs";

const player = compile(JSON.parse(readFileSync("models/v2/weights.json")));
const observe = encoder();
const onTick = raw => player(observe(raw)); // [start, button]
player.reset(); // call at the start of a new game
```

### Observation layout

| Index | Source |
| --- | --- |
| 0–1 | Title and active gameplay with controls enabled |
| 2–4 | Run, jump and rope indicator bits |
| 5–8 | Leftmost tile center, scroll speed, character height and vertical velocity |
| 9–23 | Fifteen floor indicator bits |
| 24–38 | Fifteen anchor indicator bits |
| 39–40 | Zero-based level and blocks completed in this level |
| 41–42 | Gold remaining in the current and preceding groups. The game uses −1 for inactive counters. |
| 43–47 | Rope tip x, spin indicator, shooting indicator, spin body pose and generated queue length |

The tile slots cover the six loaded blocks and up to nine already generated blocks. Unknown slots are zero. The image channels hold current-group gold, earlier gold and silver. At row `i` and column `j`, the coin center is `(left − 58.5 + 37.5j, 40 + 37i)` in the game's coordinates. The raster contains only uncollected items. The encoder also maps the SWF's queued item IDs to the same lattice. No future random choices are exposed.

The hidden state is `[engaged, fireT, beginT, endT, waitT, handoff, rolled]`. The first bit marks a selected movement. Four ReLU counters give the shot, release, re-grip and waiting times. The final two bits identify an upcoming second swing and whether the spin has started. A title pulse reuses the waiting cell if a click is missed.

## Direct construction

[program.mjs](models/v2/program.mjs) writes the weights and biases. Its imports contain fixed formulas for the input layout, motion geometry and clearance rows. It never reads a course, a trace, a reward or the SWF. No training code runs during construction or play.

1. **Sparse gates.** A row is `[name, bias, source, weight, ...]`. Missing coefficients are zero. The activation is an identity, a ReLU, or a hard threshold with `H(0) = 1`. For example, the center of tile i after t steps at steady speed is `left + 150i − tv`. Comparing this with a lower bound L uses weights 1 on left and −t on speed, with bias `150i − L`. Additional threshold units account for stage speed changes.
2. **Coin filters.** [kernels.mjs](models/v2/kernels.mjs) projects the pickup rectangle of each hand-specified movement onto the coin lattice at construction time. It merges overlapping intervals within each row. The network uses a cumulative sum over columns, then subtracts the prefix at the left edge from the prefix at the right edge. Each interval therefore has two coefficients, −1 and +1. The input image supplies the actual coins.
3. **Feasibility.** A signed mask with P positive literals is the threshold of the sum of positive inputs minus the sum of negative inputs plus `0.5 − P`. Prefixing a name with `!` selects a negative weight. Bit packing in JavaScript computes the same conjunction. Masked rows do not compete in maxout. Five clearance layers from the earlier model supply the recovery signal when no supported movement is selected.
4. **Reward and selection.** At level L, a gold hit is worth `50 − 5L`, a silver hit 5, and finishing a gold group adds `100 + 20L`. The short run-out beyond stage six has no credited group bonus. The gate for each active group compares its projected gold hits with its remaining count. Each hit also receives 1/1024 of a point, so a score tie favors collecting more coins. Smaller binary fractions favor direct, earlier landings. An available direct landing receives priority at the airborne decision. The winning row selects a fixed output vector.
5. **Two swings.** On long gaps, shared secondary filters contribute to the first choice. Time and height offsets translate the later receptive field. Clipping its overlapping edge limits double-counting. After the spin the network evaluates the live scene again. A later decision may change when more of the next group comes into view.

There are 18,753 scalar units in the sparse blocks, 225,386 ground rows and 190,501 airborne rows across the maxout banks. Only the enabled expert is evaluated at a decision. The finite motion family includes 20 takeoff offsets and 37 release windows. Predictions approximate the pickup footprint, including rotation, using a common coin envelope. The network can miss physically reachable coins and cannot see the complete course in advance.

### Weight file

`models/v2/weights.json` stores the graph, parameter dictionaries and input/output order. Identical vectors share an index. No coefficients are fitted or updated.

| Field | Interpretation |
| --- | --- |
| `boxes` | Each row is `[imageRow, leftTime, leftBias, rightTime, rightBias]`. A tap index is the floor of its translated bias divided by 75, clipped to 0–60. The biases use half-pixels. |
| `filters` | Lists of box IDs for the shared convolution weights |
| `masks` | Lists of signed threshold inputs |
| `layers[].experts[].rows` | `[filterId, shiftSource, maskId, bias, valueId, optionalPair]` |
| `layers[].values` | Output vectors addressed by a one-hot maxout winner |
| `pool` | Shared secondary connections, relative columns and clipping bias. Negative relative indices use bitwise complement. |

The ONNX graph uses standard opset 18 operators including Gather, ReduceSum, GreaterOrEqual, CumSum, If, ScatterElements and ArgMax. It needs no custom operator, Python callback, replay buffer or physics engine.

## Website and live inspection

[model.mjs](src/model.mjs) uses the original v1 matrices with unique layer prefixes and the original v2 parameters in a columnar format. [packed.mjs](src/packed.mjs) prepares the v2 data for delivery as `parameters.bin.gz`. This moves mask construction out of the browser. A typed array stores each column of candidate indices, offsets and coefficients. Every assignment is checked for loss of precision. The full source table remains available for download. The packed header includes its SHA-256.

Both versions run the same numeric evaluator. At each movie tick, the Start and mouse bits are fixed before display data is copied. The default User Play mode waits on the title screen and skips both networks. The input adapter preserves the down and up edges of a quick click or tap across consecutive movie ticks.

The Network view groups the units by function. A column can contain several layers. Circle fill shows the proportion of nonzero signals in a group. The small live chart briefly retains recent pulses so a one-tick action is visible at fast playback speeds. In the expanded graph, bundles of sparse connections are colored by the predominant sign of their nonzero input products. Filter connections summarize the gate, shared sensor and coordinate paths into each maxout bank. Dashed arcs show recurrent feedback.

The Neuron view uses the inputs that were present when the selected unit ran. This matters for the seven memory values, which change after inference. Each displayed product is the actual coefficient times its source activation. A disabled gate forces the corresponding layer to zero. For a row with more than six inputs, the diagram combines the remaining products and the scrollable table lists every coefficient. Values in the UI are rounded for display.

The v2 coin diagram holds the latest decision and labels its frame separately. Its highlighted cells come from the selected filter’s sampled intervals, including the clipped second field on a paired move. This is a projection of coin rewards, independent of the score awarded by the game. The v1 terrain diagram uses only that version’s six tile slots.

## Verification boundary

[bridge.mjs](src/bridge.mjs) constructs a separate one-frame AVM1 wrapper. The website loads the English game on its own movie level. [locale/english.mjs](src/locale/english.mjs) localizes 16 visual clips and six diagnostic messages in a copy of the supplied SWF. The wrapper reads fields, calls the network and broadcasts physical mouse edges. [app.mjs](src/app.mjs) clicks the title button on a Start pulse. The displayed score comes from the SWF. [tally.mjs](src/tally.mjs) independently counts disappearing coins on tiles still present and changes in the game's group counters.

Each current gzipped JSON record contains the 26 raw fields listed by the bridge, followed by the Start bit, the button bit and an array of post-tick memory values. That array is empty for v1. [verify.py](checks/verify.py) independently checks pickups by world position. ONNX Runtime and the JavaScript evaluator matched both actions and all seven memory values on **7,062 ticks** in the v2 demo. The independent [v1 reference](src/archive-v1/network.mjs) and both runtimes also agree on all **6,957 ticks** of the v1 recording.

[checks/showcase.test.mjs](checks/showcase.test.mjs) verifies that new display objects are passive shapes and checks the English movie against the [recorded game hashes](evidence/). [The replay test](checks/replay.test.mjs) checks v1 against the independent original evaluator and checks v2’s displayed pre-tick memory, activations, filter cells and projected scores. [checks/showcase.py](checks/showcase.py) exercises the built website in a real browser with a static server mounted under a subdirectory. It checks that a fresh visit on desktop and mobile opens User Play and fetches no weights.

The optional benchmark reads the original course tables from the specified local game and samples complete layouts with a deterministic generator. The reference controller uses only the original five threshold layers. Both policies receive the same simulated course. The numeric checks and recordings are outside the player's serving list. They have no path to its decisions.
