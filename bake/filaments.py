"""Estimate a cross-section offset and confidence at every texel.
The first two channels store signed eighth-texel offsets with a bias of 128.
The third channel suppresses ambiguous corrections near loop crossings.
"""
from pathlib import Path
import numpy as np
import cv2
from scipy.ndimage import gaussian_filter
cv2.setNumThreads(2)
root=Path("build/maps")
root.mkdir(exist_ok=True,parents=True)
rng=np.random.default_rng(79557)

def filt(z,r):
    if r<8:return gaussian_filter(z,r,mode='wrap',truncate=3)
    a=cv2.resize(z,(256,256),interpolation=cv2.INTER_AREA)
    return cv2.resize(gaussian_filter(a,r/8,mode='wrap'),z.shape,interpolation=cv2.INTER_CUBIC)
def unit(a):return (a-a.mean())/(a.std()+1e-6)
def remove_step(a):
    # Periodic-plus-smooth decomposition. Correct illumination at the tile
    # boundary without doubling yarn peaks as mirroring would.
    h,w=a.shape
    t=np.zeros_like(a)
    t[0]=a[-1]-a[0];t[-1]=-t[0]
    t[:,0]+=a[:,-1]-a[:,0];t[:,-1]-=a[:,-1]-a[:,0]
    k=2*np.cos(2*np.pi*np.fft.fftfreq(h))[:,None]+2*np.cos(2*np.pi*np.fft.rfftfreq(w))[None,:]-4
    k[0,0]=1
    return a-np.fft.irfft2(np.fft.rfft2(t)/k).astype('f')

def save(name, data):
    # Reduce the storage resolution, keeping the vectors in source texels.
    h,w=data.shape[:2]
    a=cv2.resize(data,(w//2,h//2),interpolation=cv2.INTER_AREA)
    rgb=np.uint8(np.clip(a*255+.5,0,255))
    if name.endswith('webp'):
        params=[cv2.IMWRITE_WEBP_QUALITY,101]
    else:
        params=[cv2.IMWRITE_JPEG_QUALITY,94,cv2.IMWRITE_JPEG_SAMPLING_FACTOR,cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444]
    if not cv2.imwrite(str(root/name),rgb[:,:,::-1],params):
        raise IOError(name)

from scipy.ndimage import maximum_filter
RANGE=13
def smoothstep(lo, hi, a):
    t = np.clip((a - lo)/(hi - lo), 0, 1)
    return t*t*(3 - 2*t)


def signed_distance(mask):
    # Periodic halo wider than any cross-section we will trace.
    pad = 3*RANGE
    m = np.pad(mask.astype('uint8'), pad, mode='wrap')

    def edt(v):
        d = cv2.distanceTransform(v, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
        return d[pad:-pad, pad:-pad]

    d = edt(m) - edt(1 - m)
    return d - .5*np.sign(d)


def trace(yarn, threshold, scale):
    d = signed_distance(yarn > threshold)
    # The distance transform supplies the loop width. Blending the relief
    # back in prevents merged loops from losing their individual crowns.
    ridge = filt(d + (1.5*scale)*yarn, max(.54, 1.2*scale))
    gx, gy = [(np.roll(ridge, -1, i) - np.roll(ridge, 1, i))*.5 for i in (1, 0)]
    strength = np.hypot(gx, gy)
    nx = gx / np.maximum(strength, 1e-6)
    ny = gy / np.maximum(strength, 1e-6)
    yy, xx = np.indices(yarn.shape, dtype='f')
    # Follow each inward cross-section to its first crest. A local quadratic
    # around the maximum resolves the centre even on a subpixel ridge.
    step = max(.5, scale)
    limit = RANGE*step
    distance = np.full_like(d, limit)
    prev = ridge
    curr = cv2.remap(ridge, xx + step*nx, yy + step*ny, cv2.INTER_LINEAR,
                     borderMode=cv2.BORDER_WRAP)
    distance[curr < prev] = 0
    for i in range(1, RANGE):
        after = cv2.remap(ridge, xx + ((i+1)*step)*nx, yy + ((i+1)*step)*ny,
                          cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
        hit = (distance == limit) & (after <= curr)
        shift = .5*(after - prev)/np.maximum(2*curr - prev - after, 1e-6)
        distance[hit] = step*(i + np.clip(shift[hit], -1., .5))
        prev, curr = curr, after

    # Stop in unlit openings, ambiguous crossings and unresolved broad runs.
    # Keep the vector continuous where ridges exchange their nearest flank.
    confidence = (smoothstep(.14, .92, strength) * smoothstep(-4.5*scale, -.6*scale, d)
                  * (1 - smoothstep(limit-3*step, limit, distance)))
    confidence = filt(confidence, step)
    vx = filt(-nx*distance, 1.45*step)
    vy = filt(-ny*distance, 1.45*step)
    # On a narrow gap two opposite flanks can pull the same sample in
    # opposite directions. Limit the most negative eigenvalue of the
    # symmetric offset gradient before a 25% stretch can turn the UVs over.
    xx, xy, yx, yy = derivatives(vx*confidence, vy*confidence)
    squeeze = .5*(np.hypot(xx - yy, xy + yx) - xx - yy)
    risk = maximum_filter(smoothstep(2.8, 4., squeeze), 5, mode='wrap')
    confidence *= 1 - .22*filt(risk, 1.25)
    return vx, vy, confidence


def derivatives(dx, dy):
    return [np.roll(a, -1, i) - a for a in (dx, dy) for i in (1, 0)]
