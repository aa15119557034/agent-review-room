from grow import *
from bark import textures

out=Path(__file__).resolve().parents[1]
def original_images():
    raw=(out.parent/'sakura/sakura.glb').read_bytes()
    size=struct.unpack_from('<I',raw,12)[0]
    g=json.loads(raw[20:20+size])
    for im in g['images']:
        view=g['bufferViews'][im['bufferView']]
        a=28+size+view['byteOffset']
        yield Image.open(io.BytesIO(raw[a:a+view['byteLength']]))

def normalize(v):return v/np.linalg.norm(v,axis=-1,keepdims=True)
def flowers(idx,tree,lod,budget):
    p,child,parent,r,tips,center,span=tree
    rng=np.random.default_rng(372+idx)
    n=min(budget//2,[23700,28100,10400,11400,12900,14200][idx])
    weights=rng.uniform(.3,1,len(tips))
    ids=np.r_[np.arange(len(tips)),rng.choice(len(tips),n-len(tips),p=weights/weights.sum())]
    radius=weights[ids,None]*([1.02,1.14,.61,.66,.71,.73][idx])
    radial=normalize(rng.normal(size=(n,3)))
    dist=rng.random((n,1))**.45
    dist[:len(tips)]=0
    q=p[tips[ids]]+radial*radius*dist*[1,.69,1]
    normal=normalize(radial+.71*rng.normal(size=(n,3)))
    u=normalize(np.cross(normal,rng.normal(size=(n,3))))
    v=np.cross(normal,u)
    size=rng.uniform(.161,.204,(n,1))*(1.55 if lod else 1)
    offsets=np.stack([-u-v,u-v,u+v,-u+v],axis=1)*size[:,None,:]
    lo,hi=center-span,center+span
    if idx==3:hi[2]=4.4762
    q=np.clip(q,lo-offsets.min(1),hi-offsets.max(1))
    if idx==0:
        near=q[:,0]+offsets[:,:,0].min(1)<1.701
        q[near,2]=np.maximum(q[near,2],-2.79-offsets[near,:,2].min(1))
    # Guarantee an anchored central spray at each terminal.
    m=Mesh()
    m.p=(q[:,None,:]+offsets).reshape(-1,3)
    m.n=normalize(radial+.53*Y).repeat(4,axis=0)
    row=np.clip(np.rint(1.5+1.4*radial[:,1]+rng.uniform(-.6,.6,n)),0,3)
    tile=np.stack((rng.integers(0,4,n),row),axis=1)
    m.uv=((tile[:,None,:]+np.array([(0,1),(1,1),(1,0),(0,0)]))/4).reshape(-1,2)
    m.ao=np.repeat(.85+.05*row,12).reshape(-1,3)
    m.wind=[(0,0),(.58,0),(1,0),(.64,0)]*n
    m.f=(np.arange(n)[:,None,None]*4+np.array([[0,1,2],[0,2,3]])).reshape(-1,3)
    return m

def shadow(idx,tree):
    p,child,parent,rad,tips,center,span=tree
    m=Mesh()
    # Cluster actual terminals into closed staggered crown volumes.
    q=p[tips]
    c=q[np.linspace(0,len(q)-1,62,dtype=int)]
    for _ in range(6):
        labels=np.argmin(np.linalg.norm(q[:,None]-c,axis=2),axis=1)
        c=np.array([q[labels==i].mean(0) if np.any(labels==i) else v for i,v in enumerate(c)])
    for i,pt in enumerate(c):
        group=q[labels==i]
        if not len(group):continue
        scale=np.minimum(span*.22,np.std(group,axis=0)*1.41+V(.63,.41,.63)*span[0]/7)
        def point(a,y):
            return pt+scale*(D(a)*sqrt(1-y*y)+Y*y)
        rings=[[point(j*tau/5+i+phase,y) for j in range(5)] for phase,y in [(0,-.44),(pi/5,.44)]]
        a,b=rings
        for j in range(5):
            for tri in [(pt-Y*scale,a[j-1],a[j]),(a[j],a[j-1],b[j-1]),(a[j],b[j-1],b[j]),(pt+Y*scale,b[j],b[j-1])]:
                m.face(tri,[(0,0)]*3)
    m.tube([V(0,0,0),p[0]],[rad[0]*1.13,rad[0]],7)
    for j in child[0]:
        path=[p[0]]
        while child[j]:
            if len(path)<3:path.append(p[j])
            j=max(child[j],key=lambda x:rad[x])
        path.append(p[j])
        m.tube(path,np.linspace(rad[0]*.46,.01,len(path)),4)
    m.p=np.array(m.p)
    lo=center-span
    lo[1]=0
    hi=center+span
    if idx==3:hi[2]=4.4762
    for axis in range(3):
        v=m.p[:,axis]
        lower=max(lo[axis],v.min())
        upper=min(hi[axis],v.max())
        m.p[:,axis]=lower+(v-v.min())*(upper-lower)/np.ptp(v)
    if idx==0:
        v=m.p
        v[:,2]+=np.maximum(0,-2.65-v[:,2])*.98*np.clip((3-v[:,0])/1.2,0,1)
    tri=np.asarray(m.f)
    a,b,c=m.p[tri].transpose(1,0,2)
    ns=np.zeros_like(m.p)
    np.add.at(ns,tri,np.cross(b-a,c-a)[:,None,:])
    m.n=normalize(ns)
    return m

def build(indices,path):
    items={}
    for idx in indices:
        tree=grow(idx)
        name='sakura-'+specs[idx][0]+'-v2'
        for lod,limit in enumerate((140000,35000)):
            body=wood(idx,tree,lod)
            cards=flowers(idx,tree,lod,limit-len(body.f))
            items[name+('-lod1' if lod else '')]={('body',0):body,('leaves',1):cards}
        items[name+'-shadow']={('body',2):shadow(idx,tree)}
    save(path,items,[material('warm-lenticel-bark',normalTexture=dict(index=2)),material('sakura-sprays',1,alphaMode='MASK',alphaCutoff=.48,doubleSided=True),dict(name='shadow-only',alphaMode='OPAQUE')],textures(list(original_images())[1]))
if __name__=='__main__':build(range(6),out/'sakura-v2.glb')
