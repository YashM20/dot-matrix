# The filling station in the snow (#934), built in 3D and lit one light at a time; `bake.py` runs it and packs the
# result into src/widgets/boards/frames-snow-light.ts. Real geometry (a canopy under a soft slab of snow, posts, pumps
# with hoses, a shop with two windows and a door, a totem sign, tiered pines with snow on the boughs, a snowfield with
# drifts, a road and tyre ruts), area lights with soft shadows, one bounce off the snow and thin fog. Each light
# renders alone, so the card only adds them up: lamps out, the flicker and a passing car's lights come for free.
#
# One process renders one band of rows (`band`: [k, n]) at `ss` x the card grid, for the lights in `only`, and writes
# <out>-<light>-surf.b<k>.f32 (192 x 98 float32, the band's rows), <out>-<light>-fog.b<k>.f32 and <out>-depth.b<k>.f32.
# `{"project": true}` prints where the canopy and the sign fall on the card grid instead. Fixed seeds: the same
# arguments give the same bytes. Needs Python 3 and numpy.
import json, sys, time
import numpy as np

T0 = time.time()
A = json.loads(sys.argv[1]) if len(sys.argv) > 1 else {}
SS, OUT, CAR = A.get('ss', 2), A.get('out', '.snapshots/snow-bake/scratch'), A.get('car', 'none')
W, H = 192, 98
rng = np.random.default_rng(7)
F = np.float32
EPS = 2e-3


def nrm(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def dot(a, b):
    return np.einsum('ij,ij->i', a, b)


# ── noise ───────────────────────────────────────────────────────────────────
def _h(ix, iy, iz, seed):
    h = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + iz.astype(np.int64) * 2147483647 + seed * 974711) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF) / 65535.0


def vnoise(x, y, z, seed=1):
    xi, yi, zi = np.floor(x), np.floor(y), np.floor(z)
    fx, fy, fz = x - xi, y - yi, z - zi
    fx, fy, fz = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy), fz * fz * (3 - 2 * fz)
    xi, yi, zi = xi.astype(np.int64), yi.astype(np.int64), zi.astype(np.int64)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (fx if dx else 1 - fx) * (fy if dy else 1 - fy) * (fz if dz else 1 - fz)
                out = out + w * _h(xi + dx, yi + dy, zi + dz, seed)
    return out


# ── the place (metres; x right, y up, z away from the camera) ───────────────
CEIL, SLAB_TOP = 4.6, 5.15
CAN = (-7.0, 7.0, -4.2, 4.2)
LAMPS = [(x, CEIL, z) for x in (-4.6, 0.0, 4.6) for z in (-2.1, 2.1)]
LAMP_HALF = .45
POSTS = [(x, z) for x in (-5.8, 5.8) for z in (-2.9, 2.9)]
PUMPS = [-2.3, 2.3]
SHOP = (-2.0, 13.0, 6.0, 12.0, 3.4)
# the shop front, z = SHOP[2]: two windows and a door, off centre, dark wall between (x0, x1, y0, y1, brightness)
WINS = [(-1.7, 2.1, 1.0, 2.05, 1.0), (6.6, 10.9, 1.0, 2.05, 1.0), (3.3, 4.4, .03, 2.2, .55)]
# a narrow totem on a thin mast, standing free to the left of the canopy against the dark: its centre x and z, the
# board's bottom, half its width and height
SIGN = dict(x=A.get('signx', -12.2), z=-7.7, y0=A.get('signy', 4.0), w=.27, h=.62)
SIGN_BARS = [(.3, .4), (.56, .64)]   # dark bars across the board, as fractions of its height
MAST = .05                           # the mast's half width
CAR_AT = {'sweep': None, 'none': None, 'parked': (-0.4, 1.9), 'arrive': (-28.0, 6.0)}[CAR]

ALB = dict(snow=.86, slush=.5, ceil=.75, fascia=.42, post=.5, pump=.17, pumphead=.45, island=.45, wall=.16, mast=.6,
           signback=.08, car=.28, glass=.03, tyre=.03, needle=A.get('needle', .05), snowobj=.85, trunk=.03, frame=.1)
# the snow lying on a pine's boughs: soft and grey, so a tree reads in the middle greys and never as white strokes
BOUGH_SNOW = A.get('boughsnow', .42)
# how much of the sky's faint light the open snowfield takes: enough that the near snow reads as a low grey with the
# ruts cut darker through it (the trees take theirs on their own, `SKY_TREES`)
SKY_GROUND = A.get('skyground', 2.2)
# the tyre ruts: how much darker their packed, broken snow is than the untouched field
RUT_DARK = A.get('rutdark', .85)


def ground_sky(P):
    # the near snow dims toward the bottom of the frame, as a lens falls off at its edge: 40% at 6 m, full from 20 m
    d = np.hypot(P[:, 0] - (-16.0), P[:, 2] - (-22.0))
    return SKY_GROUND * (.4 + .6 * np.clip((d - 6) / 14, 0, 1))


boxes = []      # (lo, hi, mat, casts)
caps = []       # (a, b, r, mat, casts)


def box(lo, hi, mat, casts=True):
    boxes.append((np.array(lo, F), np.array(hi, F), mat, casts))


def cap(a, b, r, mat, casts=False):
    caps.append((np.array(a, F), np.array(b, F), r, mat, casts))


x0, x1, z0, z1 = CAN
box((x0, CEIL, z0), (x1, SLAB_TOP, z1), 'fascia')
# a thick soft slab of snow on the roof: a box with rounded lips that overhang the fascia
box((x0 - .05, SLAB_TOP, z0 - .05), (x1 + .05, SLAB_TOP + .42, z1 + .05), 'snowobj', False)
lip = .3
for a, b in [((x0, SLAB_TOP + .2, z0 - .1), (x1, SLAB_TOP + .2, z0 - .1)), ((x0, SLAB_TOP + .2, z1 + .1), (x1, SLAB_TOP + .2, z1 + .1)),
             ((x0 - .1, SLAB_TOP + .2, z0), (x0 - .1, SLAB_TOP + .2, z1)), ((x1 + .1, SLAB_TOP + .2, z0), (x1 + .1, SLAB_TOP + .2, z1))]:
    cap(a, b, lip, 'snowobj')
for px, pz in POSTS:
    box((px - .18, 0, pz - .18), (px + .18, CEIL, pz + .18), 'post')
box((-4.6, 0, -.75), (4.6, .2, .75), 'island')
for px in PUMPS:
    box((px - .42, .2, -.3), (px + .42, 2.0, .3), 'pump')
    box((px - .5, 2.0, -.36), (px + .5, 2.75, .36), 'pumphead')
    box((px - .45, 2.75, -.32), (px + .45, 2.84, .32), 'snowobj')
    # the hose: out of the body's side, a loop down, back up to the nozzle
    pts = [(px + .44, 1.45, -.2), (px + .62, 1.05, -.36), (px + .64, .55, -.42), (px + .55, .32, -.4), (px + .47, .62, -.36), (px + .45, 1.0, -.31)]
    for a, b in zip(pts, pts[1:]):
        cap(a, b, .045, 'tyre')
sx0, sx1, sz0, sz1, sh = SHOP
box((sx0, 0, sz0), (sx1, sh, sz1), 'wall')
box((sx0 - .1, sh, sz0 - .1), (sx1 + .1, sh + .38, sz1 + .1), 'snowobj', False)
cap((sx0 - .1, sh + .2, sz0 - .12), (sx1 + .1, sh + .2, sz0 - .12), .24, 'snowobj')
S = SIGN
box((S['x'] - MAST, 0, S['z'] - MAST), (S['x'] + MAST, S['y0'], S['z'] + MAST), 'mast')
box((S['x'] - S['w'], S['y0'], S['z'] - .14), (S['x'] + S['w'], S['y0'] + 2 * S['h'], S['z'] + .14), 'sign')
box((S['x'] - S['w'] - .06, S['y0'] + 2 * S['h'], S['z'] - .18), (S['x'] + S['w'] + .06, S['y0'] + 2 * S['h'] + .16, S['z'] + .18), 'snowobj', False)
HEADS = []
if CAR_AT:
    cx, cz = CAR_AT
    box((cx - 2.25, .32, cz - .88), (cx + 2.25, 1.0, cz + .88), 'car')
    box((cx - 1.35, 1.0, cz - .76), (cx + .85, 1.46, cz + .76), 'glass')
    box((cx - 1.3, 1.46, cz - .72), (cx + .8, 1.66, cz + .72), 'snowobj')
    box((cx + 1.0, 1.0, cz - .8), (cx + 2.2, 1.07, cz + .8), 'snowobj', False)
    box((cx - 2.2, 1.0, cz - .8), (cx - 1.45, 1.06, cz + .8), 'snowobj', False)
    for wx in (cx - 1.45, cx + 1.45):
        for wz in (cz - .82, cz + .82):
            box((wx - .36, 0, wz - .12), (wx + .36, .66, wz + .12), 'tyre')
    for hz in (cz - .62, cz + .62):
        HEADS.append(np.array((cx + 2.32, .72, hz), F))

# pines: (x, z, height[, spread]). On the left a young spruce in the lamps' reach, whole in the frame, and a taller one
# behind it; on the right two by the shop; a wall of them behind
PINES = [(-14.0, -2.5, 5.6, .3), (-12.0, 14.0, 11.0), (20.0, 4.0, 13.0), (24.0, -3.0, 16.0)]
# a clearing in the woods behind the sign, as the camera sees it, so the sign stands against the dark sky
CAM0 = (-16.0, -22.0)


def behind_sign(x, z, r):
    bear = np.degrees(np.arctan2(x - CAM0[0], z - CAM0[1]))
    sign = np.degrees(np.arctan2(SIGN['x'] - CAM0[0], SIGN['z'] - CAM0[1]))
    return abs(bear - sign) < 4.5 + np.degrees(np.arctan2(r, np.hypot(x - CAM0[0], z - CAM0[1])))


r2 = np.random.default_rng(11)
for i in range(70):
    x = -60 + 120 * r2.random()
    z = 14 + 34 * r2.random()
    ph = 10 + 9 * r2.random()
    if (abs(x - 2) < 9 and z < 18) or behind_sign(x, z, .3 * ph):
        continue
    PINES.append((x, z, ph))
for x in np.arange(-52, 50, 5.5):
    px, pz, ph = x + 2 * r2.random(), 60 + 8 * r2.random(), 14 + 6 * r2.random()
    if not behind_sign(px, pz, .3 * ph):
        PINES.append((px, pz, ph))


def pine_tiers(px, pz, ph, rf=.3):
    n = max(5, int(ph / 2.1))
    out = []
    for k in range(n):
        apex = ph * (1 - .84 * k / n)
        h = min(ph * .84 / n * 2.0, apex - ph * .04)   # the lowest boughs sweep the snow and hide the trunk
        R = rf * ph * (.2 + .8 * ((k + 1) / n) ** .85)
        out.append((apex, h, R))
    return out


PT = [(p[0], p[1], p[2], pine_tiers(*p)) for p in PINES]


# ── intersections ───────────────────────────────────────────────────────────
def hit_box(o, d, lo, hi, tmin=EPS):
    inv = 1 / np.where(np.abs(d) < 1e-9, 1e-9, d)
    t1, t2 = (lo - o) * inv, (hi - o) * inv
    tn3, tf3 = np.minimum(t1, t2), np.maximum(t1, t2)
    tn, tf = tn3.max(1), tf3.min(1)
    ok = (tf >= tn) & (tn > tmin)
    return np.where(ok, tn, np.inf), tn3.argmax(1)


def hit_cap(o, d, a, b, r):
    ba, oa = b - a, o - a
    baba = float(ba @ ba)
    bard, baoa, rdoa, oaoa = d @ ba, oa @ ba, dot(d, oa), dot(oa, oa)
    AA = baba - bard * bard
    B = baba * rdoa - baoa * bard
    C = baba * oaoa - baoa * baoa - r * r * baba
    hh = B * B - AA * C
    t = np.full(len(o), np.inf, F)
    good = hh >= 0
    tt = (-B - np.sqrt(np.maximum(hh, 0))) / np.where(np.abs(AA) < 1e-9, 1e-9, AA)
    y = baoa + tt * bard
    body = good & (y > 0) & (y < baba) & (tt > EPS)
    t[body] = tt[body]
    rest = good & ~body
    oc = np.where((y <= 0)[:, None], oa, o - b)
    B2, C2 = dot(d, oc), dot(oc, oc) - r * r
    h2 = B2 * B2 - C2
    tc = -B2 - np.sqrt(np.maximum(h2, 0))
    capok = rest & (h2 > 0) & (tc > EPS)
    t[capok] = tc[capok]
    return t


def hit_cone(o, d, cx, cz, apex, h, R):
    k = R / h
    ox, oz, oy = o[:, 0] - cx, o[:, 2] - cz, apex - o[:, 1]
    dx, dy, dz = d[:, 0], d[:, 1], d[:, 2]
    AA = dx * dx + dz * dz - k * k * dy * dy
    B = 2 * (ox * dx + oz * dz + k * k * oy * dy)
    C = ox * ox + oz * oz - k * k * oy * oy
    disc = B * B - 4 * AA * C
    sq = np.sqrt(np.maximum(disc, 0))
    AA = np.where(np.abs(AA) < 1e-9, 1e-9, AA)
    best = np.full(len(o), np.inf, F)
    for s in (-1, 1):
        t = (-B + s * sq) / (2 * AA)
        Y = oy - t * dy
        ok = (disc >= 0) & (t > EPS) & (Y >= 0) & (Y <= h)
        best = np.where(ok & (t < best), t, best)
    tb = (apex - h - o[:, 1]) / np.where(np.abs(dy) < 1e-9, 1e-9, dy)
    px, pz = ox + tb * dx, oz + tb * dz
    disk = (tb > EPS) & (px * px + pz * pz <= R * R) & (tb < best)
    return np.where(disk, tb, best), disk


def ground_h(x, z):
    # drifts, a road, and tyre tracks: the snowfield's form
    h = .45 * (vnoise(x / 7.0, z / 4.0, 0 * x, 3) - .5) + .14 * (vnoise(x / 2.2, z / 1.6, 0 * x, 4) - .5)
    h = h - .1 * np.exp(-((z + 10) / 1.6) ** 2) * (x < -8)                      # the road, a shallow trough
    for lane in TRACKS:
        s = lane(x, z)
        h = h - .2 * np.exp(-(s / .18) ** 2) + .08 * np.exp(-((np.abs(s) - .34) / .11) ** 2)
    h = h * (1 - .85 * under_canopy(x, z))
    return h


def under_canopy(x, z):
    return ((x > CAN[0] - .3) & (x < CAN[1] + .3) & (z > CAN[2] - .3) & (z < CAN[3] + .3)).astype(F)


def track(offset, bend):
    # signed distance (approx.) from a tyre line: the road z = -10, then a turn in toward the pumps
    def s(x, z):
        zc = np.where(x < -14, -10.0, -10 + (np.clip((x + 14) / 12, 0, 1) ** 1.6) * (bend + 10))
        return z - zc - offset
    return s


TRACKS = [track(-.75, 1.9), track(.75, 1.9), track(-.75, -10.0), track(.75, -10.0)]


def trace(o, d):
    n = len(o)
    t = np.full(n, np.inf, F)
    N = np.zeros((n, 3), F)
    mat = np.full(n, '', object)
    aux = np.zeros(n, F)
    # ground
    tg = np.where(d[:, 1] < -1e-6, -o[:, 1] / np.where(d[:, 1] < -1e-6, d[:, 1], -1), np.inf)
    hit = tg < t
    t[hit] = tg[hit]
    mat[hit] = 'ground'
    for lo, hi, m, _ in boxes:
        tb, ax = hit_box(o, d, lo, hi)
        u = tb < t
        if not u.any():
            continue
        t[u] = tb[u]
        mat[u] = m
        nn = np.zeros((u.sum(), 3), F)
        nn[np.arange(u.sum()), ax[u]] = -np.sign(d[u, ax[u]])
        N[u] = nn
    for a, b, r, m, _ in caps:
        tc = hit_cap(o, d, a, b, r)
        u = tc < t
        if not u.any():
            continue
        t[u] = tc[u]
        mat[u] = m
        p = o[u] + d[u] * tc[u, None]
        ba = b - a
        hh = np.clip(((p - a) @ ba) / float(ba @ ba), 0, 1)
        N[u] = nrm(p - a - hh[:, None] * ba)
    for px, pz, ph, tiers in PT:
        R = tiers[-1][2]
        tb, _ = hit_box(o, d, np.array((px - R, 0, pz - R), F), np.array((px + R, ph, pz + R), F), -1e9)
        sub = np.nonzero((tb < t) & np.isfinite(tb))[0]
        if not len(sub):
            continue
        os_, ds = o[sub], d[sub]
        for apex, h, Rk in tiers:
            tc, disk = hit_cone(os_, ds, px, pz, apex, h, Rk)
            u = tc < t[sub]
            if not u.any():
                continue
            iu = sub[u]
            t[iu] = tc[u]
            mat[iu] = np.where(disk[u], 'needle', 'pine')
            p = os_[u] + ds[u] * tc[u, None]
            rr = np.stack([p[:, 0] - px, np.zeros(u.sum()), p[:, 2] - pz], 1)
            rr = nrm(rr)
            k = Rk / h
            nn = nrm(np.stack([rr[:, 0], np.full(u.sum(), k), rr[:, 2]], 1))
            nn[disk[u]] = (0, -1, 0)
            N[iu] = nn
            aux[iu] = (apex - p[:, 1]) / h
        tt, _ = hit_box(os_, ds, np.array((px - .12, 0, pz - .12), F), np.array((px + .12, ph * .2, pz + .12), F))
        u = tt < t[sub]
        t[sub[u]] = tt[u]
        mat[sub[u]] = 'trunk'
    P = o + d * np.where(np.isfinite(t), t, 0)[:, None]
    g = mat == 'ground'
    if g.any():
        x, z = P[g, 0], P[g, 2]
        e = .06
        h0 = ground_h(x, z)
        N[g] = nrm(np.stack([-(ground_h(x + e, z) - h0) / e, np.ones_like(x), -(ground_h(x, z + e) - h0) / e], 1))
    return t, P, N, mat, aux


def occluded(P, L, skip=None):
    """Is the segment P -> L blocked by anything that casts?"""
    d = L - P
    blocked = np.zeros(len(P), bool)
    for lo, hi, m, casts in boxes:
        if not casts or m == skip:
            continue
        tb, _ = hit_box(P, d, lo, hi)
        blocked |= tb < 1 - 1e-3
    for a, b, r, m, casts in caps:
        if not casts:
            continue
        blocked |= hit_cap(P, d, a, b, r) * 1 < 1 - 1e-3
    return blocked


# ── lights ──────────────────────────────────────────────────────────────────
I_LAMP, L_WIN, L_SIGN, I_HEAD, SKY, L_FASC = 70.0, 1.3, 5.0, 2500.0, .02, 4.0
# the sign: how bright its face looks, how strongly it lights what is round it (a small board, a strong tube inside),
# and how much its glow hangs in the air
L_SIGN_E, L_SIGN_FOG = A.get('signe', 12.0), A.get('signfog', 8.0)
# its faces: the front toward the road and us, the back (dimmer, so the trees behind take only a little red)
SIGN_FACES = [(np.array((S['x'], S['y0'] + S['h'], S['z'] - .16), F), -1, 1.0), (np.array((S['x'], S['y0'] + S['h'], S['z'] + .16), F), 1, .6)]
# the sky's faint light on the pines and the sign's mast, lifted on its own so the trees read in the middle greys
SKY_TREES, SKY_MAST = A.get('skytrees', 7.0), A.get('skymast', 10.0)
# the lamps' and the headlights' light on the trees, held back: hard white belongs to the canopy, the lamps and the pool
LAMP_TREES, HEAD_TREES = A.get('lamptrees', .25), A.get('headtrees', .4)
# the headlights' light close to the car, held back so the near snow doesn't burn out (m^2 added to the falloff)
HEAD_NEAR = A.get('headnear', 60.0)

HEAD_DIR = nrm(np.array([[1, -.1, 0]], F))[0]
HC = (.9962, .999)
if CAR == 'sweep':
    hx, hz = [(.25, 1.0), (.62, .78), (.86, .5)][A.get('key', 0)]
    HEAD_DIR = nrm(np.array([[hx, -.015, hz]], F))[0]
    side = nrm(np.array([[hz, 0, -hx]], F))[0] * .7
    front = np.array((-22.0, .7, -12.0), F)
    HEADS = [front + side, front - side]
    HC = (.972, .996)
if CAR == 'arrive':
    # coming in from the back left, toward the front right: both beams fan out across the left of the frame
    HEAD_DIR = nrm(np.array([[1, -.07, -.62]], F))[0]
    side = nrm(np.array([[.62, 0, 1]], F))[0] * .62
    front = np.array((-24.5, .72, 4.0), F)
    HEADS = [front + side, front - side]


def lamp_E(P, N, samples=2, shadows=True):
    E = np.zeros(len(P), F)
    for lc in LAMPS:
        for _ in range(samples):
            L = np.array(lc, F) + np.stack([rng.uniform(-LAMP_HALF, LAMP_HALF, len(P)), np.full(len(P), -.01), rng.uniform(-LAMP_HALF, LAMP_HALF, len(P))], 1)
            v = L - P
            d2 = dot(v, v)
            l = v / np.sqrt(d2)[:, None]
            c_l = np.clip(l[:, 1], 0, 1) ** 1.2           # recessed: only below the ceiling
            c_s = np.clip(dot(N, l), 0, 1)
            e = I_LAMP * c_l * c_s / d2 / samples
            if shadows:
                live = e > 1e-5
                if live.any():
                    occ = np.zeros(len(P), bool)
                    occ[live] = occluded(P[live], L[live])
                    e[occ] = 0
            E += e
    return E


def rect_E(P, N, centre, half_u, half_v, axis_u, axis_v, normal, Le, samples=4, two_sided=False, skip=None):
    E = np.zeros(len(P), F)
    area = 4 * half_u * half_v
    for _ in range(samples):
        L = centre + rng.uniform(-half_u, half_u, (len(P), 1)) * axis_u + rng.uniform(-half_v, half_v, (len(P), 1)) * axis_v
        v = L - P
        d2 = dot(v, v)
        l = v / np.sqrt(d2)[:, None]
        c_l = -l @ normal
        c_l = np.abs(c_l) if two_sided else np.clip(c_l, 0, 1)
        e = Le * area * c_l * np.clip(dot(N, l), 0, 1) / (d2 + .05) / samples
        live = e > 1e-6
        if live.any():
            occ = np.zeros(len(P), bool)
            occ[live] = occluded(P[live], L[live], skip)
            e[occ] = 0
        E += e
    return E


FASC = (4.72, 4.98)   # the lit band's rows on the fascia


def fascia_E(P, N, samples):
    yc, hv = (FASC[0] + FASC[1]) / 2, (FASC[1] - FASC[0]) / 2
    E = rect_E(P, N, np.array((0, yc, CAN[2] - .03), F), (CAN[1] - CAN[0]) / 2, hv, EX, EY, np.array((0, 0, -1), F), L_FASC, samples)
    E = E + rect_E(P, N, np.array((CAN[0] - .03, yc, 0), F), (CAN[3] - CAN[2]) / 2, hv, EZ, EY, np.array((-1, 0, 0), F), L_FASC, samples)
    E = E + rect_E(P, N, np.array((CAN[1] + .03, yc, 0), F), (CAN[3] - CAN[2]) / 2, hv, EZ, EY, np.array((1, 0, 0), F), L_FASC, samples)
    return E


def head_E(P, N):
    E = np.zeros(len(P), F)
    for hp in HEADS:
        v = hp - P
        d2 = dot(v, v)
        l = v / np.sqrt(d2)[:, None]
        c = (-l) @ HEAD_DIR
        spot = np.clip((c - HC[0]) / (HC[1] - HC[0]), 0, 1) ** 1.5
        e = I_HEAD * spot * np.clip(dot(N, l), 0, 1) / (d2 + HEAD_NEAR)
        live = e > 1e-6
        if live.any():
            occ = np.zeros(len(P), bool)
            occ[live] = occluded(P[live], np.broadcast_to(hp, P[live].shape).copy())
            e[occ] = 0
        E += e
    return E


EX, EZ = np.array((1, 0, 0), F), np.array((0, 0, 1), F)
EY = np.array((0, 1, 0), F)


def light_E(name, P, N, samples=2):
    if name == 'lamps':
        return lamp_E(P, N, samples) + fascia_E(P, N, samples)
    if name == 'shop':
        E = 0
        for a0, a1, b0, b1, k in WINS:
            c = np.array(((a0 + a1) / 2, (b0 + b1) / 2, SHOP[2] - .03), F)
            E = E + rect_E(P, N, c, (a1 - a0) / 2, (b1 - b0) / 2, EX, EY, np.array((0, 0, -1), F), L_WIN * k, samples)
        return E
    if name == 'sign':
        E = 0
        for c, s, k in SIGN_FACES:
            E = E + rect_E(P, N, c, S['w'], S['h'], EX, EY, np.array((0, 0, s), F), L_SIGN_E * k, samples, skip='sign')
        # its lit underside: the mast and the snow at its foot
        c = np.array((S['x'], S['y0'] - .01, S['z']), F)
        return E + rect_E(P, N, c, S['w'], .14, EX, EZ, np.array((0, -1, 0), F), L_SIGN_E * 1.5, samples, skip='sign')
    if name == 'head':
        return head_E(P, N)
    if name == 'sky':
        up = P + np.array((0, 60, 0), F)
        return SKY * (.5 + .5 * N[:, 1]) * ~occluded(P, up) * np.where(P[:, 1] < .6, ground_sky(P), 1)
    raise ValueError(name)


LIGHTS = A.get('only') or ['lamps', 'shop', 'sign', 'sky'] + (['head'] if HEADS else [])


def albedo(mat, P, aux):
    a = np.zeros(len(mat), F)
    for k, v in ALB.items():
        a[mat == k] = v
    g = mat == 'ground'
    if g.any():
        uc = under_canopy(P[g, 0], P[g, 2])
        rut = sum(np.exp(-(lane(P[g, 0], P[g, 2]) / .3) ** 2) for lane in TRACKS)
        a[g] = (ALB['snow'] * (1 - RUT_DARK * np.clip(rut, 0, 1))) * (1 - uc) + ALB['slush'] * uc
    p = mat == 'pine'
    if p.any():
        x, y, z = P[p].T
        nz = vnoise(x * 1.3, y * 2.6, z * 1.3, 9)
        # snow lies thicker toward a bough's tip; its edge is soft, so a bough reads round, not as a white line
        snow = np.clip((nz - (.66 - .5 * aux[p])) / .14 + .5, 0, 1) * np.clip((aux[p] - .12) / .2, 0, 1)
        a[p] = ALB['needle'] + (BOUGH_SNOW - ALB['needle']) * snow
    return a


# ground irradiance maps for the bounce, one per light
GX, GZ, GR = (-34.0, 34.0), (-24.0, 30.0), .45
gx = np.arange(GX[0], GX[1], GR, dtype=F)
gz = np.arange(GZ[0], GZ[1], GR, dtype=F)
GXX, GZZ = np.meshgrid(gx, gz)
GP = np.stack([GXX.ravel(), np.full(GXX.size, .02, F), GZZ.ravel()], 1)
GN = np.tile(np.array((0, 1, 0), F), (len(GP), 1))
GALB = (ALB['snow'] * (1 - under_canopy(GP[:, 0], GP[:, 2])) + ALB['slush'] * under_canopy(GP[:, 0], GP[:, 2]))
GMAP = {} if A.get('project') else {name: (light_E(name, GP, GN, 1) * GALB / np.pi).reshape(GXX.shape) for name in LIGHTS}



def ground_L(name, q):
    fx = (q[:, 0] - GX[0]) / GR
    fz = (q[:, 2] - GZ[0]) / GR
    ix, iz = np.clip(fx.astype(int), 0, len(gx) - 2), np.clip(fz.astype(int), 0, len(gz) - 2)
    ux, uz = np.clip(fx - ix, 0, 1), np.clip(fz - iz, 0, 1)
    m = GMAP[name]
    v = (m[iz, ix] * (1 - ux) * (1 - uz) + m[iz, ix + 1] * ux * (1 - uz) + m[iz + 1, ix] * (1 - ux) * uz + m[iz + 1, ix + 1] * ux * uz)
    inside = (fx >= 0) & (fz >= 0) & (fx < len(gx) - 1) & (fz < len(gz) - 1)
    return np.where(inside, v, 0)


def bounce_dirs(N, k):
    out = []
    a = np.where(np.abs(N[:, :1]) > .9, EY, EX)
    T = nrm(np.cross(a, N))
    B = np.cross(N, T)
    for _ in range(k):
        u1, u2 = rng.random(len(N)), rng.random(len(N))
        r, ph = np.sqrt(u1), 2 * np.pi * u2
        out.append(nrm(T * (r * np.cos(ph))[:, None] + B * (r * np.sin(ph))[:, None] + N * np.sqrt(1 - u1)[:, None]))
    return out


# ── the camera ──────────────────────────────────────────────────────────────
CAM = np.array(A.get('cam', [-16.0, 1.75, -22.0]), F)
TGT = np.array(A.get('tgt', [-4.4, 2.47, -0.3]), F)
HFOV = np.radians(A.get('fov', 54))


def project(p):
    """Where world point p falls on the card grid (column, row), through the camera's pinhole."""
    fwd = nrm(TGT - CAM)
    right = nrm(np.cross(EY, fwd))
    up = np.cross(fwd, right)
    v = np.array(p, F) - CAM
    z = float(v @ fwd)
    tx = float(v @ right) / z / np.tan(HFOV / 2)
    ty = float(v @ up) / z / (np.tan(HFOV / 2) * H / W)
    return (tx + 1) / 2 * W, (1 - ty) / 2 * H


def box_cells(lo, hi):
    pts = [project((x, y, z)) for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return [int(np.floor(min(xs))), int(np.floor(min(ys))), int(np.ceil(max(xs))), int(np.ceil(max(ys)))]


if A.get('project'):
    print(json.dumps({
        'canopy': box_cells((CAN[0] - .3, 0, CAN[2] - .3), (CAN[1] + .3, SLAB_TOP + .7, CAN[3] + .3)),
        'sign': box_cells((S['x'] - S['w'], S['y0'], S['z']), (S['x'] + S['w'], S['y0'] + 2 * S['h'], S['z'])),
    }))
    sys.exit(0)


BAND = A.get('band')   # [k, n]: render only the k-th of n horizontal bands


def rows_of(hh):
    if not BAND:
        return 0, hh
    k, n = BAND
    per = hh // n
    return k * per, (k + 1) * per


def rays(w, h):
    r0, r1 = rows_of(h)
    fwd = nrm(TGT - CAM)
    right = nrm(np.cross(EY, fwd))
    up = np.cross(fwd, right)
    j, i = np.mgrid[r0:r1, 0:w]
    u = ((i + rng.random(i.shape)) / w * 2 - 1) * np.tan(HFOV / 2)
    v = (1 - (j + rng.random(j.shape)) / h * 2) * np.tan(HFOV / 2) * h / w
    d = nrm(fwd + u.reshape(-1, 1) * right + v.reshape(-1, 1) * up).astype(F)
    return np.tile(CAM, (len(d), 1)), d


SIGMA = A.get('fog', .014)
w, h = W * SS, H * SS
o, d = rays(w, h)
t, P, N, mat, aux = trace(o, d)
print(f'trace {time.time() - T0:.1f}s', flush=True)
hit = np.isfinite(t)
Ph, Nh, alb = P[hit], N[hit], albedo(mat[hit], P[hit], aux[hit])
Ph = Ph + Nh * 3e-3
trans = np.exp(-SIGMA * t[hit])
BOUNCE = bounce_dirs(Nh, A.get('bounce', 6))
layers = {}
TREES, MASTS = np.isin(mat[hit], ['pine', 'needle', 'trunk']), mat[hit] == 'mast'
for name in LIGHTS:
    E = light_E(name, Ph, Nh, 1 if SS > 2 else 2)
    if name == 'sky':
        E = E * np.where(TREES, SKY_TREES, 1)
        # the mast stands in the board's shadow from the sky; it takes its faint light anyway, so it reads as a line
        E[MASTS] = SKY * (.5 + .5 * Nh[MASTS, 1]) * SKY_MAST
    if name in ('lamps', 'head'):
        E = E * np.where(TREES, LAMP_TREES if name == 'lamps' else HEAD_TREES, 1)
    # one bounce off the snow: what the lit ground below sends back up
    Eb = np.zeros(len(Ph), F)
    for bd in BOUNCE:
        down = bd[:, 1] < -1e-3
        q = Ph[down] + bd[down] * (-Ph[down, 1] / bd[down, 1])[:, None]
        Eb[down] += ground_L(name, q) * np.pi / len(BOUNCE)
    Eb[mat[hit] == 'ground'] = 0
    Lo = alb / np.pi * (E + Eb)
    # what glows by itself
    m = mat[hit]
    if name == 'lamps':
        under = (m == 'fascia') & (Nh[:, 1] < -.5)
        for lx, _, lz in LAMPS:
            inl = under & (np.abs(Ph[:, 0] - lx) < LAMP_HALF) & (np.abs(Ph[:, 2] - lz) < LAMP_HALF)
            Lo[inl] = 4.0
        band = (m == 'fascia') & (np.abs(Nh[:, 1]) < .5) & (Ph[:, 1] > FASC[0]) & (Ph[:, 1] < FASC[1])
        Lo[band] = L_FASC * .8
    if name == 'shop':
        for a0, a1, b0, b1, k in WINS:
            onwin = (m == 'wall') & (Nh[:, 2] < -.5) & (Ph[:, 0] > a0) & (Ph[:, 0] < a1) & (Ph[:, 1] > b0) & (Ph[:, 1] < b1)
            mull = ((Ph[:, 0] - a0) % 1.3) < .12
            Lo[onwin & ~mull] = L_WIN * k * .5
    if name == 'sign':
        fy = (Ph[:, 1] - S['y0']) / (2 * S['h'])
        bar = np.zeros(len(fy), bool)
        for b0, b1 in SIGN_BARS:
            bar |= (fy > b0) & (fy < b1)
        face = (m == 'sign') & (np.abs(Nh[:, 2]) > .5) & ~bar
        Lo[face] = L_SIGN * .5
    img = np.zeros(len(o), F)
    img[hit] = Lo * trans
    layers[name] = img.reshape(-1, w)
print(f'shade {time.time() - T0:.1f}s', flush=True)

# fog: march each camera ray, gather what each light scatters toward us
FS = 2
fw, fh = W * FS, H * FS
fo, fd = rays(fw, fh)
ft = trace_t = np.minimum(trace(fo, fd)[0], 70)
STEPS = A.get('steps', 40)
fog = {name: np.zeros(len(fo), F) for name in LIGHTS}
for s in range(STEPS):
    tt = (s + rng.random(len(fo))) / STEPS * ft
    X = fo + fd * tt[:, None]
    wgt = SIGMA * np.exp(-SIGMA * tt) * ft / STEPS / (4 * np.pi)
    for name in LIGHTS:
        if name == 'lamps':
            acc = 0
            for lc in LAMPS:
                v = np.array(lc, F) - X
                d2 = dot(v, v)
                acc = acc + I_LAMP * np.clip(v[:, 1] / np.sqrt(d2), 0, 1) ** 1.2 / (d2 + 3)
            for c in ((0, 4.85, CAN[2]), (CAN[0], 4.85, 0), (CAN[1], 4.85, 0)):
                v = np.array(c, F) - X
                acc = acc + L_FASC * 2.0 / (dot(v, v) + 4)
        elif name == 'shop':
            acc = 0
            for a0, a1, b0, b1, k in WINS:
                v = np.array(((a0 + a1) / 2, (b0 + b1) / 2, SHOP[2]), F) - X
                d2 = dot(v, v)
                acc = acc + L_WIN * k * (a1 - a0) * (b1 - b0) * np.clip(v[:, 2] / np.sqrt(d2), 0, 1) / (d2 + .5)
        elif name == 'sign':
            v = np.array((S['x'], S['y0'] + S['h'], S['z']), F) - X
            d2 = dot(v, v)
            acc = L_SIGN_FOG * (.35 + .65 * np.abs(v[:, 2]) / np.sqrt(d2)) / (d2 + .4)
        elif name == 'head':
            acc = 0
            for hp in HEADS:
                v = X - hp
                d2 = dot(v, v)
                c = (v @ HEAD_DIR) / np.sqrt(d2)
                acc = acc + I_HEAD * np.clip((c - HC[0]) / (HC[1] - HC[0]), 0, 1) ** 1.5 / (d2 + HEAD_NEAR) * (1 + 3 * np.exp(-np.maximum(X[:, 1], 0) / 1.1))
        else:
            continue
        fog[name] += wgt * acc
print(f'fog {time.time() - T0:.1f}s', flush=True)


def reduce(img, s):
    hh, ww = img.shape
    return img.reshape(hh // s, s, ww // s, s).mean((1, 3)).astype(F)


sfx = f'.b{BAND[0]}' if BAND else ''
dep = np.where(np.isfinite(t), t, 1e3).reshape(-1, w)
dep.reshape(dep.shape[0] // SS, SS, W, SS).min((1, 3)).astype(F).tofile(f'{OUT}-depth{sfx}.f32')
for name in LIGHTS:
    reduce(layers[name], SS).tofile(f'{OUT}-{name}-surf{sfx}.f32')
    reduce(fog[name].reshape(-1, fw), FS).tofile(f'{OUT}-{name}-fog{sfx}.f32')
print(f'done {time.time() - T0:.1f}s')
