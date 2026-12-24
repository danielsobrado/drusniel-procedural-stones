#!/usr/bin/env python3
"""Render presets at full size into docs/gallery/<version>, with a page that shows both rock sources side by side.

  gallery.py PORT VERSION [--size 1920x1080] [--only preset ...] [--force]

Needs a running dev server. Pictures that exist are kept unless --force is given,
so an interrupted run carries on where it stopped.
"""
import argparse, pathlib, subprocess, sys, tempfile
import yaml
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
CAPTURE = pathlib.Path(__file__).with_name('capture.py')
SOURCES = {'procedural': 'Fully procedural', 'pieces': 'Scanned & sculpted'}
QUALITY = 84
SETUP = ("lab.state.update('source',d=>{{d.source={{...d.source,kind:'{kind}'}}}});"
         "lab.state.update('surface',d=>{{d.surface.figure=false;d.surface.quality='high'}})")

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


def render(preset, kind):
    target = picture(preset, kind)
    if target.exists() and not options.force:
        return
    with tempfile.TemporaryDirectory() as scratch:
        shot = pathlib.Path(scratch) / 'shot.png'
        result = subprocess.run(
            [sys.executable, str(CAPTURE), options.port, str(shot), '--preset', preset, '--size', options.size,
             '--wait', '9000', '--js', SETUP.format(kind=kind)], capture_output=True, text=True, timeout=600)
        if not shot.exists():
            print(f'FAILED {target.name}: {(result.stderr or result.stdout)[-300:]}', flush=True)
            return
        Image.open(shot).convert('RGB').save(target, quality=QUALITY)
    print(target.name, f'{target.stat().st_size // 1024} KB', flush=True)


def page():
    lines = [f'# Gallery {options.version}', '',
             'Every scene at full size, once from the generators alone and once from scanned and sculpted pieces.',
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


for name in options.only or dict.fromkeys(preset for world in worlds for preset in world['presets']):
    for source in SOURCES:
        render(name, source)
page()
