"""Hard-shadow comparisons. Parallel rays, ground y=0, point-sampled glTF masks."""
import runpy,io,struct,json,math
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw,ImageFont
src=runpy.run_path(str(Path(__file__).with_name('tree-shadows.py')))
out=src['out']

def read(raw):
    n=struct.unpack_from('<I',raw,12)[0]
    g=json.loads(raw[20:20+n])
    def block(i):
        v=g['bufferViews'][i]
        start=n+28+v['byteOffset']
        return memoryview(raw)[start:start+v['byteLength']]
    def attr(i,k):
        a=g['accessors'][i]
        return np.frombuffer(block(a['bufferView']),'<u4' if k==1 else '<f4').reshape(-1,3 if k==1 else k)
    masks={}
    for i,m in enumerate(g['materials']):
        if m.get('alphaMode')=='MASK':
            tex=m['pbrMetallicRoughness']['baseColorTexture']['index']
            im=g['images'][g['textures'][tex]['source']]
            masks[i]=np.asarray(Image.open(io.BytesIO(block(im['bufferView']))).getchannel('A'))>=255*m['alphaCutoff']
    for i in g['scenes'][0]['nodes']:
        root=g['nodes'][i]
        if root['name'].endswith('-lod1'):continue
        parts=[]
        for j in root['children']:
            p=g['meshes'][g['nodes'][j]['mesh']]['primitives'][0]
            a=p['attributes']
            parts.append((attr(a['POSITION'],3),attr(p['indices'],1),attr(a['TEXCOORD_0'],2),masks.get(p['material'])))
        yield root['name'],parts

def raster(dst,pts,faces,uv,mask):
    # Split long bounding boxes into work units bounded by pixel count.
    v=pts[faces]
    lo=np.ceil(v.min(1)).astype(int).clip(0)
    hi=np.minimum(np.floor(v.max(1)).astype(int),np.array(dst.shape[::-1])-1)
    wh=(hi-lo+1).clip(0)
    count=wh.prod(1)
    ends=count.cumsum()
    for start in range(0,int(ends[-1]),160000):
        i=np.arange(start,min(start+160000,ends[-1]))
        j=ends.searchsorted(i,side='right')
        r=i-ends[j]+count[j]
        y,x=np.divmod(r,wh[j,0])
        x+=lo[j,0]
        y+=lo[j,1]
        a,b,c=v[j].transpose(1,2,0)
        u,w=b-a,c-a
        dx,dy=x-a[0],y-a[1]
        det=u[0]*w[1]-w[0]*u[1]
        good=np.abs(det)>1e-9
        det[~good]=1
        s=(dx*w[1]-dy*w[0])/det
        t=(dy*u[0]-dx*u[1])/det
        keep=good&(s>=0)&(t>=0)&(s+t<=1)
        if mask is not None:
            a,b,c=uv[faces[j[keep]]].transpose(1,2,0)
            tx,ty=(a+(b-a)*s[keep]+(c-a)*t[keep])%1
            keep[keep]=mask[(ty*mask.shape[0]).astype(int),(tx*mask.shape[1]).astype(int)]
        dst[y[keep],x[keep]]=1

def project(parts,cot):
    return [(np.column_stack((p[:,0]-cot*p[:,1],p[:,2])),i,u,m) for p,i,u,m in parts]

def render(pair,angle):
    sets=[project(obj,1/math.tan(math.radians(angle))) for obj in pair]
    pts=np.vstack([p for obj in sets for p,*_ in obj])
    center=(pts.min(0)+pts.max(0))/2
    scale=min(np.array([688,320])/np.ptp(pts,axis=0))
    for obj in sets:
        dst=np.zeros((344,716),'uint8')
        for p,i,u,m in obj:raster(dst,(p-center)*scale+[358,172],i,u,m)
        print(round(dst.sum()/scale**2,3),end=' ')
        yield Image.fromarray(dst*255).resize((358,172),Image.Resampling.LANCZOS)

proxy=dict(read((out/'tree-shadows.glb').read_bytes()))
page=Image.new('RGB',(1480,4076),'#f5f3ed')
draw=ImageDraw.Draw(page)
def title(x,y,label,size):
    draw.text((x,y),label,fill='#183542',font=ImageFont.load_default(size=size))
for i,angle in enumerate((50,15)):
    title(i*740+14,10,f'B30    /    SUN {angle} deg      +X',23)
    for j,tag in enumerate(('ORIGINAL','SHADOW PROXY')):
        title(i*740+14+j*360,46,tag,16)
row=0
for group in ('sakura','other-sakura','evergreen','garden-trees'):
    for name,obj in read(src['original'](group)):
        other=proxy.pop(name+'-shadow')
        a,b=[np.vstack([p for p,*_ in parts]) for parts in (obj,other)]
        assert (b.min(0)>=a.min(0)-1e-5).all() and (b.max(0)<=a.max(0)+1e-5).all()
        for col,angle in enumerate((50,15)):
            x=col*740+10
            y=76+row*200
            title(x+4,y,name,16)
            for k,mask in enumerate(render((obj,other),angle)):
                tile=Image.new('RGB',mask.size,'#e4e5dc')
                tile.paste('#304553',(0,0,*mask.size),mask)
                page.paste(tile,(x+k*360,y+21))
        row+=1
        print(name,flush=True)
assert not proxy
page.crop((0,0,page.width,76+row*200)).save(out/'preview.jpg',quality=94,subsampling=0)
