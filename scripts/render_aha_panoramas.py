"""Render the 8 equirectangular panoramas of the AHA-3D El Anden scene with Cycles.

Run inside Blender 5.x (WSL/Linux, CUDA GPU):

  AHA_PANO_OUT="$PWD/public/recon360/aha-tour" \
    ~/blender-5.2.6-linux-x64/blender -b \
    ~/aha-3d/runs/video360_astra/minimum/work/scene.blend \
    -P scripts/render_aha_panoramas.py

Environment overrides:
  AHA_SCENE          optional scene path (the .blend passed to Blender already decides it)
  AHA_PANO_OUT       output dir (default: ../public/recon360/aha-tour next to this script)
  AHA_PANO_NODES     comma-separated subset of node names (default: all 8)
  AHA_PANO_PREFIX    filename prefix (default: pano-)
  AHA_PANO_W / _H    resolution (default: 4096 x 2048)
  AHA_PANO_SAMPLES   Cycles samples (default: 40, denoised)
  AHA_PANO_EYE       camera eye height in metres (default: 1.68)

Nodes are ordered south -> north along the platform. Coordinates below are
Blender world coordinates (x, y); glTF z = -Blender y. Each camera sits at
yaw 0 looking north (+Y), so the centre of every equirect image is the view
towards the next stop. The web viewer (public/recon360/aha-tour.html) relies
on that and on the exact filenames listed in ALL_NODES.
"""
import bpy
import math
import os
import time
from mathutils import Vector

# (name, x, y) in Blender world space, walking order south -> north.
ALL_NODES = [
    ('00-sur', 0.0, -18.0),
    ('01-anden-sur', 0.5, -12.5),
    ('02-anden', 0.8, -7.5),
    ('03-reloj', 1.5, -2.5),
    ('04-marquesina', 1.1, 2.5),
    ('05-tren', 0.6, 7.5),
    ('06-locomotora', 2.5, 12.5),
    ('07-norte', 1.2, 17.5),
]


def repo_relative_out():
    here = os.path.dirname(os.path.abspath(__file__))
    return os.path.normpath(os.path.join(here, '..', 'public', 'recon360', 'aha-tour'))


only = os.environ.get('AHA_PANO_NODES', '').strip()
nodes = [n for n in ALL_NODES if not only or n[0] in only.split(',')]
out_dir = os.environ.get('AHA_PANO_OUT', repo_relative_out())
W = int(os.environ.get('AHA_PANO_W', '4096'))
H = int(os.environ.get('AHA_PANO_H', '2048'))
SAMPLES = int(os.environ.get('AHA_PANO_SAMPLES', '40'))
EYE = float(os.environ.get('AHA_PANO_EYE', '1.68'))
PREFIX = os.environ.get('AHA_PANO_PREFIX', 'pano-')
os.makedirs(out_dir, exist_ok=True)

scene = bpy.context.scene
scene.frame_set(1)
scene.render.engine = 'CYCLES'
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.use_adaptive_sampling = True

# CUDA is required on the RTX 4080 machine: OptiX is not available there (error 7804).
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'CUDA'
prefs.get_devices()
for device in prefs.devices:
    device.use = device.type == 'CUDA'
scene.cycles.device = 'GPU'
print('DEVICES', [(d.name, d.type, d.use) for d in prefs.devices], flush=True)

cam_data = bpy.data.cameras.new('PanoCamera')
cam_data.type = 'PANO'
cam_data.panorama_type = 'EQUIRECTANGULAR'
cam_data.clip_start = 0.08
cam_data.clip_end = 400.0
cam = bpy.data.objects.new('PanoCamera', cam_data)
scene.collection.objects.link(cam)
# Look north (+Y) with the horizon centred; the panorama wraps 360 degrees around it.
cam.rotation_mode = 'XYZ'
cam.rotation_euler = (math.radians(90.0), 0.0, 0.0)
scene.camera = cam

scene.render.resolution_x = W
scene.render.resolution_y = H
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'JPEG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.image_settings.quality = 93
scene.render.use_file_extension = True

for name, x, y in nodes:
    path = os.path.join(out_dir, PREFIX + name + '.jpg')
    cam.location = Vector((x, y, EYE))
    scene.render.filepath = path
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    print('PANO_DONE', name, 'seconds', round(time.time() - t0, 1), 'bytes',
          os.path.getsize(path) if os.path.exists(path) else -1, flush=True)
