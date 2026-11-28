#!/usr/bin/env python3
"""Shrink Tripo GLB models so the game loads fast on phones.

What it does to each model:
  * textures: scaled down (default 1024 px, small pieces 512 px) and saved as JPEG
  * geometry: stored compactly (KHR_mesh_quantization: 16-bit positions,
    8-bit normals, 16-bit UVs, 16-bit indices); three.js reads this natively
  * drops Tripo's unused extensions; fixes names like "zone-fuel.glb.glb"

Usage (needs Python 3 with Pillow and numpy: pip install pillow numpy):
  python scripts/shrink-models.py C:/Users/me/Downloads/cantan
  python scripts/shrink-models.py zone-fuel.glb raiders.glb --out public/assets/models --size 1024

Files in the output folder with the same name are replaced.
"""
import argparse
import io
import json
import math
import os
import struct
import sys

import numpy as np
from PIL import Image

# Texture size per model (px). Anything not listed uses --size.
SMALL = {
    'piece-camp': 512, 'raiders': 512, 'trading-post': 512,
    'prop-streetlight': 512, 'prop-wreck': 512,
}

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, _version, length = struct.unpack_from('<III', data, 0)
    if magic != 0x46546C67:
        raise ValueError(f'{path} is not a GLB file')
    off, js, binc = 12, None, b''
    while off < length:
        clen, ctype = struct.unpack_from('<II', data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(chunk.decode('utf-8'))
        elif ctype == 0x004E4942:
            binc = chunk
        off += 8 + clen
    return js, binc


def accessor(js, binc, idx):
    acc = js['accessors'][idx]
    bv = js['bufferViews'][acc['bufferView']]
    dt = np.dtype(COMP[acc['componentType']])
    n = NCOMP[acc['type']]
    count = acc['count']
    start = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    stride = bv.get('byteStride') or dt.itemsize * n
    raw = np.frombuffer(binc, dtype=np.uint8, count=stride * (count - 1) + dt.itemsize * n, offset=start)
    rows = np.lib.stride_tricks.as_strided(raw, shape=(count, dt.itemsize * n), strides=(stride, 1))
    out = np.ascontiguousarray(rows).view(dt).reshape(count, n).astype(np.float64)
    if acc.get('normalized'):
        info = np.iinfo(dt)
        out = np.maximum(out / info.max, -1.0) if info.min < 0 else out / info.max
    return out


def node_matrix(node):
    if 'matrix' in node:
        return np.array(node['matrix'], dtype=np.float64).reshape(4, 4).T
    t = node.get('translation', [0, 0, 0])
    x, y, z, w = node.get('rotation', [0, 0, 0, 1])
    s = node.get('scale', [1, 1, 1])
    r = np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])
    m = np.eye(4)
    m[:3, :3] = r * np.array(s)
    m[:3, 3] = t
    return m


def mesh_instances(js):
    """(mesh index, world matrix) for every node with a mesh in the default scene."""
    out = []
    scene = js['scenes'][js.get('scene', 0)]

    def walk(i, parent):
        node = js['nodes'][i]
        m = parent @ node_matrix(node)
        if 'mesh' in node:
            out.append((node['mesh'], m))
        for c in node.get('children', []):
            walk(c, m)
    for i in scene['nodes']:
        walk(i, np.eye(4))
    return out


class Writer:
    def __init__(self):
        self.bin = bytearray()
        self.views = []
        self.accessors = []

    def view(self, data, target=None, stride=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        v = {'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': len(data)}
        if target:
            v['target'] = target
        if stride:
            v['byteStride'] = stride
        self.bin += data
        self.views.append(v)
        return len(self.views) - 1

    def acc(self, view, ctype, count, typ, normalized=False, mn=None, mx=None):
        a = {'bufferView': view, 'componentType': ctype, 'count': int(count), 'type': typ}
        if normalized:
            a['normalized'] = True
        if mn is not None:
            a['min'] = [float(v) if ctype == 5126 else int(v) for v in mn]
            a['max'] = [float(v) if ctype == 5126 else int(v) for v in mx]
        self.accessors.append(a)
        return len(self.accessors) - 1


def shrink_image(raw, max_px, quality):
    img = Image.open(io.BytesIO(raw))
    has_alpha = img.mode in ('RGBA', 'LA') or (img.mode == 'P' and 'transparency' in img.info)
    if has_alpha:
        img = img.convert('RGBA')
        if img.getchannel('A').getextrema() == (255, 255):
            has_alpha = False
    img = img.convert('RGBA' if has_alpha else 'RGB')
    w, h = img.size
    scale = min(1.0, max_px / max(w, h))
    if scale < 1.0:
        img = img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
    buf = io.BytesIO()
    if has_alpha:
        img.save(buf, 'PNG', optimize=True)
        return buf.getvalue(), 'image/png', img.size
    img.save(buf, 'JPEG', quality=quality, optimize=True)
    return buf.getvalue(), 'image/jpeg', img.size


def shrink(path, out_path, max_px, quality):
    js, binc = read_glb(path)
    name = os.path.basename(out_path)[:-4]
    w = Writer()
    out = {
        'asset': {'version': '2.0', 'generator': 'GridDown shrink-models'},
        'extensionsUsed': ['KHR_mesh_quantization'],
        'extensionsRequired': ['KHR_mesh_quantization'],
        'scene': 0, 'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [],
        'materials': [], 'textures': [], 'images': [], 'samplers': [{}],
    }

    # images and textures
    img_map, tex_map = {}, {}
    for ti, tex in enumerate(js.get('textures', [])):
        src = tex.get('source')
        if src is None:
            continue
        if src not in img_map:
            im = js['images'][src]
            bv = js['bufferViews'][im['bufferView']]
            raw = binc[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']]
            data, mime, size = shrink_image(raw, max_px, quality)
            out['images'].append({'name': f'{name}-{len(out["images"])}', 'mimeType': mime, 'bufferView': w.view(data)})
            img_map[src] = len(out['images']) - 1
        out['textures'].append({'source': img_map[src], 'sampler': 0})
        tex_map[ti] = len(out['textures']) - 1

    # materials (PBR basics only)
    def texref(ref):
        if not ref or ref.get('index') not in tex_map:
            return None
        r = {'index': tex_map[ref['index']]}
        for k in ('scale', 'strength'):
            if k in ref:
                r[k] = ref[k]
        return r

    for m in js.get('materials', []):
        pbr_in = m.get('pbrMetallicRoughness', {})
        pbr = {k: pbr_in[k] for k in ('baseColorFactor', 'metallicFactor', 'roughnessFactor') if k in pbr_in}
        for k in ('baseColorTexture', 'metallicRoughnessTexture'):
            r = texref(pbr_in.get(k))
            if r:
                pbr[k] = r
        mat = {'name': m.get('name', 'material'), 'pbrMetallicRoughness': pbr}
        for k in ('normalTexture', 'occlusionTexture', 'emissiveTexture'):
            r = texref(m.get(k))
            if r:
                mat[k] = r
        for k in ('emissiveFactor', 'alphaMode', 'alphaCutoff', 'doubleSided'):
            if k in m:
                mat[k] = m[k]
        out['materials'].append(mat)

    # geometry: bake node transforms, then quantize
    for mi, world in mesh_instances(js):
        mesh = js['meshes'][mi]
        prims = []
        for p in mesh['primitives']:
            if p.get('mode', 4) != 4:
                continue
            pos = accessor(js, binc, p['attributes']['POSITION'])
            pos = (np.c_[pos, np.ones(len(pos))] @ world.T)[:, :3]
            nrm = None
            if 'NORMAL' in p['attributes']:
                nm = np.linalg.inv(world[:3, :3]).T
                nrm = accessor(js, binc, p['attributes']['NORMAL']) @ nm.T
                nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
            uv = accessor(js, binc, p['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in p['attributes'] else None
            idx = accessor(js, binc, p['indices'])[:, 0].astype(np.uint32) if 'indices' in p else np.arange(len(pos), dtype=np.uint32)
            if np.linalg.det(world[:3, :3]) < 0:
                idx = idx.reshape(-1, 3)[:, ::-1].reshape(-1)
            prims.append((pos, nrm, uv, idx, p.get('material')))
        if not prims:
            continue
        allpos = np.vstack([q[0] for q in prims])
        lo, hi = allpos.min(0), allpos.max(0)
        center = (lo + hi) / 2
        step = max(float((hi - lo).max()), 1e-9) / 65534.0
        out_prims = []
        for pos, nrm, uv, idx, mat in prims:
            n = len(pos)
            attrs = {}
            q = np.zeros((n, 4), dtype=np.int16)
            q[:, :3] = np.clip(np.rint((pos - center) / step), -32767, 32767).astype(np.int16)
            attrs['POSITION'] = w.acc(w.view(q.tobytes(), 34962, 8), 5122, n, 'VEC3', mn=q[:, :3].min(0), mx=q[:, :3].max(0))
            if nrm is not None:
                qn = np.zeros((n, 4), dtype=np.int8)
                qn[:, :3] = np.clip(np.rint(nrm * 127), -127, 127).astype(np.int8)
                attrs['NORMAL'] = w.acc(w.view(qn.tobytes(), 34962, 4), 5120, n, 'VEC3', normalized=True)
            if uv is not None:
                if uv.min() >= -1e-6 and uv.max() <= 1 + 1e-6:
                    qu = np.clip(np.rint(uv * 65535), 0, 65535).astype(np.uint16)
                    attrs['TEXCOORD_0'] = w.acc(w.view(qu.tobytes(), 34962), 5123, n, 'VEC2', normalized=True)
                else:
                    attrs['TEXCOORD_0'] = w.acc(w.view(uv.astype(np.float32).tobytes(), 34962), 5126, n, 'VEC2')
            if n <= 65535:
                ib = idx.astype(np.uint16)
                ind = w.acc(w.view(ib.tobytes(), 34963), 5123, len(ib), 'SCALAR')
            else:
                ind = w.acc(w.view(idx.tobytes(), 34963), 5125, len(idx), 'SCALAR')
            prim = {'attributes': attrs, 'indices': ind}
            if mat is not None:
                prim['material'] = mat
            out_prims.append(prim)
        out['meshes'].append({'name': name, 'primitives': out_prims})
        out['nodes'].append({'name': name, 'mesh': len(out['meshes']) - 1,
                             'translation': [float(v) for v in center], 'scale': [step, step, step]})
        out['scenes'][0]['nodes'].append(len(out['nodes']) - 1)

    for k in ('materials', 'textures', 'images'):
        if not out[k]:
            del out[k]
    if 'textures' not in out:
        del out['samplers']
    out['bufferViews'] = w.views
    out['accessors'] = w.accessors
    out['buffers'] = [{'byteLength': len(w.bin)}]

    jb = json.dumps(out, separators=(',', ':')).encode('utf-8')
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    bb = bytes(w.bin) + b'\0' * ((4 - len(w.bin) % 4) % 4)
    total = 12 + 8 + len(jb) + 8 + len(bb)
    with open(out_path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(jb), 0x4E4F534A) + jb)
        f.write(struct.pack('<II', len(bb), 0x004E4942) + bb)
    return total


def clean_name(fname):
    base = os.path.basename(fname)
    while base.lower().endswith('.glb'):
        base = base[:-4]
    return base


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('inputs', nargs='+', help='GLB files or folders of GLB files')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'models'))
    ap.add_argument('--size', type=int, default=1024, help='max texture size in px (default 1024)')
    ap.add_argument('--quality', type=int, default=85, help='JPEG quality (default 85)')
    ap.add_argument('--skip-faces', type=int, default=200000, help='skip models with more triangles than this')
    a = ap.parse_args()

    files = []
    for p in a.inputs:
        if os.path.isdir(p):
            files += [os.path.join(p, f) for f in sorted(os.listdir(p)) if f.lower().endswith('.glb')]
        else:
            files.append(p)
    os.makedirs(a.out, exist_ok=True)
    for f in files:
        name = clean_name(f)
        js, _ = read_glb(f)
        tris = 0
        for p in (pr for m in js.get('meshes', []) for pr in m['primitives']):
            tris += js['accessors'][p['indices']]['count'] // 3 if 'indices' in p else js['accessors'][p['attributes']['POSITION']]['count'] // 3
        if tris > a.skip_faces:
            print(f'skip  {name}: {tris:,} triangles is too heavy for the board (remake it with a face limit)')
            continue
        size = SMALL.get(name, a.size)
        out_path = os.path.join(a.out, name + '.glb')
        before = os.path.getsize(f)
        after = shrink(f, out_path, size, a.quality)
        print(f'ok    {name}: {tris:,} triangles, {before / 1e6:.1f} MB -> {after / 1e6:.2f} MB ({size}px textures)')


if __name__ == '__main__':
    sys.exit(main())
