"""Builds public/models.glb: vehicles, trees, street furniture and the giant objects on the roofs.

    blender --background --python assets/models.py

Each model is a few primitives, coloured by corner. Shade in the corners (ambient occlusion) is baked into
the colours. The colour's alpha is a flag the game reads: 1 plain, 0.5 takes the instance's own colour
(car paint, clothes), 0 glows at night. Vehicles look towards -Y here, +Z in the game. Metres."""

import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

PLAIN, TINT, GLOW = 1.0, 0.5, 0.0
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "models.glb")
random.seed(7)

WHITE, CREAM, GREY, DARK, BLACK = "#eef0ee", "#e9dfc7", "#8d949a", "#3c4650", "#1c2127"
RED, ORANGE, YELLOW, GREEN, TEAL, BLUE = "#c8443a", "#e08a3c", "#efc348", "#5f9b4a", "#1d9a8e", "#3c74b8"
BROWN, WOOD, STEEL, GLASS, RUST = "#7a5238", "#b98a57", "#b9c2c8", "#9fd0dc", "#a4623c"


def linear(colour):
    channels = [int(colour[k : k + 2], 16) / 255 for k in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]


class Model:
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.colour = self.bm.loops.layers.float_color.new("Color")
        self.painted = self.bm.faces.layers.int.new("painted")  # not face.tag: the bevel tool clears it

    def paint(self, colour, kind=PLAIN, smooth=False):
        """Colours whatever was added since the last call."""
        rgb = linear(colour)
        for face in self.bm.faces:
            if not face[self.painted]:
                face[self.painted] = 1
                face.smooth = smooth
                for loop in face.loops:
                    loop[self.colour] = (*rgb, kind)
        return self

    def box(self, at, size, colour, bevel=0.0, kind=PLAIN, turn=None):
        """A box standing on `at` (middle of its underside)."""
        m = Matrix.Translation(Vector(at) + Vector((0, 0, size[2] / 2)))
        if turn:
            m = m @ Matrix.Rotation(math.radians(turn[0]), 4, turn[1])
        verts = bmesh.ops.create_cube(self.bm, size=1, matrix=m @ Matrix.Diagonal((*size, 1)))["verts"]
        if bevel:
            edges = {e for v in verts for e in v.link_edges}
            bmesh.ops.bevel(self.bm, geom=list(edges), offset=bevel, segments=1, affect="EDGES")
        return self.paint(colour, kind)

    def lathe(self, at, profile, colour, n=16, kind=PLAIN, axis=None, smooth=True):
        """A solid of revolution: `profile` lists (radius, height). `axis` lays it along x or y."""
        turn = {None: Matrix(), "x": Matrix.Rotation(math.pi / 2, 4, "Y"), "y": Matrix.Rotation(math.pi / 2, 4, "X")}[axis]
        m = Matrix.Translation(at) @ turn
        rings = []
        for r, z in profile:
            if r < 1e-4:
                rings.append([self.bm.verts.new(m @ Vector((0, 0, z)))])
            else:
                rings.append([self.bm.verts.new(m @ Vector((r * math.cos(a), r * math.sin(a), z)))
                              for a in (2 * math.pi * k / n for k in range(n))])
        for low, high in zip(rings, rings[1:]):
            for k in range(n):
                a, b = low[k % len(low)], low[(k + 1) % len(low)]
                c, d = high[(k + 1) % len(high)], high[k % len(high)]
                corners = list(dict.fromkeys((a, b, c, d)))
                if len(corners) > 2:
                    self.bm.faces.new(corners)
        if len(rings[0]) > 1:
            self.bm.faces.new(rings[0][::-1])
        if len(rings[-1]) > 1:
            self.bm.faces.new(rings[-1])
        return self.paint(colour, kind, smooth)

    def cyl(self, at, r, h, colour, n=16, r2=None, kind=PLAIN, axis=None):
        return self.lathe(at, [(r, 0), (r if r2 is None else r2, h)], colour, n, kind, axis, smooth=False)

    def ball(self, at, r, colour, n=14, squash=1.0, kind=PLAIN):
        rows = max(5, n // 2)
        ring = [(r * math.sin(math.pi * k / rows), -r * squash * math.cos(math.pi * k / rows)) for k in range(rows + 1)]
        return self.lathe(at, ring, colour, n, kind)

    def blob(self, at, r, colour, squash=0.85, rough=0.18):
        """A lumpy ball: foliage."""
        verts = bmesh.ops.create_icosphere(self.bm, subdivisions=2, radius=r, matrix=Matrix.Translation(at))["verts"]
        for v in verts:
            d = v.co - Vector(at)
            v.co = Vector(at) + Vector((d.x, d.y, d.z * squash)) * (1 + rough * (random.random() - 0.5) * 2)
        return self.paint(colour)

    def slab(self, points, y0, y1, colour, kind=PLAIN, axis="y", smooth=False):
        """An outline drawn in (x, z), given thickness along y (or drawn in (y, z), thickness along x)."""
        def at(p, d):
            return Vector((p[0], d, p[1])) if axis == "y" else Vector((d, p[0], p[1]))
        front = [self.bm.verts.new(at(p, y0)) for p in points]
        back = [self.bm.verts.new(at(p, y1)) for p in points]
        self.bm.faces.new(front)
        self.bm.faces.new(back[::-1])
        for k in range(len(points)):
            self.bm.faces.new((front[k], back[k], back[(k + 1) % len(points)], front[(k + 1) % len(points)]))
        return self.paint(colour, kind, smooth)

    def rod(self, a, b, r, colour, n=6, kind=PLAIN):
        a, b = Vector(a), Vector(b)
        m = Matrix.Translation((a + b) / 2) @ (b - a).to_track_quat("Z", "Y").to_matrix().to_4x4()
        bmesh.ops.create_cone(self.bm, cap_ends=True, segments=n, radius1=r, radius2=r, depth=(b - a).length, matrix=m)
        return self.paint(colour, kind)

    def torus(self, at, big, small, colour, n=16, m=8, axis=None, kind=PLAIN):
        ring = [(big + small * math.cos(2 * math.pi * k / m), small * math.sin(2 * math.pi * k / m)) for k in range(m)]
        turn = {None: Matrix(), "x": Matrix.Rotation(math.pi / 2, 4, "Y"), "y": Matrix.Rotation(math.pi / 2, 4, "X")}[axis]
        place = Matrix.Translation(at) @ turn
        grid = [[self.bm.verts.new(place @ Vector((r * math.cos(a), r * math.sin(a), z))) for r, z in ring]
                for a in (2 * math.pi * k / n for k in range(n))]
        for i in range(n):
            for j in range(m):
                self.bm.faces.new((grid[i][j], grid[(i + 1) % n][j], grid[(i + 1) % n][(j + 1) % m], grid[i][(j + 1) % m]))
        return self.paint(colour, kind, smooth=True)

    def finish(self):
        bm = self.bm
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        size = max(max(v.co[k] for v in bm.verts) - min(v.co[k] for v in bm.verts) for k in range(3))
        # Shade needs corners to live on: cut the long edges first.
        for _ in range(2):
            long = [e for e in bm.edges if e.calc_length() > size / 4]
            if long and len(bm.faces) < 900:
                bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.normal_update()
        tree = BVHTree.FromBMesh(bm)
        reach, rays = size * 0.35, []
        for k in range(28):  # evenly spread, denser near the normal
            up = math.sqrt((k + 0.5) / 28)
            turn = k * 2.399963
            flat = math.sqrt(1 - up * up)
            rays.append((flat * math.cos(turn), flat * math.sin(turn), up))
        seen = {}
        for face in bm.faces:
            for loop in face.loops:
                key = (loop.vert.index, tuple(round(c, 2) for c in face.normal))
                if key not in seen:
                    basis = face.normal.to_track_quat("Z", "Y").to_matrix()
                    start = loop.vert.co.lerp(face.calc_center_median(), 0.06) + face.normal * size * 0.002
                    hits = 0.0
                    for ray in rays:
                        way = basis @ Vector(ray)
                        hit = tree.ray_cast(start, way, reach)
                        if hit[0]:
                            hits += 1 - hit[3] / reach
                        elif way.z < 0 and start.z < reach * 0.5:
                            hits += 0.5
                    seen[key] = 1 - 0.75 * min(1.0, 1.25 * hits / len(rays))
                colour = loop[self.colour]
                if colour[3] > 0.1:
                    shade = seen[key]
                    loop[self.colour] = (colour[0] * shade, colour[1] * shade, colour[2] * shade, colour[3])
        mesh = bpy.data.meshes.new(self.name)
        bm.to_mesh(mesh)
        mesh.color_attributes.render_color_index = 0  # the one the exporter writes
        mesh.materials.append(MATERIAL)
        bpy.context.scene.collection.objects.link(bpy.data.objects.new(self.name, mesh))
        print(f"{self.name}: {len(mesh.polygons)} triangles")
        bm.free()


bpy.ops.wm.read_factory_settings(use_empty=True)
MATERIAL = bpy.data.materials.new("painted")


def wheel(m, x, y, r, wide=0.24):
    side = 1 if x > 0 else -1
    m.cyl((x - wide / 2, y, r), r, wide, BLACK, 14, axis="x")
    m.cyl((x + side * wide * 0.5 - 0.02, y, r), r * 0.58, 0.04, STEEL, 10, axis="x")


# ---- vehicles -------------------------------------------------------------------------------------------

def car(name, k=1.0, colour=WHITE):
    m = Model(name)
    body = [(-2.15, 0.35), (-2.2, 0.62), (-2.05, 0.84), (-1.1, 0.98), (1.95, 1.0), (2.15, 0.85), (2.18, 0.38)]
    m.slab([(y * k, z * k) for y, z in body], -0.86 * k, 0.86 * k, colour, TINT, axis="x")
    cabin = [(-1.15, 0.96), (-0.45, 1.44), (0.95, 1.46), (1.75, 0.99)]
    m.slab([(y * k, z * k) for y, z in cabin], -0.74 * k, 0.74 * k, "#26323c", axis="x")
    m.slab([(y * k, z * k) for y, z in [(-0.5, 1.41), (-0.42, 1.5), (0.92, 1.52), (1.02, 1.43)]], -0.7 * k, 0.7 * k, colour, TINT, axis="x")
    for x in (-0.76, 0.76):
        for a, b in (((-1.12, 0.97), (-0.46, 1.44)), ((0.3, 0.97), (0.3, 1.46)), ((0.98, 1.45), (1.72, 0.99))):
            m.rod((x * k, a[0] * k, a[1] * k), (x * k, b[0] * k, b[1] * k), 0.035 * k, colour, 4, TINT)
        m.box((x * 0.8 * k, -2.14 * k, 0.6 * k), (0.36 * k, 0.12 * k, 0.14 * k), "#fff3cf", kind=GLOW)
        m.box((x * 0.84 * k, 2.13 * k, 0.66 * k), (0.34 * k, 0.1 * k, 0.13 * k), "#e0231c", kind=GLOW)
        for y in (-1.32, 1.35):
            m.lathe((x * 1.13 * k - 0.12 * k, y * k, 0.36 * k), [(0.36 * k, 0), (0.36 * k, 0.24 * k)], BLACK, 14, axis="x", smooth=False)
            m.lathe(((x * 1.13 + (0.1 if x > 0 else -0.14)) * k, y * k, 0.36 * k), [(0.21 * k, 0), (0.21 * k, 0.04 * k)], STEEL, 10, axis="x", smooth=False)
        m.box((x * 1.24 * k, -0.72 * k, 0.98 * k), (0.2 * k, 0.12 * k, 0.12 * k), colour, kind=TINT)
    m.box((0, -2.2 * k, 0.36 * k), (1.6 * k, 0.12 * k, 0.16 * k), DARK).box((0, 2.17 * k, 0.36 * k), (1.6 * k, 0.12 * k, 0.16 * k), DARK)
    return m


def truck(name, k=1.0):
    m = Model(name)
    m.box((0, 1.1 * k, 1.0 * k), (2.4 * k, 6.2 * k, 2.5 * k), WHITE, 0.05 * k, TINT)
    m.box((0, 0.6 * k, 0.72 * k), (2.0 * k, 7.6 * k, 0.28 * k), DARK)
    cab = [(-4.0, 0.55), (-4.05, 1.5), (-3.65, 2.75), (-2.25, 2.8), (-2.25, 0.55)]
    m.slab([(y * k, z * k) for y, z in cab], -1.15 * k, 1.15 * k, "#e9ecec", axis="x")
    m.slab([(y * k, z * k) for y, z in [(-4.07, 1.55), (-3.72, 2.62), (-3.66, 2.6), (-4.0, 1.55)]], -1.0 * k, 1.0 * k, "#26323c", axis="x")
    for x in (-1, 1):
        m.slab([(y * k, z * k) for y, z in [(-3.75, 1.6), (-3.5, 2.5), (-2.7, 2.5), (-2.7, 1.6)]], x * 1.1 * k, x * 1.17 * k, "#26323c", axis="x")
        m.box((x * 0.8 * k, -4.04 * k, 0.85 * k), (0.4 * k, 0.1 * k, 0.2 * k), "#fff3cf", kind=GLOW)
        m.box((x * 0.9 * k, 4.22 * k, 0.8 * k), (0.36 * k, 0.08 * k, 0.16 * k), "#e0231c", kind=GLOW)
        for y in (-3.1, 1.9, 3.1):
            wheel(m, x * 1.05 * k, y * k, 0.5 * k, 0.32 * k)
    return m


car("car").finish()
truck("truck").finish()
car("car_big", 3.0).finish()
truck("truck_big", 1.55).finish()

m = Model("train")
for y, nose in ((-3.6, True), (4.2, False)):
    front = [(y - 3.9, 1.0), (y - 3.5, 2.4), (y - 2.4, 3.6), (y + 3.7, 3.6), (y + 3.7, 1.0)] if nose else \
        [(y - 3.7, 1.0), (y - 3.7, 3.6), (y + 3.7, 3.6), (y + 3.7, 1.0)]
    m.slab(front, -1.45, 1.45, WHITE, axis="x")
    for x in (-1.47, 1.47):
        m.box((x, y + 0.5, 2.2), (0.06, 6.0, 0.8), "#26323c").box((x, y + 0.1, 1.25), (0.06, 6.8, 0.4), RED)
        for dy in (-2.6, -1.4, 1.6, 2.8):
            m.cyl((x * 0.8 - 0.1, y + dy, 0.6), 0.45, 0.2, DARK, 12, axis="x")
    m.box((0, y, 3.6), (1.6, 3.0, 0.25), GREY)
m.slab([(-7.38, 1.9), (-7.2, 2.6), (-6.4, 3.3), (-6.3, 3.2), (-7.1, 2.5), (-7.28, 1.9)], -1.1, 1.1, "#26323c", axis="x")
for x in (-0.75, 0.75):
    m.box((x, 0.3, 0), (0.14, 16.5, 0.16), STEEL)
for k in range(12):
    m.box((0, -7.4 + k * 1.4, 0), (2.4, 0.35, 0.08), BROWN)
m.finish()

m = Model("plane")
m.lathe((0, 7.6, 3.0), [(0.05, 0), (0.5, 1.2), (1.05, 3.2), (1.15, 5), (1.15, 12), (0.95, 13.6), (0.5, 14.6), (0.02, 15)], WHITE, 16, axis="y")
m.slab([(-1.0, 2.6), (-7.4, 3.3), (-7.4, 3.4), (-1.0, 2.95), (1.0, 2.95), (7.4, 3.4), (7.4, 3.3), (1.0, 2.6)], -0.6, 1.4, STEEL)
for x in (-1, 1):
    m.lathe((x * 3.1, 0.9, 2.15), [(0.42, 0), (0.62, 0.8), (0.55, 2.1)], TEAL, 14, axis="y")
    m.box((x * 1.9, 6.7, 3.5), (3.0, 1.0, 0.14), STEEL)
    for k in range(9):
        m.box((x * 1.12, -4.4 + k * 1.05, 3.25), (0.1, 0.34, 0.34), "#26323c")
m.slab([(5.4, 3.8), (6.8, 6.8), (7.7, 6.8), (7.5, 3.8)], -0.12, 0.12, TEAL, axis="x")
m.slab([(-6.75, 3.35), (-6.0, 3.85), (-5.5, 3.85), (-5.5, 3.4)], -0.72, 0.72, "#26323c", axis="x")
m.cyl((0, 0.6, 0), 0.22, 2.0, DARK, 8).cyl((0, 0.6, 0), 1.2, 0.25, DARK, 14)
m.finish()

m = Model("ship")
hull = [(-7.6, 3.2), (-6.0, 0.2), (6.4, 0.2), (6.9, 3.2)]
for x0, x1, z in ((-1.9, 1.9, 0),):
    m.slab(hull, x0, x1, "#2a4a6b", axis="x")
m.slab([(-8.2, 3.2), (-7.6, 3.2), (-6.0, 0.2), (-6.2, 0.2)], -0.7, 0.7, "#2a4a6b", axis="x")
m.box((0, 0.2, 3.2), (3.7, 13.4, 0.2), RUST)
for y, colours in ((-5.0, (RED, TEAL)), (-2.6, (YELLOW, BLUE)), (-0.2, (GREEN, ORANGE)), (2.2, (BLUE, RED))):
    for x, colour in zip((-0.9, 0.9), colours):
        m.box((x, y, 3.4), (1.6, 2.2, 1.2), colour, 0.04)
        if y > -4:
            m.box((x, y, 4.62), (1.6, 2.2, 1.2), colours[0 if x > 0 else 1], 0.04)
m.box((0, 5.0, 3.4), (3.2, 1.9, 3.4), WHITE, 0.08).box((0, 4.02, 5.7), (2.9, 0.1, 0.6), "#26323c")
m.cyl((0, 6.2, 3.4), 0.55, 4.0, RED, 12).cyl((0, 6.2, 6.6), 0.57, 0.4, WHITE, 12)
m.finish()

m = Model("bike")
for y in (-2.9, 2.9):
    m.torus((0, y, 2.2), 2.0, 0.16, BLACK, 24, 6, axis="x")
    for k in range(8):
        a = math.pi * k / 8
        m.rod((0, y + 1.95 * math.cos(a), 2.2 + 1.95 * math.sin(a)), (0, y - 1.95 * math.cos(a), 2.2 - 1.95 * math.sin(a)), 0.03, STEEL, 4)
for a, b in (((0, 2.9, 2.2), (0, 0.4, 2.0)), ((0, 0.4, 2.0), (0, 1.3, 5.0)), ((0, 1.2, 4.6), (0, -2.0, 4.9)), ((0, -2.0, 4.9), (0, 0.4, 2.0)),
             ((0, 2.9, 2.2), (0, 1.2, 4.6)), ((0, -2.9, 2.2), (0, -1.9, 5.9))):
    m.rod(a, b, 0.15, TEAL, 8)
m.rod((-1.1, -1.8, 5.9), (1.1, -1.8, 5.9), 0.11, DARK, 8).box((0, 1.35, 5.0), (0.7, 1.4, 0.3), BLACK, 0.08)
m.finish()

# ---- greenery and street ----------------------------------------------------------------------------------

m = Model("tree_round")
m.cyl((0, 0, 0), 0.24, 2.6, BROWN, 7, 0.15)
for at, r in (((0, 0, 4.3), 1.9), ((1.1, 0.4, 3.7), 1.2), ((-0.9, -0.7, 3.8), 1.3), ((0.1, 0.9, 5.3), 1.15)):
    m.blob(at, r, random.choice(("#5d9145", "#548a40", "#6a9c4b")))
m.finish()

m = Model("tree_pine")
m.cyl((0, 0, 0), 0.22, 1.6, BROWN, 7, 0.16)
for z, r, h in ((1.1, 1.9, 2.6), (2.7, 1.5, 2.3), (4.2, 1.05, 2.2)):
    m.cyl((0, 0, z), r, h, "#3f7348", 9, 0.12)
m.finish()

m = Model("tree_poplar")
m.cyl((0, 0, 0), 0.2, 1.6, BROWN, 7, 0.14)
m.blob((0, 0, 4.6), 1.05, "#6f9f48", squash=3.0, rough=0.12)
m.finish()

m = Model("lamp")
m.cyl((0, 0, 0), 0.16, 0.5, DARK, 8, 0.1).cyl((0, 0, 0.5), 0.07, 5.3, DARK, 8, 0.05)
m.rod((0, 0, 5.75), (0, -1.5, 6.05), 0.05, DARK, 6).box((0, -1.65, 5.97), (0.28, 0.7, 0.12), DARK, 0.03)
m.box((0, -1.65, 5.92), (0.22, 0.6, 0.05), "#ffd9a0", kind=GLOW)
m.finish()

m = Model("bench")
for x in (-0.75, 0.75):
    m.box((x, 0, 0), (0.08, 0.5, 0.42), DARK)
for y in (-0.18, 0, 0.18):
    m.box((0, y, 0.42), (1.8, 0.14, 0.05), WOOD)
for z in (0.62, 0.8):
    m.box((0, 0.27, z), (1.8, 0.05, 0.13), WOOD)
m.finish()

m = Model("person")  # legs under 0.86 m swing in the game's shader
for x in (-0.1, 0.1):
    m.box((x, 0, 0), (0.15, 0.2, 0.86), "#37465a", 0.03).box((x, -0.05, 0), (0.15, 0.28, 0.09), BLACK, 0.02)
m.box((0, 0, 0.86), (0.4, 0.24, 0.6), WHITE, 0.06, TINT)
for x in (-0.26, 0.26):
    m.box((x, 0, 0.84), (0.11, 0.14, 0.58), WHITE, 0.03, TINT)
m.cyl((0, 0, 1.44), 0.06, 0.08, "#d9a883", 8).ball((0, 0, 1.63), 0.135, "#d9a883", 10, 1.15).ball((0, 0.03, 1.69), 0.142, "#4a3527", 10, 0.85)
m.finish()

# ---- giant objects for the roofs ------------------------------------------------------------------------

m = Model("cooling_tower")
for x in (-3.4, 3.4):
    m.lathe((x, 0, 0), [(3.1, 0), (2.5, 3), (2.05, 6), (1.95, 7.6), (2.15, 10), (2.0, 10), (1.8, 7.6), (1.8, 7.5)], "#d9d8d2", 20)
    m.torus((x, 0, 9.4), 2.12, 0.1, RED, 20, 5)
m.lathe((0, 3.4, 0), [(1.6, 0), (1.6, 2.6), (1.35, 3.7), (0.8, 4.4), (0, 4.6)], "#c9cdd0", 16)
m.finish()

m = Model("turbine")  # the blades are a model of their own: they turn
m.cyl((0, 0, 0), 0.62, 15.5, WHITE, 14, 0.34).box((0, 0.4, 15.3), (0.95, 2.5, 1.0), WHITE, 0.15).cyl((0, 0, 0), 1.2, 0.35, GREY, 14)
m.finish()
m = Model("rotor")  # around its own hub
m.lathe((0, 0, 0), [(0.45, -0.3), (0.45, 0.2), (0.3, 0.55), (0, 0.7)], WHITE, 12, axis="y")
for k in range(3):
    turn = Matrix.Rotation(2 * math.pi * k / 3, 4, "Y")
    pts = [turn @ Vector(p) for p in ((-0.22, 0, 0.3), (-0.5, 0, 1.8), (-0.14, 0, 7.4), (0.05, 0, 7.4), (0.24, 0, 1.6), (0.22, 0, 0.3))]
    m.slab([(p.x, p.z) for p in pts], -0.2, -0.06, WHITE)
m.finish()

m = Model("pylon")
for sx in (-1, 1):
    for sy in (-1, 1):
        m.rod((sx * 1.9, sy * 1.9, 0), (sx * 0.5, sy * 0.5, 8), 0.12, GREY, 4).rod((sx * 0.5, sy * 0.5, 8), (0, 0, 12.5), 0.1, GREY, 4)
    for z0, z1 in ((0, 3), (3, 5.6), (5.6, 8)):
        a, b = 1.9 - 1.4 * z0 / 8, 1.9 - 1.4 * z1 / 8
        for q in (-1, 1):
            m.rod((sx * a, -q * a, z0), (sx * b, q * b, z1), 0.07, GREY, 4).rod((-q * a, sx * a, z0), (q * b, sx * b, z1), 0.07, GREY, 4)
for z, half in ((8.2, 3.6), (10.0, 2.8)):
    m.rod((-half, 0, z), (half, 0, z), 0.12, GREY, 4)
    for x in (-half, half):
        m.rod((x, 0, z), (0, 0, z + 1.2), 0.07, GREY, 4).cyl((x, 0, z - 0.95), 0.17, 0.9, GLASS, 8)
m.finish()

m = Model("solar")
for y in (-3.2, 0.6, 4.4):
    m.box((0, y, 1.0), (12, 3.1, 0.14), "#1d3a6e", turn=(28, "X"))
    for x in (-4.5, -1.5, 1.5, 4.5):
        m.box((x, y, 1.04), (0.07, 3.1, 0.16), STEEL, turn=(28, "X"))
    m.box((0, y, 1.05), (12, 0.07, 0.16), STEEL, turn=(28, "X"))
    for x in (-5, 0, 5):
        m.rod((x, y + 0.9, 0), (x, y + 0.9, 1.5), 0.08, GREY, 6).rod((x, y - 0.9, 0), (x, y - 0.9, 0.6), 0.08, GREY, 6)
m.finish()

m = Model("dam")
m.slab([(3.0, 0), (3.0, 7.2), (1.9, 7.2), (-1.8, 0)], -6.5, 6.5, "#c4c6c2", axis="x")
for x in (-4, 0, 4):
    m.slab([(1.7, 6.7), (1.85, 6.7), (-2.0, 0.05), (-2.6, 0.05)], x - 1.0, x + 1.0, "#79c3df", axis="x")
m.box((0, 4.4, 0), (13, 2.8, 6.2), "#3f8fc0").box((0, 2.45, 7.2), (13, 0.9, 0.35), GREY)
m.box((0, -3.4, 0), (13, 1.8, 0.4), "#79c3df")
m.finish()

m = Model("battery")
m.lathe((0, 0, 0), [(2.6, 0), (2.7, 0.2), (2.7, 7.2)], "#2a3138", 20, smooth=False)
m.lathe((0, 0, 7.2), [(2.7, 0), (2.7, 2.2), (2.5, 2.5)], ORANGE, 20, smooth=False).cyl((0, 0, 9.7), 1.0, 0.8, STEEL, 16)
m.slab([(-0.3, 6.4), (-1.4, 3.7), (-0.2, 3.7), (-0.5, 1.4), (1.4, 4.4), (0.2, 4.4), (0.9, 6.4)], -2.95, -2.6, YELLOW, GLOW)
m.finish()

m = Model("bulb")
m.lathe((0, 0, 0), [(0.9, 0), (1.3, 0.5), (1.3, 2.4)], GREY, 16, smooth=False)
for z in (0.9, 1.4, 1.9):
    m.torus((0, 0, z), 1.3, 0.13, STEEL, 16, 5)
m.lathe((0, 0, 2.4), [(1.3, 0), (1.6, 1.0), (2.9, 3.2), (3.2, 4.8), (2.7, 6.6), (1.5, 7.7), (0, 8.1)], "#ffe28a", 20, GLOW)
m.finish()

m = Model("chimney")
for x, h, r in ((-2.4, 14, 1.0), (1.4, 11, 0.85)):
    m.cyl((x, 0, 0), r * 1.35, h, "#b5654a", 14, r * 0.8)
    for f in (0.72, 0.86):
        m.cyl((x, 0, h * f), r * 1.03, 0.9, WHITE, 14, r)
    m.cyl((x, 0, h - 0.1), r * 0.95, 0.5, DARK, 14)
m.box((0, 0, 0), (8, 4.4, 2.2), "#9a7b69", 0.1)
m.finish()

m = Model("barrel")
for at, colour in (((-2.3, 0.8, 0), TEAL), ((2.3, 0.8, 0), "#27506e"), ((0, -1.2, 5.3), RED)):
    m.lathe(at, [(2.05, 0), (2.15, 0.1), (2.15, 5.1), (2.05, 5.2)], colour, 18, smooth=False)
    for z in (0.1, 1.75, 3.4, 5.05):
        m.torus((at[0], at[1], at[2] + z), 2.15, 0.11, colour, 18, 5)
m.finish()

m = Model("sphere_tank")
for x in (-3.4, 3.4):
    m.ball((x, 0, 4.4), 3.0, WHITE, 20).torus((x, 0, 4.4), 3.02, 0.12, GREY, 20, 5)
    for k in range(6):
        a = math.pi * k / 3
        m.rod((x + 2.7 * math.cos(a), 2.7 * math.sin(a), 0), (x + 2.7 * math.cos(a), 2.7 * math.sin(a), 4.2), 0.13, GREY, 6)
    m.cyl((x, 0, 7.3), 0.5, 0.5, GREY, 10)
m.rod((-3.4, 0, 7.7), (3.4, 0, 7.7), 0.16, ORANGE, 8)
m.finish()

m = Model("flask")
m.lathe((0, 0, 0), [(3.6, 0), (3.8, 0.4), (2.6, 3.4)], "#3fb7a0", 20, GLOW)
m.lathe((0, 0, 3.4), [(2.6, 0), (1.05, 3.6), (1.05, 6.4), (1.35, 6.6), (1.35, 7.0)], "#cfe9ec", 20)
for at, r in (((0.6, -0.4, 11.2), 0.4), ((-0.3, 0.3, 12.3), 0.55), ((0.3, 0, 13.7), 0.75)):
    m.ball(at, r, "#8fe0d0", 10, kind=GLOW)
m.finish()

m = Model("tanks")
for x, y, r, h in ((-3.2, 1, 2.2, 6.5), (1.4, 1.4, 1.9, 8.6), (4.8, -0.4, 1.3, 11)):
    m.lathe((x, y, 0), [(r, 0), (r, h), (r * 0.7, h + 0.7), (0, h + 0.9)], random.choice((WHITE, "#dfe5e6")), 18, smooth=False)
    for f in (0.3, 0.6, 0.9):
        m.torus((x, y, h * f), r + 0.03, 0.09, GREY, 18, 5)
for a, b in (((-3.2, -1.2, 5.0), (1.4, -1.2, 5.0)), ((1.4, -1.2, 5.0), (1.4, -1.2, 0)), ((1.4, 0, 9.4), (4.8, -0.4, 9.4)), ((-3.2, -1.2, 5), (-3.2, 0, 5))):
    m.rod(a, b, 0.18, ORANGE, 8)
m.finish()

def toothed(cx, cz, r, teeth):
    out = []
    for k in range(teeth):
        for f, rr in ((0.0, r), (0.28, r), (0.38, r * 1.2), (0.72, r * 1.2), (0.82, r)):
            a = 2 * math.pi * (k + f) / teeth
            out.append((cx + rr * math.cos(a), cz + rr * math.sin(a)))
    return out

m = Model("gear")
m.slab(toothed(-1.3, 5.0, 3.6, 12), -0.7, 0.7, STEEL).cyl((-1.3, -0.95, 5.0), 1.3, 1.9, DARK, 16, axis="y")
m.slab(toothed(3.9, 2.6, 1.95, 8), -0.6, 0.6, ORANGE).cyl((3.9, -0.85, 2.6), 0.7, 1.7, DARK, 14, axis="y")
m.box((-1.3, 0, 0), (3.4, 1.8, 0.9), DARK).box((3.9, 0, 0), (2.4, 1.6, 0.5), DARK)
m.finish()

m = Model("ingot")
for x, y, z, colour in ((-3.0, 0, 0, STEEL), (0, 0, 0, "#c98a53"), (3.0, 0, 0, STEEL), (-1.5, 0, 2.05, "#d8b24a"), (1.5, 0, 2.05, STEEL), (0, 0, 4.1, "#c98a53")):
    m.slab([(x - 1.4, z), (x - 0.95, z + 2.0), (x + 0.95, z + 2.0), (x + 1.4, z)], y - 3.6, y + 3.6, colour)
m.finish()

m = Model("pipe")
for x, z in ((-3.1, 1.6), (0, 1.6), (3.1, 1.6), (-1.55, 4.3), (1.55, 4.3), (0, 7.0)):
    m.lathe((x, 5.5, z), [(1.1, 0), (1.5, 0), (1.5, 11), (1.1, 11), (1.1, 0.02)], random.choice((GREY, STEEL, "#a9b4ba")), 16, axis="y", smooth=False)
m.finish()

m = Model("crane")
for sx in (-0.6, 0.6):
    for sy in (-0.6, 0.6):
        m.rod((sx, sy, 0), (sx, sy, 14), 0.1, YELLOW, 4)
    for k in range(7):
        for q in (-1, 1):
            m.rod((sx, -0.6 * q, k * 2), (sx, 0.6 * q, k * 2 + 2), 0.06, YELLOW, 4).rod((-0.6 * q, sx, k * 2), (0.6 * q, sx, k * 2 + 2), 0.06, YELLOW, 4)
for y, z in ((-0.5, 14), (0.5, 14), (0, 15)):
    m.rod((-4.2, y, z), (9.5, y, z), 0.09, YELLOW, 4)
for k in range(13):
    x = -4 + k
    m.rod((x, -0.5, 14), (x + 0.5, 0, 15), 0.05, YELLOW, 4).rod((x + 0.5, 0, 15), (x + 1, 0.5, 14), 0.05, YELLOW, 4)
m.rod((0, 0, 14), (0, 0, 17.5), 0.12, YELLOW, 4).rod((0, 0, 17.4), (8, 0, 15), 0.04, DARK, 4).rod((0, 0, 17.4), (-4, 0, 15), 0.04, DARK, 4)
m.box((-3.6, 0, 12.7), (1.6, 1.4, 1.4), GREY).box((0.9, -0.9, 12.6), (1.0, 1.0, 1.4), GLASS).rod((7, 0, 14), (7, 0, 8), 0.04, DARK, 4)
m.box((7, 0, 6.6), (1.8, 1.2, 1.2), RUST).box((0, 0, 0), (3, 3, 0.6), GREY)
m.finish()

m = Model("bricks")
for row in range(6):
    for k in range(5 if row % 2 == 0 else 4):
        x = -5.0 + k * 2.5 + (0 if row % 2 == 0 else 1.25)
        m.box((x, 0, row * 1.35), (2.35, 2.6, 1.22), random.choice(("#b5573f", "#a94c38", "#c0664a")), 0.07)
m.finish()

m = Model("house")
m.box((0, 0, 0), (7.5, 6, 4.6), CREAM).slab([(-4.4, 4.5), (0, 8.2), (4.4, 4.5)], -3.5, 3.5, "#a8483a").box((2.2, 1.2, 5.6), (0.9, 0.9, 2.8), "#8f5a48")
m.box((0, -3.02, 0), (1.4, 0.1, 2.6), BROWN)
for x in (-2.4, 2.4):
    m.box((x, -3.03, 1.6), (1.5, 0.12, 1.5), "#ffe2a0", kind=GLOW).box((x, -3.0, 1.45), (1.8, 0.1, 1.8), WHITE)
m.finish()

m = Model("logs")
for x, z in ((-3.2, 1.05), (-1.05, 1.05), (1.05, 1.05), (3.2, 1.05), (-2.1, 2.9), (0, 2.9), (2.1, 2.9), (-1.05, 4.75), (1.05, 4.75), (0, 6.6)):
    r = 0.95 + random.random() * 0.12
    m.cyl((x, 5, z), r, 10, random.choice((BROWN, "#6b4630", "#85603f")), 12, axis="y")
    for y in (-5.02, 5.0):
        m.cyl((x, y + 0.04, z), r * 0.88, 0.06, "#e0bd86", 12, axis="y").cyl((x, y + (0.07 if y > 0 else 0.01), z), r * 0.4, 0.06, "#c89a5f", 10, axis="y")
m.finish()

m = Model("paper")
for k, x in enumerate((-3.1, 0.0, 3.1)):
    m.lathe((x, 0, 0), [(0.5, 0), (1.45, 0), (1.45, 5.4), (0.5, 5.4), (0.5, 0.02)], WHITE if k != 1 else "#d2b48c", 20, smooth=False)
m.lathe((0, 0, 5.4), [(0.5, 0), (1.45, 0), (1.45, 4.4), (0.5, 4.4), (0.5, 0.02)], WHITE, 20, smooth=False)
m.finish()

m = Model("chip")
m.box((0, 0, 1.0), (7.5, 7.5, 1.3), "#23292e", 0.12).box((0, 0, 2.3), (3.4, 3.4, 0.2), STEEL).cyl((-2.7, -2.7, 2.3), 0.35, 0.05, WHITE, 10)
for k in range(6):
    for side in (-1, 1):
        d = -2.9 + k * 1.16
        m.box((d, side * 4.1, 0), (0.45, 0.9, 1.6), YELLOW).box((side * 4.1, d, 0), (0.9, 0.45, 1.6), YELLOW)
m.finish()

m = Model("screen")
m.box((0, 0.3, 1.9), (9.6, 0.6, 6.0), BLACK, 0.12).box((0, -0.02, 2.2), (9.0, 0.08, 5.4), "#4fc3d9", kind=GLOW)
m.box((0, 0.7, 0.3), (1.2, 0.5, 2.6), GREY).box((0, 0.5, 0), (4.4, 2.4, 0.3), GREY, 0.08)
for k, h in enumerate((1.2, 2.4, 1.8, 3.6, 3.0)):
    m.box((-2.8 + k * 1.4, -0.1, 2.7), (0.9, 0.06, h), "#f2fbfa", kind=GLOW)
m.finish()

m = Model("dish")
m.cyl((0, 0, 0), 1.5, 1.4, GREY, 14, 1.0).rod((0, 0, 1.2), (0, 0.6, 4.0), 0.45, GREY, 10)
start = len(m.bm.verts)
m.lathe((0, 0, 0), [(0.3, 0.05), (2.2, 0.55), (3.9, 1.8), (4.0, 1.75), (2.2, 0.4), (0.3, -0.15)], WHITE, 22)
for k in range(3):
    a = 2 * math.pi * k / 3
    m.rod((3.2 * math.cos(a), 3.2 * math.sin(a), 1.3), (0, 0, 4.0), 0.07, GREY, 4)
m.ball((0, 0, 4.0), 0.4, RED, 10, kind=GLOW)
m.bm.verts.ensure_lookup_table()
bmesh.ops.transform(m.bm, matrix=Matrix.Translation((0, 0.2, 4.6)) @ Matrix.Rotation(math.radians(48), 4, "X"), verts=m.bm.verts[start:])
m.finish()

m = Model("bin")
for x, colour in ((-3.4, GREEN), (0, YELLOW), (3.4, BLUE)):
    m.slab([(x - 1.15, 0.5), (x - 1.45, 5.0), (x + 1.45, 5.0), (x + 1.15, 0.5)], -1.4, 1.4, colour)
    m.box((x, 0.1, 5.0), (3.2, 3.2, 0.45), DARK, 0.1).box((x, -1.72, 4.4), (2.2, 0.4, 0.3), DARK)
    for dx in (-1, 1):
        m.cyl((x + dx * 1.0 - 0.15, 1.2, 0.5), 0.5, 0.3, BLACK, 12, axis="x")
    m.torus((x, -1.5, 2.8), 0.7, 0.13, WHITE, 14, 5, axis="y")
m.finish()

m = Model("watertower")
for k in range(6):
    a = math.pi * k / 3
    m.rod((2.6 * math.cos(a), 2.6 * math.sin(a), 0), (1.9 * math.cos(a), 1.9 * math.sin(a), 7), 0.16, GREY, 6)
m.cyl((0, 0, 0), 0.5, 7.2, GREY, 10).lathe((0, 0, 6.6), [(0.6, 0), (2.6, 1.0), (3.0, 2.2), (3.0, 4.6), (1.6, 5.7), (0, 6.1)], "#5aa7cf", 18)
m.torus((0, 0, 8.8), 3.05, 0.14, WHITE, 18, 5)
m.finish()

m = Model("drop")
m.lathe((0, 0, 0.6), [(0, 0), (2.0, 0.5), (3.1, 2.0), (3.2, 3.5), (2.5, 5.4), (1.2, 7.8), (0, 10)], "#4aa3d8", 20)
m.cyl((0, 0, 0), 3.4, 0.5, "#8fd0ec", 20, 3.0)
m.finish()

m = Model("silo")
for x, y, h in ((-3.1, 0.5, 9.5), (0.6, 0.5, 11.5), (4.0, 0.5, 8)):
    m.lathe((x, y, 0), [(1.65, 0), (1.65, h), (0.4, h + 1.4), (0, h + 1.5)], STEEL, 16, smooth=False)
    for k in range(1, int(h / 1.6)):
        m.torus((x, y, k * 1.6), 1.67, 0.06, GREY, 16, 4)
m.rod((-3.1, 0.5, 11), (4.0, 0.5, 12.8), 0.18, RED, 8).box((0.4, -2.6, 0), (4.6, 2.4, 2.4), RED).slab([(-2.2, 2.4), (0.4, 4.0), (3.0, 2.4)], -4, -1.2, WHITE)
m.finish()

m = Model("tractor")
m.box((0, -1.8, 1.7), (1.9, 4.4, 1.9), GREEN, 0.15).box((0, 1.6, 1.5), (2.4, 2.8, 1.5), GREEN, 0.1)
m.box((0, 1.6, 3.0), (2.2, 2.4, 2.1), GLASS, 0.05).box((0, 1.6, 5.1), (2.6, 2.9, 0.25), GREEN, 0.05).cyl((0.6, -2.2, 3.5), 0.14, 1.8, DARK, 8)
for x in (-1, 1):
    for y, r, wide in ((2.0, 2.1, 0.9), (-2.8, 1.25, 0.6)):
        m.cyl((x * 1.75 - wide / 2, y, r), r, wide, BLACK, 18, axis="x").cyl((x * 1.75 - wide / 2 - 0.04, y, r), r * 0.55, wide + 0.08, YELLOW, 14, axis="x")
    m.box((x * 0.6, -4.02, 2.5), (0.5, 0.1, 0.4), "#fff3cf", kind=GLOW)
m.finish()

m = Model("wheat")
for k in range(9):
    a, lean = 2 * math.pi * k / 9, 0.0 if k == 0 else 1.0
    top = Vector((lean * 2.4 * math.cos(a), lean * 2.4 * math.sin(a), 8.4 - lean * 1.2))
    m.rod((lean * 0.5 * math.cos(a), lean * 0.5 * math.sin(a), 0), top, 0.09, "#d8b45a", 5)
    for step in range(5):
        for side in (-1, 1):
            p = top + Vector((side * 0.3 * math.sin(a), -side * 0.3 * math.cos(a), -0.4 + step * 0.6))
            m.lathe(p, [(0, -0.5), (0.3, 0), (0, 0.6)], "#e8c25c", 5)
m.torus((0, 0, 3.0), 1.1, 0.25, RED, 14, 6)
m.finish()


def beast(name, colour, spots=None, snout="#e6a9a0", long=6.0, tall=3.0, girth=1.7):
    b = Model(name)
    b.box((0, 0, tall - 0.4), (girth * 2, long, girth * 1.75), colour, 0.55)
    for x in (-1, 1):
        for y in (-0.36, 0.36):
            b.cyl((x * girth * 0.62, y * long, 0), 0.42, tall, colour, 8).cyl((x * girth * 0.62, y * long, 0), 0.45, 0.45, DARK, 8)
        b.box((x * 0.55, -long / 2 - 1.62, tall + girth * 1.65), (0.22, 0.1, 0.3), BLACK)
        b.box((x * 1.2, -long / 2 - 0.5, tall + girth * 1.75), (0.95, 0.25, 0.6), colour, 0.08)
    b.box((0, -long / 2 - 0.7, tall + girth * 0.75), (1.8, 1.9, 1.9), colour, 0.25)
    b.box((0, -long / 2 - 1.75, tall + girth * 0.7), (1.35, 0.7, 0.9), snout, 0.15)
    for at, size in spots or ():
        b.box(at, size, DARK, 0.1)
    return b


b = beast("cow", WHITE, [((1.5, -0.8, 3.6), (0.5, 1.8, 1.4)), ((-1.5, 1.2, 3.3), (0.5, 2.0, 1.6)), ((0.3, 1.0, 5.35), (1.6, 1.8, 0.3))])
for x in (-0.75, 0.75):
    b.cyl((x, -3.5, 6.4), 0.17, 0.9, CREAM, 8, 0.03)
b.ball((0, 1.4, 2.5), 0.85, "#e6a9a0", 10).rod((0, 3.0, 4.9), (0, 3.6, 2.6), 0.1, WHITE, 6)
b.finish()
b = beast("pig", "#eaa7a2", None, "#d98a86", 5.0, 1.7, 1.7)
b.torus((0, 2.75, 3.4), 0.4, 0.1, "#eaa7a2", 12, 5, axis="x")
b.finish()

m = Model("hen")
m.ball((0, 0.3, 3.8), 2.4, WHITE, 16, 0.92).ball((0, -1.6, 6.0), 1.15, WHITE, 14).slab([(1.6, 4.0), (3.6, 6.6), (3.9, 4.6), (2.8, 3.0)], -0.7, 0.7, WHITE, axis="x")
m.slab([(-2.5, 6.9), (-2.2, 7.8), (-1.8, 7.2), (-1.4, 7.9), (-1.0, 7.1), (-0.8, 6.6)], -0.16, 0.16, RED, axis="x")
m.lathe((0, -2.6, 5.95), [(0.35, 0), (0, 0.95)], ORANGE, 8, axis="y").ball((0, -2.55, 5.3), 0.32, RED, 8, 1.4)
for x in (-1, 1):
    m.ball((x * 0.85, -2.3, 6.35), 0.17, BLACK, 8).ball((x * 2.0, 0.6, 3.9), 1.3, "#d8d4c8", 10, 0.8)
    m.rod((x * 0.8, 0.2, 1.8), (x * 0.8, 0.1, 0.1), 0.16, ORANGE, 6).box((x * 0.8, -0.3, 0), (0.9, 1.3, 0.16), ORANGE)
m.finish()

m = Model("fish")
m.lathe((0, 5.2, 3.6), [(0.35, 0), (0.7, 1.0), (1.7, 3.4), (2.1, 5.8), (1.6, 8.4), (0.75, 9.9), (0.3, 10.3)], "#6f9fc4", 16, axis="y")
m.slab([(4.6, 3.6), (7.0, 5.8), (6.5, 3.6), (7.0, 1.4)], -0.18, 0.18, "#4d7fa8", axis="x")
m.slab([(-1.8, 5.4), (0.6, 7.2), (2.0, 5.0)], -0.14, 0.14, "#4d7fa8", axis="x")
for x in (-1, 1):
    m.ball((x * 1.15, -3.5, 4.2), 0.36, WHITE, 10).ball((x * 1.38, -3.65, 4.2), 0.2, BLACK, 8)
m.cyl((0, 0, 0), 0.3, 1.8, DARK, 8).box((0, 0, 0), (3.4, 5, 0.4), BROWN, 0.08)
m.finish()

m = Model("apple")
m.lathe((0, 0, 0), [(0, 0.5), (1.4, 0.1), (3.0, 1.4), (3.7, 3.7), (3.3, 5.7), (1.9, 6.8), (0.7, 6.5), (0, 5.9)], RED, 22)
m.rod((0, 0, 5.9), (0.5, 0, 8.3), 0.2, BROWN, 8).slab([(0.5, 7.4), (1.6, 8.6), (3.2, 8.7), (2.2, 7.5)], -0.3, 0.3, GREEN)
m.finish()

m = Model("cheese")
verts = [(-3.2, -4.6), (3.2, -4.6), (0, 5.0)]
low, high = ([m.bm.verts.new((x, y, z)) for x, y in verts] for z in (0, 4.4))
m.bm.faces.new(low[::-1]); m.bm.faces.new(high)
for k in range(3):
    m.bm.faces.new((low[k], low[(k + 1) % 3], high[(k + 1) % 3], high[k]))
m.paint("#f0c04a")
for x, y, z, r in ((1.6, 0, 1.6, 0.8), (1.0, 2.0, 3.1, 0.55), (2.3, -2.4, 3.0, 0.65), (-1.6, 0, 2.2, 0.8), (-2.3, -2.4, 1.2, 0.6), (0.4, -1.6, 4.4, 0.8), (-0.7, 0.8, 4.4, 0.5)):
    m.ball((x, y, z), r, "#c98f22", 10)
m.finish()

m = Model("bottle")
m.lathe((0, 0, 0), [(1.7, 0), (1.85, 0.2), (1.85, 5.4), (1.5, 6.6), (0.75, 7.8), (0.7, 9.6)], "#f4f6f4", 18)
m.lathe((0, 0, 9.6), [(0.85, 0), (0.85, 0.8), (0.7, 0.9)], BLUE, 14, smooth=False).lathe((0, 0, 1.6), [(1.89, 0), (1.89, 2.8)], "#7cc0de", 18, smooth=False)
m.finish()

m = Model("bread")
m.lathe((0, 5.6, 2.3), [(0.2, 0), (1.5, 0.8), (2.2, 3), (2.3, 5.6), (2.2, 8.2), (1.5, 10.4), (0.2, 11.2)], "#c98a45", 16, axis="y")
for y in (-3.2, -1.1, 1.0, 3.1):
    m.box((0, y, 4.25), (2.3, 0.55, 0.35), "#f0d29b", 0.1, turn=(24, "Z"))
m.box((0, 0, 0), (5.4, 11.6, 0.3), WOOD, 0.05)
m.finish()

m = Model("shirt")
m.slab([(-2.3, 1.0), (-2.3, 6.2), (-3.6, 5.0), (-4.8, 6.3), (-2.4, 8.8), (-1.0, 9.2), (0, 8.4), (1.0, 9.2), (2.4, 8.8), (4.8, 6.3), (3.6, 5.0), (2.3, 6.2), (2.3, 1.0)],
       -0.45, 0.45, TEAL)
m.rod((0, 0, 0), (0, 0, 9.6), 0.12, GREY, 6).rod((-1.6, 0, 9.0), (1.6, 0, 9.0), 0.1, GREY, 6).torus((0, 0, 10.0), 0.4, 0.09, GREY, 12, 5, axis="y")
m.box((0, 0, 0), (3, 2, 0.3), DARK)
m.finish()

m = Model("hvac")
m.box((-2.2, 0, 0.3), (3.6, 3.4, 2.0), STEEL, 0.06).box((2.4, 0.4, 0.3), (2.8, 2.6, 1.5), GREY, 0.06)
for x, z in ((-3.0, 2.3), (-1.3, 2.3)):
    m.cyl((x, 0, z), 0.65, 0.2, DARK, 12)
m.rod((-0.4, 0, 1.2), (1.2, 0.4, 1.0), 0.35, STEEL, 8).rod((3.6, -1.6, 0), (3.6, -1.6, 6), 0.06, GREY, 5).box((3.6, -1.6, 4.6), (1.4, 0.05, 0.05), GREY)
m.finish()

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_texcoords=False,
                          export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_animations=False)
print("wrote", os.path.normpath(OUT), os.path.getsize(OUT) // 1024, "KB")
