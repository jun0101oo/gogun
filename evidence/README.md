# What the checks measure

These are numeric observations and decisions captured at game-tick boundaries. The controllers cannot access the recordings. The v2 trace comes from the six-stage gameplay demo. The v1 trace comes from an independent run on a different random course.

| Recorded play | Ticks | Gold | Silver | Bonuses | Score |
| --- | ---: | ---: | ---: | ---: | ---: |
| [v1](v1/result.json) · [trace](v1/frames.json.gz) | 6,957 | 1,142 | 1,287 | 13 | 45,480 |
| [v2](v2/result.json) · [trace](v2/frames.json.gz) | 7,062 | 2,041 | 1,372 | 66 | 83,310 |

Each compressed JSON file is an array of rows. Columns 0–25 are the raw inputs in [bridge order](../src/bridge.mjs). Columns 26 and 27 hold Start and the mouse bit. Column 28 holds the next memory vector, empty for v1. Both runs reach timeline frame 40 after all six stages.

- `npm test` uses the [JavaScript evaluator](../src/network.mjs) to recompute decisions, independently counts pickups and checks the aggregate benchmark figures. One test raises a single coin while leaving the terrain unchanged. The change flips v2’s takeoff decision.
- `python models/export_onnx.py --check-only` independently encodes the same observations and checks ONNX actions and memory at each tick.
- `npm run compare` reconstructs the course from v2’s trace and runs both controllers through the [numerical simulator](../checks/physics.mjs). The simulated v2 run must agree with the recorded motion, actions and final score. The simulated v1 result on this course is distinct from v1’s separate recording above.

## Paired benchmark

[benchmark.csv](benchmark.csv) has one row per course, seeded 2501 through 3500. The columns prefixed `original_` describe v1 and those prefixed `collector_` describe v2. Counts include failures. Score and pickup comparisons use only rows where both results are `clear`.

To regenerate these courses, provide the compatible SWF as described in the [README](../README.md). The [sampler](../checks/layouts.mjs) reads the game’s layout tables locally. Run from the repository root.

```sh
node checks/compare.mjs --random 10 2501
node checks/compare.mjs --random 1000 2501
```

The second command prints the full CSV and can take a long time. The simulated comparisons use fixed courses with approximate collision geometry. The live game uses its own random course generator and computes its own scores.

## Check a new game

With the site running locally, install Python Playwright and Chrome. Run `python checks/verify.py` for a fresh v2 playthrough. For v1, pass `--url "http://127.0.0.1:8076/?mode=v1&rate=6"`. A run writes a trace, summary and screenshot to the ignored `verification/` directory. Run `python checks/showcase.py` after `npm run build` to exercise touch controls, keyboard input, the inspector and mode switching.
