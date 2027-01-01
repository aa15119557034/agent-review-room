from pathlib import Path
import sys,struct,json
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'cars/source'))
from kit import *
out=Path(__file__).resolve().parents[1]
import subprocess
def original(group):
    if group!='garden-trees':return (out.parent/group/(group+'.glb')).read_bytes()
    return subprocess.check_output(['git','show','7f04602ca14961569e7a91e37753e269c93e3115:apps/desktop/e2e/fixtures/world-base/assets/model-kit-2026-12-30/garden-trees/garden-trees.glb'])
def parts(raw):
    n=struct.unpack_from('<I',raw,12)[0]
    g=json.loads(raw[20:20+n])
    for root in g['scenes'][0]['nodes']:
        node=g['nodes'][root]
        if node['name'].endswith('-lod1'):continue
        arrays=[]
        for c in node['children']:
            obj=g['nodes'][c]
            a=g['accessors'][g['meshes'][obj['mesh']]['primitives'][0]['attributes']['POSITION']]
            buf=g['bufferViews'][a['bufferView']]
            arrays.append(np.frombuffer(raw,'<f4',a['count']*3,n+28+buf['byteOffset']).reshape(-1,3).astype(float))
        yield node['name'],arrays
def clusters(v,count):
    # Farthest-point seeds followed by centroid relaxation.
    centers=[v[len(v)//3]]
    dist=np.full(len(v),np.inf)
    while len(centers)<count:
        dist=np.minimum(dist,np.sum((v-centers[-1])**2,axis=1))
        centers.append(v[dist.argmax()])
    for _ in range(10):
        label=np.argmin([np.sum((v-p)**2,axis=1) for p in centers],axis=0)
        groups=[v[label==k] for k in range(count)]
        centers=[g.mean(0) for g in groups]
    return groups
def lump(m,g,factor):
    c=g.mean(0)
    basis=np.linalg.eigh(np.cov(g.T))[1][:,::-1]
    if np.linalg.det(basis)<0:basis[:,2]*=-1
    length=np.maximum(.003,np.quantile(np.abs((g-c)@basis),.93,axis=0)*factor)
    def p(x,y,z):return c+basis@(length*V(x,y,z))
    a=[p(.91*cos(t),.91*sin(t),-.43) for t in np.arange(5)*tau/5]
    b=[p(.91*cos(t),.91*sin(t),.43) for t in (np.arange(5)+.5)*tau/5]
    for j in range(5):
        for tri in [[p(0,0,-1),a[j],a[j-1]],[a[j-1],a[j],b[j-1]],[a[j],b[j],b[j-1]],[p(0,0,1),b[j-1],b[j]]]:
            m.face(tri,[(0,0)]*3)
def proxy(name,wood,leaves):
    v=np.concatenate([wood,leaves])
    lo,hi=v.min(0),v.max(0)
    h=hi[1]-lo[1]
    m=Mesh()
    groups=clusters(leaves[::max(1,len(leaves)//9000)],20)
    factor=1.77 if name.startswith("garden-pine") else 1.02 if name.startswith("evergreen") else 1.10
    sakura=name.startswith('sakura-')
    large=name in ('sakura-street','sakura-plaza')
    if sakura:
        # Subdivide by the actual petals, with alternating 3/4 lobes per scaffold.
        for i,patch in enumerate(clusters(leaves[::max(1,len(leaves)//14000)],14 if large else 11)):
            for j,sub in enumerate(clusters(patch,3+i%2)):
                factor=1.29 if name in ('sakura-medium-b','sakura-medium-d') else (1.11 if large else 1.24)
                lump(m,sub,factor*(.91+.09*((i+j)%3)))
    else:
        for group in groups:lump(m,group,factor)
    # Use medians of stem sections below the first crown.
    base=lo[1]
    level=max(.22*h,np.quantile(leaves[:,1],.12)-base)
    pts=[]
    for f in [0,.32,.67,1]:
        y=base+f*level
        section=wood[np.argsort(abs(wood[:,1]-y))[:max(20,len(wood)//70)]]
        x,_,z=np.median(section,axis=0)
        pts.append(V(x,y,z))
    pipe(m,pts,[h*k for k in [.031,.025,.02,.014]],0,6)
    centers=np.array([g.mean(0) for g in groups])
    used=set()
    for j in range(7):
        d=V(cos(j*tau/7),.19,sin(j*tau/6))
        idx=next(i for i in np.argsort((centers-pts[-1])@d)[::-1] if i not in used)
        used.add(idx)
        q=centers[idx]
        mid=pts[-1]*.52+q*.48
        nearby=wood[np.argsort(np.linalg.norm(wood-mid,axis=1))[:12]]
        pipe(m,[pts[-1],nearby.mean(0),q],[.014*h,.009*h,.002*h],0,4)
    p=np.array(m.p)
    for k in range(3):
        if p[:,k].min()<lo[k] or p[:,k].max()>hi[k]:
            p[:,k]=lo[k]+(hi[k]-lo[k])*(p[:,k]-p[:,k].min())/np.ptp(p[:,k])
    # Inverse transpose for the final axis-aligned fit.
    scale=np.ptp(p,axis=0)/np.ptp(m.p,axis=0)
    m.n=[unit(n/scale) for n in m.n]
    m.p=p
    assert len(m.f)<=(1500 if large else 1000 if sakura else 600)
    items[name+'-shadow']={('body',0):m}
if __name__=='__main__':
    for group in ['sakura','other-sakura','evergreen','garden-trees']:
        for name,arrays in parts(original(group)):proxy(name,*arrays)
    path=out/'tree-shadows.glb'
    assert len(items)==20
    save(path,items,[dict(name='shadow-only',alphaMode='OPAQUE')],[])
    raw=path.read_bytes()
    n=struct.unpack_from('<I',raw,12)[0]
    g=json.loads(raw[20:20+n])
    del g['textures'],g['images']
    data=json.dumps(g,separators=(',',':')).encode()
    data+=b' '*(-len(data)%4)
    path.write_bytes(raw[:8]+struct.pack('<II',len(raw)-n+len(data),len(data))+raw[16:20]+data+raw[20+n:])
