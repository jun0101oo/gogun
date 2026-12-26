"""Verify one live AI mode on the English website in Chrome using Playwright."""
from pathlib import Path
import argparse
import gzip
import hashlib
import json
from urllib.parse import urljoin


def audit(trace):
    """Independent counter using coin coordinates in the scrolling world."""
    stages = [dict(stage=i+1, gold=0, silver=0, bonuses=0, points=0) for i in range(6)]
    score, old, counters, group = 0, set(), [], None
    for n, r in enumerate(trace):
        if r[0] != 21 or not r[10] or not r[5]:
            continue
        current = {(b[0]+r[4]+x, y, kind) for b in r[25]
                   for x, y, kind in zip(b[2::3], b[3::3], b[4::3])}
        # Off-screen tiles are deleted only after their center is left
        # of -150. All genuine pickups are to the right of the origin.
        new = [kind for x, y, kind in old-current if x >= r[4]]
        gold, silver = new.count(1), new.count(2)
        level = r[2]
        bonuses = sum(a is not None and a > 0 and b == -1 and
                      (i != r[21] or r[21] == group) and level < 6
                      for i, (a, b) in enumerate(zip(counters, r[22])))
        points = (50-5*level)*gold + 5*silver + (100+20*level)*bonuses
        stage = stages[min(5, level)]
        stage["points"] += points
        stage["gold"] += gold
        stage["silver"] += silver
        stage["bonuses"] += bonuses
        score += points
        assert score == r[11], f"Score mismatch at tick {n}: {score} vs {r[11]}"
        old, counters, group = current, r[22], r[21]
    assert score == trace[-1][11]
    summary = {key: sum(s[key] for s in stages) for key in ("gold", "silver", "bonuses")}
    return dict(summary, coins=summary["gold"]+summary["silver"], by_stage=stages)


def summarize(trace):
    return {
        "stages": sorted({r[2]+1 for r in trace if r[0] == 21 and r[2] < 6}),
        "frames": len(trace),
        "jumps": sum(r[1] == "run" and r[27] == 1 for r in trace),
        "shots": sum(r[1] == "jump" and r[27] == 1 for r in trace),
        "catches": sum(b[1] == "rope" and a[1] != "rope" for a, b in zip(trace, trace[1:])),
        "final_score": trace[-1][11],
        "timeline_frame": trace[-1][0],
        "scroll_pixels": trace[-1][4],
        **audit(trace),
    }


def verify(browser, url, folder, video=False):
    folder.mkdir(parents=True, exist_ok=True)
    size = {"width": 1080, "height": 720}
    recording = dict(record_video_dir=folder, record_video_size=size) if video else {}
    page = browser.new_page(viewport=size, **recording)
    errors = []
    page.on("pageerror", lambda ex: errors.append(str(ex)))
    page.add_init_script("""
        window.logFrames = [];
        addEventListener('gogun:frame', e => {
            if (logFrames.at(-1)?.[0] !== 40) logFrames.push(e.detail);
        });
    """)
    page.goto(url)
    page.wait_for_function("logFrames.some(row=>row[0]===21)", timeout=30000)
    rate = float(page.locator("#rate").input_value())
    page.wait_for_selector("#status:is([data-state=clear],[data-state=error])", timeout=max(420000, 360000/rate))
    page.wait_for_timeout(1800)
    page.screenshot(path=str(folder / "result.png"))
    trace = json.loads(page.evaluate("JSON.stringify(logFrames)"))
    with gzip.open(folder / "frames.json.gz", "wt", encoding="utf8") as f:
        json.dump(trace, f, separators=(",", ":"))

    def payload(name):
        response = page.request.get(urljoin(url, name))
        assert response.ok, (response.status, name)
        data = response.body()
        if data[:2] == b"\x1f\x8b":
            data = gzip.decompress(data)
        return data

    def digest(name):
        return hashlib.sha256(payload(name)).hexdigest()

    version = page.locator("body").get_attribute("data-mode")
    summary = {
        "version": version,
        "game_sha256": digest("Gogun.en.swf"),
        "weights_sha256": digest("v1-weights.json" if version == "v1" else "weights.json.gz"),
        "playback_rate": rate,
        "errors": errors,
        **summarize(trace),
    }
    (folder / "result.json").write_text(json.dumps(summary, indent=2)+"\n")
    print(json.dumps(summary, indent=2), flush=True)
    shown = [int(page.locator("#"+key).inner_text().replace(",", ""))
             for key in ("score", "total", "gold", "silver", "bonuses")]
    assert not errors
    local_weights = Path(__file__).resolve().parents[1] / "models" / version / "weights.json"
    assert hashlib.sha256(local_weights.read_bytes()).hexdigest() == summary["weights_sha256"]
    if version == "v2":
        packed = payload("parameters.bin.gz")
        length = int.from_bytes(packed[:4], "little")
        assert json.loads(packed[4:4+length])["sha256"] == summary["weights_sha256"]
    assert shown == [summary[k] for k in ("final_score", "coins", "gold", "silver", "bonuses")]
    assert summary["stages"] == [1, 2, 3, 4, 5, 6]
    assert summary["timeline_frame"] == 40 and trace[-1][5] == 0
    assert all(b[4] == a[4]+a[5] for a, b in zip(trace, trace[1:])
               if a[0] == 21 and b[0] == 21 and a[10])
    assert any(r[0] == 1 and r[26] == 1 for r in trace)
    page.close()


if __name__ == "__main__":
    from playwright.sync_api import sync_playwright
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8076/?mode=v2&rate=6")
    parser.add_argument("--out", type=Path, default=Path("verification"))
    parser.add_argument("--video", action="store_true", help="Also capture a silent WebM")
    args = parser.parse_args()
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel="chrome", headless=True)
        try:
            verify(b, args.url, args.out, args.video)
        finally:
            b.close()
