# Model files

Each version contains a human-readable weight table, the JavaScript program that writes it, and one self-contained ONNX graph. The graphs run one tick at a time using standard opset 18 operators. The inputs and outputs are float64 with no batch dimension.

| Version | Source | Parameters | Download |
| --- | --- | --- | --- |
| v1 | [program.mjs](v1/program.mjs) | [weights.json](v1/weights.json) | [model.onnx · 270 kB](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v1/model.onnx) |
| v2 | [program.mjs](v2/program.mjs) | [weights.json · 44 MB](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v2/weights.json) | [model.onnx · 28 MB](https://raw.githubusercontent.com/jun0101oo/gogun/main/models/v2/model.onnx) |

## Run a single tick

From the repository root, install the [Python requirements](../requirements.txt). This example uses the title screen, where each player should issue Start.

```python
import numpy as np
import onnxruntime as ort

for version, size in [("v1", 21), ("v2", 48)]:
    policy = ort.InferenceSession(f"models/{version}/model.onnx",
                                  providers=["CPUExecutionProvider"])
    values = {"observation": np.zeros(size, dtype=np.float64)}
    values["observation"][0] = 1
    if version == "v2":
        values["coins"] = np.zeros((3, 12, 60), dtype=np.float64)
        values["state"] = np.zeros(7, dtype=np.float64)
    actions, *memory = policy.run(None, values)
    assert actions.tolist() == [1.0, 0.0]
    print(version, actions)
```

The first bit clicks Start. The second is the desired mouse state, with 1 for held and 0 for released. For v2, use `memory[0]` as the next tick’s `state`. Reset all seven values to zero for a new game. See [export_onnx.py](export_onnx.py) for the independent Python observation encoders and complete replay loop.

## Read a weight

In v1, the 21 inputs feed layers of 249, 107, 12, 5 and 2 threshold units. Each row contains the bias and the nonzero coefficients of a single neuron. Its inputs come from the preceding layer.

```json
{"name":"button","bias":-1.5,"w":{"live":1,"rope":1,"takeoff":1,"fire":1}}
```

With only `live` on, the sum including bias is −0.5 and the button is up. Activating `takeoff` adds one, making the sum +0.5 and pressing the button. [Read the five layers](v1/program.mjs).

In v2, look for a sparse row in `layers`, then trace the alternating source names and coefficients after the name and bias. The two larger banks share filters and use indices into tables of masks and output vectors. See [the model specification](../MODEL.md) for their layout.

## Check the files

`npm test` reads [SHA256SUMS](SHA256SUMS) and checks both graphs and both tables. Run `python models/export_onnx.py --check-only` to compare the existing ONNX outputs with the [recorded decisions](../evidence). Use `--version v1` or `--version v2` to check just one model.
