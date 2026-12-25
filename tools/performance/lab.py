#!/usr/bin/env python3
"""Measure the scenes of the running Lab on a real graphics card, and take their pictures.

  pip install playwright pyyaml
  npm run dev -- --port 5210 --strictPort
  python tools/performance/lab.py LABEL --round 3            every scene, view and quality in cases.yaml
  python tools/performance/lab.py LABEL --round 3 --scenes azure-lake --views laptop --qualities high

LABEL names the machine and card, such as rtx5050 or iris-xe. Results go to docs/performance/round-N/LABEL.
Every scene gets a browser of its own, so that no shader is ready from the scene before."""
import argparse, base64, json, pathlib, statistics, subprocess, sys, time
import yaml
from playwright.sync_api import Error, sync_playwright

HERE = pathlib.Path(__file__).parent
OUT = HERE.parent.parent / 'docs' / 'performance'
SOFTWARE = ('swiftshader', 'llvmpipe', 'basic render')

OPEN = """async (key) => {
  const lab = window.stoneLab, started = performance.now();
  document.querySelector(`[data-preset="${key}"]`).click();
  await new Promise((done) => setTimeout(done, 100));
  while (!lab.settled) await new Promise((done) => setTimeout(done, 50));
  return performance.now() - started;
}"""

QUALITY = """async (level) => {
  const lab = window.stoneLab;
  lab.state.update('surface', (draft) => { draft.surface.quality = level; draft.surface.figure = false; });
  await new Promise((done) => setTimeout(done, 300));
  while (!lab.settled) await new Promise((done) => setTimeout(done, 50));
}"""

# Every variant is drawn in turn, round after round, so that a clock that rises or falls is shared by all.
MEASURE = """async ({ width, height, ratio, without, warmup, counted, rounds }) => {
  const r = window.stoneLab.renderer, gl = r.renderer.getContext();
  r.renderer.setAnimationLoop(null);
  r.renderer.setPixelRatio(ratio);
  r.renderer.setSize(width, height, false);
  r.camera.aspect = width / height;
  r.camera.updateProjectionMatrix();
  const shown = (o) => Object.fromEntries(Object.entries(o).filter(([, part]) => part).map(([name, part]) => [name, part.visible]));
  const parts = { crystals: r.cave.crystals.group, water: r.cave.water, rocks: r.stoneGroup, floor: r.floor.mesh, powder: r.powder.mesh, falls: r.falls.mesh };
  const usual = { shown: shown(parts), steps: r.cave.uniforms.uIceSteps.value, mirror: r.cave.mirrorShare, post: r.post, shadow: r.sun.castShadow };
  const restore = () => {
    for (const [name, visible] of Object.entries(usual.shown)) parts[name].visible = visible;
    r.cave.uniforms.uIceSteps.value = usual.steps;
    r.cave.mirrorShare = usual.mirror;
    r.cave.setMirror();
    r.post = usual.post;
    r.sun.castShadow = usual.shadow;
  };
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const own = r.gpuTimer;
  r.gpuTimer = { supported: false, begin() {}, end() {} };
  const pixel = new Uint8Array(4), pause = () => new Promise((done) => setTimeout(done, 0));
  const frame = async () => {
    const query = timer && gl.createQuery();
    if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    const started = performance.now();
    r.tick();
    const cpu = performance.now() - started;
    if (query) gl.endQuery(timer.TIME_ELAPSED_EXT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const whole = performance.now() - started;
    if (!query) return { cpu, whole };
    while (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) await pause();
    const gpu = gl.getParameter(timer.GPU_DISJOINT_EXT) ? undefined : gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
    gl.deleteQuery(query);
    return { cpu, whole, gpu };
  };
  const first = await frame();
  const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const found = {};
  for (let round = 0; round < rounds; round += 1) {
    for (const [name, code] of [['whole scene', ''], ...Object.entries(without)]) {
      restore();
      new Function('r', code)(r);
      for (let index = 0; index < warmup; index += 1) await frame();
      const samples = [];
      for (let index = 0; index < counted; index += 1) samples.push(await frame());
      const gpu = samples.map((sample) => sample.gpu).filter((value) => value !== undefined);
      const { calls, triangles } = r.renderer.info.render;
      (found[name] ??= []).push({
        gpu: gpu.length ? middle(gpu) : null, gpu95: gpu.length ? [...gpu].sort((a, b) => a - b)[Math.floor(gpu.length * 0.95)] : null,
        cpu: middle(samples.map((sample) => sample.cpu)), whole: middle(samples.map((sample) => sample.whole)), calls, triangles
      });
      await pause();
    }
  }
  restore();
  r.tick();
  const picture = r.renderer.domElement.toDataURL('image/jpeg', 0.88);
  r.gpuTimer = own;
  return { firstFrameMs: first.whole, found, picture, memory: { ...r.renderer.info.memory } };
}"""

WALK = """async ({ seconds, hitchMs }) => {
  const lab = window.stoneLab, r = lab.renderer;
  document.querySelector('[data-mode=walk]').click();
  while (!lab.walk || !lab.settled) await new Promise((done) => setTimeout(done, 100));
  await new Promise((done) => setTimeout(done, 2500));
  const samples = [], before = r.frameListener;
  r.frameListener = (sample) => samples.push([sample.frameMs, sample.updateMs, sample.cpuMs, r.governor.scale]);
  const started = performance.now();
  while (performance.now() - started < seconds * 1000) {
    lab.walk.mode.steer(Math.sin((performance.now() - started) / 2600) * 0.7, 1, true);
    await new Promise((done) => setTimeout(done, 60));
  }
  lab.walk.mode.steer(0, 0, false);
  r.frameListener = before;
  const share = (column, at) => { const list = samples.map((sample) => sample[column]).sort((a, b) => a - b); return list[Math.min(list.length - 1, Math.floor(list.length * at))]; };
  r.tick();
  return {
    frames: samples.length, frame50: share(0, 0.5), frame95: share(0, 0.95), frame99: share(0, 0.99), longest: share(0, 1),
    hitches: samples.filter(([frame]) => frame > hitchMs).length, update50: share(1, 0.5), update99: share(1, 0.99), updateMost: share(1, 1), cpu99: share(2, 0.99),
    leastScale: Math.min(...samples.map((sample) => sample[3])), picture: r.renderer.domElement.toDataURL('image/jpeg', 0.88)
  };
}"""

def save(path, picture):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(base64.b64decode(picture.split(',')[1]))

def number(value, digits=2):
    return '—' if value is None else f'{value:.{digits}f}'

def report(folder, results):
    lines = [f'# {results["label"]}', '', f'`{results["card"]}`, {results["browser"]}, commit `{results["commit"]}`, {results["when"]}.', '',
             'GPU times are medians in milliseconds; *spread* is the difference between the rounds. A saving is what the frame loses when that part is taken away.']
    for scene, cases in results['scenes'].items():
        lines += ['', f'## {scene}', '', '| View | Quality | GPU | p95 | Spread | CPU | Triangles | Calls | Opened s | First frame ms | Savings |', '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|']
        for case in cases:
            whole = case['parts']['whole scene']
            savings = ', '.join(f'{name} {number(part["saves"])}' for name, part in case['parts'].items() if name != 'whole scene')
            lines.append(f'| {case["view"]} | {case["quality"]} | {number(whole["gpu"])} | {number(whole["gpu95"])} | {number(whole["spread"])} | {number(whole["cpu"])} | {whole["triangles"]:,} | {whole["calls"]} | {number(case["openedMs"] / 1000, 1)} | {number(case["firstFrameMs"], 0)} | {savings} |')
    if results['walks']:
        lines += ['', '## Walking', '', '| Scene | View | Frames | p50 | p95 | p99 | Longest | Hitches | Update p99 | Update longest | Least resolution |', '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
        for walk in results['walks']:
            lines.append(f'| {walk["scene"]} | {walk["view"]} | {walk["frames"]} | ' + ' | '.join(number(walk[key], 1) for key in ('frame50', 'frame95', 'frame99', 'longest')) + f' | {walk["hitches"]} | {number(walk["update99"], 1)} | {number(walk["updateMost"], 1)} | {number(walk["leastScale"])} |')
    if results['errors']:
        lines += ['', '## Errors', ''] + [f'- `{scene}`: {error}' for scene, error in results['errors']]
    (folder / 'results.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    (folder / 'results.json').write_text(json.dumps(results, indent=1), encoding='utf-8')

def main():
    cases = yaml.safe_load((HERE / 'cases.yaml').read_text(encoding='utf-8'))
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('label')
    parser.add_argument('--round', type=int, required=True, help='number of the round, which names the folder of the results')
    parser.add_argument('--port', default='5210')
    parser.add_argument('--scenes', nargs='*', default=list(cases['scenes']))
    parser.add_argument('--walks', nargs='*', default=cases['walks'])
    parser.add_argument('--views', nargs='*', default=list(cases['views']))
    parser.add_argument('--qualities', nargs='*', default=cases['qualities'])
    parser.add_argument('--channel', default='chrome', help='browser to use; "" takes the one of Playwright')
    parser.add_argument('--arg', action='append', default=[], help='flag for the browser, such as --arg=--force_low_power_gpu')
    parser.add_argument('--headless', action='store_true')
    parser.add_argument('--software', action='store_true', help='go on without a graphics card, to try the script; the times mean nothing')
    given = parser.parse_args()
    folder = OUT / f'round-{given.round}' / given.label
    folder.mkdir(parents=True, exist_ok=True)
    commit = subprocess.run(['git', 'rev-parse', '--short', 'HEAD'], capture_output=True, text=True, cwd=HERE).stdout.strip()
    results = {'label': given.label, 'commit': commit, 'when': time.strftime('%Y-%m-%d'), 'card': '', 'browser': '', 'scenes': {}, 'walks': [], 'errors': []}
    with sync_playwright() as playwright:
        def lab(scene, view, act):
            size = cases['views'][view]
            browser = playwright.chromium.launch(channel=given.channel or None, headless=given.headless, args=['--ignore-gpu-blocklist', '--disable-gpu-shader-disk-cache', *given.arg])
            try:
                page = browser.new_page(viewport={'width': size['width'], 'height': size['height']}, device_scale_factor=size['ratio'])
                page.set_default_timeout(900000)
                page.on('pageerror', lambda error: results['errors'].append((scene, str(error)[:400])))
                page.on('console', lambda message: results['errors'].append((scene, message.text[:400])) if message.type == 'error' else None)
                page.goto(f'http://localhost:{given.port}/')
                page.wait_for_function('window.stoneLab')
                card = page.evaluate("() => { const gl = window.stoneLab.renderer.renderer.getContext(), told = gl.getExtension('WEBGL_debug_renderer_info'); return gl.getParameter(told ? told.UNMASKED_RENDERER_WEBGL : gl.RENDERER); }")
                if any(name in card.lower() for name in SOFTWARE) and not given.software:
                    sys.exit(f'No graphics card in use: {card}')
                results['card'], results['browser'] = card, f'{browser.browser_type.name} {browser.version}'
                act(page, size)
            except Error as error:
                results['errors'].append((scene, str(error)[:400]))
                print(scene, view, 'failed:', str(error)[:200], flush=True)
            finally:
                browser.close()
            report(folder, results)

        for scene in given.scenes:
            parts = {name: cases['without'][name] for name in cases['kinds'][cases['scenes'][scene]]}
            for view in given.views:
                def act(page, size):
                    opened = page.evaluate(OPEN, scene)
                    for quality in given.qualities:
                        page.evaluate(QUALITY, quality)
                        got = page.evaluate(MEASURE, {**size, **cases['frames'], 'without': parts})
                        save(folder / 'pictures' / f'{scene}-{view}-{quality}.jpg', got['picture'])
                        found = {}
                        for name, rounds in got['found'].items():
                            times = [one['gpu'] for one in rounds if one['gpu'] is not None]
                            found[name] = {**rounds[-1], 'gpu': statistics.median(times) if times else None, 'spread': max(times) - min(times) if times else None,
                                           'gpu95': statistics.median([one['gpu95'] for one in rounds]) if times else None}
                        whole = found['whole scene']['gpu']
                        for part in found.values():
                            part['saves'] = None if whole is None or part['gpu'] is None else whole - part['gpu']
                        results['scenes'].setdefault(scene, []).append({'view': view, 'quality': quality, 'openedMs': opened, 'firstFrameMs': got['firstFrameMs'], 'memory': got['memory'], 'parts': found})
                        print(scene, view, quality, number(whole), 'ms', flush=True)
                lab(scene, view, act)
        for scene in given.walks:
            for view in given.views:
                def act(page, size):
                    page.evaluate(OPEN, scene)
                    got = page.evaluate(WALK, cases['walk'])
                    save(folder / 'pictures' / f'{scene}-{view}-walk.jpg', got.pop('picture'))
                    results['walks'].append({'scene': scene, 'view': view, **got})
                    print('walk', scene, view, number(got['frame95']), 'ms at p95,', got['hitches'], 'hitches', flush=True)
                lab(scene, view, act)
    print('Written to', folder)

main()
