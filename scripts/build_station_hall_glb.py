"""Build a complete, walkable photo-textured station hall from the showcase
photos / video360 sweep and export it as GLB for the Three.js explorer.

Run inside Blender headless:
  blender -b -P build_station_hall_glb.py
"""
import bpy, math, os
from mathutils import Vector

TEX = "/mnt/c/Users/Del Rio/.t3/projects/riui/public/recon360/tex"
OUT = "/mnt/c/Users/Del Rio/.t3/projects/riui/public/recon360/station-hall.glb"

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def image_mat(name, file, roughness=0.88, emission=0.0, repeat=(1.0, 1.0)):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = False
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.0
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(os.path.join(TEX, file))
    tex.extension = "REPEAT"
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (repeat[0], repeat[1], 1.0)
    texcoord = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(texcoord.outputs["UV"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if emission > 0:
        if "Emission Color" in bsdf.inputs:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = emission
    return mat

def color_mat(name, rgb, roughness=0.7, metallic=0.0, emission=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = False
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission > 0 and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1)
        bsdf.inputs["Emission Strength"].default_value = emission
    return mat

def quad(name, corners, uvs, mat):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(c) for c in corners], [], [(0, 1, 2, 3)])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    uv = mesh.uv_layers.new(name="UVMap")
    for i, u in enumerate(uvs):
        uv.data[i].uv = u
    obj.data.materials.append(mat)
    return obj

def cube(name, loc, size, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = size
    o.data.materials.append(mat)
    return o

def cyl(name, loc, radius, depth, mat, rot=(0, 0, 0), verts=20):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.data.materials.append(mat)
    return o

stone = image_mat("StoneWall", "stone.jpg", roughness=0.95)
floor = image_mat("StoneFloor", "floor.jpg", roughness=0.82)
roof_mat = image_mat("GlassRoof", "roof.jpg", roughness=0.35)
wood = image_mat("Wood", "wood.jpg", roughness=0.7)
clock_mat = image_mat("Clock", "clock.jpg", roughness=0.4)
outside_mat = image_mat("OutsideSea", "outside.jpg", roughness=0.4, emission=0.9)
iron = color_mat("Iron", (0.055, 0.065, 0.075), roughness=0.55, metallic=0.45)
stone_col = color_mat("StoneColumn", (0.12, 0.125, 0.12), roughness=0.85)
frame = color_mat("DarkFrame", (0.04, 0.035, 0.03), roughness=0.6)
window_mat = color_mat("WindowLight", (0.55, 0.66, 0.72), roughness=0.2, emission=0.55)

W, L, H = 9.0, 14.0, 4.8
hw = W / 2

# Shell: floor, walls, roof
quad("Floor", [(-hw, 0, 0), (hw, 0, 0), (hw, L, 0), (-hw, L, 0)], [(0, 0), (4, 0), (4, 5), (0, 5)], floor)
quad("WallLeft", [(-hw, 0, 0), (-hw, L, 0), (-hw, L, H), (-hw, 0, H)], [(0, 0), (5, 0), (5, 2), (0, 2)], stone)
quad("WallRight", [(hw, L, 0), (hw, 0, 0), (hw, 0, H), (hw, L, H)], [(0, 0), (5, 0), (5, 2), (0, 2)], stone)
quad("WallNear", [(hw, 0, 0), (-hw, 0, 0), (-hw, 0, H), (hw, 0, H)], [(0, 0), (3, 0), (3, 1.8), (0, 1.8)], stone)
# Far wall with a real doorway opening x [-1.0, 1.0], z [0, 2.85]
door_w, door_h = 2.0, 2.85
quad("WallFarLeft", [(-hw, L, 0), (-door_w / 2, L, 0), (-door_w / 2, L, H), (-hw, L, H)], [(0, 0), (1.2, 0), (1.2, 1.8), (0, 1.8)], stone)
quad("WallFarRight", [(door_w / 2, L, 0), (hw, L, 0), (hw, L, H), (door_w / 2, L, H)], [(0, 0), (1.2, 0), (1.2, 1.8), (0, 1.8)], stone)
quad("WallFarTop", [(-door_w / 2, L, door_h), (door_w / 2, L, door_h), (door_w / 2, L, H), (-door_w / 2, L, H)], [(0, 0), (0.6, 0), (0.6, 0.8), (0, 0.8)], stone)
quad("Roof", [(-hw, 0, H), (hw, 0, H), (hw, L, H), (-hw, L, H)], [(0, 0), (3, 0), (3, 4.5), (0, 4.5)], roof_mat)
# Outside sea/sky backdrop beyond the open doorway
quad("Outside", [(-6, L + 2.2, -0.5), (6, L + 2.2, -0.5), (6, L + 2.2, 7), (-6, L + 2.2, 7)], [(0, 0), (1, 0), (1, 1), (0, 1)], outside_mat)
# Door frame
cube("DoorPostL", (-door_w / 2 - 0.08, L - 0.05, door_h / 2), (0.16, 0.3, door_h + 0.1), frame)
cube("DoorPostR", (door_w / 2 + 0.08, L - 0.05, door_h / 2), (0.16, 0.3, door_h + 0.1), frame)
cube("DoorLintel", (0, L - 0.05, door_h + 0.08), (door_w + 0.3, 0.3, 0.18), frame)
# Roof beams + iron columns
for y in (2.0, 5.0, 8.0, 11.0):
    cube(f"Beam{y}", (0, y, H - 0.18), (W, 0.22, 0.26), iron)
    for sx in (-1, 1):
        cyl(f"Column{sx}_{y}", (sx * (hw - 1.25), y, H / 2 - 0.05), 0.17, H - 0.1, stone_col)
        cube(f"ColumnBase{sx}_{y}", (sx * (hw - 1.25), y, 0.12), (0.5, 0.5, 0.24), stone_col)
# Benches along both walls
for side in (-1, 1):
    x = side * (hw - 0.55)
    for y in (3.1, 6.8, 10.6):
        cube(f"BenchSeat{side}_{y}", (x, y, 0.52), (0.62, 1.9, 0.1), wood)
        cube(f"BenchBack{side}_{y}", (side * (hw - 0.16), y, 0.92), (0.1, 1.9, 0.72), wood)
        for dy in (-0.75, 0.75):
            cube(f"BenchLeg{side}_{y}_{dy}", (x, y + dy, 0.26), (0.52, 0.1, 0.52), frame)
# Tall windows with bright panes on the side walls
for side in (-1, 1):
    x = side * (hw - 0.035)
    for y in (3.6, 7.4, 11.2):
        cube(f"WindowPane{side}_{y}", (x, y, 2.75), (0.04, 1.1, 1.85), window_mat)
        cube(f"WindowFrameTop{side}_{y}", (x - side * 0.04, y, 3.68), (0.08, 1.3, 0.12), frame)
        cube(f"WindowFrameBottom{side}_{y}", (x - side * 0.04, y, 1.82), (0.08, 1.3, 0.12), frame)
        for dy in (-0.6, 0.0, 0.6):
            cube(f"WindowMullion{side}_{y}_{dy}", (x - side * 0.04, y + dy, 2.75), (0.08, 0.07, 1.85), frame)
# Hanging station clock on the far wall above the doorway
cyl("ClockRim", (0, L - 0.16, 3.82), 0.58, 0.08, frame, rot=(math.pi / 2, 0, 0), verts=32)
quad("ClockFace", [(-0.52, L - 0.21, 3.30), (0.52, L - 0.21, 3.30), (0.52, L - 0.21, 4.34), (-0.52, L - 0.21, 4.34)], [(0, 0), (1, 0), (1, 1), (0, 1)], clock_mat)
cyl("ClockBracket", (0, L - 0.2, 4.55), 0.04, 0.35, frame, rot=(math.pi / 2, 0, 0), verts=10)

# Export GLB
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_apply=True, export_yup=True)
print("WROTE", OUT)
