from pathlib import Path
import sys,json,struct
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'shrine/source'))
from craft import *
out=Path(__file__).resolve().parents[1]

def pivot(file,links):
    raw=file.read_bytes()
    size=struct.unpack_from('<I',raw,12)[0]
    doc=json.loads(raw[20:20+size])
    nodes=doc['nodes']
    for root,part,name,xyz in links:
        if part:
            n=next(n for n in nodes if n['name']==part)
            n.update(name=name,translation=list(xyz))
        else:
            next(n for n in nodes if n['name']==root)['children'].append(len(nodes))
            nodes.append(dict(name=name,translation=list(xyz)))
    j=json.dumps(doc,separators=(',',':')).encode()
    j+=b' '*(-len(j)%4)
    tail=raw[20+size:]
    file.write_bytes(raw[:8]+struct.pack('<II4s',20+len(j)+len(tail),len(j),b'JSON')+j+tail)

def swatches(start,colors):
    for i,c in enumerate(colors.split(),start):
        x,y=i%8*256,i//8*256
        draw.rectangle((x,y,x+255,y+255),'#'+c)

def panel(m,p,u,v,i,c=25):
    x,y=i%8,4+i//8
    draw.rectangle((x*256,y*256,x*256+255,y*256+255),'#'+colors[c])
    m.face([p+u*a/2+v*b/2 for a,b in [(-1,-1),(1,-1),(1,1),(-1,1)]],
           [((x+a)/8,(y+b)/8) for a,b in [(.02,.98),(.98,.98),(.98,.02),(.02,.02)]])

def join(m,l,r,c):
    for j in range(len(l)):
        m.face([l[j-1],l[j],r[j],r[j-1]],[uv(c)]*4)

def rounded(m,p,size,r,c,n=4):
    # Rounded corners in XY with shallow chamfers at both ends.
    w,h,d=np.array(size)/2
    r=min(w*.97,h*.97,r)
    b=min(r*.52,d*.48)
    rings=[]
    for z,q in [(-d,b),(-d+b,0),(d-b,0),(d,b)]:
        ring=[]
        for j,(x,y) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
            for t in np.linspace(j*pi/2,(j+1)*pi/2,n+1):
                ring.append(p+V(x*(w-r)+(r-q)*cos(t),y*(h-r)+(r-q)*sin(t),z))
        if rings:join(m,rings[-1],ring,c)
        rings.append(ring)
    for ring in [rings[0][::-1],rings[-1]]:m.face(ring,[uv(c)]*len(ring))

def transparent(name,alpha):
    mat=material(name,alphaMode='BLEND')
    mat['pbrMetallicRoughness'].update(baseColorFactor=[1,1,1,alpha],roughnessFactor=.17)
    return mat

def oval(m,p,r,c,n=32,h=12):
    rings=[]
    for a in np.linspace(-pi/2+.001,pi/2-.001,h+1):
        row=[]
        for b in np.arange(n)*tau/n:
            d=V(cos(a)*cos(b),sin(a),cos(a)*sin(b))
            row.append(m.point(p+r*d,unit(d/np.array(r)),uv(c)))
        if rings:
            for j in range(n):m.quad(rings[-1][j-1],row[j-1],row[j],rings[-1][j])
        rings.append(row)
    for row in [rings[0],rings[-1][::-1]]:
        for j in range(2,n):m.f.append((row[0],row[j-1],row[j]))

def rotated(m,start,axis,a,origin=(0,0,0)):
    i,j=(axis+1)%3,(axis+2)%3
    mat=np.eye(3)
    mat[i,i]=mat[j,j]=cos(a)
    mat[i,j]=-sin(a)
    mat[j,i]=sin(a)
    m.p[start:]=list((np.asarray(m.p[start:])-origin)@mat.T+origin)
    m.n[start:]=list(np.asarray(m.n[start:])@mat.T)
