"""Build a complete, walkable EL ANDÉN station platform (the video360 sweep)
as a textured GLB for the Three.js explorer.

Uses textures cropped from the same station reference as video360.mp4
(seed/el-anden/refs/anden_master-01.webp). Run inside Blender headless:
  blender -b -P build_station_platform_glb.py
"""
import bpy, math, os

TEX = "/mnt/c/Users/Del Rio/.t3/projects/riui/public/recon360/tex"
OUT = "/mnt/c/Users/Del Rio/.t3/projects/riui/public/recon360/station-hall.glb"

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def image_mat(name, file, roughness=0.86, metallic=0.0, emission=0.0, alpha=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = False
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(os.path.join(TEX, file))
    tex.extension = "REPEAT"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if alpha:
        nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "BLENDED"
        elif hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    if emission > 0 and "Emission Color" in bsdf.inputs:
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

def cyl(name, loc, radius, depth, mat, rot=(0, 0, 0), verts=16, radius2=None):
    if radius2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=radius, radius2=radius2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.data.materials.append(mat)
    return o

def disc(name, center, radius, mat):
    verts = [(center[0] + math.cos(2 * math.pi * i / 40) * radius, center[1], center[2] + math.sin(2 * math.pi * i / 40) * radius) for i in range(40)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], [tuple(range(40))])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    uv = mesh.uv_layers.new(name="UVMap")
    for i, loop in enumerate(mesh.loops):
        v = verts[loop.vertex_index]
        uv.data[i].uv = ((v[0] - center[0]) / (2 * radius) + 0.5, (v[2] - center[2]) / (2 * radius) + 0.5)
    obj.data.materials.append(mat)
    return obj

floor_mat = image_mat("PlatformFloor", "floor.jpg", roughness=0.72)
brick_mat = image_mat("BrickWall", "brick.jpg", roughness=0.9)
canopy_mat = image_mat("CanopyGlass", "canopy.jpg", roughness=0.45)
clock_mat = image_mat("ClockFace", "clock.jpg", roughness=0.5, emission=0.15)
train_side_mat = image_mat("TrainSide", "train-side.jpg", roughness=0.55, metallic=0.1)
train_front_mat = image_mat("TrainFront", "train-front.jpg", roughness=0.55)
wood_mat = image_mat("Wood", "wood.jpg", roughness=0.78)
sky_mat = image_mat("DawnSky", "sky.jpg", roughness=0.5, emission=1.0)
steam_mat = image_mat("Steam", "steam.png", roughness=1.0, emission=0.6, alpha=True)
iron = color_mat("Iron", (0.035, 0.045, 0.05), roughness=0.5, metallic=0.55)
dark = color_mat("Dark", (0.025, 0.027, 0.03), roughness=0.8)
white_line = color_mat("EdgeLine", (0.72, 0.7, 0.64), roughness=0.85)
gravel = color_mat("TrackBed", (0.10, 0.095, 0.09), roughness=0.95)
rail = color_mat("Rail", (0.28, 0.28, 0.29), roughness=0.35, metallic=0.8)
window_mat = color_mat("WindowGlow", (0.23, 0.31, 0.38), roughness=0.3, emission=0.35)

L = 46.0           # platform length
PX0, PX1 = -2.7, 3.9
WALL_X = 4.0
ROOF_Z = 4.55

# Platform floor + edge line
quad("PlatformFloor", [(PX0, 0, 0), (PX1, 0, 0), (PX1, L, 0), (PX0, L, 0)], [(0, 0), (2, 0), (2, 8), (0,8)], floor_mat)
quad("PlatformEdgeLine", [(PX0 + 0.02, 0, 0.012), (PX0 + 0.16, 0, 0.012), (PX0 + 0.16, L, 0.012), (PX0 + 0.02, L, 0.012)], [(0, 0), (1, 0), (1, 20), (0, 20)], white_line)
# Track bed + rails on the left
quad("TrackBed", [(-11, -4, -0.95), (PX0, -4, -0.95), (PX0, L + 8, -0.95), (-11, L + 8, -0.95)], [(0, 0), (4, 0), (4, 24), (0, 24)], gravel)
for rx in (-4.9, -3.75):
    cube(f"Rail{rx}", (rx, L / 2, -0.89), (0.08, L + 6, 0.12), rail)
# Track-side vertical platform edge
quad("PlatformEdge", [(PX0, 0, -0.95), (PX0, L, -0.95), (PX0, L, 0), (PX0, 0, 0)], [(0, 0), (20, 0), (20, 1), (0, 1)], dark)
# Building wall on the right
quad("BuildingWall", [(WALL_X, 0, 0), (WALL_X, L, 0), (WALL_X, L, 6.2), (WALL_X, 0, 6.2)], [(0, 0), (10, 0), (10, 1.5), (0, 1.5)], brick_mat)
# Roof canopy: underside glass/iron + dark fascia + top
quad("CanopyUnderside", [(-2.0, 0, ROOF_Z), (-2.0, L, ROOF_Z), (WALL_X, L, ROOF_Z - 0.35), (WALL_X, 0, ROOF_Z - 0.35)], [(0, 0), (0, 9), (2.2, 9), (2.2, 0)], canopy_mat)
cube("CanopyFascia", (-2.08, L / 2, ROOF_Z - 0.08), (0.18, L, 0.4), iron)
cube("CanopyTop", (1.05, L / 2, ROOF_Z + 0.08), (6.3, L, 0.08), dark, rot=(0, -0.06, 0))
# ornate iron columns in two rows + trusses
ys = [4.5 + i * 5.0 for i in range(9)]
for i, y in enumerate(ys):
    for x in (-0.7, 2.2):
        cyl(f"Column{x}_{i}", (x, y, ROOF_Z / 2), 0.105, ROOF_Z - 0.1, iron, verts=18)
        cyl(f"ColumnBase{x}_{i}", (x, y, 0.42), 0.16, 0.84, iron, verts=18)
        cube(f"ColumnBaseSq{x}_{i}", (x, y, 0.11), (0.42, 0.42, 0.22), iron)
        cyl(f"ColumnCap{x}_{i}", (x, y, ROOF_Z - 0.35), 0.19, 0.28, iron, verts=18)
        cyl(f"ColumnTop{x}_{i}", (x, y, ROOF_Z - 0.12), 0.14, 0.2, iron, verts=18)
    # cross truss / arch beam across the canopy at each bay
    cube(f"Truss{i}", (1.05, y, ROOF_Z - 0.02), (6.1, 0.1, 0.12), iron)
    cube(f"TrussL{i}", (-0.7, y, ROOF_Z - 0.38), (2.7, 0.08, 0.08), iron, rot=(0, 0.18, 0))
    cube(f"TrussR{i}", (2.9, y, ROOF_Z - 0.38), (2.6, 0.08, 0.08), iron, rot=(0, -0.14, 0))
# longitudinal beam under roof
cube("LongBeamL", (-0.7, L / 2, ROOF_Z - 0.2), (0.12, L, 0.16), iron)
cube("LongBeamR", (2.2, L / 2, ROOF_Z - 0.2), (0.12, L, 0.16), iron)
# Hanging clock
clock_x, clock_y, clock_z = 1.0, 8.2, 3.28
cyl("ClockRim", (clock_x, clock_y, clock_z), 0.48, 0.09, iron, rot=(math.pi / 2, 0, 0), verts=36)
disc("ClockFace", (clock_x, clock_y - 0.055, clock_z), 0.43, clock_mat)
cube("ClockRod", (clock_x, clock_y, clock_z + 0.83), (0.045, 0.045, 0.9), iron)
# Windows + doors + benches along the building wall
for i, y in enumerate([5.5, 10.5, 15.5, 20.5, 25.5, 30.5, 35.5, 40.5]):
    x = WALL_X - 0.04
    cube(f"WindowPane{i}", (x, y, 2.9), (0.05, 1.15, 2.25), window_mat)
    cube(f"WindowTop{i}", (x - 0.03, y, 4.05), (0.1, 1.4, 0.14), dark)
    cube(f"WindowBottom{i}", (x - 0.03, y, 1.75), (0.1, 1.4, 0.14), dark)
    for dy in (-0.65, 0.65):
        cube(f"WindowFrameV{i}_{dy}", (x - 0.03, y + dy, 2.9), (0.1, 0.1, 2.3), dark)
    for dz in (-0.72, 0.0, 0.72):
        cube(f"WindowMullionH{i}_{dz}", (x - 0.03, y, 2.9 + dz), (0.08, 1.25, 0.065), dark)
    for dz in (-0.36, 0.36):
        cube(f"WindowMullionV{i}_{dz}", (x - 0.03, y, 2.9 + dz), (0.07, 0.06, 1.35), dark)
    # a bench between windows near the wall
    by = y + 2.5
    if by < L - 2:
        bx = 3.35
        cube(f"BenchSeat{i}", (bx, by, 0.5), (0.62, 1.75, 0.09), wood_mat)
        cube(f"BenchBack{i}", (3.78, by, 0.86), (0.09, 1.75, 0.68), wood_mat)
        for dy in (-0.72, 0.72):
            cube(f"BenchLeg{i}_{dy}", (bx, by + dy, 0.25), (0.52, 0.09, 0.5), iron)
# a couple of dark doors in the building wall
for i, y in enumerate([8.0, 18.0, 28.0, 38.0]):
    cube(f"Door{i}", (WALL_X - 0.05, y, 1.3), (0.08, 1.35, 2.6), dark)
# Train on the left (long body with photographic side plates, roof, wheels, loco front)
TX = -4.75
T_LEN = 34.0
cube("TrainBody", (TX, 6.5 + T_LEN / 2, 1.95), (2.35, T_LEN, 3.0), dark)
# near side facing platform: repeated photographic texture
quad("TrainSideNear", [(TX + 1.18, 6.5, 0.55), (TX + 1.18, 6.5 + T_LEN, 0.55), (TX + 1.18, 6.5 + T_LEN, 3.45), (TX + 1.18, 6.5, 3.45)], [(0, 0), (3.4, 0), (3.4, 1), (0, 1)], train_side_mat)
cube("TrainRoof", (TX, 6.5 + T_LEN / 2, 3.58), (2.45, T_LEN + 0.2, 0.28), dark)
cube("TrainUnder", (TX, 6.5 + T_LEN / 2, 0.22), (2.1, T_LEN, 0.9), dark)
# locomotive chimney + steam near the front part (seen down the platform on the left)
cyl("LocoChimney", (TX, 16.0, 4.05), 0.22, 0.9, dark, verts=16, radius2=0.16)
for k, (yy, zz, size) in enumerate([(17.0, 3.4, 5.5), (19.0, 2.8, 7.0), (15.0, 2.4, 5.0), (21.5, 3.8, 8.0)]):
    # billboard-ish steam planes angled slightly so they read from the platform
    q = quad(f"Steam{k}", [(-3.1, yy, zz - size * 0.32), (-3.1, yy + 0.2, zz - size * 0.32), (-3.1, yy + 0.2, zz + size * 0.32), (-3.1, yy, zz + size * 0.32)], [(0, 0), (1, 0), (1, 1), (0, 1)], steam_mat)
    q.rotation_euler = (0, 0, math.radians(-24 if k % 2 else -18))
# distant horizon silhouettes + dawn sky
quad("SkyBackdrop", [(-35, 62, -8), (35, 62, -8), (35, 62, 26), (-35, 62, 26)], [(0, 0), (1, 0), (1, 1), (0, 1)], sky_mat)
quad("SkyLeft", [(-30, -8, -8), (-30, 62, -8), (-30, 62, 26), (-30, -8, 26)], [(0, 0), (1, 0), (1, 1), (0, 1)], sky_mat)
cube("HorizonLow", (0, 58, -0.7), (80, 0.5, 2.2), dark)
# far canopy end cap dark
cube("CanopyEnd", (1.05, L, ROOF_Z - 0.2), (6.2, 0.16, 0.5), iron)

bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_apply=True, export_yup=True)
print("WROTE", OUT)
