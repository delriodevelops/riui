"""Convolve Blender's linear RGBE probes with GGX before delivery."""
import gzip
import sys
from pathlib import Path
import cv2
import numpy as np

root = Path(__file__).resolve().parents[1] / 'public/recon360/aha-tour'


cache = Path(sys.argv[1]) if len(sys.argv)>1 else Path.home()/'.cache/riui-aha'


def convolve(rgb, level):
    if level == 0:
        return rgb
    h, w = 256 >> level, 512 >> level
    lat, lon = np.mgrid[:h,:w].astype('f')
    lat = ((lat+.5)/h-.5)*np.pi
    lon = ((lon+.5)/w-.5)*2*np.pi
    normal = np.stack((np.sin(lon)*np.cos(lat),np.cos(lon)*np.cos(lat),np.sin(lat)),axis=-1)
    tangent = np.stack((np.cos(lon),-np.sin(lon),np.zeros_like(lat)),axis=-1)
    bitangent = np.cross(normal,tangent)
    total = np.zeros_like(normal)
    weight = 0
    a = min(1.,level/6)**2
    samples = 128
    source = cv2.resize(rgb,(max(w*2,64),max(h*2,32)),interpolation=cv2.INTER_AREA)
    for i in range(samples):
        u = (i+.5)/samples
        z = 2*(1-u)/(1+(a*a-1)*u)-1
        if z <= 0:
            continue
        phi = i*2.39996323
        ray = normal*z + np.sqrt(1-z*z)*(np.cos(phi)*tangent+np.sin(phi)*bitangent)
        x = (np.arctan2(ray[:,:,0],ray[:,:,1])/(2*np.pi)+.5)*source.shape[1]-.5
        y = (np.arcsin(np.clip(ray[:,:,2],-1,1))/np.pi+.5)*source.shape[0]-.5
        total += z*cv2.remap(source,x.astype('f'),np.clip(y,0,source.shape[0]-1).astype('f'),
                            cv2.INTER_LINEAR,borderMode=cv2.BORDER_WRAP)
        weight += z
    return total/weight


for i in range(8):
    raw = np.frombuffer(gzip.decompress((cache/f'hdr-{i}.bin.gz').read_bytes()),'u1').reshape(256,512,4).astype('f')
    rgb = raw[:,:,:3] * (np.exp2(raw[:,:,3:]-128)/255)
    with gzip.GzipFile(str(root/f'probe-{i}.bin.gz'),'wb',mtime=0) as f:
        for level in range(10):
            data = convolve(rgb,level) if level < 8 else np.broadcast_to(rgb.mean((0,1)),(1,512>>level,3))
            f.write(np.round(255*np.sqrt(np.clip(data/8,0,1))).astype('u1').tobytes())
    print('probe',i,flush=True)
