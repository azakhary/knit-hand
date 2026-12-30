"""Estimate a cuff offset field and three states of cavity shading.
Use the red channel of the packed cuff surface as the relief proxy.
"""
import numpy as np
import cv2
from filaments import filt, unit, trace, save

WIDTH_UM = 55_000
RAYS = 32
# Trace individual filament edges, the two sides of a loop and several rows
# beyond it. Distances span ~27 um to 2.6 mm on the original 2048 px scan.
RADII = (1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 22, 27, 33, 40, 49, 60, 76, 96)
# Across and along the cuff, respectively. In textile.js these deformations
# correspond to extension = -0.24, 0 and +0.34, approximately.
STATES = ((.84, .88), (1., 1.), (1.25, 1.15))


def visibility(height):
    """Cosine-weighted diffuse sky visibility above the mean textile plane."""
    rows, cols = height.shape
    if rows != cols:
        raise ValueError('Cuff swatch must be square')
    pitch = WIDTH_UM / cols
    horizon = np.empty_like(height)
    tmp = np.empty_like(height)
    light = np.zeros((len(STATES), rows, cols), dtype='f')
    weights = np.zeros(len(STATES))
    for angle in np.arange(RAYS) * (2*np.pi / RAYS):
        x, y = np.cos(angle), np.sin(angle)
        horizon.fill(0)
        for r in RADII:
            # A fractional translation samples a straight ray at every texel.
            # Wrap before interpolation so the tile boundary casts no shadow.
            affine = np.float32([[1, 0, r*x], [0, 1, r*y]])
            cv2.warpAffine(height, affine, (cols, rows), dst=tmp,
                           flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
                           borderMode=cv2.BORDER_WRAP)
            tmp -= height
            tmp *= 1 / (pitch*r)
            np.maximum(horizon, tmp, out=horizon)
        np.square(horizon, out=horizon)

        # Each material ray remains straight under local biaxial strain. Its
        # length scales by s, and the azimuth weight by det(F)/s^2. Assume
        # half the log area change is taken up by loft (the rest by pore area).
        for i, (across, along) in enumerate(STATES):
            s2 = (across*x)**2 + (along*y)**2
            area = across*along
            weight = area/s2
            # Integrating cos(theta) over the sky above horizon angle alpha
            # gives cos^2(alpha) = 1/(1 + tan^2(alpha)) per azimuth.
            np.multiply(horizon, 1/(area*s2), out=tmp)
            tmp += 1
            np.divide(weight, tmp, out=tmp)
            light[i] += tmp
            weights[i] += weight
    light /= weights[:, None, None]
    return np.moveaxis(light, 0, -1)



if __name__=='__main__':
    surface=cv2.imread('assets/cuff-surface.jpg')
    a=cv2.resize(surface[:,:,2].astype('f'),(2048,2048),interpolation=cv2.INTER_CUBIC)
    a=unit(a-filt(a,150))
    filament=unit(a-filt(a,1.8))
    yarn=unit(filt(a,2.2)-filt(a,16))
    loft=unit(filt(a,11)-filt(a,58))
    h=6*filament+45*yarn+25*loft+28*unit(filt(a,54))
    vx,vy,c=trace(yarn,-.727,1.)
    save('axis-cuff.webp',np.stack([(128+8*vx)/255,(128-8*vy)/255,c],-1))
    save('cavities.jpg',visibility(h))
