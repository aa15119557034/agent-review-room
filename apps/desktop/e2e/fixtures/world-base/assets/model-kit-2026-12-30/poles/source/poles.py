from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'florist/source'))
from shop import *
out=Path(__file__).resolve().parents[1]
items={}

import json, struct
m=Mesh()
items['utility']={('body',0):m}
pipe(m,[Y*0,Y*9],[.17,.096],6,24)
for i in range(12):
    pipe(m,[Y*(1.6*i/12),Y*(1.6*(i+1)/12-.0005)],.182,4 if i%2 else 10,24)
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
        pipe(m,[Y*4.58,Y*4.86,V(.15,5.12,0),V(.45,5.29,0),V(1.39,5.34,0)],.049,21,16)
        pipe(m,[Y*4.53,V(.4,5.1,0),V(.78,5.31,0)],.023,2)
        beam(m,(1.56,5.395,0),(.81,.21,.34),21,.14)
        beam(g,(1.56,5.26,0),(.71,.084,.271),11,.125)
path=out/'poles.glb'
save(path,items,[material('cast-metal-concrete'),material('lamp-diffuser',emissiveFactor=[1,.74,.34])],[atlas])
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
