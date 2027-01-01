"""Slope-aware accumulation and tangent-space fine relief, without light baking."""
from PIL import Image
import numpy as np
from terrain import resize

def smooth(a):
    t=np.clip(a,0,1)
    return t*t*(3-2*t)

def paint(height,area,out):
    n=2048
    h=resize(height,n)
    rng=np.random.default_rng(55)
    def field(k):return resize(rng.normal(size=(k,k)),n)
    coarse=field(39)
    grain=field(213)
    fine=field(860)
    def gradients(v):return np.gradient(v,2300/2046)
    broad=resize(resize(h,176),n)
    slope=np.degrees(np.arctan(np.hypot(*gradients(.56*broad+.44*h))))
    # Concave flanks and large contributing areas bring snow downslope.
    basin=np.clip((resize(resize(h,50),n)-h)/13,-1,1)
    run=smooth((resize(np.log(area),n)-4)/4)
    frost=h+52*basin+32*run+13*coarse+3*grain+fine
    limit=48+12*smooth((h-153)/220)+4*basin+1.4*grain+.7*fine
    snow=smooth((frost-145)/50)*smooth((limit-slope+3)/6)
    mask=Image.fromarray(np.rint(255*snow).astype('uint8'))
    mask.save(out/'snow-mask.png')
    # glTF V grows downhill on the map (+Z), bitangent points toward -Z.
    # Broken strata, in elevation space, with a finer fracture network.
    row,col=np.indices(h.shape,dtype=np.float32)
    seam=np.abs(np.sin(h*.34+col*.097+row*.062+coarse*1.3+grain*.37))
    chips=np.abs(field(438)+.24*fine)
    crack=np.exp(-3.6*seam)+.65*np.exp(-3.5*chips)
    relief=h-resize(resize(h,300),n)+.58*grain+.29*fine-.92*crack
    gz,gx=gradients(relief)
    scale=.78-.42*snow
    normal=np.stack((-gx*scale,gz*scale,np.ones_like(h)),axis=-1)
    normal/=np.linalg.norm(normal,axis=-1,keepdims=True)
    nm=Image.fromarray(np.rint((normal+1)*127.5).astype('uint8'))
    nm.save(out/'normal.png')
    def blend(a,b,t):
        return np.asarray(a,dtype='f')+(np.asarray(b,dtype='f')-np.asarray(a,dtype='f'))*t[...,None]
    rock=blend([78,79,88],[133,129,129],smooth(.52+.16*coarse+.15*grain+.075*fine-.18*crack))
    forest=blend([39,66,59],[90,109,83],smooth(.49+.17*coarse+.15*grain+.14*fine))
    trees=smooth((138-h+15*coarse+5*grain+2*fine)/41)*smooth((56-slope)/21)
    ground=blend(rock,forest,trees)
    albedo=blend(ground,[242,244,245],snow)
    print('snow cover above 260 m',round(float(snow[h>260].mean()),3),flush=True)
    return Image.fromarray(np.rint(albedo).astype('uint8')),nm
