from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'station-front/source'))
from modules import *
out=Path(__file__).resolve().parents[1]
from PIL import ImageDraw
swatches(0,'32502b 486b31 59873b 84a849 66904d 76513b f4b530 ffe879 e44978 fa83a8 712644 fffaf0 54368c 9573c7 362347 e9af37 e74938 f27b4d 9b2e2a 8776bc b0a4dd 544888 fffef2 eee9d5 ed9bb8 c95882')
sheet=atlas.convert('RGBA')
draw=ImageDraw.Draw(sheet)
draw.rectangle((0,1024,2047,2047),(0,0,0,0))
for col in range(6):
    x0=256*col+128
    rng=random.Random(col)
    for j in range(6):
        x=x0+rng.randint(-92,92)
        y=1049+rng.randint(0,64)
        draw.line((x0,1272,x,y),'#486632',4)
        for i in range(8):
            s=(-1)**i
            f=.15+i*.104
            u=x0+f*(x-x0)
            v=1272+f*(y-1272)
            w=[19,25,11,7,15,13][col]
            d=[23,13,43,32,22,29][col]
            pts=[(u+s*w*(a+b*.4),v-d*(a-.3*b)) for a,b in [(0,0),(.37,.62),(.8,.6),(1,.07),(.91,-.48),(.44,-.57)]]
            draw.polygon(pts,['#385d35','#638743','#547f39','#7a9848'][(i+j)%4])
            draw.line((u,v,u+s*w*.85,v-d*.85),'#869f57',1)

def ray(a):return V(cos(a),0,sin(a))
def blade(m,o,u,v,up,c,curve,low):
    # tip curls over, with a separate midrib
    if low:
        m.face([o,o+u*.6-v,o+u+up,o+u*.6+v],[uv(c)]*4)
        return
    pts=[o+u*a+v*b+up*a*a+curve*(.15 if b else 0) for a,b in [(0,0),(.42,-.82),(.8,-1),(.977,-.56),(1.02,0),(.977,.56),(.8,1),(.42,.82)]]
    mid=o+.6*u+.36*up-curve*.06
    for i in range(8):m.face([mid,pts[i-1],pts[i]],[uv(c)]*3)
def flower(m,o,k,rng,small):
    a=rng.random()*tau
    n=unit(Y*rng.uniform(.62,1.8)+V(cos(a)*.6,0,.36+sin(a)*.6))
    u=unit(np.cross(n,V(0,0,1)))
    v=np.cross(n,u)
    radius=[.031,.027,.032,.011,.023,.034][k]*rng.uniform(.78,1.07)
    opening=rng.uniform(.68,1.04)
    count=[5,5,6,10,12,16][k]
    if small:count=min(count,6)
    for j in range(count):
        th=j*tau/count+a
        e=u*cos(th)+v*sin(th)
        f=v*cos(th)-u*sin(th)
        c=[[8,9],[12,12,13,15,13],[16,17],[19,20,21],[22,23],[22,24,22]][k]
        color=c[j%len(c)]
        origin=o
        length=radius*opening
        height=radius*(1.14-opening)
        width=radius*[.56,.69,.61,.66,.165,.137][k]
        if k==2:
            length*=.69 if j%2 else .87
            height=radius*(2.5-opening)
            origin=o+e*.003
        if k==3:
            origin=o+Y*(j*.006)+e*.004
            height=.008
        if k in [4,5]:origin=o+e*radius*.17+n*(j%2)*.001
        blade(m,origin,e*length,f*width,n*height,color,n*radius,small)
        if k<2 and not small:
            m.face([o+n*.001,o+e*length*.53-f*width*.33+n*(height*.3+.002),o+e*length*.46+f*width*.33+n*(height*.25+.002)],[uv(10 if k==0 else 14)]*3)
    if k==3:pipe(m,[o,o+Y*.06],.0025,21,4)
    elif not small:
        pipe(m,[o,o+n*.006],radius*(.258 if k>=4 else .127),6,9)
        if k==0:
            for j in range(4):
                q=o+.018*n+ray(j*1.55)*.005
                pipe(m,[o,q],.0006,7,3)
def clump(m,k,variant,x,lod,bed=False):
    rng=random.Random(k*32+variant)
    center=V(x,0,0)
    r=[.144,.17,.193][variant]
    h=[.19,.122,.257,.24,.158,.196][k]
    if lod==2:
        lathe(m,x,0,[(.002,.043),(h*.39,r*.61),(h*.69,r*.51),(h*.85,r*.19)],[0]*3,7)
        return
    for j in range(30 if not lod else (9 if bed else 16)):
        a=j*2.399+variant
        l=r*(.98 if j<14 else .59)
        z=ray(a)
        q=center+z*l*.42
        width=ray(a+pi/2)*l*.46
        lift=z*l*.56+Y*h*rng.uniform(.33,.69)
        m.face([q-width,q+width,q+width+lift,q-width+lift],[((k+s)/8,(4+t)/8) for s,t in [(.01,.99),(.99,.99),(.99,.01),(.01,.01)]])
    for j in range((19 if bed else 42) if not lod else (6 if bed else 14)):
        a=j*2.399+variant
        z=ray(a)
        size=r*rng.uniform(.42,.95)
        q=center+Y*rng.uniform(.004,h*.28)
        rise=h*rng.uniform(.18,.61)
        blade(m,q,z*size+Y*rise,ray(a-pi/2)*[.024,.031,.015,.007,.016,.013][k],-Y*rise*.72,1+j%4,Y*.03,lod)
    num=[7,9,6,11,9,8][k]+variant
    if bed:num=3 if lod else [4,5,4,5,3,3][k]
    elif k==3 and lod:num=9
    for j in range(num):
        a=j*2.399+.3*variant
        foot=ray(a)*r*(.61 if j else .08)
        o=center+foot+Y*h*rng.uniform(.76,1.18)
        pipe(m,[center+foot*.4,o],.0019,2,3 if lod else 5)
        flower(m,o,k,rng,lod)
names=['azalea','pansy','tulip','lavender','daisy','marguerite']
def record(key,ks):
    for lod in range(3):
        m=Mesh()
        for k,i,x in ks:clump(m,k,i,x,lod,len(ks)>1)
        if len(ks)>1:
            beam(m,V(0,-.028,0),(1,.056,.32),5,0)
            if lod<2:
                for j in range(10 if lod else 21):
                    x=j/(9 if lod else 20)*.872-.436
                    for s in [-1,1]:
                        for d in ([1] if lod else [1,-1,0]):
                            q=V(x,.002,s*(.115 if d<0 else .03))
                            u=V(.064,0,0)
                            v=V(.001,.049+.019*sin(j),s*(.145 if d>0 else -.086 if d<0 else .107))
                            m.face([q-u,q+u,q+u+v,q-u+v],[((j%2+a)/8,(4+b)/8) for a,b in [(.01,.99),(.99,.99),(.99,.01),(.01,.01)]])
        tag=key+['','-lod1','-shadow'][lod]
        items[tag]={('spray',int(lod==2)):m}
for k,name in enumerate(names):
    for i in range(3):record(name+'-'+'abc'[i],[(k,i,0)])
for i in range(2):
    record('bed-'+'ab'[i],[(k,1,x) for k,x in zip([0,1,2] if not i else [3,4,5],[-.32,0,.32])])
save(out/'flower-clumps.glb',items,[material('petals-foliage',alphaMode='MASK',alphaCutoff=.48,doubleSided=True),dict(name='shadow-only',alphaMode='OPAQUE')],[sheet])
