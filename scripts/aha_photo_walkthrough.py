"""Build a photo-textured 3D room from a Pi3X bundle and render a moving camera.

Run inside Blender (headless):
  blender -b -P aha_photo_walkthrough.py -- <room> <color|depth> <outdir> <start_frame> <frames> <fps>

The room mesh uses the dense Pi3X point map in the calibrated world frame and
the original photograph as an emission texture, so the render keeps the photo's
real materials and light while the camera creates true parallax. A human
cutout (back view) walks through a themed portal door. No Codex, no paid model.
"""
import sys, os, json, math
import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
ROOM, MODE, OUTDIR, START_FRAME, FRAMES, FPS = argv[0], argv[1], argv[2], int(argv[3]), int(argv[4]), float(argv[5])
FRAMES = int(FRAMES)
PI3X = os.path.expanduser(f"~/aha-data/{ROOM}/pi3x")
PHOTO = f"/mnt/c/Users/Del Rio/.t3/projects/riui/seed/showcase/refs/{ROOM}.jpg"
HUMAN = "/mnt/c/Users/Del Rio/.t3/projects/riui/seed/showcase/refs/human-back.png"
ROOM_INDEX = {"estacion": 0, "invernadero": 1, "cine": 2, "azotea": 3}[ROOM]

# reset scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x = 1280
scene.render.resolution_y = 720
scene.render.resolution_percentage = 100
scene.render.fps = int(round(FPS))
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.compression = 15
scene.render.film_transparent = False
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.eevee.taa_render_samples = 1

if scene.world is None:
    scene.world = bpy.data.worlds.new("World")
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes.get("Background")
bg.inputs[0].default_value = (0.02, 0.02, 0.025, 1) if MODE == "color" else (0, 0, 0, 1)
bg.inputs[1].default_value = 1.0

# ---- load Pi3X data ----
pred = np.load(os.path.join(PI3X, "predictions.npz"))
ref = np.load(os.path.join(PI3X, "reference_samples.npz"))
cams = json.load(open(os.path.join(PI3X, "cameras.json")))
pts = pred["points"][0]  # (H, W, 3)
H, W = pts.shape[:2]
T = ref["world_transform"]
world = (pts.reshape(-1, 3) @ T[:3, :3].T + T[:3, 3]).reshape(H, W, 3)
c2w = np.array(cams["frames"][0]["c2w"], dtype=float)
cam_pos = c2w[:3, 3].copy()
right = c2w[:3, 0]; down = c2w[:3, 1]; fwd = c2w[:3, 2]
up = -down
# Blender camera basis: X right, Y up, Z backwards
R = Matrix(((right[0], up[0], -fwd[0]), (right[1], up[1], -fwd[1]), (right[2], up[2], -fwd[2])))

# ---- room mesh from dense world points ----
STEP = 3
ys = list(range(0, H, STEP))
xs = list(range(0, W, STEP))
nvx, nvy = len(xs), len(ys)
verts = []
uvs = []
for y in ys:
    for x in xs:
        verts.append(tuple(world[y, x]))
        uvs.append(((x + 0.5) / W, 1.0 - (y + 0.5) / H))
faces = []
for j in range(nvy - 1):
    for i in range(nvx - 1):
        a = j * nvx + i
        b = a + 1
        c = a + nvx + 1
        d = a + nvx
        faces.append((a, b, c, d))
mesh = bpy.data.meshes.new("RoomMesh")
mesh.from_pydata(verts, [], faces)
mesh.update()
room_obj = bpy.data.objects.new("Room", mesh)
scene.collection.objects.link(room_obj)
uv_layer = mesh.uv_layers.new(name="UVMap")
for poly in mesh.polygons:
    for li in poly.loop_indices:
        vi = mesh.loops[li].vertex_index
        uv_layer.data[li].uv = uvs[vi]

photo = bpy.data.images.load(PHOTO)
photo.colorspace_settings.name = "sRGB"

def make_color_material():
    mat = bpy.data.materials.new("PhotoEmission")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = photo
    tex.interpolation = "Linear"
    nt.links.new(tex.outputs["Color"], em.inputs["Color"])
    em.inputs["Strength"].default_value = 1.0
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    return mat

def make_depth_material():
    mat = bpy.data.materials.new("DepthEmission")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    cam = nt.nodes.new("ShaderNodeCameraData")
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.clamp = True
    mr.inputs["From Min"].default_value = 1.2
    mr.inputs["From Max"].default_value = 14.0
    mr.inputs["To Min"].default_value = 1.0
    mr.inputs["To Max"].default_value = 0.05
    comb = nt.nodes.new("ShaderNodeCombineColor")
    nt.links.new(cam.outputs["View Z Depth"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], comb.inputs[0])
    nt.links.new(mr.outputs["Result"], comb.inputs[1])
    nt.links.new(mr.outputs["Result"], comb.inputs[2])
    nt.links.new(comb.outputs["Color"], em.inputs["Color"])
    em.inputs["Strength"].default_value = 1.0
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    return mat

color_mat = make_color_material()
depth_mat = make_depth_material()
room_obj.data.materials.append(color_mat if MODE == "color" else depth_mat)

# Foreground floor patch: Pi3X sees the floor only from ~2.9 m onward; extend it
# under the camera using a tiled crop of the photo's own floor texture.
fy0, fy1, fx = 0.0, 3.4, 3.4
floor_verts = [(-fx, fy0, 0.015), (fx, fy0, 0.015), (fx, fy1, 0.015), (-fx, fy1, 0.015)]
floor_mesh = bpy.data.meshes.new("FloorPatch")
floor_mesh.from_pydata(floor_verts, [], [(0, 1, 2, 3)])
floor_mesh.update()
floor_obj = bpy.data.objects.new("FloorPatch", floor_mesh)
scene.collection.objects.link(floor_obj)
floor_uv = floor_mesh.uv_layers.new(name="UVMap")
for li, uv in enumerate([(0.0, 0.0), (3.0, 0.0), (3.0, 3.0), (0.0, 3.0)]):
    floor_uv.data[li].uv = uv
if MODE == "color":
    floor_img = bpy.data.images.load(f"/mnt/c/Users/Del Rio/.t3/projects/riui/seed/showcase/refs/floor-{ROOM}.jpg")
    floor_mat = bpy.data.materials.new("FloorPhoto")
    floor_mat.use_nodes = True
    fnt = floor_mat.node_tree
    fnt.nodes.clear()
    fout = fnt.nodes.new("ShaderNodeOutputMaterial")
    fem = fnt.nodes.new("ShaderNodeEmission")
    ftex = fnt.nodes.new("ShaderNodeTexImage")
    ftex.image = floor_img
    ftex.extension = "REPEAT"
    fnt.links.new(ftex.outputs["Color"], fem.inputs["Color"])
    fnt.links.new(fem.outputs["Emission"], fout.inputs["Surface"])
else:
    floor_mat = depth_mat
floor_obj.data.materials.append(floor_mat)

# ---- human cutout ----
human_img = bpy.data.images.load(HUMAN)
human_mat = bpy.data.materials.new("HumanCutout")
human_mat.use_nodes = True
human_mat.use_backface_culling = False
if hasattr(human_mat, "surface_render_method"):
    human_mat.surface_render_method = "DITHERED"
elif hasattr(human_mat, "blend_method"):
    human_mat.blend_method = "HASHED"
nt = human_mat.node_tree
nt.nodes.clear()
out = nt.nodes.new("ShaderNodeOutputMaterial")
tex = nt.nodes.new("ShaderNodeTexImage")
tex.image = human_img
em = nt.nodes.new("ShaderNodeEmission")
transp = nt.nodes.new("ShaderNodeBsdfTransparent")
mix = nt.nodes.new("ShaderNodeMixShader")
if MODE == "color":
    nt.links.new(tex.outputs["Color"], em.inputs["Color"])
    em.inputs["Strength"].default_value = 1.0
else:
    em.inputs["Color"].default_value = (0.22, 0.74, 0.97, 1)
    em.inputs["Strength"].default_value = 1.0
nt.links.new(tex.outputs["Alpha"], mix.inputs[0])
nt.links.new(transp.outputs["BSDF"], mix.inputs[1])
nt.links.new(em.outputs["Emission"], mix.inputs[2])
nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])

human_h = 1.68
human_w = human_h * (645.0 / 1406.0)
hx, hy, hz = 0.18, 3.65, 0.0
hverts = [(-human_w / 2, 0, 0), (human_w / 2, 0, 0), (human_w / 2, 0, human_h), (-human_w / 2, 0, human_h)]
hfaces = [(0, 1, 2, 3)]
hmesh = bpy.data.meshes.new("HumanMesh")
hmesh.from_pydata(hverts, [], hfaces)
hmesh.update()
huv = hmesh.uv_layers.new(name="UVMap")
for li in range(4):
    huv.data[li].uv = [(0, 0), (1, 0), (1, 1), (0, 1)][li]
human = bpy.data.objects.new("Human", hmesh)
scene.collection.objects.link(human)
human.data.materials.append(human_mat)

# ---- themed portal door at y = 2.15 ----
def flat_mat(name, rgba, strength=0.6):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*rgba, 1)
    em.inputs["Strength"].default_value = strength
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    return mat

def box(name, loc, size, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.object
    obj.name = name
    obj.scale = (size[0], size[1], size[2])
    obj.rotation_euler = rot
    obj.data.materials.append(mat)
    return obj

PORTAL_Y = 2.18
themes = {
    "estacion": {"frame": (0.55, 0.07, 0.07), "trim": (0.95, 0.72, 0.25), "glow": (1.0, 0.88, 0.55)},
    "invernadero": {"frame": (0.10, 0.38, 0.16), "trim": (0.45, 0.80, 0.28), "glow": (0.75, 1.0, 0.55)},
    "cine": {"frame": (0.52, 0.05, 0.07), "trim": (0.98, 0.80, 0.28), "glow": (1.0, 0.92, 0.70)},
    "azotea": {"frame": (0.22, 0.28, 0.36), "trim": (0.22, 0.82, 0.95), "glow": (0.65, 0.95, 1.0)},
}[ROOM]
frame_mat = flat_mat("PortalFrame", themes["frame"], 0.55 if MODE == "color" else 0.0)
trim_mat = flat_mat("PortalTrim", themes["trim"], 1.2 if MODE == "color" else 0.0)
glow_mat = flat_mat("PortalGlow", themes["glow"], 1.6 if MODE == "color" else 0.0)
if MODE == "depth":
    # In the depth pass the portal stays visible as a dark silhouette border.
    frame_mat.node_tree.nodes["Emission"].inputs["Color"].default_value = (0.015, 0.015, 0.02, 1)
    trim_mat.node_tree.nodes["Emission"].inputs["Color"].default_value = (0.03, 0.03, 0.04, 1)
    glow_mat.node_tree.nodes["Emission"].inputs["Color"].default_value = (0.05, 0.05, 0.06, 1)
    trim_mat.node_tree.nodes["Emission"].inputs["Strength"].default_value = 1.0
    glow_mat.node_tree.nodes["Emission"].inputs["Strength"].default_value = 1.0
door_w, door_h = 1.62, 2.28
post_w = 0.075
box("PortalPostL", (-door_w / 2 - post_w / 2, PORTAL_Y, door_h / 2), (post_w, 0.15, door_h + 0.12), frame_mat)
box("PortalPostR", (door_w / 2 + post_w / 2, PORTAL_Y, door_h / 2), (post_w, 0.15, door_h + 0.12), frame_mat)
box("PortalLintel", (0, PORTAL_Y, door_h + post_w / 2), (door_w + post_w * 2.4, 0.16, post_w + 0.06), trim_mat)
# themed silhouette details
if ROOM == "estacion":
    for sx in (-1, 1):
        box(f"PortalLight{sx}", (sx * (door_w / 2 + post_w + 0.06), PORTAL_Y - 0.02, door_h * 0.68), (0.10, 0.10, 0.16), glow_mat)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.20, location=(0, PORTAL_Y - 0.02, door_h + 0.36))
    clock = bpy.context.object; clock.scale = (1, 0.25, 1); clock.data.materials.append(glow_mat)
elif ROOM == "invernadero":
    for k in range(9):
        a = math.pi * k / 8
        bx = math.cos(a) * (door_w / 2 + 0.05)
        bz = door_h / 2 + math.sin(a) * (door_h / 2 + 0.12)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.14, location=(bx, PORTAL_Y - 0.03, bz))
        leaf = bpy.context.object; leaf.scale = (1.25, 0.5, 0.9); leaf.data.materials.append(trim_mat if k % 2 else frame_mat)
elif ROOM == "cine":
    for sx in (-1, 1):
        box(f"Curtain{sx}", (sx * (door_w / 2 + 0.16), PORTAL_Y - 0.05, door_h * 0.48), (0.18, 0.06, door_h * 0.92), frame_mat)
    box("PortalMarquee", (0, PORTAL_Y - 0.04, door_h + 0.22), (door_w + 0.5, 0.08, 0.22), glow_mat)
    for i in range(5):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.055, location=(-0.48 + i * 0.24, PORTAL_Y - 0.1, door_h + 0.22))
        bpy.context.object.data.materials.append(trim_mat)
else:
    for sx in (-1, 1):
        box(f"Neon{sx}", (sx * (door_w / 2 + 0.01), PORTAL_Y - 0.08, door_h * 0.52), (0.035, 0.035, door_h * 0.82), glow_mat)
    box("NeonTop", (0, PORTAL_Y - 0.08, door_h + 0.02), (door_w, 0.035, 0.035), glow_mat)
    box("FridgeHandle", (door_w / 2 - 0.12, PORTAL_Y - 0.12, 1.05), (0.05, 0.08, 0.42), trim_mat)

# ---- camera ----
cam_data = bpy.data.cameras.new("Camera")
K = np.array(cams["frames"][0]["intrinsics"], dtype=float)
sensor_w = 36.0
lens_mm = float(K[0, 0] / cams["processed_size_wh"][0] * sensor_w)
cam_data.lens = lens_mm
cam_data.sensor_width = sensor_w
cam_data.sensor_fit = "HORIZONTAL"
cam_data.clip_start = 0.05
cam_data.clip_end = 100.0
cam = bpy.data.objects.new("Camera", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam

def look_at(obj, loc, target):
    obj.location = Vector(loc)
    direction = Vector(target) - Vector(loc)
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

def smooth(t):
    return t * t * (3 - 2 * t)

sign = 1 if ROOM_INDEX % 2 == 0 else -1
os.makedirs(OUTDIR, exist_ok=True)
for f in range(FRAMES):
    u = f / max(1, FRAMES - 1)
    s = smooth(min(1.0, u * 1.15))
    # camera enters the room, looks around to show the contents, then aims through the portal
    cam_y = 0.05 + 2.30 * s
    cam_x = 0.04 * math.sin(math.pi * u) * sign
    # Stable dolly: no vertical bob or oscillation that could confuse a video model.
    cam_z = cam_pos[2]
    pan = sign * 0.34 * math.sin(math.pi * min(1.0, u * 1.25)) * (1 - 0.5 * u)
    look_x = pan
    look_y = 5.2
    look_z = cam_pos[2] + 0.06 - 0.10 * u
    look_at(cam, (cam_x, cam_y, cam_z), (look_x, look_y, look_z))
    # human glides forward ahead of the camera with a stable height (no step jitter)
    hy_f = 3.35 + 0.95 * u
    hx_f = 0.16 + 0.05 * math.sin(math.pi * u + 0.5) * sign
    human.location = (hx_f, hy_f, 0.0)
    human.rotation_euler = (0, 0, 0.0)
    scene.render.filepath = os.path.join(OUTDIR, f"frame_{START_FRAME + f:04d}.png")
    bpy.ops.render.render(write_still=True)
print("DONE", ROOM, MODE, START_FRAME, FRAMES)
