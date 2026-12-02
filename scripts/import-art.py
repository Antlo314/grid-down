#!/usr/bin/env python3
"""Cut Ant's art sheets into game assets.

  python scripts/import-art.py [SHEET_DIR] [--contact out.png]

SHEET_DIR defaults to ~/Downloads/Grid. Each sheet is a grid of images split by gutters
(black, or white on the icon/sign sheets). Gutters are found automatically: rows and
columns that are almost all background, nearest to where an even split would be. Every
cell is trimmed of leftover gutter, then cover-cropped (photos) or cut out onto a
transparent background (icons, signs) and saved as webp at the sizes below.
Writes public/assets/manifest.json (name -> path, size, bytes, sheet) for art.js.
Needs Pillow + numpy.
"""
import io, json, os, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
PUB = ROOT / 'public' / 'assets'

# kind -> (folder, size, max bytes)
KINDS = {
    'card':   ('cards', (600, 900), 120_000),
    'icon':   ('ui', (256, 256), 40_000),
    'sign':   ('ui', (256, 256), 40_000),
    'splash': ('ui', (1080, 1920), 400_000),
    'tour':   ('tour', (780, 400), 90_000),
    'gen':    ('ui', (600, 600), 120_000),
    'tile':   ('ui', (900, 600), 150_000),
}

# Matched by looking at each sheet (the file names don't match the plan). Reading order.
SHEETS = [
    ('Grid Down 2x2 Event Card Set.png', 2, 2, 'card', ['card-ns-flashlight', 'card-ns-deadbolt', 'card-ns-radio', 'card-ns-smoke']),
    ('Grid Down 2x2 Utility Card Set.png', 2, 2, 'card', ['card-ns-lightsout', 'card-ns-faketip', 'card-back-night', 'card-role-crew']),
    ('Grid Down 2x2 Atmosphere Card Set.png', 2, 2, 'card', ['card-role-looter', 'card-role-watch', 'card-event-calm', 'card-event-moon']),
    ('Grid Down 2x2 Weather Card Set.png', 2, 2, 'card', ['card-event-storm', 'card-event-fog', 'card-event-sirens', 'card-event-drop']),
    ('Grid Down 2x2 Crew Card Set.png', 2, 2, 'card', ['card-event-surge', 'card-team-sun', 'card-team-tide', 'card-partner']),
    ('Grid Down 2x2 Scavenge Card Set.png', 2, 2, 'card', ['card-raid-scrap', 'card-raid-ammo', 'card-raid-gas', 'card-raid-ambush']),
    ('Grid Down 2x2 Raider Faction Card Set.png', 2, 2, 'card', ['card-raid-toll', 'card-raid-burn', 'card-back-raider', 'card-role-boss']),
    # Two icon sheets with the same 16 items; this one has a clean white background (the other has grid lines).
    ('Grid Down 4x4 Game Icon Set.png', 4, 4, 'icon', ['ic-moon', 'ic-lock', 'ic-flashlight', 'ic-storm',
                                                       'ic-fog', 'ic-siren', 'ic-smoke', 'ic-eye',
                                                       'ic-glass', 'ic-gift', 'ic-team', 'ic-vote',
                                                       'ic-generator', 'ic-power-core', 'ic-hideout', 'ic-roadblock']),
    ('Grid Down 2x2 Faction Sign Set 2.png', 2, 2, 'sign', ['splash-raiders-win', 'sign-lantern', 'sign-looter', 'sign-cutoff']),
    ('Grid Down How-To Illustration Set 1.png', 2, 2, 'tour', ['howto-ns-1', 'howto-ns-2', 'howto-ns-3', 'howto-ns-4']),
    ('Grid Down How-To Illustration Set 2.png', 2, 2, 'tour', ['howto-ns-5', 'howto-ns-6', 'howto-ns-7', 'howto-ns-8']),
    ('Grid Down How-To Illustration Set 3.png', 2, 2, 'tour', ['howto-team-1', 'howto-team-2', 'howto-team-4', 'howto-team-5']),
    ('Grid Down How-To Illustration Set 4.png', 2, 2, 'tour', ['howto-team-6', 'howto-raid-1', 'howto-raid-2', 'howto-raid-3']),
    ('Grid Down Splash Illustration Set 1.png', 2, 2, 'splash', ['splash-nightfall', 'splash-dawn', 'splash-cutoff', 'splash-crews-win']),
    ('Grid Down Splash Illustration Set 2.png', 2, 2, 'splash', ['splash-looters-win', 'poster-classic', 'poster-teams', 'poster-nightshift']),
    ('Grid Down Generator State Set.png', 2, 2, 'gen', ['gen-empty', 'gen-half', 'gen-full', 'gen-sabotaged']),
    ('Grid Down Map Tile Set.png', 2, 2, 'tile', ['tile-classic', 'tile-teams', 'tile-nightshift', 'tile-raiders']),
    ('Grid Down Raider Faction Poster.png', 1, 1, 'splash', ['poster-raiders']),
]
SKIPPED = ['Grid Down Sheet Icons Full Set.png']  # same icons as the 4x4 set, gridlines in the background

def bg_color(a):
    """Median of the outer 1% frame: the gutter colour."""
    h, w = a.shape[:2]
    m = max(2, min(h, w) // 100)
    frame = np.concatenate([a[:m].reshape(-1, 3), a[-m:].reshape(-1, 3), a[:, :m].reshape(-1, 3), a[:, -m:].reshape(-1, 3)])
    return np.median(frame, axis=0)

def gutter_lines(a, light, axis):
    """True for each row (axis=1) or column (axis=0) that is gutter: almost every pixel near
    pure black (or pure white on the light sheets). Percentiles ignore a few stray pixels."""
    if light:
        return np.percentile(a.min(axis=2), 2, axis=axis) >= 232
    return np.percentile(a.max(axis=2), 98, axis=axis) <= 14

def runs(flags, gap=4):
    out, start = [], None
    for i, f in enumerate(flags):
        if f and start is None: start = i
        if not f and start is not None: out.append([start, i]); start = None
    if start is not None: out.append([start, len(flags)])
    merged = []
    for r in out:  # a thin line inside a gutter doesn't split it
        if merged and r[0] - merged[-1][1] <= gap: merged[-1][1] = r[1]
        else: merged.append(r)
    return [tuple(r) for r in merged]

def splits(flags, n, light):
    """Cell spans along one axis, from the gutter runs nearest an even split."""
    length = len(flags)
    gut = runs(flags)
    lo = gut[0][1] if gut and gut[0][0] == 0 else 0
    hi = gut[-1][0] if gut and gut[-1][1] == length else length
    inner = [g for g in gut if g[0] > 0 and g[1] < length]
    edges = [lo]
    for k in range(1, n):
        want = lo + (hi - lo) * k / n
        near = [g for g in inner if abs((g[0] + g[1]) / 2 - want) < length * (0.12 if light else 0.06)]
        if near:
            g = min(near, key=lambda g: abs((g[0] + g[1]) / 2 - want))
            if light: c = (g[0] + g[1]) // 2; g = (c, c)
        else:  # no gutter found: fall back to the even split and say so
            print(f'  ! no gutter near {int(want)}, splitting evenly')
            g = (int(want), int(want))
        edges += [g[0], g[1]]
    edges.append(hi)
    return [(edges[i], edges[i + 1]) for i in range(0, len(edges), 2)]

def cut(img, cols, rows):
    a = np.asarray(img.convert('RGB'))
    bg = bg_color(a)
    light = bg.mean() > 128
    ys = splits(gutter_lines(a, light, 1), rows, light)
    xs = splits(gutter_lines(a, light, 0), cols, light)
    cells = []
    for (y0, y1) in ys:
        for (x0, x1) in xs:
            cell = img.crop((x0, y0, x1, y1))
            cells.append(cell if light else trim(cell, light))
    return cells, bg, light

def trim(cell, light, cap=0.06):
    """Peel leftover gutter lines off each edge (at most 6% a side)."""
    a = np.asarray(cell.convert('RGB'))
    rows, cols = gutter_lines(a, light, 1), gutter_lines(a, light, 0)
    h, w = len(rows), len(cols)
    t = 0
    while t < h * cap and rows[t]: t += 1
    b = h
    while b > h * (1 - cap) and rows[b - 1]: b -= 1
    l = 0
    while l < w * cap and cols[l]: l += 1
    r = w
    while r > w * (1 - cap) and cols[r - 1]: r -= 1
    return cell.crop((l, t, r, b))

def cover(im, size, inset=0.03):
    """Inset past rounded corners, then centre-crop to the aspect and resize."""
    w, h = im.size
    dx, dy = int(w * inset), int(h * inset)
    im = im.crop((dx, dy, w - dx, h - dy))
    w, h = im.size
    tw, th = size
    if w / h > tw / th:
        nw = int(h * tw / th); im = im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    else:
        nh = int(w * th / tw); im = im.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    return im.convert('RGB').resize(size, Image.LANCZOS)

def cutout(im, bg, size, pad=0.06, tol=20):
    """Flat background -> transparent: flood from the edges, soften the edge, fit in a square."""
    rgb = im.convert('RGB')
    probe = rgb.copy()
    key = (255, 0, 255)
    w, h = probe.size
    for x in range(0, w, max(1, w // 16)):
        for y in (0, h - 1):
            if probe.getpixel((x, y)) != key: ImageDraw.floodfill(probe, (x, y), key, thresh=tol)
    for y in range(0, h, max(1, h // 16)):
        for x in (0, w - 1):
            if probe.getpixel((x, y)) != key: ImageDraw.floodfill(probe, (x, y), key, thresh=tol)
    p = np.asarray(probe)
    alpha = np.where((p == key).all(axis=2), 0, 255).astype(np.uint8)
    am = Image.fromarray(alpha).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.2))
    out = rgb.convert('RGBA'); out.putalpha(am)
    box = am.point(lambda v: 255 if v > 24 else 0).getbbox() or (0, 0, w, h)
    out = out.crop(box)
    side = int(max(out.size) * (1 + 2 * pad))
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.paste(out, ((side - out.size[0]) // 2, (side - out.size[1]) // 2), out)
    if size[0] != size[1]:  # a sign on a tall canvas
        fit = sq.resize((size[0], size[0]), Image.LANCZOS)
        canvas = Image.new('RGBA', size, (0, 0, 0, 0)); canvas.paste(fit, (0, (size[1] - size[0]) // 2)); return canvas
    return sq.resize(size, Image.LANCZOS)

def save_webp(im, path, limit, q=80):
    while True:
        buf = io.BytesIO()
        im.save(buf, 'WEBP', quality=q, method=6, alpha_quality=85)
        if buf.tell() <= limit or q <= 40: break
        q -= 5
    path.write_bytes(buf.getvalue())
    return buf.tell(), q

def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    src = Path(args[0]) if args else Path.home() / 'Downloads' / 'Grid'
    contact = None
    if '--contact' in sys.argv: contact = Path(sys.argv[sys.argv.index('--contact') + 1]); args = [a for a in args if Path(a) != contact]
    manifest, made, missing = {}, [], []
    for file, cols, rows, kind, names in SHEETS:
        p = src / file
        if not p.exists(): missing.append(file); continue
        img = Image.open(p)
        cells, bg, light = cut(img, cols, rows)
        folder, size, limit = KINDS[kind]
        if kind == 'splash' and light: kind = 'sign'
        for name, cell in zip(names, cells):
            if kind in ('icon', 'sign'):
                out = cutout(cell, bg, (1080, 1920) if name.startswith('splash-') else size)
                lim = 400_000 if name.startswith('splash-') else limit
                folder = 'ui'
            else:
                out, lim = cover(cell, size), limit
            dest = PUB / folder / f'{name}.webp'
            n, q = save_webp(out, dest, lim)
            manifest[name] = {'src': f'assets/{folder}/{name}.webp', 'w': out.size[0], 'h': out.size[1], 'bytes': n, 'sheet': file}
            made.append((name, out))
            print(f'{name:22s} {out.size[0]}x{out.size[1]} {n/1024:6.1f} KB q{q}  <- {file} ({cell.size[0]}x{cell.size[1]})')
            if kind == 'tile':
                share = cover(cell, (1200, 630))
                mode = name.split('-', 1)[1]
                sp = PUB / 'cards' / f'share-{mode}.jpg'
                share.save(sp, 'JPEG', quality=82, optimize=True, progressive=True)
                manifest[f'share-{mode}'] = {'src': f'assets/cards/share-{mode}.jpg', 'w': 1200, 'h': 630, 'bytes': sp.stat().st_size, 'sheet': file}
    (PUB / 'manifest.json').write_text(json.dumps({'art': manifest}, indent=1) + '\n')
    print(f'{len(manifest)} files, manifest at public/assets/manifest.json')
    if missing: print('Missing sheets:', ', '.join(missing))
    if contact: contact_sheet(made, contact)

def contact_sheet(made, out, cell=220, cols=8):
    rows = (len(made) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * cell, rows * (cell + 22)), (40, 40, 46))
    d = ImageDraw.Draw(sheet)
    for i, (name, im) in enumerate(made):
        t = im.copy(); t.thumbnail((cell - 10, cell - 10))
        x, y = (i % cols) * cell, (i // cols) * (cell + 22)
        chk = Image.new('RGB', t.size, (90, 90, 100))
        if t.mode == 'RGBA': chk.paste(t, (0, 0), t); t = chk
        sheet.paste(t, (x + (cell - t.size[0]) // 2, y + 5 + (cell - 10 - t.size[1]) // 2))
        d.text((x + 6, y + cell + 4), name, fill=(235, 235, 235))
    sheet.save(out)
    print('contact sheet:', out)

if __name__ == '__main__':
    main()
