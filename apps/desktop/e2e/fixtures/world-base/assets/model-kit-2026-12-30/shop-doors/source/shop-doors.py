from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'station-front/source'))
from modules import *
out=Path(__file__).resolve().parents[1]
swatches(16,'bd954e 916931 354466 617649 b69863')
def curtain(p):
    if p.lod==2:
        for x in [-.43,.25,.93]:p.box(x,2.047,-1.1,.652,.80,.003,18)
        return
    m=p.meshes[2]
    nx,ny=(12,3) if p.lod else (32,5)
    for k in range(3):
        def point(i,j,s):
            u,v=i/nx,j/ny
            a=tau*(u*4+.12*v+.046*k)
            z=-1.1+(.012+.014*v)*sin(a)+v*v*.042+.004*sin(a*2)
            return V(.25+(k-1)*2.05/3+(u-.5)*(.668-.023*v)+.014*sin(k*2)*v*v,
                     2.479-.837*v+.011*cos(a)*v*v,z+s*.002)
        def patch(coords):
            pts=[point(*q) for q in coords]
            start=len(m.p)
            m.face(pts,[((k+i/nx)/3,j/ny) for i,j,s in coords])
            for l,(i,j,s) in enumerate(coords):m.wind[start+l]=((j/ny)**1.6,0)
        for j in range(ny):
            for i in range(nx):
                for s in [-1,1]:
                    patch([(i,j,s),(i,j+1,s),(i+1,j+1,s),(i+1,j,s)][::s])
            for i in [0,nx]:
                patch([(i,j,-1),(i,j+1,-1),(i,j+1,1),(i,j,1)][::1 if not i else -1])
        for i in range(nx):
            for j in [0,ny]:
                patch([(i,j,-1),(i,j,1),(i+1,j,1),(i+1,j,-1)][::1 if not j else -1])
        for u in [.08,.36,.65,.92]:
            x=.25+(k-1)*2.05/3+(u-.5)*.668
            p.pipe([(x,2.537+.052*cos(a),-1.1+.029*sin(a)) for a in np.linspace(0,tau,9 if p.lod else 15)],.006,20,1,6)
            p.box(x,2.472,-1.1,.029,.052,.036,18,1)
    p.pipe([(-.91,2.55,-1.1),(1.41,2.55,-1.1)],.018,20,1,20)
    for x in np.linspace(-.854,1.36,9):p.pipe([(x,2.55,-1.1),(x+.018,2.55,-1.1)],.021,17,0)
    for x in [-.88,1.38]:p.pipe([(x,2.55,-1.29),(x,2.55,-1.1)],.022,10,1)
def build(key,lod):
    p=Part(key,lod)
    b,t=p.box,p.pipe
    if key=='noren':curtain(p)
    if key in ('wagashi-left','wagashi-right'):
        left=key.endswith('left')
        x,z=(-.28,-1.23) if left else (.78,-1.285)
        for s in [-1,1]:
            b(x+s*.545,1.045,z,.05,2.05,.04,10)
            b(x+s*.513,1.045,z+.012,.014,2.05,.016,12,1)
        for y,h in [(.06,.08),(2.04,.06),(.45,.057),(1.045,.043)]:
            b(x,y,z,1.04,h,.04,11)
        b(x,.26,z,1.034,.324,.027,10)
        for j in range(13):
            b(x+(j-6)*.079,.26,z+.012,.075,.309,.009,11+j%2,0)
        b(x,1.233,z-.011,1.035,1.549,.006,30,1,slot=1)
        for j in range(1,14):
            b(x-.52+1.04*j/14,1.236,z+.004,.015,1.548,.021,11,1,.002)
        for j in range(1,6):b(x,.47+j*.25,z+.014,1.04,.018,.011,10,1,.002)
        s=1 if left else -1
        b(x+s*.555,1.05,z-s*.022,.028,2.02,.01,23,1)
        dx=x-s*.545
        b(dx,1.03,z+.021,.037,.187,.005,16,1)
        b(dx,1.03,z+.024,.022,.159,.003,6,1)
    if key=='wagashi-rails':
        for y,h in [(.007,.014),(2.10,.064)]:b(.25,y,-1.26,2.2,h,.16,10)
        for z in [-1.23,-1.285]:
            b(.25,.017,z,2.2,.008,.018,16,1)
            for s in [-1,1]:b(.25,2.065,z+s*.025,2.2,.026,.009,11,1)
        b(.25,2.365,-1.28,2.2,.47,.006,30,1,slot=1)
        for i in range(23):b(-.85+i*.1,2.365,-1.25,.022,.47,.03,10,1)
        b(.25,2.365,-1.241,2.2,.03,.03,11)
    if key=='wagashi-windows':
        for x,w,h,bot in [(-2.175,2.25,1.58,.72),(2.45,1.7,1.4,.9)]:
            p.pane(x,bot+h/2,-1.27,w,h)
            b(x,bot-.02,-1.18,w+.12,.05,.18,11)
            b(x,bot+h-.016,-1.231,w,.052,.083,11)
            for j in range(1,16):
                b(x+(j-8)*w/16,bot+h/2,-1.224,.023,h,.043,10,1)
            for j in range(1,5):b(x,bot+h*j/5,-1.2,w,.026,.022,11,1)
    if key=='cafe-door':
        x=.455
        for s in [-1,1]:
            b(x+s*.395,1.125,-.03,.12,2.23,.05,11)
            b(x+s*.327,1.35,-.016,.016,1.1,.033,12,1)
        for y,h in [(.405,.79),(2.07,.34)]:b(x,y,-.03,.67,h,.05,11)
        b(x,1.35,-.027,.67,1.10,.012,30,1,slot=1)
        for i in [-1,1]:b(x+i*.11,1.35,-.004,.028,1.1,.032,10,1)
        for y in [1.155,1.53]:b(x,y,-.004,.67,.028,.032,10,1)
        for y in [.4,2.07]:
            h=.56 if y<1 else .192
            p.frame(x,y,.002,.593,h,10,.029,.022)
            p.frame(x,y,.009,.532,h-.06,12,.014,.018,0)
        for s in [-1,1]:
            for y in [.87,1.14]:t([(.81,y,-.03),(.81,y,-.03+.06*s)],.029,17,1,20)
            t([(.81,.87,-.03+s*.04),(.81,.87,-.03+s*.088),(.81,.9,-.03+s*.105),
               (.81,1.11,-.03+s*.105),(.81,1.14,-.03+s*.088),(.81,1.14,-.03+s*.04)],.014,16,1,18)
        for y in [.23,1.92]:t([(0,y,-.026),(0,y+.103,-.026)],.016,16,1,16)
        t([(.757,2.168,-.05),(.757,2.238,-.137),(.757,2.138,-.137)],.008,17)
        if lod<2:
            lathe(p.meshes[0],.757,-.137,[(2.039,.058),(2.055,.059),(2.07,.045),(2.124,.032),(2.142,.009)],[16,17,16,16],12 if lod else 32)
            t([(.757,2.01,-.137),(.757,2.044,-.137)],.01,17)
    if key=='cafe-frame':
        for x in [-3.59,-2.56]:
            b(x,1.445,-3.91,.08,2.25,.14,10)
            for dx in [-.027,.027]:b(x+dx,1.445,-3.827,.017,2.25,.026,12,1)
            b(x,.452,-3.9,.099,.264,.208,11,1)
        b(-3.075,2.61,-3.91,1.11,.08,.14,10)
        b(-3.075,.32,-3.88,.95,.03,.3,24)
        p.pane(-3.075,2.96,-3.91,.95,.62)
        for x in [-3.25,-2.9]:b(x,2.96,-3.88,.022,.59,.026,11,1)
    if key=='cafe-window':
        for x,w,h,y,n in [(1.5,6.8,1.9,1.82,8),(-4.35,1,1.4,1.97,2)]:
            b(x,y-h/2-.032,-3.773,w+.08,.066,.175,12)
            for j in range(n):
                xx=x+w*((j+.5)/n-.5)
                p.pane(xx,y,-3.895,w/n,h,10,.04)
                b(xx,y+.418,-3.873,w/n,.026,.09,11,1)
        b(1.5,.587,-3.83,6.8,.526,.06,10)
        for j in range(56):
            x=1.5+(j-27.5)*6.8/56
            b(x,.589,-3.774,.117,.479,.058,11 if j%5 else 23,1)
            for y in [.405,.774]:t([(x,y,-3.746),(x,y,-3.739)],.005,3,0,6)
        for y in [.365,.822]:b(1.5,y,-3.741,6.83,.061,.049,10)
    if key=='cafe-awning':
        b(.575,3.25,-3.8,8.95,.09,.09,10)
        b(.575,2.7,-2.2,8.95,.05,.05,3)
        for x in np.linspace(-3.85,5,6):
            b(x,3,-3.78,.078,.564,.065,3)
            t([(x,3.25,-3.8),(x,2.70,-2.2)],.021,3,1,14)
            t([(x,2.795,-3.77),(x,2.647,-3.11),(x,2.70,-2.23)],.019,3,1,14)
            for y,z in [(2.795,-3.77),(2.647,-3.11),(2.7,-2.23)]:
                t([(x-.032,y,z),(x+.032,y,z)],.031,17,1,12)
    p.finish()
    if key=='noren' and not lod==2:
        q=items[key+('-lod1' if lod else '')]
        q['fabric',4]=q.pop(('lamp',2))
for key in ['wagashi-left','wagashi-right','wagashi-rails','wagashi-windows','noren','cafe-door','cafe-frame','cafe-window','cafe-awning']:
    for lod in range(3):build(key,lod)
file=out/'shop-doors.glb'
save(file,items,[material('joinery'),transparent('glass',.26),material('lamp'),dict(name='shadow-only',alphaMode='OPAQUE'),dict(name='cloth',pbrMetallicRoughness=dict(baseColorFactor=[.043,.067,.141,1],metallicFactor=0,roughnessFactor=.91))],[atlas])
raw=file.read_bytes()
size=struct.unpack_from('<I',raw,12)[0]
doc=json.loads(raw[20:20+size])
for node in doc['nodes']:
    if node['name'] in ['cafe-door','cafe-door-lod1','cafe-door-shadow']:
        node['translation']=[-3.53,.32,-4]
        node['rotation']=[0,sin(.725),0,cos(.725)]
j=json.dumps(doc,separators=(',',':')).encode()
j+=b' '*(-len(j)%4)
tail=raw[20+size:]
file.write_bytes(raw[:8]+struct.pack('<II4s',20+len(j)+len(tail),len(j),b'JSON')+j+tail)
