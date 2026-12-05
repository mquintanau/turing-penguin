"""Minimal binary-FBX (7.x) -> OBJ converter, pure python (struct + zlib).

Usage: python3 -I fbx2obj.py <in.fbx> <out_dir> [--dump]
Writes one OBJ per material (positions, uvs, normals), with all parts
placed in a shared, normalized coordinate frame (Y up, height ~ 2, centered).
"""
import struct, zlib, sys, os, math

def read_fbx(path):
    data = open(path, 'rb').read()
    assert data[:20] == b'Kaydara FBX Binary  ', 'not binary FBX'
    version = struct.unpack_from('<I', data, 23)[0]
    wide = version >= 7500
    hdr = 25 if wide else 13

    def read_prop(o):
        t = chr(data[o]); o += 1
        if t == 'Y': return struct.unpack_from('<h', data, o)[0], o + 2
        if t == 'C': return data[o] != 0, o + 1
        if t == 'I': return struct.unpack_from('<i', data, o)[0], o + 4
        if t == 'F': return struct.unpack_from('<f', data, o)[0], o + 4
        if t == 'D': return struct.unpack_from('<d', data, o)[0], o + 8
        if t == 'L': return struct.unpack_from('<q', data, o)[0], o + 8
        if t in 'fdlib':
            n, enc, clen = struct.unpack_from('<III', data, o); o += 12
            raw = data[o:o + clen]; o += clen
            if enc == 1: raw = zlib.decompress(raw)
            fmt = {'f': 'f', 'd': 'd', 'l': 'q', 'i': 'i', 'b': 'B'}[t]
            return list(struct.unpack('<%d%s' % (n, fmt), raw)), o
        if t in 'SR':
            n = struct.unpack_from('<I', data, o)[0]; o += 4
            raw = data[o:o + n]; o += n
            if t == 'S': raw = raw.decode('utf-8', 'replace')
            return raw, o
        raise ValueError('bad prop type %r at %d' % (t, o))

    def read_node(o):
        if wide:
            end, nprops, plen = struct.unpack_from('<QQQ', data, o); o += 24
        else:
            end, nprops, plen = struct.unpack_from('<III', data, o); o += 12
        nlen = data[o]; o += 1
        if end == 0: return None, o
        name = data[o:o + nlen].decode(); o += nlen
        props = []
        for _ in range(nprops):
            v, o = read_prop(o); props.append(v)
        kids = []
        while o < end - hdr or (o < end and end - o != hdr):
            if o >= end: break
            k, o2 = read_node(o)
            if k is None: o = o2; break
            kids.append(k); o = o2
        return {'name': name, 'props': props, 'kids': kids}, end

    o = 27; top = []
    while o < len(data) - hdr:
        n, o = read_node(o)
        if n is None: break
        top.append(n)
    return top

def kid(n, name):
    for k in n['kids']:
        if k['name'] == name: return k
    return None

def kids(n, name):
    return [k for k in n['kids'] if k['name'] == name]

def props70(n):
    out = {}
    p = kid(n, 'Properties70')
    if p:
        for P in kids(p, 'P'):
            out[P['props'][0]] = P['props'][4:]
    return out

# ---------- matrix helpers (row-major 4x4, column vectors) ----------
def mat_mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]
def ident():
    return [[1.0 if i == j else 0.0 for j in range(4)] for i in range(4)]
def trans(t):
    m = ident(); m[0][3], m[1][3], m[2][3] = t; return m
def scale(s):
    m = ident(); m[0][0], m[1][1], m[2][2] = s; return m
def rot_euler_xyz(r):
    # FBX default rotation order XYZ: R = Rz * Ry * Rx
    x, y, z = [math.radians(v) for v in r]
    cx, sx, cy, sy, cz, sz = math.cos(x), math.sin(x), math.cos(y), math.sin(y), math.cos(z), math.sin(z)
    Rx = [[1, 0, 0, 0], [0, cx, -sx, 0], [0, sx, cx, 0], [0, 0, 0, 1]]
    Ry = [[cy, 0, sy, 0], [0, 1, 0, 0], [-sy, 0, cy, 0], [0, 0, 0, 1]]
    Rz = [[cz, -sz, 0, 0], [sz, cz, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
    return mat_mul(Rz, mat_mul(Ry, Rx))
def apply(m, p, w=1.0):
    return [m[i][0] * p[0] + m[i][1] * p[1] + m[i][2] * p[2] + m[i][3] * w for i in range(3)]

def local_matrix(model):
    P = props70(model)
    T = P.get('Lcl Translation', [0, 0, 0])
    R = P.get('Lcl Rotation', [0, 0, 0])
    S = P.get('Lcl Scaling', [1, 1, 1])
    pre = P.get('PreRotation', [0, 0, 0])
    post = P.get('PostRotation', [0, 0, 0])
    Roff = P.get('RotationOffset', [0, 0, 0]); Rp = P.get('RotationPivot', [0, 0, 0])
    Soff = P.get('ScalingOffset', [0, 0, 0]); Sp = P.get('ScalingPivot', [0, 0, 0])
    neg = lambda v: [-a for a in v]
    # FBX: T * Roff * Rp * Rpre * R * Rpost^-1 * Rp^-1 * Soff * Sp * S * Sp^-1
    post_inv = [[rot_euler_xyz(post)[j][i] for j in range(4)] for i in range(4)]
    m = ident()
    for x in [trans(T), trans(Roff), trans(Rp), rot_euler_xyz(pre), rot_euler_xyz(R), post_inv,
              trans(neg(Rp)), trans(Soff), trans(Sp), scale(S), trans(neg(Sp))]:
        m = mat_mul(m, x)
    return m, P

def geometric_matrix(P):
    T = P.get('GeometricTranslation', [0, 0, 0])
    R = P.get('GeometricRotation', [0, 0, 0])
    S = P.get('GeometricScaling', [1, 1, 1])
    return mat_mul(trans(T), mat_mul(rot_euler_xyz(R), scale(S)))

def layer_values(layer, data_name, index_name, poly_vert_idx, cp_index, poly_of_pv, ncomp):
    if layer is None: return None
    mapping = kid(layer, 'MappingInformationType')['props'][0]
    ref = kid(layer, 'ReferenceInformationType')['props'][0]
    arr = kid(layer, data_name)['props'][0]
    vals = [arr[i:i + ncomp] for i in range(0, len(arr), ncomp)]
    idx_node = kid(layer, index_name)
    idx = idx_node['props'][0] if idx_node else None
    out = []
    for pv in range(len(poly_vert_idx)):
        if mapping in ('ByPolygonVertex',):
            k = pv
        elif mapping in ('ByVertice', 'ByVertex', 'ByControlPoint'):
            k = cp_index[pv]
        elif mapping == 'ByPolygon':
            k = poly_of_pv[pv]
        elif mapping == 'AllSame':
            k = 0
        else:
            raise ValueError(mapping)
        if ref in ('IndexToDirect', 'Index') and idx is not None:
            k = idx[k]
        out.append(vals[k])
    return out

def main():
    src, out_dir = sys.argv[1], sys.argv[2]
    dump = '--dump' in sys.argv
    top = read_fbx(src)
    T = {n['name']: n for n in top}
    gs = props70(kid(T['GlobalSettings'], 'Properties70') and T['GlobalSettings'])
    objects = T['Objects']
    by_id = {}
    for n in objects['kids']:
        by_id[n['props'][0]] = n
    parent = {}
    oo_children = {}
    for c in T['Connections']['kids']:
        kind, child, par = c['props'][0], c['props'][1], c['props'][2]
        if kind == 'OO':
            oo_children.setdefault(par, []).append(child)
            if child in by_id and by_id[child]['name'] == 'Model':
                parent[child] = par
    if dump:
        print('GlobalSettings:', {k: v for k, v in gs.items() if 'Axis' in k or 'Unit' in k})
        for n in objects['kids']:
            if n['name'] in ('Model', 'Geometry', 'Material', 'Texture', 'Video'):
                print(n['name'], n['props'][0], n['props'][1].split('\x00')[0], n['props'][2] if len(n['props']) > 2 else '',
                      '-> parent', parent.get(n['props'][0]))
        for c in T['Connections']['kids']:
            a, b = by_id.get(c['props'][1]), by_id.get(c['props'][2])
            if a and b and a['name'] in ('Geometry', 'Material') and b['name'] == 'Model':
                print('  conn', a['name'], a['props'][1].split('\x00')[0], '->', b['props'][1].split('\x00')[0])

    def world(mid):
        m, P = local_matrix(by_id[mid])
        p = parent.get(mid, 0)
        if p and p in by_id and by_id[p]['name'] == 'Model':
            return mat_mul(world(p), m)
        return m

    # axis conversion to Y-up
    up_axis = gs.get('UpAxis', [1])[0]; up_sign = gs.get('UpAxisSign', [1])[0]
    groups = {}  # material name -> list of (v, vt, vn) faces
    for mid, n in by_id.items():
        if n['name'] != 'Model': continue
        geoms = [by_id[c] for c in oo_children.get(mid, []) if c in by_id and by_id[c]['name'] == 'Geometry']
        mats = [by_id[c] for c in oo_children.get(mid, []) if c in by_id and by_id[c]['name'] == 'Material']
        if not geoms: continue
        W = world(mid)
        _, P = local_matrix(n)
        W = mat_mul(W, geometric_matrix(P))
        # normal matrix: inverse transpose of 3x3 (assume near-orthogonal * scale; use cofactor)
        a = [row[:3] for row in W[:3]]
        cof = [[a[(i+1)%3][(j+1)%3]*a[(i+2)%3][(j+2)%3] - a[(i+1)%3][(j+2)%3]*a[(i+2)%3][(j+1)%3] for j in range(3)] for i in range(3)]
        for g in geoms:
            verts = kid(g, 'Vertices')['props'][0]
            cps = [verts[i:i + 3] for i in range(0, len(verts), 3)]
            pvi = kid(g, 'PolygonVertexIndex')['props'][0]
            cp_index = [i if i >= 0 else ~i for i in pvi]
            polys, cur, poly_of_pv = [], [], []
            for pv, i in enumerate(pvi):
                cur.append(pv); poly_of_pv.append(len(polys))
                if i < 0: polys.append(cur); cur = []
            uvs = layer_values(kid(g, 'LayerElementUV'), 'UV', 'UVIndex', pvi, cp_index, poly_of_pv, 2)
            nrm = layer_values(kid(g, 'LayerElementNormal'), 'Normals', 'NormalsIndex', pvi, cp_index, poly_of_pv, 3)
            lm = kid(g, 'LayerElementMaterial')
            if lm is not None:
                mapping = kid(lm, 'MappingInformationType')['props'][0]
                marr = kid(lm, 'Materials')['props'][0]
            else:
                mapping, marr = 'AllSame', [0]
            wp = [apply(W, p) for p in cps]
            for pi, poly in enumerate(polys):
                mi = marr[0] if mapping == 'AllSame' else marr[pi]
                mname = mats[mi]['props'][1].split('\x00')[0] if mi < len(mats) else 'default'
                face = []
                for pv in poly:
                    p = wp[cp_index[pv]]
                    t = uvs[pv] if uvs else [0, 0]
                    nn = nrm[pv] if nrm else [0, 1, 0]
                    nw = [sum(cof[i][j] * nn[j] for j in range(3)) for i in range(3)]
                    face.append((p, t, nw))
                groups.setdefault(mname, []).append(face)

    def to_y_up(p):
        if up_axis == 2:  # Z up -> Y up
            return [p[0], p[2] * up_sign, -p[1] * up_sign]
        return p
    allp = []
    for faces in groups.values():
        for f in faces:
            for c in f:
                allp.append(to_y_up(c[0]))
    mn = [min(p[i] for p in allp) for i in range(3)]
    mx = [max(p[i] for p in allp) for i in range(3)]
    ctr = [(mn[i] + mx[i]) / 2 for i in range(3)]
    s = 2.0 / (mx[1] - mn[1])
    print('bbox', mn, mx, 'scale', s)
    os.makedirs(out_dir, exist_ok=True)
    for mname, faces in groups.items():
        lines = ['# converted from FBX, material %s' % mname]
        vl, tl, nl, fl = [], [], [], []
        vi = 1
        seen = {}
        for f in faces:
            idx = []
            for (p, t, nw) in f:
                p = to_y_up(p); nw = to_y_up(nw)
                L = math.sqrt(sum(x * x for x in nw)) or 1
                sv = 'v %.5f %.5f %.5f' % tuple((p[i] - ctr[i]) * s for i in range(3))
                st = 'vt %.5f %.5f' % (t[0], t[1])
                sn = 'vn %.4f %.4f %.4f' % tuple(x / L for x in nw)
                key = (sv, st, sn)
                if key not in seen:
                    seen[key] = vi; vi += 1
                    vl.append(sv); tl.append(st); nl.append(sn)
                idx.append(seen[key])
            for k in range(1, len(idx) - 1):  # fan triangulate
                a, b, c = idx[0], idx[k], idx[k + 1]
                fl.append('f %d/%d/%d %d/%d/%d %d/%d/%d' % (a, a, a, b, b, b, c, c, c))
        safe = ''.join(ch if ch.isalnum() else '_' for ch in mname).strip('_').lower() or 'part'
        path = os.path.join(out_dir, safe + '.obj')
        open(path, 'w').write('\n'.join(lines + vl + tl + nl + fl) + '\n')
        print('wrote', path, len(faces), 'polys', vi - 1, 'verts')

main()
