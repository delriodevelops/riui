"""Integrate directional radiance from the calibrated El Anden video sweep.

Usage: python scripts/bake_aha_radiance.py /path/to/pi3x64/cameras.json
Requires numpy and opencv-python. The source is SDR, so preserve display values.
"""
import gzip
import json
from pathlib import Path
import sys
import cv2
import numpy as np

root = Path(__file__).resolve().parents[1]
calibration = json.loads(Path(sys.argv[1]).read_text())
width, height = calibration['processed_size_wh']
frames = {entry['source_frame']: entry for entry in calibration['frames']}
video = cv2.VideoCapture(str(root / 'seed/showcase/refs/video360.mp4'))
# The horizon is centred. Only store elevations seen by the rotating camera.
elevation, azimuth = np.mgrid[-.20:.30:96j, -np.pi:np.pi:1024j]
directions = np.stack((np.sin(azimuth), np.cos(azimuth), np.tan(elevation)), axis=-1)
radiance = np.zeros_like(directions)
weight = np.zeros_like(elevation)
for idx in range(max(frames)+1):
    ok, frame = video.read()
    if not ok:
        raise ValueError(f'Missing source frame {idx}')
    if idx not in frames:
        continue
    entry = frames[idx]
    camera = directions @ np.array(entry['c2w'])[:3, :3]
    projected = camera @ np.array(entry['intrinsics']).T
    uv = projected[:, :, :2] / np.maximum(projected[:, :, 2:], .01)
    edge = np.max(np.abs((uv+.5) / [width,height] * 2 - 1), axis=-1)
    confidence = np.maximum(0, 1-edge)**2 * (camera[:, :, 2] > 0)
    small = cv2.resize(frame, (width,height), interpolation=cv2.INTER_AREA)
    rgb = cv2.remap(small, uv.astype('f'), None, cv2.INTER_LINEAR)[:, :, ::-1]
    radiance += rgb * confidence[:, :, None]
    weight += confidence
video.release()
if weight.min() <= 0:
    raise ValueError('The calibrated sweep does not cover the radiance band')
rgb = np.round(radiance / weight[:, :, None]).astype('u1')
with gzip.GzipFile(str(root / 'public/recon360/aha-tour/sweep.bin.gz'), 'wb', mtime=0) as out:
    out.write(cv2.cvtColor(rgb, cv2.COLOR_RGB2RGBA).tobytes())
print('RGB percentiles north and south', [np.percentile(b,[50,95,99],axis=(0,1)) for b in (rgb[:,470:555],rgb[:,:48])])
