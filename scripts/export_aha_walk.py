"""Run with Blender -b scene.blend -P scripts/export_aha_walk.py. Read only."""
import gzip
import math
import struct
from pathlib import Path
import bpy

out = Path(__file__).resolve().parents[1] / "public/recon360/aha-tour/station.bin.gz"
bpy.context.scene.frame_set(1)

vertices = {}
indices = []
payload = bytearray()

def vertex(x, y, z, color):
    key = struct.pack("<3f4B", x, z, -y, *color)
    if key not in vertices:
        vertices[key] = len(vertices)
        payload.extend(key)
    return vertices[key]


for obj in bpy.context.scene.objects:
    if obj.type != "MESH" or obj.hide_render or obj.name.startswith(("Marine", "Sea mist", "Steam")):
        continue
    mesh = obj.data
    colors = []
    for mat in mesh.materials:
        shader = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if mat.node_tree else None
        rgb = shader.inputs[0].default_value if shader else mat.diffuse_color
        kind = {"Wired glass": 1, "Gaslight": 2, "Smoked glass": 3, "Cold water": 4}.get(mat.name, 0)
        if mat.name == "Oak varnish":
            kind = 6
        elif mat.name in ("Bottle green enamel", "Forged steel", "Pullman", "Lead"):
            kind = 7
        elif mat.name in ("Aged brass", "Burnished rims"):
            kind = 8
        elif mat.name.startswith("Kiln") or mat.name == "Sandstone":
            kind = 9
        if obj.name == "Paving":
            kind = 5
        colors.append((*[round(255 * min(1, x)**(1/2.2)) for x in rgb[:3]], kind))
    positions = [obj.matrix_world @ v.co for v in mesh.vertices]
    for tri in mesh.loop_triangles:
        for i in tri.vertices:
            x, y, z = positions[i]
            indices.append(vertex(x, y, z, colors[tri.material_index]))


# Supplemental fittings in the rail-aligned frame of Atlantic No. 7.
steel = (101, 103, 104, 8)
iron = (51, 56, 57, 7)
bronze = (163, 115, 59, 8)


def fitting(across, north, height, color):
    return vertex(across + .0702*north, north, height, color)


def bolt(x, y, z, radius, length, color, sides=12):
    rings = []
    for dx, r in [(0, radius), (length*.8, radius), (length, radius*.77)]:
        rings.append([fitting(x+dx, y+r*math.cos(math.tau*i/sides),
                              z+r*math.sin(math.tau*i/sides), color) for i in range(sides)])
    for a, b in zip(rings, rings[1:]):
        for i in range(sides):
            indices.extend((a[i-1], a[i], b[i], b[i], b[i-1], a[i-1]))
    for i in range(2, sides):
        indices.extend((rings[-1][0], rings[-1][i-1], rings[-1][i]))


def bar(x, y, z, width, length, height, color):
    corners = [fitting(x+dx, y+dy, z+dz, color) for dx in (0,width)
               for dy in (0,length) for dz in (0,height)]
    for a,b,c,d in [(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]:
        indices.extend(corners[i] for i in (a,b,c,c,d,a))


for axle in (10.702, 11.62, 12.537):
    bolt(-2.41, axle, .06, .089, .093, iron, 24)
    bolt(-2.32, axle, .06, .052, .025, bronze, 20)
    bar(-2.33, axle-.038, .06, .05, .076, .162, iron)
    bolt(-2.29, axle, .213, .058, .078, steel, 20)
    bolt(-2.214, axle, .213, .031, .024, bronze, 6)
bar(-2.278, 10.702, .187, .047, 2.45, .05, steel)
bar(-2.235, 10.73, .196, .008, 2.36, .018, iron)
for i in range(55):
    bolt(-2.31, 10.22+i*.068, .472, .011, .027, steel, 8)
bar(-2.35, 10.19, .448, .047, 3.74, .048, iron)
for i in range(14):
    bolt(-2.425, 10.39+i*.252, .994, .016, .039, bronze, 8)


with gzip.GzipFile(str(out), 'wb', mtime=0) as f:
    f.write(struct.pack("<I", len(vertices)))
    f.write(payload)
    f.write(struct.pack(f"<{len(indices)}I", *indices))
print(len(vertices), len(indices)//3, out.stat().st_size)
