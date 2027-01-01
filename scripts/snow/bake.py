# Bakes the filling station's light (#934) into src/widgets/boards/frames-snow-light.ts.
#
#   python scripts/snow/bake.py              render every layer (about 25 min on a laptop), then pack
#   python scripts/snow/bake.py --pack       pack what is already rendered (.snapshots/snow-bake)
#   python scripts/snow/bake.py --base       render only the station's own lights, then pack (--heads: only the keys)
#   --ss 2 --bands 2                         a quicker, coarser render while trying a change
#
# `render.py` draws one band of rows per process (each well under a minute): the station's own lights (the canopy's
# lamps and lit band, the shop's windows, the red sign, a faint sky) and three keys of a hidden car's headlights
# swinging in from beyond the left edge. Each layer is its surface light plus the light its fog scatters toward the
# camera. The pack folds the lights that never change (the shop, the sky) into one `still` layer with their weights,
# smooths the render's grain in log light, keeps edges, and stores each layer as 7-bit steps on a log scale, each row
# as differences from its left neighbour (they pack small). Fog and the headlights at half size, they are soft. Then
# a mask of what stands nearer than the far snow, and where the canopy and the sign fall on the grid. Fixed seeds: a
# rebuild gives the same file. Needs Python 3 and numpy.
import base64, json, os, subprocess, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
CACHE = os.path.join(ROOT, '.snapshots', 'snow-bake')   # a scratch folder git ignores
OUT = os.path.join(ROOT, 'src', 'widgets', 'boards', 'frames-snow-light.ts')
W, H = 192, 98
BASE = ['lamps', 'shop', 'sign', 'sky']
KEYS = 3
# the lights that never change, folded into one layer: how much of each
STILL = {'shop': 1.0, 'sky': 4.0}
# a byte's scale: light from LOW to the layer's own peak, in LEVELS even steps of log
LOW, LEVELS = .002, 127
# what stands nearer than this (m) hides the far plane of falling snow
NEAR = 45.0


def arg(name, default):
    return type(default)(sys.argv[sys.argv.index(name) + 1]) if name in sys.argv else default


SS, BANDS = arg('--ss', 4), arg('--bands', 7)


def render(args):
    cmd = [sys.executable, os.path.join(HERE, 'render.py'), json.dumps(args)]
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    if r.returncode:
        sys.exit(f'render failed: {args}\n{r.stderr[-2000:]}')
    return r.stdout


def run(prefix, extra, names):
    for k in range(BANDS):
        render({'ss': SS, 'out': prefix, 'band': [k, BANDS], 'only': names, **extra})
        print(f'  {os.path.basename(prefix)} band {k + 1}/{BANDS}', flush=True)
    for name in [f'{n}-{kind}' for n in names for kind in ('surf', 'fog')] + ['depth']:
        parts = [f'{prefix}-{name}.b{k}.f32' for k in range(BANDS)]
        np.concatenate([np.fromfile(p, np.float32) for p in parts]).tofile(f'{prefix}-{name}.f32')
        for p in parts:
            os.remove(p)


def smooth(x, sigma_s, sigma_r):
    """An edge-keeping blur in log light: the render's grain goes, a bough's or a post's edge stays."""
    g = np.log1p(x / LOW)
    r = int(np.ceil(2 * sigma_s))
    acc, wsum, p = np.zeros_like(g), np.zeros_like(g), np.pad(g, r, mode='edge')
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            s = p[r + dy:r + dy + g.shape[0], r + dx:r + dx + g.shape[1]]
            w = np.exp(-(dx * dx + dy * dy) / (2 * sigma_s ** 2) - (s - g) ** 2 / (2 * sigma_r ** 2))
            acc += w * s
            wsum += w
    return LOW * np.expm1(acc / wsum)


def encode(x):
    """7-bit log steps, each row as differences from its left neighbour (mod 128); the peak is exactly LEVELS."""
    m = float(x.max())
    if m <= LOW:
        return np.zeros(x.shape, np.uint8), LOW
    q = np.clip(np.round(LEVELS * np.log1p(x / LOW) / np.log1p(m / LOW)), 0, LEVELS).astype(np.int16)
    d = np.diff(q, axis=1, prepend=0) & 127
    return d.astype(np.uint8), m


def half(x):
    return x.reshape(H // 2, 2, W // 2, 2).mean((1, 3))


def pack():
    base, layers, blobs = os.path.join(CACHE, 'base'), [], []

    def add(name, x, small, sigma_s=1.0, sigma_r=.35):
        x = smooth(half(x) if small else x, sigma_s, sigma_r)
        q, m = encode(x)
        layers.append({'name': name, 'w': int(x.shape[1]), 'h': int(x.shape[0]), 'max': round(m, 6)})
        blobs.append(q.tobytes())
    read = lambda f: np.fromfile(f, np.float32).reshape(H, W).astype(np.float64)
    for n in ('lamps', 'sign'):
        add(f'{n}-surf', read(f'{base}-{n}-surf.f32'), False)
        add(f'{n}-fog', read(f'{base}-{n}-fog.f32'), True)
    add('still-surf', sum(w * read(f'{base}-{n}-surf.f32') for n, w in STILL.items()), False)
    add('still-fog', STILL['shop'] * read(f'{base}-shop-fog.f32'), True)
    for k in range(KEYS):
        p = os.path.join(CACHE, f'head{k}')
        # the headlights' light is soft and wide: half size, and smoothed harder so the snow's grain doesn't sparkle
        add(f'head{k}-surf', read(f'{p}-head-surf.f32'), True, 1.2, .5)
        add(f'head{k}-fog', read(f'{p}-head-fog.f32'), True, 1.5, .8)
    near = np.packbits((read(f'{base}-depth.f32') < NEAR).ravel())
    boxes = json.loads(render({'project': True}).strip().splitlines()[-1])
    data = base64.b64encode(b''.join(blobs) + near.tobytes()).decode('ascii')
    meta = {'cols': W, 'rows': H, 'low': LOW, 'levels': LEVELS, 'layers': layers, 'nearBytes': int(near.size), **boxes}
    text = (
        '/**\n * Generated by scripts/snow/bake.py (#934): do not edit. The filling station\'s light, rendered in 3D one light\n'
        ' * at a time: each layer as `levels` log steps from `low` to its own peak (`max`), each row as differences from\n'
        ' * its left neighbour (mod 128); fog and the headlights at half size; then a bit mask of what stands nearer than\n'
        ' * the far snow. `still` is the shop and the sky together. `canopy` and `sign`: their boxes on the card grid.\n */\n'
        f'export const LIGHT = {json.dumps(meta, separators=(",", ":"))} as const\n'
        f"export const LIGHT_DATA = '{data}'\n")
    open(OUT, 'w', encoding='utf-8', newline='\n').write(text)
    raw = sum(len(b) for b in blobs) + near.size
    print(f'packed {len(layers)} layers, {raw} bytes ({len(text)} as text) into {os.path.relpath(OUT, ROOT)}')


if __name__ == '__main__':
    os.makedirs(CACHE, exist_ok=True)
    only_base, only_heads = '--base' in sys.argv, '--heads' in sys.argv
    if '--pack' not in sys.argv:
        if not only_heads:
            run(os.path.join(CACHE, 'base'), {}, BASE)
        if not only_base:
            for k in range(KEYS):
                # more fog steps: the beams' light hangs low over the snow and shows the march's grain otherwise
                run(os.path.join(CACHE, f'head{k}'), {'car': 'sweep', 'key': k, 'steps': 120}, ['head'])
    pack()
