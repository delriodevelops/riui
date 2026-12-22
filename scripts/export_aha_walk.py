"""Run with Blender -b scene.blend -P scripts/export_aha_walk.py. Read only."""
import gzip
import struct
from pathlib import Path
import bpy

out = Path(__file__).resolve().parents[1] / "public/recon360/aha-tour/station.bin.gz"
bpy.context.scene.frame_set(1)

vertices = {}
indices = []
payload = bytearray()

for obj in bpy.context.scene.objects:
    if obj.type != "MESH" or obj.hide_render or obj.name.startswith(("Marine", "Sea mist", "Steam")):
        continue
    mesh = obj.data
    colors = []
    for mat in mesh.materials:
        shader = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if mat.node_tree else None
        rgb = shader.inputs[0].default_value if shader else mat.diffuse_color
        kind = {"Wired glass": 1, "Gaslight": 2, "Smoked glass": 3, "Cold water": 4}.get(mat.name, 0)
        if obj.name == "Paving":
            kind = 5
        colors.append((*[round(255 * min(1, x)**(1/2.2)) for x in rgb[:3]], kind))
    positions = [obj.matrix_world @ v.co for v in mesh.vertices]
    for tri in mesh.loop_triangles:
        for i in tri.vertices:
            x, y, z = positions[i]
            key = struct.pack("<3f4B", x, z, -y, *colors[tri.material_index])
            if key not in vertices:
                vertices[key] = len(vertices)
                payload.extend(key)
            indices.append(vertices[key])


with gzip.GzipFile(str(out), 'wb', mtime=0) as f:
    f.write(struct.pack("<I", len(vertices)))
    f.write(payload)
    f.write(struct.pack(f"<{len(indices)}I", *indices))
print(len(vertices), len(indices)//3, out.stat().st_size)
