#!/usr/bin/env python3
"""Measure the scenes of the running Lab on a real graphics card, and take their pictures.

  pip install playwright pyyaml
  npm run dev -- --port 5210 --strictPort
  python tools/performance/lab.py LABEL --round 3            every scene, view and quality in cases.yaml
  python tools/performance/lab.py LABEL --round 3 --scenes azure-lake --views laptop --qualities high
  python tools/performance/lab.py LABEL --round 3 --scenes --walks --cold winter-camp --starts 5
  python tools/performance/lab.py LABEL --round 3 --against rtx5050-base     compare two runs that are there

LABEL names the machine and card, such as rtx5050 or iris-xe. Results go to docs/performance/round-N/LABEL.
Every scene gets a browser of its own, so that no shader is ready from the scene before.
Four things are measured, and never mixed:
  fixed    frames of one size drawn by hand with a readback, to compare the parts of a scene
  loop     the Lab's own loop at rest and while the camera is dragged, without a readback
  walks    the same loop while someone walks
  opens    cold starts in a fresh profile, and going back to a scene in the same session"""
import argparse, base64, hashlib, json, pathlib, platform, shutil, subprocess, sys, time
import yaml
from playwright.sync_api import Error, sync_playwright
from stats import busy, compare, conclusive, median, summarise, summarise_loop, valid

HERE = pathlib.Path(__file__).parent
OUT = HERE.parent.parent / 'docs' / 'performance'
SOFTWARE = ('swiftshader', 'llvmpipe', 'basic render')
WHOLE = 'whole scene'

def said(*command):
    """What a program prints, or nothing where it is not there."""
    found = shutil.which(command[0])
    if found is None:
        return ''
    ran = subprocess.run([found, *command[1:]], capture_output=True, text=True, errors='replace', cwd=HERE)
    return ran.stdout.strip() if ran.returncode == 0 else ''

def machine():
    """The computer, without anything that names its owner."""
    power = said('powercfg', '/getactivescheme') if sys.platform == 'win32' else ''
    return {
        'os': platform.platform(), 'cpu': platform.processor(), 'power': next((word for word in power.split() if word.count('-') == 4), None),
        'nvidia': said('nvidia-smi', '--query-gpu=name,driver_version', '--format=csv,noheader') or None}

def speed():
    """Milliseconds that a fixed piece of work takes; it grows when something else keeps the processor busy."""
    took = []
    for _ in range(3):
        started = time.perf_counter()
        sum(value * value for value in range(1_500_000))
        took.append((time.perf_counter() - started) * 1000)
    return round(median(took), 1)

def save(path, picture):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(base64.b64decode(picture.split(',')[1]))

def known(inputs):
    """The inputs of a run, with the project by its content."""
    return {**inputs, 'project': hashlib.sha256(inputs['project'].encode()).hexdigest()[:16]}

def number(value, digits=2):
    return '—' if value is None else f'{value:.{digits}f}'

def row(*cells):
    return '| ' + ' | '.join(str(cell) for cell in cells) + ' |'

def table(names, rows):
    return ['', row(*names), row(*('---' if index < 2 else '---:' for index in range(len(names)))), *rows]

def loop_row(scene, name, loop):
    return row(scene, name, loop['frames'], *(number(loop['interval'][key], 1) for key in ('p50', 'p95', 'p99', 'most')), loop['hitches'],
               number(loop['gpu']['p50']), number(loop['gpu']['p95']), loop['gpuSamples'], number(loop['update']['p99'], 1), number(loop['update']['most'], 1), number(loop['submit']['p95'], 1),
               number(loop['scale']['least']), f'{loop["scale"]["full"]:.0%}', f'{loop["shadowFrames"]:.0%}', ' '.join(loop['buffers']))

LOOP = ('Scene', 'What', 'Frames', 'p50', 'p95', 'p99', 'Longest', 'Hitches', 'GPU p50', 'GPU p95', 'GPU samples', 'Update p99', 'Update longest', 'Submit p95', 'Least scale', 'At full scale', 'Frames with shadows', 'Buffers')

def spans(opened, draft):
    """How long each stage of an opening took in all; stages of one request may overlap those of another."""
    total = {}
    for stage in opened['stages']:
        if stage['draft'] == draft:
            total[stage['stage']] = total.get(stage['stage'], 0) + stage['to'] - stage['from']
    return ', '.join(f'{name} {number(length / 1000, 2)}' for name, length in total.items())

def report(folder, results):
    state = 'complete' if not results['problems'] else '**inconclusive**'
    lines = [f'# {results["label"]}', '', f'`{results["card"]}`, {results["browser"]}{", headless" if results["headless"] else ""}, commit `{results["commit"]}`{" with changes" if results["dirty"] else ""}, {results["when"]}. The run is {state}.', '',
             'Times are in milliseconds unless they say otherwise. A dash is a time that was not measured.']
    if results['scenes']:
        lines += ['', '## Fixed size', '', 'Frames drawn by hand with a readback, outside the loop of the Lab. GPU is the median of the round medians; p95 and p99 are nearest ranks of all valid samples; *spread* is the difference between the rounds. A saving is what the frame loses when that part is taken away; savings overlap and must not be added.']
        for scene, cases in results['scenes'].items():
            lines += ['', f'### {scene}'] + table(('View', 'Quality', 'GPU', 'p95', 'p99', 'Spread', 'Samples', 'CPU', 'Triangles', 'Calls', 'First frame after the switch', 'Savings'), [
                row(case['view'], case['quality'], *(number(case['parts'][WHOLE][key]) for key in ('gpu', 'gpu95', 'gpu99', 'spread')), f'{case["parts"][WHOLE]["samples"]} of {case["parts"][WHOLE]["asked"]}',
                    number(case['parts'][WHOLE]['cpu']), f'{case["parts"][WHOLE]["triangles"]:,}', case['parts'][WHOLE]['calls'], number(case['firstFrameAfterSwitchMs'], 0),
                    ', '.join(f'{name} {number(part["saves"])}' for name, part in case['parts'].items() if name != WHOLE)) for case in cases])
    if results['loops']:
        lines += ['', '## The running loop', '', 'The loop of the Lab with its governor, idling and shadow cadence, without a readback. At rest it may leave out frames on purpose.'] + table(LOOP, [
            loop_row(f'{one["scene"]} ({one["view"]} {one["quality"]})', name, one[name]) for one in results['loops'] for name in ('rest', 'turn')])
    if results['walks']:
        lines += ['', '## Walking'] + table(LOOP, [loop_row(f'{one["scene"]} ({one["view"]})', 'walk', one['walk']) for one in results['walks']])
    if results['opens']:
        lines += ['', '## Opening', '', 'Seconds from the choice of a preset. *Cold* is a fresh profile without a shader cache on disk, *again* a scene that the same session has shown before. Stages may overlap and need not add up.'] + table(
            ('Scene', 'Start', 'Page ready', 'Rough scene', 'Finished scene', 'Settled', 'Stages of the rough scene', 'Stages of the finished scene'), [
                row(one['scene'], one['start'], number(one['readyMs'] and one['readyMs'] / 1000, 1), *(number(one[key] and one[key] / 1000, 1) for key in ('draftMs', 'fullMs', 'settledMs')), spans(one, True), spans(one, False)) for one in results['opens']])
        kinds = sorted({(one['scene'], one['start']) for one in results['opens']})
        lines += table(('Median', 'Start', 'Runs', 'Finished scene', 'Settled', 'Fastest to slowest'), [
            row(scene, start, len(runs), number(median(valid([one['fullMs'] for one in runs])) / 1000, 2), number(median([one['settledMs'] for one in runs]) / 1000, 2), f'{number(min(one["settledMs"] for one in runs) / 1000, 2)} to {number(max(one["settledMs"] for one in runs) / 1000, 2)}')
            for scene, start in kinds for runs in [[one for one in results['opens'] if (one['scene'], one['start']) == (scene, start)]]])
    if results['problems']:
        lines += ['', '## Why it is inconclusive', ''] + [f'- `{scene}`: {problem}' for scene, problem in results['problems']]
    (folder / 'results.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    (folder / 'results.json').write_text(json.dumps(results, separators=(',', ':')), encoding='utf-8')

def against(folder, base):
    """Compare the fixed-size times of two runs that were made with the same inputs."""
    after, before = (json.loads((path / 'results.json').read_text(encoding='utf-8')) for path in (folder, base))
    rows = []
    for scene, cases in after['scenes'].items():
        for case in cases:
            same = next((one for one in before['scenes'].get(scene, []) if (one['view'], one['quality']) == (case['view'], case['quality'])), None)
            if same is None:
                continue
            told = compare(same['parts'][WHOLE], case['parts'][WHOLE])
            differ = [key for key in case['inputs'] if case['inputs'][key] != same['inputs'][key]]
            verdict = f'not comparable: {", ".join(differ)} differ' if differ else told['verdict']
            rows.append(row(scene, f'{case["view"]} {case["quality"]}', number(same['parts'][WHOLE]['gpu']), number(case['parts'][WHOLE]['gpu']), number(told['change']), '—' if told['share'] is None else f'{told["share"]:+.1%}', number(told['noise']), verdict))
    lines = [f'# {after["label"]} against {before["label"]}', '', f'Commits `{after["commit"]}` and `{before["commit"]}`. GPU times of the whole scene at a fixed size, in milliseconds.'] + table(('Scene', 'Case', 'Before', 'After', 'Change', 'Share', 'Spread', 'Verdict'), rows)
    (folder / f'against-{before["label"]}.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print('\n'.join(lines))

def main():
    cases = yaml.safe_load((HERE / 'cases.yaml').read_text(encoding='utf-8'))
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('label')
    parser.add_argument('--round', type=int, required=True, help='number of the round, which names the folder of the results')
    parser.add_argument('--port', default='5210')
    parser.add_argument('--scenes', nargs='*', default=list(cases['scenes']))
    parser.add_argument('--walks', nargs='*', default=cases['walks'])
    parser.add_argument('--cold', nargs='*', default=[], help='scenes to open in a fresh profile, --starts times each')
    parser.add_argument('--starts', type=int, default=cases['opening']['starts'])
    parser.add_argument('--revisits', nargs='*', default=[], help='scenes to go to and fro between in one session, in this order')
    parser.add_argument('--views', nargs='*', default=list(cases['views']))
    parser.add_argument('--qualities', nargs='*', default=cases['qualities'])
    parser.add_argument('--against', metavar='LABEL', help='only compare the results of LABEL with those of another run in the same round')
    parser.add_argument('--channel', default='chrome', help='browser to use; "" takes the one of Playwright')
    parser.add_argument('--arg', action='append', default=[], help='flag for the browser, such as --arg=--force_low_power_gpu')
    parser.add_argument('--headless', action='store_true')
    parser.add_argument('--software', action='store_true', help='go on without a graphics card, to try the script; the times mean nothing')
    given = parser.parse_args()
    folder = OUT / f'round-{given.round}' / given.label
    if given.against:
        against(folder, folder.parent / given.against)
        return
    folder.mkdir(parents=True, exist_ok=True)
    waits, rounds = cases['waits'], cases['frames']['rounds']
    results = {
        'label': given.label, 'commit': said('git', 'rev-parse', '--short', 'HEAD'), 'dirty': said('git', 'status', '--porcelain', '--', '../../src', '../../config', '.') != '', 'when': time.strftime('%Y-%m-%d'),
        'machine': machine(), 'card': '', 'browser': '', 'headless': given.headless, 'flags': given.arg, 'settings': {key: cases[key] for key in ('frames', 'walk', 'loop', 'opening', 'waits')},
        'scenes': {}, 'loops': [], 'walks': [], 'opens': [], 'speeds': [], 'problems': []}

    with sync_playwright() as playwright:
        def lab(scene, view, act):
            before = speed()
            size = cases['views'][view]
            browser = playwright.chromium.launch(channel=given.channel or None, headless=given.headless, args=['--ignore-gpu-blocklist', '--disable-gpu-shader-disk-cache', *given.arg])
            try:
                page = browser.new_page(viewport={'width': size['width'], 'height': size['height']}, device_scale_factor=size['ratio'])
                page.set_default_timeout(waits['pageMs'])
                page.on('pageerror', lambda error: results['problems'].append((scene, str(error)[:400])))
                page.on('console', lambda message: results['problems'].append((scene, message.text[:400])) if message.type == 'error' else None)
                page.goto(f'http://localhost:{given.port}/')
                page.wait_for_function('window.stoneLab')
                ready = page.evaluate('performance.now()')
                page.add_script_tag(path=str(HERE / 'lab-page.js'))
                card = page.evaluate('bench.card()')
                if any(name in card.lower() for name in SOFTWARE) and not given.software:
                    sys.exit(f'No graphics card in use: {card}')
                results['card'], results['browser'] = card, f'{browser.browser_type.name} {browser.version}'
                act(page, size, ready)
            except Error as error:
                results['problems'].append((scene, str(error)[:400]))
                print(scene, view, 'failed:', str(error)[:200], flush=True)
            finally:
                browser.close()
                results['speeds'].append({'scene': scene, 'before': before, 'after': speed()})
            report(folder, results)

        def opened(page, scene, start, ready=None):
            got = {**page.evaluate('([scene, waits]) => bench.open(scene, waits)', [scene, waits]), 'start': start, 'readyMs': ready}
            results['opens'].append(got)
            print('opened', scene, start, number(got['settledMs'] / 1000, 1), 's', flush=True)

        def looped(watched, scene, name):
            found = summarise_loop(watched, cases['walk']['hitchMs'])
            if found is None:
                raise Error(f'The loop drew no frame ({name}).')
            if found['gpuSamples'] == 0:
                results['problems'].append((scene, f'No GPU times from the loop ({name}): {found["lost"]}'))
            return found

        for scene in given.scenes:
            parts = {name: cases['without'][name] for name in cases['kinds'][cases['scenes'][scene]]}
            for view in given.views:
                def act(page, size, ready):
                    opened(page, scene, 'cold', ready)
                    for quality in given.qualities:
                        page.evaluate('([level, waits]) => bench.quality(level, waits)', [quality, waits])
                        got = page.evaluate('(given) => bench.fixed(given)', {**size, **cases['frames'], **waits, 'without': parts})
                        save(folder / 'pictures' / f'{scene}-{view}-{quality}.jpg', got['picture'])
                        found = {name: {**summarise(raw, cases['frames']['leastValid']), 'raw': raw} for name, raw in got['found'].items()}
                        whole = found[WHOLE]['gpu']
                        for name, part in found.items():
                            part['saves'] = None if whole is None or part['gpu'] is None else whole - part['gpu']
                            if not conclusive(part, rounds):
                                results['problems'].append((scene, f'{view} {quality}, {name}: {part["invalidRounds"]} of {rounds} rounds have too few GPU times {part["lost"]}'))
                        results['scenes'].setdefault(scene, []).append({
                            'view': view, 'quality': quality, 'timer': got['timer'], 'inputs': known(got['inputs']), 'firstFrameAfterSwitchMs': got['firstFrameAfterSwitchMs'], 'memory': got['memory'], 'parts': found})
                        ran = page.evaluate('(given) => bench.loop(given)', cases['loop'])
                        results['loops'].append({'scene': scene, 'view': view, 'quality': quality, 'inputs': known(ran['inputs']), **{name: looped(ran[name], scene, name) for name in ('rest', 'turn')}})
                        print(scene, view, quality, number(whole), 'ms at a fixed size,', number(results['loops'][-1]['turn']['interval']['p95'], 1), 'ms at p95 while turning', flush=True)
                lab(scene, view, act)
        for scene in given.walks:
            for view in given.views:
                def act(page, size, ready):
                    opened(page, scene, 'cold', ready)
                    page.evaluate('([level, waits]) => bench.quality(level, waits)', ['high', waits])
                    got = page.evaluate('([walk, waits]) => bench.walk(walk, waits)', [cases['walk'], waits])
                    save(folder / 'pictures' / f'{scene}-{view}-walk.jpg', got['picture'])
                    results['walks'].append({'scene': scene, 'view': view, 'inputs': known(got['inputs']), 'walk': looped(got['walk'], scene, 'walk')})
                    walked = results['walks'][-1]['walk']
                    print('walk', scene, view, number(walked['interval']['p95']), 'ms at p95,', walked['hitches'], 'hitches', flush=True)
                lab(scene, view, act)
        for start in range(given.starts):
            for scene in given.cold:
                lab(scene, given.views[0], lambda page, size, ready: opened(page, scene, 'cold', ready))
        if given.revisits:
            def act(page, size, ready):
                seen = set()
                for turn in range(1 + cases['opening']['revisits']):
                    for scene in given.revisits:
                        opened(page, scene, 'again' if scene in seen else 'first in a session', None)
                        seen.add(scene)
            lab(' and '.join(given.revisits), given.views[0], act)
    for one, usual in busy(results['speeds'], cases['busiest']):
        results['problems'].append((one['scene'], f'The processor was busy with something else: a fixed piece of work took {one["before"]} ms before and {one["after"]} ms after, and {usual} ms at best'))
    asked = len(given.views) * len(given.qualities)
    for scene in given.scenes:
        if len(results['scenes'].get(scene, [])) < asked:
            results['problems'].append((scene, f'{len(results["scenes"].get(scene, []))} of {asked} cases were measured'))
    report(folder, results)
    print('Written to', folder, '- inconclusive' if results['problems'] else '- complete')

if __name__ == '__main__':
    main()
