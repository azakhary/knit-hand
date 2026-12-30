"""Cache the working cloth, pose by pose. No solver runs in the player."""
import numpy as np, zlib
from scipy.sparse import csr_matrix
from pathlib import Path
d=Path('build')
def get(key,ch=1):
    return np.fromfile(d/(key+'.f32'),np.float32).reshape(-1,47794,ch).squeeze()
strain=get('strain',3)
loft,fold,_=get('relief',3).T
cap,seam,cuff,wear=get('trim',4).T
z=get('zone')
x,y,_=get('pattern',3).T
def ramp(t):
    a=t.clip(0,1)
    return a*a*(3-2*a)
tip=ramp(.5+cap*.45)*(z>0)
patch=ramp(.5+get('cut')*.75)
lock=(1-ramp((y+31)/9))*(z==0)
grip=tip*(.5+.5*ramp(-get('sew',3)[:,1]*2))
amp=(1-.91*lock)*(1-.59*patch)*(1-.67*grip)
load=((1-strain[:,:,0])*.85+(1-strain[:,:,1])*.36).clip(-.36,.38)
deformation=get('height')
limit=get('limit')
crest=fold*(1+load*1.65*amp)+deformation
# No overshoot into the opposing glove. Spread the correction backwards
# just enough to round the contact onset at the 30 Hz sampling rate.
h=crest-fold
# The normal-only solve undersamples sharp inner bends. Distribute the
# unresolved corrugation over adjacent courses before enforcing clearance.
quads=np.fromfile(d/'tri.u32',np.uint32).reshape(-1,6)[:,[0,1,2,5]]
i,j=quads.ravel(),np.roll(quads,1,axis=1).ravel()
# The nine unused control points from the thumb opening have no neighbours.
i,j=np.hstack([i,j]),np.hstack([j,i])
for f,p in enumerate(get('skin',3)):
    edges=p[i]-p[j]
    l2=np.einsum('ij,ij->i',edges,edges)
    A=csr_matrix((1/(.12+l2),(i,j)),shape=(len(z),len(z)))
    weight=np.asarray(A.sum(1)).ravel()
    intensity=.40+.23*ramp((weight-10)*.1)
    field=deformation[f]
    for _ in range(3):
        field=field+(A@field/np.maximum(.0001,weight)-field)*intensity
    h[f]+=field-deformation[f]
h=.19*np.roll(h,1,0)+.62*h+.19*np.roll(h,-1,0)
h=np.minimum(h,limit-loft-fold)
print('motion, min/max height, largest relief change, seam (mm)',h.min(),h.max(),abs(np.diff(h,axis=0)).max(),abs(h[-1]-h[0]).max())
# Signed integer differences repeat well in straight links and during holds.
# Use the vertex index to recover the original topology without an atlas lookup.
def encode(channel,scale,dtype):
    n=np.iinfo(dtype)
    quant=np.rint(channel*scale).clip(n.min,n.max).astype(dtype)
    delta=np.diff(quant,axis=0,prepend=np.zeros_like(quant[:1]))
    return delta.tobytes()
payload=encode(h,512,'<i2')
for i in range(3):payload+=encode(strain[:,:,i]-(i!=2),106,'i1')
raw=zlib.compress(payload,level=4)
Path('assets/response.bin').write_bytes(raw)
print('Compressed bytes',len(raw))
