"""Small indexed mesh + core GLB writer. Y up, metres, clockwise UV v down."""
import io, json, struct
from pathlib import Path
from math import *
import numpy as np
from PIL import Image, ImageDraw

V = lambda *a: np.array(a, float)
Y = V(0,1,0)
def unit(v):
    return v / np.linalg.norm(v)

def frame(d):
    w = unit(d)
    u = unit(np.cross(w, Y if abs(w[1]) < .95 else V(0,0,1)))
    return u, np.cross(w,u)

class Mesh:
    def __init__(self):
        self.p, self.n, self.uv, self.ao, self.wind, self.f = [],[],[],[],[],[]

    def point(self,p,n,uv,ao=1,wind=0):
        self.p.append(p)
        self.n.append(n)
        self.uv.append(uv)
        self.ao.append([ao]*3)
        self.wind.append((wind,0))
        return len(self.p)-1

    def quad(self,a,b,c,d):
        self.f.extend(((a,b,c),(a,c,d)))

    def face(self,pts,uv,ao=1,wind=None):
        n = unit(np.cross(pts[1]-pts[0],pts[2]-pts[0]))
        a = len(self.p)
        for i,p in enumerate(pts):
            self.point(p,n,uv[i],ao,wind[i] if wind else 0)
        for i in range(2,len(pts)):
            self.f.append((a,a+i-1,a+i))

    def tube(self,path,r,k=10,uv=(0,0,1,1),ao=.88,twist=0):
        path = np.array(path)
        if np.isscalar(r): r = [r]*len(path)
        x,y,w,h = uv
        dist = 0
        for i,p in enumerate(path):
            d = unit(path[min(i+1,len(path)-1)]-path[max(0,i-1)])
            if not i: u,v = frame(d)
            else:
                v = unit(np.cross(d,u))
                u = np.cross(v,d)
                dist += np.linalg.norm(p-path[i-1])
            base = len(self.p)
            ring = []
            slope = (r[max(0,i-1)]-r[min(len(path)-1,i+1)])/np.linalg.norm(path[min(i+1,len(path)-1)]-path[max(0,i-1)])
            for j in range(k+1):
                a = tau*j/k
                n = u*cos(a)+v*sin(a)
                q = p+n*r[i]*(1+twist*(sin(5*a+dist*2)+.55*cos(3*a-dist)))
                ring.append(q)
                b = self.point(q,unit(n+slope*d),(x+w*j/k,y+h*(1-i/(len(path)-1))),ao)
                if i and j: self.quad(prev+j-1,prev+j,b,b-1)
            prev = base
            if i in (0,len(path)-1):
                self.face(ring[:-1] if i else ring[:-1][::-1],[(x+w/2,y+h/2)]*k,ao)

def save(out,items,materials,images):
    data = bytearray()
    g = dict(asset=dict(version='2.0'),scene=0,scenes=[dict(nodes=[])],nodes=[],meshes=[],
             accessors=[],bufferViews=[],materials=materials,textures=[],images=[])
    def block(b):
        idx = len(g['bufferViews'])
        g['bufferViews'].append(dict(buffer=0,byteOffset=len(data),byteLength=len(b)))
        data.extend(b)
        data.extend(bytes(-len(data)%4))
        return idx
    for im in images:
        f = io.BytesIO()
        im.save(f,'PNG')
        g['textures'].append(dict(source=len(g['images'])))
        g['images'].append(dict(bufferView=block(f.getvalue()),mimeType='image/png'))
    def attr(a,indices=False):
        a = np.asarray(a,'<u4' if indices else '<f4')
        if indices: a = a.reshape(-1,1)
        assert np.isfinite(a).all()
        g['accessors'].append(dict(bufferView=block(a.tobytes()),count=len(a),componentType=5125 if indices else 5126,
             type=['','SCALAR','VEC2','VEC3'][a.shape[1]],min=a.min(0).tolist(),max=a.max(0).tolist()))
        return len(g['accessors'])-1
    for name,parts in items.items():
        root = dict(name=name,children=[])
        g['scenes'][0]['nodes'].append(len(g['nodes']))
        g['nodes'].append(root)
        print(name,sum(len(m.f) for m in parts.values()),flush=True)
        for (part,mat),m in parts.items():
            a = dict(POSITION=attr(m.p),NORMAL=attr(m.n),TEXCOORD_0=attr(m.uv),COLOR_0=attr(m.ao))
            if max(m.wind)[0]: a['TEXCOORD_1'] = attr(m.wind)
            root['children'].append(len(g['nodes']))
            child = name.removesuffix('-lod1')+'-'+part+('-lod1' if name.endswith('-lod1') else '')
            g['nodes'].append(dict(name=child,mesh=len(g['meshes'])))
            g['meshes'].append(dict(name=child,primitives=[dict(attributes=a,indices=attr(m.f,True),material=mat)]))
    g['buffers'] = [dict(byteLength=len(data))]
    j = json.dumps(g,separators=(',',':')).encode()
    j += b' '*(-len(j)%4)
    out.write_bytes(struct.pack('<4sIII4s',b'glTF',2,len(j)+len(data)+28,len(j),b'JSON')+j+struct.pack('<I4s',len(data),b'BIN\0')+data)

def material(name,index=0,**kw):
    return dict(name=name,pbrMetallicRoughness=dict(baseColorTexture=dict(index=index),metallicFactor=0,roughnessFactor=.74),**kw)
