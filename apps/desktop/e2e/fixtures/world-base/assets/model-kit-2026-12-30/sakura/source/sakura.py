"""Run with Python, numpy and Pillow. Branch coordinates are relative to each root."""
from geometry import *
import random

def textures():
    rng = random.Random(21)
    bark = Image.new('RGB',(1024,1024),'#806e67')
    d = ImageDraw.Draw(bark)
    for i in range(480):
        x,y = rng.randrange(1024),rng.randrange(1024)
        w = rng.randrange(4,42)
        d.polygon([(x,y),(x+w,y+8),(x+w-4,y+70),(x+4,y+118)],rng.choice(['#76645f','#897770','#816c64','#917d74']))
    for i in range(640):
        x,y = rng.randrange(1024),rng.randrange(1024)
        w = rng.randrange(5,48)
        d.line((x,y+3,x+w,y+2),'#b29988',3)
        d.line((x,y,x+w*.6,y-2,x+w,y),'#5c4e49',rng.randint(1,4))
        if i%9==0:
            d.line((x,y,x+4,y-19,x-2,y-32,x+1,y-58),'#604f49',3)
    atlas = Image.new('RGBA',(2048,2048),(255,206,216,0))
    d = ImageDraw.Draw(atlas)
    for i in range(16):
        x,y = i%4*512+256,i//4*512+256
        for j in range(7):
            a = j*2.4+i
            r = sqrt(j)*71
            cx,cy = x+cos(a)*r,y+sin(a)*r
            d.line((x,y,cx,cy),'#a75559',6)
            for k in range(6):
                b = k*tau/6+rng.random()*.6
                px,py = cx+cos(b)*41,cy+sin(b)*41
                radius = rng.uniform(18,23)
                for l in range(5):
                    angle = l*tau/5+b
                    def pt(u,v):
                        return px+radius*(u*cos(angle)-v*sin(angle)),py+radius*(u*sin(angle)+v*cos(angle))
                    color = rng.choice([['#df708b','#ee8e9d','#ffb2b8'],['#ffaeba','#ffd0d8','#ffc4cc'],['#ffe0e1','#fff4ef','#ffeced'],['#fffaf6','#fff3f0','#ffdadf']][i//4])
                    d.polygon([pt(*p) for p in [(0,0),(.6,-.42),(.91,-.31),(1,-.1),(.86,0),(1,.14),(.89,.33),(.5,.38)]],color)
                    d.line((pt(.1,0),pt(.52,0)),'#e26983',2)
                d.ellipse((px-3,py-3,px+3,py+3),'#ffca73')
    return [bark,atlas]

def tree(seed,height,rx,rz,diam,fork,limbs,lod,small=False,weeping=False):
    rng = random.Random(seed)
    rand = rng.uniform
    street = seed==31
    wood,flowers = Mesh(),Mesh()
    start = V(.32 if street else -.12,fork,.1)
    radius = diam/2
    wood.tube([V(0,0,0),V(.03,.23,0),V(-.04,.7,.04),V(.06,1.3,.06),start*.8,start,start+Y*.21],
              radius*np.array([1.65,1.31,1.08,1,.94,.93,.61]),14 if lod else 32,twist=.065)
    for i in range(8):
        a = tau*i/8
        e = V(cos(a),0,sin(a))
        wood.tube([Y*rand(.45,.8),e*radius*1.2+Y*.17,e*radius*rand(2.2,3.3)+Y*.035],
                  [radius*.77,radius*.55,.026],6 if lod else 11,twist=.07)
    def reach(p,q,size,k):
        mid = p*.53+q*.47+V(rand(-.12,.12),rand(-.16,.16),rand(-.12,.12))
        wood.tube([p,mid,q],[size,.61*size,.29*size],k,twist=.04)
        return mid
    # Each bough fans out into staggered shelves, then woody flowering spurs.
    levels = 3 if small else 5
    for i in range(limbs):
        a = tau*i/limbs+.23
        def crown(angle,r,h):
            p = V(rx*r*cos(angle)+(3.5 if street else 0),h,rz*r*sin(angle)+(.3 if street else 0))
            if street and p[0]<3: p[2]=max(-1.63,p[2])
            return p
        target = crown(a,.63,height*.68)
        elbow = start*.6+target*.4+V(rand(-.28,.28),.48,rand(-.26,.26))
        joint = start-Y*rand(0,.19)
        wood.tube([joint,joint*.6+elbow*.4+Y*.15,elbow,elbow*.5+target*.5-Y*.14,target],
                  radius*np.array([.58,.51,.39,.29,.17]),8 if lod else 15,twist=.055)
        for j in range(levels):
            b = a+(j/(levels-1)-.5)*tau/limbs
            inner = j%2
            hub = crown(b,rand(.26,.5) if inner else rand(.69,.81),height*(rand(.78,.88) if inner else rand(.58,.73)))
            if i==0 and j==1: hub = crown(b,.17,height-.95)
            reach(elbow if inner else target,hub,.055*diam/.7,5 if lod else 8)
            for l in range(3 if small else 5):
                c = b+tau*l/5
                scale = min(rx/6,1.22)
                tip = hub+V(cos(c),rand(-.36,.53),sin(c))*scale*.82
                if weeping: tip[1]-=rand(.2,.9)
                spur = reach(hub,tip,.023,4 if lod else 6)
                state = random.Random(10000*seed+100*i+10*j+l)
                sprays = (3 if lod else 13) if small else (10 if lod else 32)
                for m in range(sprays):
                    ang = m*2.4
                    dy = state.uniform(-1,1)
                    extent = scale*state.uniform(.38,.98)
                    side = sqrt(1-dy*dy)
                    q = tip+V(cos(ang)*side,dy*.68,sin(ang)*side)*extent
                    if weeping: q[1]-=extent*1.7
                    origin = tip+(spur-tip)*(.75*(m%7)/7)
                    wood.tube([origin,q],[.008,.0025],3)
                    for h in range(3 if small and lod else 6):
                        normal = unit(V(*(state.uniform(-1,1) for _ in range(3))))
                        u,v = frame(normal)
                        size = (.48 if lod else .213)*min(1,scale*1.7)
                        center = q
                        center = center+u*size*.16+v*size*.09
                        col = state.randrange(4)
                        row = max(0,min(3,round(1.5+dy*1.4+state.uniform(-.7,.7))))
                        uv = [((col+x)/4,(row+y)/4) for x,y in [(0,1),(1,1),(1,0),(0,0)]]
                        flowers.face([center+size*(x*u+y*v) for x,y in [(-1,-1),(1,-1),(1,1),(-1,1)]],
                                     uv,.72+.09*row,[0,.58,1,.64])
    # Fit all woody tips and blooms together. Compress the north edge by the shop.
    bloom = np.array(flowers.p)
    hi,lo = bloom.max(0),bloom.min(0)
    for mesh in (wood,flowers):
        p = np.array(mesh.p)
        t = np.clip((p[:,1]-fork)/1.6,0,1)
        for axis,r,off in [(0,rx,3.5 if street else 0),(2,rz,.3 if street else 0)]:
            p[:,axis] += t*((p[:,axis]-lo[axis])*2*r/(hi[axis]-lo[axis])+off-r-p[:,axis])
        if street:
            factor = np.clip((2.45-p[:,0])/.75,0,1)
            p[:,2] += factor*np.maximum(-2.05-p[:,2],0)*.82
        low = 4.36 if not small else max(2.56,height*.44)
        p[:,1] += t*(low+(p[:,1]-lo[1])*(height-low)/(hi[1]-lo[1])-p[:,1])
        if mesh is wood: p[:,1] = np.maximum(0,p[:,1])
        mesh.p = p
        faces = np.array(mesh.f)
        a,b,c = p[faces].transpose(1,0,2)
        n = np.zeros_like(p)
        for idx in faces.T:
            np.add.at(n,idx,np.cross(b-a,c-a))
        norm = np.linalg.norm(n,axis=1)
        assert norm.min()>0
        mesh.n = n/norm[:,None]
    return {('body',0):wood,('leaves',1):flowers}

def build(out,specs,small=False):
    items = {}
    for name,spec in specs.items():
        for lod in (False,True):
            items[name+('-lod1' if lod else '')] = tree(*spec,lod,small,'weeping' in name)
    save(out,items,[material('warm-lenticel-bark'),material('sakura-sprays',1,alphaMode='MASK',alphaCutoff=.48,doubleSided=True)],textures())

if __name__=='__main__':
    build(Path(__file__).resolve().parents[1]/'sakura.glb',
          {'sakura-street':(31,9.5,6.6,5,.7,2.6,5),'sakura-plaza':(89,10.8,8.5,8.5,1,2.35,6)})
