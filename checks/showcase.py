"""Exercise the built website on a path prefix in Chrome. Run after npm run build."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import argparse
import threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "/portfolio/gogun/"


class Site(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      ".mjs": "text/javascript", ".wasm": "application/wasm",
                      ".gz": "application/gzip", ".swf": "application/x-shockwave-flash"}

    def do_GET(self):
        if not self.path.startswith(PREFIX):
            return self.send_error(404)
        self.path = "/" + self.path[len(PREFIX):]
        super().do_GET()

    def log_message(self, *_):
        pass


def check(browser, url, out):
    failures = []
    offsite = []

    def make_page(width, height, touch=False):
        p = browser.new_page(viewport={"width": width, "height": height}, has_touch=touch)
        p.set_default_timeout(18000)
        p.on("pageerror", lambda error: failures.append(str(error)))
        p.on("console", lambda msg: failures.append(msg.text) if msg.type == "error" else None)
        p.on("request", lambda r: offsite.append(r.url) if r.url.startswith("http") and not r.url.startswith(url) else None)
        p.add_init_script("""
        window.sample = {tick:0, states:[], modes:[]};
        window.addEventListener("gogun:frame", e => {
          const s = window.sample, r = e.detail;
          s.tick++; s.frame=r[0]; s.input=r[27]; s.mode=document.body.dataset.mode;
          if (s.states.at(-1)!==r[1]) s.states.push(r[1]);
          if (s.modes.at(-1)!==s.mode) s.modes.push(s.mode);
        });
        """)
        return p

    def capture(p, name):
        if out:
            p.screenshot(path=out / (name + ".png"), full_page=True)

    def at(p, x, y, touch=False):
        r = p.locator(".screen").bounding_box()
        args = (r["x"] + r["width"] * x / 640, r["y"] + r["height"] * y / 480)
        if touch:
            p.touchscreen.tap(*args)
        else:
            p.mouse.click(*args, delay=80)

    def wait_mode(p, mode, frame=21):
        p.wait_for_function(f"sample.frame==={frame} && sample.mode==='{mode}'")
        p.wait_for_timeout(120)
        assert p.locator("ruffle-player").count() == 1

    def step(p, button):
        count = p.evaluate("sample.tick")
        p.click(button)
        p.wait_for_function("count => sample.tick > count", arg=count)
        p.wait_for_timeout(170)
        assert p.evaluate("sample.tick") == count + 1
        assert p.inner_text("#status") == "Paused"
        assert int(p.inner_text("#out")) == p.evaluate("sample.input")

    def check_default(p):
        seen = []
        p.on("request", lambda r: seen.append(r.url))
        p.goto(url)
        wait_mode(p, "user", 1)
        assert p.get_attribute("[data-play=user]", "aria-pressed") == "true"
        assert p.locator("#model").is_hidden() and p.locator("#manual").is_visible()
        assert p.inner_text("#status") == "Ready" and p.inner_text("#pause") == "Start"
        assert p.input_value("#rate") == "1"
        assert not any(uri.endswith(("parameters.bin.gz", "weights.json.gz", "v1-weights.json")) for uri in seen)
        assert not any(uri.endswith(("network.mjs", "model.mjs", "circuit.mjs")) for uri in seen)
        assert p.get_attribute(".source", "href") == "https://github.com/jun0101oo/gogun"
        assert p.get_attribute('meta[name="twitter:card"]', "content") == "summary_large_image"
        assert p.get_attribute('meta[property="og:image"]', "content") == "https://gogun.run/preview.png"
        return seen

    p = make_page(1280, 800)
    check_default(p)
    capture(p, "default")
    p.goto(url + "?mode=v2")
    wait_mode(p, "v2")
    p.wait_for_function("sample.tick>78")
    capture(p, "overview")
    p.click("#guide")
    p.wait_for_timeout(130)
    before = p.evaluate("sample.tick")
    assert p.inner_text("#status") == "Paused"
    assert "Mouse up" in p.inner_text("#exampleOut")
    p.locator("#exampleBits button").nth(1).click()
    assert "Mouse down" in p.inner_text("#exampleOut")
    capture(p, "guide")
    assert p.evaluate("sample.tick") == before
    p.keyboard.press("Escape")
    p.wait_for_function("tick=>sample.tick>tick", arg=before)
    p.click("#guide")
    p.click("#geometry summary")
    p.click("#traceRoof")
    p.wait_for_selector("#scope[open]")
    assert "pastHeel1" in p.locator("#neuron option:checked").text_content()
    assert p.locator("#weights tbody tr").count() == 2
    step(p, "#advance")
    capture(p, "roof")
    p.keyboard.press("Escape")
    p.click("#pause")
    p.select_option("#rate", "6")
    p.click("#pause")
    step(p, "#step")
    p.click("#inspect")
    assert "18,753" in p.inner_text("#architecture")
    assert p.locator("#weights tbody tr").count() == 5
    capture(p, "network")
    step(p, "#advance")
    p.click("#unitView")
    step(p, "#advance")
    capture(p, "neuron")
    p.locator("#weights tbody button").nth(1).click()
    assert "pull" in p.locator("#neuron option:checked").text_content()
    assert p.locator("#weights tbody tr").count() == 3
    p.click("#mouseUnit")
    p.click("#layersView")
    p.keyboard.press("Escape")
    for width in [320, 360, 390, 430, 520, 575, 720, 768, 890, 891, 951, 980, 1024, 1080, 1280, 1440]:
        p.set_viewport_size({"width": width, "height": 850})
        p.wait_for_timeout(55)
        info = p.evaluate("""() => {
          const box=s=>document.querySelector(s).getBoundingClientRect();
          return [document.documentElement.scrollWidth, box('#network').height,
           box('#mouseMath').bottom-box('.readout').bottom, box('#game').width/box('#game').height];
        }""")
        assert info[0] <= width and info[1] >= 85 and info[2] < 1 and abs(info[3]-4/3) < .01, (width, info)
    p.click("#pause")
    p.click("[data-play=v1]")
    wait_mode(p, "v1")
    p.click("#inspect")
    assert "1,132" in p.inner_text("#architecture")
    p.click("#advance")
    p.wait_for_selector("#status[data-state=paused]")
    step(p, "#advance")
    capture(p, "v1")
    p.keyboard.press("Escape")
    p.click("[data-play=user]")
    wait_mode(p, "user", 1)
    assert p.input_value("#rate") == "1"
    assert p.locator("#model").is_hidden() and p.locator("#manual").is_visible()
    capture(p, "user")
    at(p, 517, 369)
    wait_mode(p, "user", 11)
    p.wait_for_timeout(1750)
    capture(p, "help")
    p.click("#pause")
    wait_mode(p, "user")
    p.keyboard.press("Space")
    p.wait_for_function("sample.states.includes('jump')")
    p.keyboard.down("Space")
    p.wait_for_function("sample.states.includes('shoot')")
    p.keyboard.up("Space")
    p.select_option("#rate", "6")
    p.wait_for_selector("#ranking", timeout=25000)
    p.click("#ranking")
    assert p.locator("#bests tr").count() == 3
    capture(p, "scores")
    p.keyboard.press("Escape")
    p.click("#pause")
    wait_mode(p, "user")
    p.wait_for_function("document.querySelector('#status').textContent==='Playing'")
    p.click("[data-play=v2]")
    wait_mode(p, "v2")
    assert p.input_value("#rate") == "6"
    assert p.evaluate("sample.modes") == ["v2", "v1", "user", "v2"]
    p.click("#restart")
    p.wait_for_function("document.querySelector('#status').textContent==='Playing'")
    p.click("#mute")
    assert p.get_attribute("#mute", "aria-pressed") == "false"
    p.click("#mute")
    p.close()
    print("Desktop, mode switches, keyboard, pause, step, tutorial, scores and responsive layout passed", flush=True)

    p = make_page(390, 844, True)
    seen = check_default(p)
    capture(p, "mobile-title")
    at(p, 415, 370, True)
    wait_mode(p, "user")
    p.locator("#playfield").tap()
    p.wait_for_function("sample.states.includes('jump')")
    capture(p, "mobile-jump")
    assert not any(uri.endswith(("parameters.bin.gz", "weights.json.gz", "v1-weights.json")) for uri in seen)
    p.locator("[data-play=v2]").tap()
    wait_mode(p, "v2")
    p.wait_for_function("parseInt(document.querySelector('#tick').textContent.split(' ')[1])>55")
    capture(p, "mobile")
    p.locator("#mouseMath").tap()
    p.click("#freeze")
    step(p, "#advance")
    capture(p, "mobile-unit")
    assert p.evaluate("document.querySelector('#scope').scrollWidth<=document.querySelector('#scope').clientWidth")
    p.keyboard.press("Escape")
    for w, h in [(568, 320), (667, 375), (740, 360), (844, 390), (932, 430)]:
        p.set_viewport_size({"width": w, "height": h})
        p.wait_for_function("w => document.documentElement.clientWidth === w", arg=w)
        info = p.evaluate("""() => {
          const box = selector => document.querySelector(selector).getBoundingClientRect();
          return [document.documentElement.scrollWidth, box(".controls").bottom, box("#game").top,
            box("#game").width / box("#game").height, box(".source").right, box(".switch").bottom,
            box(".readout").top, box("#network").height, box("#mouseMath").bottom-box(".readout").bottom];
        }""")
        assert info[0] <= w and info[1] <= h and info[2] >= 0 and abs(info[3]-4/3)<.01, (w,h,info)
        assert info[4] <= w and info[5] <= info[6] and info[7] >= 80 and info[8] <= 0, (w,h,info)
        if w == 844: capture(p, "landscape")
    p.locator("[data-play=user]").tap()
    wait_mode(p, "user", 1)
    p.locator("#pause").tap()
    wait_mode(p, "user")
    p.locator("#playfield").tap()
    p.wait_for_function("sample.states.at(-1)==='jump'")
    p.close()
    print("Touch input, mobile inspection and on-demand AI loading passed", flush=True)
    assert not failures, failures
    assert not offsite, offsite
    print("No script errors or external requests")


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--screens", type=Path)
    args.add_argument("--site", default=ROOT / "dist", type=Path)
    opts = args.parse_args()
    if opts.screens:
        opts.screens.mkdir(parents=True, exist_ok=True)
    assert (opts.site / "index.html").is_file(), "Build the static files first"
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Site, directory=str(opts.site))) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome", headless=True)
            try:
                check(browser, f"http://127.0.0.1:{server.server_port}{PREFIX}", opts.screens)
            finally:
                browser.close()
                server.shutdown()
