#!/usr/bin/env python3
"""Extract all assets from prototype/1073742247 into work/web/assets."""
import gzip
import json
import os
import struct
import sys
from io import BytesIO
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PROTO = os.path.join(ROOT, 'prototype', '1073742247')
OUT = os.path.join(ROOT, 'work', 'web', 'assets')


def load_par(filename):
    path = os.path.join(PROTO, filename)
    with open(path, 'rb') as f:
        data = f.read()
    magic, count = struct.unpack_from('<4sI', data, 0)
    if magic != b'PAR\x00':
        raise ValueError('Bad PAR magic in {}: {}'.format(filename, magic))
    offs = list(struct.unpack_from('<{}I'.format(count), data, 8))
    offs.append(len(data))
    entries = []
    for i in range(count):
        chunk = data[offs[i]:offs[i + 1]]
        fname = ''
        if chunk[:2] == b'\x1f\x8b':
            flg = chunk[3]
            if flg & 8:
                end = chunk.index(b'\x00', 10)
                fname = chunk[10:end].decode('ascii', errors='replace')
            chunk = gzip.decompress(chunk)
        entries.append((fname, chunk))
    return entries


def extract_images():
    img_dir = os.path.join(OUT, 'images')
    os.makedirs(img_dir, exist_ok=True)
    entries = load_par('image')
    meta = []
    magenta_info = []
    for i, (fname, raw) in enumerate(entries):
        im = Image.open(BytesIO(raw)).convert('RGBA')
        w, h = im.size
        px = im.load()
        trans_count = 0
        # Only key pure magenta #FF00FF -> alpha 0
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                if r == 255 and g == 0 and b == 255:
                    px[x, y] = (0, 0, 0, 0)
                    trans_count += 1
        out_path = os.path.join(img_dir, '{}.png'.format(i))
        im.save(out_path, 'PNG')
        meta.append({'id': i, 'name': fname, 'w': w, 'h': h, 'transparentPixels': trans_count})
        if i in (35, 47, 48) and trans_count > 0:
            magenta_info.append((i, w, h, trans_count))
    print('Extracted {} images to {}'.format(len(entries), img_dir))
    if magenta_info:
        print('  NOTE: fullscreen images with magenta pixels keyed:', magenta_info)
    return meta


def extract_sounds():
    snd_dir = os.path.join(OUT, 'sound')
    os.makedirs(snd_dir, exist_ok=True)
    entries = load_par('sound')
    meta = []
    for i, (fname, raw) in enumerate(entries):
        out_path = os.path.join(snd_dir, '{}.mid'.format(i))
        with open(out_path, 'wb') as f:
            f.write(raw)
        meta.append({'id': i, 'name': fname, 'size': len(raw)})
    print('Extracted {} MIDI files to {}'.format(len(entries), snd_dir))
    return meta


def extract_dball():
    entries = load_par('dball')
    db = {}
    for fname, buf in entries:
        magic, rows, cols = struct.unpack_from('<4sII', buf, 0)
        if magic != b'DBS0':
            raise ValueError('Bad DBS0 magic in {}: {}'.format(fname, magic))
        table_end = 12 + rows * cols * 4
        # Explicitly define string columns per table (verified from eg.mod & dump)
        known_str_cols = {
            'dbitem': {1, 5},
            'dbmap': set(),
            'dbmaze': {6},
            'dbnpc': {1},
            'dbsi': set(),
            'dbskill': {1, 2},
            'dbstr': {1},
            'dbconfig': {1, 2},
        }
        str_cols = known_str_cols.get(fname, set())
        parsed_rows = []
        for r in range(rows):
            row = []
            for c in range(cols):
                pos = 12 + (r * cols + c) * 4
                if c in str_cols:
                    off, ln = struct.unpack_from('<HH', buf, pos)
                    if off >= table_end and off + ln <= len(buf):
                        # DBS0 string length includes a 1-byte terminator slot; dbnpc[7] has a corrupt 0xE4 there
                        s = buf[off:off + max(0, ln - 1)].rstrip(b'\x00').decode('utf-8', errors='replace')
                    else:
                        s = ''
                    row.append(s)
                else:
                    row.append(struct.unpack_from('<i', buf, pos)[0])
            parsed_rows.append(row)
        db[fname] = {'rows': rows, 'cols': cols, 'data': parsed_rows}
    out_path = os.path.join(OUT, 'dball.json')
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(db, f, ensure_ascii=False, indent=2)
    print('Extracted {} DB tables to {}'.format(len(db), out_path))
    return {k: v['rows'] for k, v in db.items()}


def extract_maps():
    entries = load_par('mapdata')
    maps = []
    for i, (fname, buf) in enumerate(entries):
        if buf[:4] != b'CMP0':
            raise ValueError('Bad CMP0 magic in map {}'.format(i))
        w, h, layers = struct.unpack_from('<HHH', buf, 4)
        n = w * h
        l0 = list(buf[16:16 + n])
        l1 = list(buf[16 + n:16 + 2 * n])
        l2 = list(buf[16 + 2 * n:16 + 3 * n])
        maps.append({'id': i, 'name': fname, 'w': w, 'h': h, 'layers': layers, 'l0': l0, 'l1': l1, 'l2': l2})
    out_path = os.path.join(OUT, 'maps.json')
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(maps, f, ensure_ascii=False)
    print('Extracted {} maps to {}'.format(len(maps), out_path))
    return len(maps)


def extract_spr():
    entries = load_par('spr')
    sprites = []
    all_flags = set()
    for i, (fname, buf) in enumerate(entries):
        if buf[:4] != b'SPRX':
            raise ValueError('Bad SPRX magic in spr {}'.format(i))
        ver = struct.unpack_from('<H', buf, 4)[0]
        pos = 6
        num_mods = struct.unpack_from('<I', buf, pos)[0]
        pos += 4
        modules = []
        for _ in range(num_mods):
            x, y, w, h = struct.unpack_from('<4i', buf, pos)
            pos += 16
            modules.append([x, y, w, h])
        num_frames = struct.unpack_from('<I', buf, pos)[0]
        pos += 4
        frames = []
        for _ in range(num_frames):
            n_parts, n_rects, n_pts, bx, by, bw, bh = struct.unpack_from('<7i', buf, pos)
            pos += 28
            frames.append({
                '_counts': (n_parts, n_rects, n_pts),
                'bbox': [bx, by, bw, bh],
                'parts': [],
                'rects': [],
                'pts': [],
            })
        # Note from eg.mod:0x17fa4: after ALL frame headers, parts/rects/pts are read per frame!
        # Let's check exact order in eg.mod:0x17ef8..0x18068:
        # Loop r7 = 0..num_frames: reads 28B header, THEN reads n_parts*16B, n_rects*16B, n_pts*8B!
        # Re-parse cleanly with interleaved per-frame layout:
        pos = 6 + 4 + num_mods * 16
        num_frames = struct.unpack_from('<I', buf, pos)[0]
        pos += 4
        frames = []
        for _ in range(num_frames):
            n_parts, n_rects, n_pts, bx, by, bw, bh = struct.unpack_from('<7i', buf, pos)
            pos += 28
            parts = []
            for _ in range(n_parts):
                mi, dx, dy, fl = struct.unpack_from('<4i', buf, pos)
                pos += 16
                all_flags.add(fl)
                parts.append([mi, dx, dy, fl])
            rects = []
            for _ in range(n_rects):
                rx, ry, rw, rh = struct.unpack_from('<4i', buf, pos)
                pos += 16
                rects.append([rx, ry, rw, rh])
            pts = []
            for _ in range(n_pts):
                px, py = struct.unpack_from('<2i', buf, pos)
                pos += 8
                pts.append([px, py])
            frames.append({'bbox': [bx, by, bw, bh], 'parts': parts, 'rects': rects, 'pts': pts})
        num_anims = struct.unpack_from('<I', buf, pos)[0]
        pos += 4
        anims = []
        for _ in range(num_anims):
            n_af = struct.unpack_from('<i', buf, pos)[0]
            pos += 4
            has_delay = buf[pos]
            pos += 1
            loop_flag = struct.unpack_from('<i', buf, pos)[0]
            pos += 4
            aframes = []
            if has_delay == 1:
                for _ in range(n_af):
                    fi, dl = struct.unpack_from('<2i', buf, pos)
                    pos += 8
                    aframes.append([fi, dl])
            else:
                for _ in range(n_af):
                    fi = struct.unpack_from('<i', buf, pos)[0]
                    pos += 4
                    aframes.append([fi, 1])
            anims.append({'hasDelay': has_delay, 'loop': loop_flag, 'frames': aframes})
        if pos != len(buf):
            raise ValueError('SPRX {} trailing bytes: {} != {}'.format(i, pos, len(buf)))
        sprites.append({'id': i, 'version': ver, 'modules': modules, 'frames': frames, 'anims': anims})
    out_path = os.path.join(OUT, 'spr.json')
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(sprites, f, ensure_ascii=False)
    print('Extracted {} sprites to {} (unique part flags: {})'.format(len(sprites), out_path, sorted(all_flags)))
    return len(sprites), sorted(all_flags)


def extract_scripts():
    entries = load_par('script')
    scripts = []
    opcodes = set()
    for i, (fname, buf) in enumerate(entries):
        if buf[:2] != b'SC':
            raise ValueError('Bad SC magic in script {}'.format(i))
        ninst = struct.unpack_from('<H', buf, 2)[0]
        pos = 4
        insts = []
        for _ in range(ninst):
            op, nargs = struct.unpack_from('<HB', buf, pos)
            pos += 3
            opcodes.add(op)
            args = []
            for _ in range(nargs):
                t = buf[pos]
                pos += 1
                if t in (0, 1):
                    v = struct.unpack_from('<i', buf, pos)[0]
                    pos += 4
                    args.append([t, v])
                elif t == 0x10:
                    slen = struct.unpack_from('<I', buf, pos)[0]
                    pos += 4
                    s = buf[pos:pos + slen].rstrip(b'\x00').decode('utf-8', errors='replace')
                    pos += slen
                    args.append([t, s])
                else:
                    raise ValueError('Unknown arg type {} in script {}'.format(t, i))
            insts.append([op, args])
        if pos != len(buf):
            raise ValueError('Script {} trailing bytes: {} != {}'.format(i, pos, len(buf)))
        scripts.append({'id': i, 'insts': insts})
    out_path = os.path.join(OUT, 'scripts.json')
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(scripts, f, ensure_ascii=False)
    print('Extracted {} scripts to {} ({} distinct opcodes)'.format(len(scripts), out_path, len(opcodes)))
    return len(scripts), sorted(opcodes)


def copy_sample_save():
    src = os.path.join(PROTO, 's')
    dst = os.path.join(OUT, 'sample_save.bin')
    with open(src, 'rb') as f:
        data = f.read()
    with open(dst, 'wb') as f:
        f.write(data)
    print('Copied sample save ({} bytes) to {}'.format(len(data), dst))


def main():
    os.makedirs(OUT, exist_ok=True)
    imgs = extract_images()
    snds = extract_sounds()
    db_counts = extract_dball()
    map_count = extract_maps()
    spr_count, part_flags = extract_spr()
    script_count, opcodes = extract_scripts()
    copy_sample_save()
    manifest = {
        'images': imgs,
        'sounds': snds,
        'dbTables': db_counts,
        'mapCount': map_count,
        'sprCount': spr_count,
        'sprPartFlags': part_flags,
        'scriptCount': script_count,
        'opcodes': opcodes,
    }
    manifest_path = os.path.join(OUT, 'manifest.json')
    with open(manifest_path, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print('Wrote manifest to {}'.format(manifest_path))


if __name__ == '__main__':
    main()
