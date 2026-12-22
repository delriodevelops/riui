"""Bake local visibility in station coordinates. Requires numpy and embreex."""
import gzip
import struct
from pathlib import Path
import numpy as np
from embreex.rtcore_scene import EmbreeScene
from embreex.mesh_construction import TriangleMesh

root = Path(__file__).resolve().parents[1] / 'public/recon360/aha-tour'
data = gzip.decompress((root / 'station.bin.gz').read_bytes())
count, = struct.unpack_from('<I', data)
points = np.frombuffer(data, '<f4', count*4, offset=4).reshape(-1,4)[:,:3].copy()
kind = np.frombuffer(data, 'u1', count*16, offset=4)[15::16]
indices = np.frombuffer(data, '<i4', offset=4+count*16).reshape(-1,3)
scene = EmbreeScene()
mesh = TriangleMesh(scene, points, indices[kind[indices[:,0]] != 1])
# Slice the volume along the platform to keep ray buffers small.
samples = 48
i = np.arange(samples)
y = (i+.5)/samples * 1.65 - .65
a = i * 2.39996323
r = np.sqrt(1-y*y)
directions = np.stack((r*np.cos(a),y,r*np.sin(a)),axis=1).astype('f')
volume = np.empty((672,56,112), dtype='u1')
for z in range(0,672,8):
    k,j,i = np.mgrid[z:z+8,0:56,0:112]
    p = np.stack((i-56,j-4,k-336),axis=-1).reshape(-1,3).astype('f')
    p = (p+.5)/16
    p[:,0] -= p[:,2]*.0702
    total = np.zeros(len(p))
    for ray in directions:
        dist = scene.run(p, np.broadcast_to(ray,p.shape).copy(), query='DISTANCE')
        total += .68*np.minimum(dist/.55,1) + .32*np.minimum(dist/4,1)
    volume[z:z+8] = np.round(total.reshape(i.shape)*255/samples)
    if z%112==0:
        print(z, total.min(), total.max())
with gzip.GzipFile(str(root / 'visibility.bin.gz'), 'wb', mtime=0) as f:
    f.write(volume.tobytes())
