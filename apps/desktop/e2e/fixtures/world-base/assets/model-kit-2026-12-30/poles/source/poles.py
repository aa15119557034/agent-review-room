from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'florist/source'))
from shop import *
out=Path(__file__).resolve().parents[1]
items={}

import json, struct
m=Mesh()
items['utility']={('body',0):m}
# Leave the palette at the top, unwrap concrete and sleeve below it.
atlas=atlas.resize((2048,2048),Image.Resampling.NEAREST)
d=ImageDraw.Draw(atlas)
heightmap=Image.new('L',atlas.size,128)
hdraw=ImageDraw.Draw(heightmap)
d.rectangle((0,800,695,2047),'#b5aea0')
for x in [85,247,409,571]:
    d.line((x,800,x,2047),'#898577',5)
    d.line((x+4,800,x+4,2047),'#c8bfae',3)
    hdraw.line((x,800,x,2047),52,5)
rng=random.Random(74)
for height in [2.12,2.55,5.42,6.04,6.68,7.1,7.82,8.58]:
    y=round(2030-height*1200/9)
    for x in rng.sample(range(42,638),5):
        length=rng.randint(12,60)
        for j in range(length):
            w=1+int(8*(1-j/length)**3)
            c=tuple(round(a+(b-a)*j/length) for a,b in zip((139,84,52),(181,174,160)))
            d.line((x-w,y+j,x+w,y+j),c)
for y in range(810,2040):
    for i in range(-7,9):
        x=720+((y-810)*.84%320)+i*320
        if x<720 or x>2000:continue
        d.line((x,y,min(2020,x+159),y),'#292831')
        d.line((x+160,y,min(2020,x+319),y),'#f9bf34')
from PIL import ImageFilter
dy,dx=np.gradient(np.asarray(heightmap.filter(ImageFilter.GaussianBlur(2)),float)/38)
norm=np.stack([-dx,dy,np.ones_like(dx)],axis=2)
normal=Image.fromarray(np.uint8(127.5+127.5*norm/np.linalg.norm(norm,axis=2)[:,:,None]))
m.tube([Y*0,Y*9],[.17,.096],32,(24/2048,830/2048,648/2048,1200/2048))
m.tube([Y*.01,Y*1.59],.182,40,(1040/2048,825/2048,960/2048,1200/2048))
for h in [0,1.57]:
    pipe(m,[Y*h,Y*(h+.03)],.188,4,32)
for h in [1.62,2.12,2.55,5.42,6.04,6.68,7.1,7.82,8.58]:
    r=.18-.008*h
    pipe(m,[Y*(h-.036),Y*(h+.036)],r,5,20)
    beam(m,(0,h,r),(.085,.088,.043),4)
    pipe(m,[V(0,h,r),V(0,h,r+.04)],.019,6,6)
for j in range(16):
    sign=(-1)**j
    p=Y*(2+j*.34)
    pipe(m,[p,p+V(.3*sign,0,0),p+V(.3*sign,.047,0)],.013,5)
anchors=[]
for height in [7.82,8.58]:
    beam(m,(0,height,.148),(2.1,.097,.095),5)
    for sign in [-1,1]:
        pipe(m,[V(0,height-.45,.08),V(.72*sign,height,.15)],.019,5)
        for x in [.42,.91]:
            p=V(sign*x,height,.148)
            pipe(m,[p,p+Y*.304],.027,4)
            for i in range(4):
                q=p+Y*(.096+i*.049)
                pipe(m,[q,q+Y*.025],[.071,.048],7,12)
            anchors.append((p+Y*.285).tolist())
for y in [5.42,6.04]:
    beam(m,(.25,y,0),(.68,.095,.16),5)
p=V(.44,5.45,0)
pipe(m,[p,p+Y*1.02],.231,6,24)
for h in [.08,.21,.34,.47,.6,.73,.86,1.01]:
    pipe(m,[p+Y*h,p+Y*(h+.035)],.255,5,20)
for sign in [-1,1]:
    q=p+Y*1.04+V(sign*.13,0,0)
    pipe(m,[q,q+Y*.14],.043,7)
    pipe(m,[q+Y*.14,q+Y*.31,V(.16,6.99,.03),V(.1,7.1,0)],.012,4)
beam(m,(0,2.34,.234),(.35,.55,.208),5,.022)
beam(m,(0,2.34,.346),(.32,.51,.03),6)
beam(m,(.105,2.36,.377),(.03,.14,.038),4)
for i in range(5):beam(m,(0,2.17+i*.021,.366),(.16,.01,.02),5)
pipe(m,[V(-.1,2.6,.25),V(-.1,2.8,.15),V(-.093,5.25,.11),p],.017,4)
for short in [True,False]:
    m,g=Mesh(),Mesh()
    items['courtyard' if short else 'streetlamp']={('body',0):m,('glass',1):g}
    h=2.4 if short else 4.68
    pipe(m,[Y*0,Y*.08,Y*.13,Y*.46,Y*.56,Y*h],[.195,.195,.139,.126,.078,.055],21,20)
    for a in range(4):
        p=V(.16*cos(a*pi/2),.08,.16*sin(a*pi/2))
        pipe(m,[p,p+Y*.038],.018,5,6)
    for y in [.54,h-.08]:pipe(m,[Y*y,Y*(y+.035)],.084,2,16)
    if short:
        pipe(m,[Y*2.36,Y*2.42],[.08,.225],21,12)
        pipe(g,[Y*2.42,Y*2.81],[.17,.235],11,8)
        for i in range(8):
            v=V(cos(i*pi/4),0,sin(i*pi/4))
            pipe(m,[Y*2.42+v*.19,Y*2.81+v*.247],.014,21)
        pipe(m,[Y*2.81,Y*2.84,Y*2.965,Y*3],[.304,.304,.05,.03],21,8)
    else:
        elbow=[V(.58*(1-cos(a)),4.76+.58*sin(a),0) for a in np.linspace(0,pi/2,21)]
        pipe(m,[Y*4.58,*elbow,V(1.39,5.34,0)],.049,21,20)
        pipe(m,[Y*4.53,V(.38,5.02,0),V(.78,5.34,0)],.023,2)
        def housing(mesh,levels,radii,color):
            start=len(mesh.p)
            pipe(mesh,[V(1.56,y,0) for y in levels],radii,color,40)
            for k in range(start,len(mesh.p)):
                mesh.p[k]=(mesh.p[k]-V(1.56,0,0))*V(2.38,1,1)+V(1.56,0,0)
                mesh.n[k]=unit(mesh.n[k]*V(1/2.38,1,1))
        housing(m,[5.285,5.307,5.37,5.423,5.436],[.151,.17,.168,.141,.132],21)
        for i in range(12):
            span=.25*sqrt(1-((i-5.5)/7.5)**2)
            beam(m,(1.329+.042*i,5.46,0),(.019,.08,span),5,.008)
        housing(m,[5.264,5.27,5.298],[.145,.161,.161],5)
        housing(g,[5.208,5.213,5.236,5.268],[.051,.087,.122,.137],11)
path=out/'poles.glb'
save(path,items,[material('cast-metal-concrete',normalTexture=dict(index=1)),material('lamp-diffuser',emissiveFactor=[1,.74,.34])],[atlas,normal])
buf=path.read_bytes()
length=struct.unpack_from('<I',buf,12)[0]
doc=json.loads(buf[20:20+length])
for i,p in enumerate(anchors,1):
    doc['nodes'][0]['children'].append(len(doc['nodes']))
    doc['nodes'].append(dict(name=f'wire-{i}',translation=p))
j=json.dumps(doc,separators=(',',':')).encode()
j+=b' '*(-len(j)%4)
tail=buf[20+length:]
path.write_bytes(struct.pack('<4sIII4s',b'glTF',2,20+len(j)+len(tail),len(j),b'JSON')+j+tail)
