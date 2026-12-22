"""Run with Blender -b scene.blend -P scripts/export_aha_walk.py. Read only."""
import gzip
import math
import struct
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector

out = Path(__file__).resolve().parents[1] / "public/recon360/aha-tour/station.bin.gz"
bpy.context.scene.frame_set(1)

vertices = {}
indices = []
payload = bytearray()

normals = bytearray()


def refine_rings(obj):
    """Retessellate paired circular caps, preserving taper and hard rims."""
    source = obj.data
    coords = [v.co.copy() for v in source.vertices]
    faces, slots = [], []
    cursor = 0
    while cursor < len(source.polygons):
        face = source.polygons[cursor]
        count = len(face.vertices)
        if count >= 12 and cursor+count+1 < len(source.polygons):
            cap = source.polygons[cursor+1]
            first = min(face.vertices)
            if (list(face.vertices) == list(reversed(range(first, first+count)))
                    and list(cap.vertices) == list(range(first+count, first+2*count))):
                rings = [coords[first+k*count:first+(k+1)*count] for k in range(2)]
                centers = [sum(ring, Vector()) / count for ring in rings]
                radii = [(ring[0]-center).length for ring,center in zip(rings,centers)]
                regular = all(abs((p-center).length-r)<.00001
                              for ring,center,r in zip(rings,centers,radii) for p in ring)
                if regular and max(radii) > .036:
                    steps = count*(3 if max(radii)>.15 and count<48 else 2)
                    start = len(coords)
                    for ring,center,r in zip(rings,centers,radii):
                        u = ring[0]-center
                        v = (ring[1]-center-u*math.cos(math.tau/count))/math.sin(math.tau/count)
                        for i in range(steps):
                            a = math.tau*i/steps
                            coords.append(center+math.cos(a)*u+math.sin(a)*v)
                    faces.extend([tuple(reversed(range(start,start+steps))),
                                  tuple(range(start+steps,start+steps*2))])
                    for j in range(steps):
                        a,b = start+j,start+(j+1)%steps
                        faces.append((a,b,b+steps,a+steps))
                    slots.extend([face.material_index]*(steps+2))
                    cursor += count+2
                    continue
        faces.append(tuple(face.vertices))
        slots.append(face.material_index)
        cursor += 1
    mesh = bpy.data.meshes.new(obj.name+' detail')
    mesh.from_pydata(coords,[],faces)
    for mat in source.materials:
        mesh.materials.append(mat)
    mesh.polygons.foreach_set('material_index',slots)
    mesh.update()
    obj.data = mesh


def vertex(x, y, z, color, normal=(0,0,0)):
    key = struct.pack("<3f4B", x, z, -y, *color)
    packed = struct.pack("<3b", *(round(127*a) for a in normal))
    identity = key+packed
    if identity not in vertices:
        vertices[identity] = len(vertices)
        normals.extend(packed)
        payload.extend(key)
    return vertices[identity]


for obj in bpy.context.scene.objects:
    if obj.type != 'MESH' or obj.hide_render:
        continue
    if obj.name.startswith(('Atlantic','Regulator','Pullman','Cast iron','Lantern','Coal tender')):
        refine_rings(obj)
    for mod in obj.modifiers:
        if mod.type == 'BEVEL':
            mod.harden_normals = False
            mod.segments = 3 if obj.name.startswith(('Atlantic','Regulator','Oak bench','Lantern')) else 2

    if obj.name.startswith(('Atlantic','Regulator','Oak bench','Lantern','Coal tender','Pullman','Paving','Entrance')):
        weighted = obj.modifiers.new('Panel normals', 'WEIGHTED_NORMAL')
        weighted.keep_sharp = True
        weighted.weight = 55

graph = bpy.context.evaluated_depsgraph_get()
for obj in bpy.context.scene.objects:
    if obj.type != "MESH" or obj.hide_render or obj.name.startswith(("Marine", "Sea mist", "Steam")):
        continue
    detail = obj.name.startswith(('Atlantic','Regulator','Oak bench','Lantern','Coal tender','Pullman','Paving','Entrance'))
    smooth = detail or obj.name.startswith(('Cast iron','Fanlight','Train shed'))
    evaluated = obj.evaluated_get(graph)
    mesh = evaluated.to_mesh() if detail else obj.data
    if smooth:
        mesh.shade_smooth()
        mesh.set_sharp_from_angle(angle=math.radians(38 if obj.name == 'Paving' else 53))

        transform = obj.matrix_world.to_3x3().inverted().transposed()
        corners = [(transform @ item.vector).normalized() for item in mesh.corner_normals]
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
        for i,loop in zip(tri.vertices,tri.loops):
            x, y, z = positions[i]
            normal = (0,0,0)
            if smooth:
                nx,ny,nz = corners[loop]
                normal = (nx,nz,-ny)
            indices.append(vertex(x, y, z, colors[tri.material_index], normal))
    if detail:
        evaluated.to_mesh_clear()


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


# Riveted water tank and bolster plates, recessed side panels and grab rails.
paint = (33, 48, 47, 7)
for y in (7.12, 7.79, 8.46):
    bar(-2.286,y,.238,.018,.634,.547,paint)
    for z in (.226,.78):
        bar(-2.27,y,z,.014,.654,.023,iron)
        for k in range(10):
            bolt(-2.257,y+.034+k*.064,z+.012,.007,.008,steel,8)
    for edge in (y,y+.627):
        bar(-2.27,edge,.24,.014,.025,.544,iron)
        for k in range(7):
            bolt(-2.257,edge+.012,.29+k*.074,.007,.008,steel,8)

for y in (9.345,10.164):
    bar(-2.286,y,.49,.038,.028,.632,bronze)
    for z in (.54,1.08):
        bolt(-2.26,y+.014,z,.024,.021,bronze,16)
for k in range(12):
    bolt(-2.279,9.40+.063*k,.702,.009,.014,steel,10)

# Circular retaining rings and an outer row of fasteners on the driving wheels.
for y in (10.702,11.62,12.537):
    rings = []
    for r in (.284,.302,.318):
        rings.append([fitting(-2.468+.009*(r==.302),y+r*math.cos(math.tau*i/96),
                               .06+r*math.sin(math.tau*i/96),steel) for i in range(96)])
    for a,b in zip(rings,rings[1:]):
        for i in range(96):
            indices.extend((a[i-1],a[i],b[i],b[i],b[i-1],a[i-1]))
    for k in range(12):
        angle = k*math.tau/12
        bolt(-2.475,y+.275*math.cos(angle),.06+.275*math.sin(angle),.011,.023,steel,8)

def planes(words):
    # Delta encode each attribute independently, then group equal byte positions.
    delta = np.diff(words, axis=0, prepend=np.zeros_like(words[:1]))
    return delta.view('u1').T.tobytes()


with gzip.GzipFile(str(out), 'wb', mtime=0) as f:
    f.write(struct.pack("<4sI", b'AHA2', len(vertices)))
    f.write(planes(np.frombuffer(payload, '<u4').reshape(-1, 4)))
    f.write(planes(np.array(indices, dtype='<u4').reshape(-1, 1)))
with gzip.GzipFile(str(out.with_name('normals.bin.gz')), 'wb', mtime=0) as f:
    f.write(normals)
print(len(vertices), len(indices)//3, out.stat().st_size)
