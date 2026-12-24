#!/usr/bin/env python3
"""Render presets at full size into docs/gallery/<version>, with a page that shows both rock sources side by side.

  gallery.py PORT VERSION [--size 1920x1080] [--only preset ...] [--force]

Needs a running dev server. Pictures that exist are kept unless --force is given,
so an interrupted run carries on where it stopped.
"""
import argparse, base64, io, pathlib, time
import yaml
from PIL import Image
from playwright.sync_api import Error as PlaywrightError, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
SOURCES = {'procedural': 'Fully procedural', 'pieces': 'Scanned & sculpted'}
QUALITY = 84
WINDOW = {'width': 640, 'height': 360}
LOAD_TIMEOUT, SCENE_TIMEOUT = 120_000, 900_000
SCENES_PER_BROWSER = 8
SOFTWARE_GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
SLOW_LOOP = """() => {
  const stage = window.stoneLab.renderer;
  stage.renderer.setPixelRatio(1);
  stage.renderer.setAnimationLoop(null);
  setInterval(() => stage.tick(performance.now()), 1000);
}"""
SHOW = """([preset, kind]) => {
  const { state } = window.stoneLab;
  document.querySelector(`[data-preset="${preset}"]`).click();
  state.update('source', (draft) => { draft.source = { ...draft.source, kind }; });
  state.update('surface', (draft) => { draft.surface.figure = false; draft.surface.quality = 'high'; });
}"""
FRAME = """({ large, small }) => {
  const { renderer, camera } = window.stoneLab.renderer;
  const size = ({ width, height }) => {
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  size(large);
  window.stoneLab.renderer.tick(performance.now());
  window.stoneLab.renderer.tick(performance.now() + 16);
  const picture = renderer.domElement.toDataURL('image/png');
  size(small);
  return picture;
}"""

parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
parser.add_argument('port')
parser.add_argument('version')
parser.add_argument('--size', default='1920x1080')
parser.add_argument('--only', nargs='*')
parser.add_argument('--force', action='store_true')
options = parser.parse_args()
folder = ROOT / 'docs/gallery' / options.version
folder.mkdir(parents=True, exist_ok=True)
worlds = yaml.safe_load((ROOT / 'config/worlds.yaml').read_text())['worlds']


def picture(preset, kind):
    return folder / f'{preset}--{kind}.jpg'


class Stage:
    """One open Lab that shows scene after scene; it waits small and slowly, and draws only the kept frame large."""

    def __init__(self, browser):
        self.view = browser.new_page(viewport=WINDOW)
        self.view.goto(f'http://localhost:{options.port}/')
        self.view.wait_for_function('window.stoneLab', timeout=LOAD_TIMEOUT)
        self.view.evaluate(SLOW_LOOP, WINDOW)

    def shoot(self, preset, kind):
        self.view.evaluate(SHOW, [preset, kind])
        self.view.wait_for_timeout(1500)
        self.view.wait_for_function('window.stoneLab.settled', timeout=SCENE_TIMEOUT)
        width, height = map(int, options.size.split('x'))
        data = self.view.evaluate(FRAME, {'large': {'width': width, 'height': height}, 'small': WINDOW})
        return Image.open(io.BytesIO(base64.b64decode(data.split(',')[1]))).convert('RGB')


def render_all(names):
    wanted = [(name, kind) for name in names for kind in SOURCES if options.force or not picture(name, kind).exists()]
    with sync_playwright() as playwright:
        for start in range(0, len(wanted), SCENES_PER_BROWSER):
            browser = playwright.chromium.launch(args=SOFTWARE_GL)
            try:
                stage = Stage(browser)
                for name, kind in wanted[start:start + SCENES_PER_BROWSER]:
                    began = time.time()
                    stage.shoot(name, kind).save(picture(name, kind), quality=QUALITY)
                    print(picture(name, kind).name, f'{time.time() - began:.0f} s', flush=True)
            except PlaywrightError as error:
                print(f'FAILED {name} {kind}: {str(error)[:300]}', flush=True)
            browser.close()
            page()


def page():
    lines = [f'# Gallery {options.version}', '',
             'Scenes at full size, once from the generators alone and once from scanned and sculpted pieces.',
             'Click a picture to open it. Made with `tools/gauntlet/gallery.py`.']
    for world in worlds:
        rows = []
        for preset in world['presets']:
            cells = [f'[![{preset}, {label}]({picture(preset, kind).name})]({picture(preset, kind).name})'
                     if picture(preset, kind).exists() else '' for kind, label in SOURCES.items()]
            if any(cells):
                rows.append(f"| {preset} | {' | '.join(cells)} |")
        if rows:
            lines += ['', f"## {world['label']}", '', f"| Scene | {' | '.join(SOURCES.values())} |", '|---|---|---|', *rows]
    (folder / 'README.md').write_text('\n'.join(lines) + '\n')


render_all(options.only or list(dict.fromkeys(preset for world in worlds for preset in world['presets'])))
page()
