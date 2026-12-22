#!/usr/bin/env python3
"""Verify integrity of extracted assets in work/web/assets."""
import json
import os
import struct
import sys
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
ASSETS = os.path.join(ROOT, 'work', 'web', 'assets')


def main():
    errors = []
    # Images
    for i in range(53):
        p = os.path.join(ASSETS, 'images', '{}.png'.format(i))
        if not os.path.exists(p):
            errors.append('Missing image {}'.format(i))
            continue
        im = Image.open(p)
        if im.mode != 'RGBA':
            errors.append('Image {} mode is {}, expected RGBA'.format(i, im.mode))
    # Sounds
    for i in range(12):
        p = os.path.join(ASSETS, 'sound', '{}.mid'.format(i))
        if not os.path.exists(p):
            errors.append('Missing sound {}'.format(i))
            continue
        with open(p, 'rb') as f:
            hdr = f.read(4)
        if hdr != b'MThd':
            errors.append('Sound {} bad MIDI header: {}'.format(i, hdr))
    # dball.json
    with open(os.path.join(ASSETS, 'dball.json'), 'r', encoding='utf-8') as f:
        db = json.load(f)
    expected_db = {
        'dbitem': 71, 'dbmap': 7, 'dbmaze': 70, 'dbnpc': 24,
        'dbsi': 26, 'dbskill': 6, 'dbstr': 28, 'dbconfig': 2,
    }
    for k, rows in expected_db.items():
        if k not in db or len(db[k]['data']) != rows:
            errors.append('DB table {} count mismatch'.format(k))
    # Check dbsi references valid spr & img
    for row in db['dbsi']['data']:
        si, sp, im = row
        if not (0 <= sp < 16):
            errors.append('dbsi[{}] bad spr {}'.format(si, sp))
        if not (0 <= im < 53):
            errors.append('dbsi[{}] bad img {}'.format(si, im))
    # maps.json
    with open(os.path.join(ASSETS, 'maps.json'), 'r', encoding='utf-8') as f:
        maps = json.load(f)
    if len(maps) != 9:
        errors.append('Expected 9 maps, got {}'.format(len(maps)))
    for m in maps:
        n = m['w'] * m['h']
        if len(m['l0']) != n or len(m['l1']) != n or len(m['l2']) != n:
            errors.append('Map {} layer size mismatch'.format(m['id']))
    # spr.json
    with open(os.path.join(ASSETS, 'spr.json'), 'r', encoding='utf-8') as f:
        sprs = json.load(f)
    if len(sprs) != 16:
        errors.append('Expected 16 sprites, got {}'.format(len(sprs)))
    for s in sprs:
        nm = len(s['modules'])
        nf = len(s['frames'])
        for fi, fr in enumerate(s['frames']):
            for p in fr['parts']:
                if not (0 <= p[0] < nm):
                    errors.append('spr[{}] frame[{}] bad mod_idx {}'.format(s['id'], fi, p[0]))
        for ai, an in enumerate(s['anims']):
            for af in an['frames']:
                if not (0 <= af[0] < nf):
                    errors.append('spr[{}] anim[{}] bad frame_idx {}'.format(s['id'], ai, af[0]))
    # scripts.json
    with open(os.path.join(ASSETS, 'scripts.json'), 'r', encoding='utf-8') as f:
        scripts = json.load(f)
    if len(scripts) != 139:
        errors.append('Expected 139 scripts, got {}'.format(len(scripts)))
    known_ops = {
        0x00, 0x01, 0x02, 0x03, 0x04, 0x05,
        0x64, 0x67, 0x68, 0x69,
        0xc8, 0xc9, 0xca, 0xcb, 0xcc, 0xcd, 0xce, 0xcf,
        0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd7, 0xd8, 0xd9,
        0xdc, 0xdd, 0xde, 0xdf, 0xe2, 0xe4, 0xe5, 0xe6, 0xe7,
        0xe8, 0xe9, 0xea, 0xeb, 0xec, 0xed, 0xee,
    }
    used_ops = set()
    for sc in scripts:
        for op, args in sc['insts']:
            used_ops.add(op)
            if op not in known_ops:
                errors.append('Unknown opcode 0x{:x} in script {}'.format(op, sc['id']))
    # Check sample save matches expected structure (536 bytes)
    save_path = os.path.join(ASSETS, 'sample_save.bin')
    with open(save_path, 'rb') as f:
        sdata = f.read()
    if len(sdata) != 536:
        errors.append('sample_save.bin size is {}, expected 536'.format(len(sdata)))
    else:
        off = 104 + 120
        inv_cnt = struct.unpack_from('<i', sdata, off)[0]
        off += 4 + inv_cnt * 8
        st_cnt = struct.unpack_from('<i', sdata, off)[0]
        off += 4 + st_cnt * 8 + 48 + 24
        if off != 536:
            errors.append('sample_save.bin parsed end {} != 536 (inv={}, st={})'.format(off, inv_cnt, st_cnt))
        else:
            stats = struct.unpack_from('<26i', sdata, 0)
            print('Sample save verified: LV={}, HP={}/{}, Hunger={}, Gold={}, STR={}, STA={}, inv={}, storage={}'.format(
                stats[16], stats[0], stats[2], stats[4], stats[19], stats[6], stats[5], inv_cnt, st_cnt))

    if errors:
        print('VERIFICATION FAILED ({} errors):'.format(len(errors)))
        for e in errors[:20]:
            print('  -', e)
        sys.exit(1)
    print('ALL CHECKS PASSED: 53 PNGs, 12 MIDIs, 8 DB tables, 9 maps, 16 SPRXs, 139 scripts ({} opcodes), 536B save.'.format(
        len(used_ops)))


if __name__ == '__main__':
    main()
