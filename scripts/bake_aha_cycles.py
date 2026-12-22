"""Run in Blender 5 with the original scene open. All edits stay in memory."""
import gzip
import math
import os
import tempfile
from pathlib import Path

import bpy
import numpy as np

out = Path(__file__).resolve().parents[1] / "public/recon360/aha-tour"
cache = Path.home() / '.cache/riui-aha'
cache.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene
scene.frame_set(1)
scene.render.engine = 'CYCLES'
scene.cycles.device = 'GPU'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'CUDA'
prefs.get_devices()
for device in prefs.devices:
    device.use = device.type == 'CUDA'
scene.cycles.max_bounces = 12
scene.cycles.diffuse_bounces = 10
scene.cycles.sample_clamp_indirect = 8
scene.cycles.use_denoising = True
scene.render.resolution_percentage = 100


def pack(name, array):
    print(name, array.shape, np.percentile(array, [0, 5, 50, 95, 99, 100]), flush=True)
    if not np.isfinite(array).all() or array.max() <= 0:
        raise ValueError(name)
    with gzip.GzipFile(str((cache if name.startswith('hdr-') else out) / (name + '.bin.gz')), 'wb', mtime=0) as f:
        f.write(array.tobytes())


def pixels(image):
    data = np.empty(len(image.pixels), dtype='f')
    image.pixels.foreach_get(data)
    return data.reshape(image.size[1], image.size[0], 4)[:, :, :3]


def capture():
    cam = bpy.data.cameras.new('HDR')
    cam.type = 'PANO'
    cam.panorama_type = 'EQUIRECTANGULAR'
    cam.clip_start = .05
    scene.camera = bpy.data.objects.new('Probe', cam)
    scene.collection.objects.link(scene.camera)
    scene.camera.rotation_euler = (math.pi/2, 0, 0)
    scene.render.resolution_x = 512
    scene.render.resolution_y = 256
    scene.cycles.samples = 32
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.image_settings.color_depth = '16'
    with tempfile.TemporaryDirectory() as temp:
        scene.render.filepath = str(Path(temp) / 'capture.exr')
        for index, y in enumerate([-18, -12.5, -7.5, -2.5, 2.5, 7.5, 12.5, 17.5]):
            scene.camera.location = (1.36 + .0702*y, y, 1.05)
            bpy.ops.render.render(write_still=True)
            img = bpy.data.images.load(scene.render.filepath, check_existing=False)
            rgb = np.maximum(0, pixels(img))
            print('linear peak', rgb.max(), flush=True)
            # RGBE preserves radiance above display white in four bytes.
            exponent = np.ceil(np.log2(np.maximum(1e-8, rgb.max(axis=2, keepdims=True))))
            encoded = np.concatenate((np.round(rgb * 255 / np.exp2(exponent)), exponent+128), axis=2)
            pack(f'hdr-{index}', encoded.astype('u1'))
            bpy.data.images.remove(img)


if os.getenv('AHA_PASS', 'all') in ('all', 'hdr'):
    capture()

def bake():
    # Project four strips along the rail axis. The receivers sample incoming
    # diffuse light without blocking any light paths in the source scene.
    for obj in scene.objects:
        if obj.name.startswith(('Steam', 'Marine', 'Sea mist', 'Sunrise')):
            obj.hide_render = True
    corners, faces, uvs = [], [], []
    for strip, (start, end) in enumerate([
        ((-1.7,.012),(2.9,.012)),  # paving, facing up
        ((2.67,0),(2.67,3)),       # facade, facing west
        ((-1.94,2),(-1.94,0)),     # train, facing east
        ((2.9,2.25),(-1.7,2.25)),  # roof, facing down
    ]):
        for (x,z), y, u, v in [(start,-21,0,0),(end,-21,1,0),(end,21,1,1),(start,21,0,1)]:
            corners.append((x+.0702*y,y,z))
            uvs.append(((strip+u)/4,v))
        faces.append(tuple(range(4*strip,4*strip+4)))
    mesh = bpy.data.meshes.new('Receivers')
    mesh.from_pydata(corners, [], faces)
    uv = mesh.uv_layers.new(name='LightUV')
    for loop in mesh.loops:
        uv.data[loop.index].uv = uvs[loop.vertex_index]
    obj = bpy.data.objects.new('Light capture', mesh)
    scene.collection.objects.link(obj)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    obj.visible_shadow = obj.visible_diffuse = obj.visible_glossy = False
    mat = bpy.data.materials.new('White diffuser')
    mat.use_nodes = True
    obj.data.materials.append(mat)
    nodes = mat.node_tree.nodes
    image = bpy.data.images.new('Irradiance', width=1024, height=2048, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    target = nodes.new('ShaderNodeTexImage')
    target.image = image
    nodes.active = target
    scene.cycles.samples = 64
    scene.cycles.use_adaptive_sampling = False
    scene.render.bake.margin = 0
    scene.render.bake.target = 'IMAGE_TEXTURES'
    sky = scene.world.node_tree.nodes.get('Background')
    # Split the diffuse skylight from the switchable gas fixtures.
    for name in ['day', 'gas']:
        if name == 'gas':
            sky.inputs['Strength'].default_value = 0
            for light in scene.objects:
                if light.type == 'LIGHT':
                    light.hide_render = True
            for i in range(-4,5):
                y = .92+5.06*i
                source = bpy.data.lights.new('Lantern spill', 'POINT')
                source.energy = 3.5
                source.color = (1,.44,.14)
                source.shadow_soft_size = .08
                fixture = bpy.data.objects.new(source.name, source)
                fixture.location = (2.49+.0702*y,y,1.22)
                scene.collection.objects.link(fixture)
        else:
            for m in bpy.data.materials:
                if m.name == 'Gaslight':
                    for n in m.node_tree.nodes:
                        if n.type == 'BSDF_PRINCIPLED':
                            n.inputs['Emission Strength'].default_value = 0
                        if n.type == 'EMISSION':
                            n.inputs['Strength'].default_value = 0
        bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'},use_clear=True)
        rgb = np.maximum(0, pixels(image))
        print(name, [np.percentile(a,[10,50,95,99,100]) for a in np.split(rgb,4,axis=1)], flush=True)
        filtered = rgb.reshape(1024,2,512,2,3).mean(axis=(1,3))
        pack(name, np.round(255*np.sqrt(np.clip(filtered/2,0,1))).astype('u1'))


if os.getenv('AHA_PASS', 'all') in ('all', 'bake'):
    bake()
