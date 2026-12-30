"""Four distinct stitch fields + independent cuff and binding in textile.js.
Tile artwork is in material coordinates. Each 32 mm swatch has periodic
gutters for hardware mip and anisotropic filtering across a wrap.
"""
import cv2, numpy as np
from scipy.ndimage import gaussian_filter
from filaments import trace
from filaments import save, unit
from numpy import cos,sin,pi,exp
cv2.setNumThreads(2)
rng=np.random.default_rng(1311)
n=1024
u,v=np.indices((n,n),dtype='f')[::-1]/n
g=lambda z,r:gaussian_filter(z,r,mode='wrap',truncate=3)
tau=2*pi
def line(x,w):
    return exp(-((x-np.round(x))/w)**2)
def noise(width):
    return unit(g(rng.standard_normal((n,n),dtype='f'),width))
def stitch(i):
    # Supply a repeatable noise field for the fine fibres. The larger
    # stitch geometry is defined by the periodic functions below.
    z=rng.standard_normal((n,n),dtype='f')
    fuzz=unit(z-g(z,2.2))
    slub=unit(g(z,16)-g(z,48))
    drift=.04*noise(23)+.071*noise(50)
    wobble=.052*noise(18)+.04*noise(40)
    a=u+drift/36
    b=v+wobble/38
    if i==0:
        # Fine, alternating interlock. A slight bias sets the diagonal
        # ridges of the back panel at the measured 4.1 px spacing.
        x,y=39*a+8*b,37*b-8*a
        top=line(x+.17*sin(tau*y),.243)
        under=line(y-.19*cos(tau*x),.24)
        relief=top*(1-.57*under)+.80*under+.265*cos(tau*(x-y))
        rho,depth,rough=.17,41,.778
    elif i==1:
        # The wider eyelets are staggered, with yarn doubled at the tuck.
        x,y=25*a,27*b
        x=x+.24*cos(pi*28*b)
        bridge=line(y+.157*cos(tau*x),.185)
        legs=line(x+.145*cos(tau*y),.273)
        relief=legs+.86*bridge-.67*legs*bridge-.45*line(x+.5,.26)*line(y+.5,.31)
        rho,depth,rough=.216,62,.797
    elif i==2:
        # Slim continuous longitudinal ribs and nested V's. Two tilted
        # limbs per wale. Keep an uneven trough between successive wales.
        x,y=30*a,40*b
        zigzag=np.arcsin(.946*cos(tau*x))/pi
        crown=line(y+.59*zigzag,.235)
        rail=line(x+.5+.038*sin(tau*y),.15)
        relief=crown*(1-.42*rail)-.39*rail+.14*cos(tau*(x+.5))+.14*line(y-.55*zigzag+.38,.19)
        rho,depth,rough=.178,40,.763
    else:
        # Tight shallow transverse rows embossed through the dip coating.
        x,y=35*a+3*b,32*b
        rib=line(y+.103*cos(tau*x),.30)
        relief=.62*rib+.47*line(x+.135*sin(tau*y),.235)-.30*line(y+.5,.19)*line(x+.5,.18)
        rho,depth,rough=.141,29,.682
    strand=unit(g(relief,.68))
    body=strand+.19*fuzz+.116*slub+.103*noise(3)
    h=depth*body+4.5*fuzz
    h0=g(h,1.1)
    dx,dy=[(np.roll(h0,1,k)-np.roll(h0,-1,k))/(2*32000/n) for k in (1,0)]
    N=np.stack([dx,-dy,np.ones_like(h)],-1)
    N/=np.linalg.norm(N,axis=2)[:,:,None]
    occlusion=np.exp(-.0076*np.maximum(0,g(h,6)-h)-.0029*np.maximum(0,g(h,15)-h))
    surface=np.stack([.5+rho*body+.056*fuzz,rough-.049*body-.043*slub,occlusion],-1)
    vx,vy,conf=trace(strand,-.76,.82)
    axis=np.stack([(128+8*vx)/255,(128-8*vy)/255,conf],-1)
    return surface,N*.5+.5,axis
panels=list(map(stitch,range(4)))
def gutter(tile):return np.pad(tile,((32,32),(32,32),(0,0)),mode='wrap')
def atlas(k):
    tiles=[gutter(p[k]) for p in panels]
    return np.vstack([np.hstack(tiles[2:]),np.hstack(tiles[:2])])
save('panels-surface.jpg',atlas(0))
save('panels-normal.jpg',atlas(1))
save('axis-panels.webp',atlas(2))
