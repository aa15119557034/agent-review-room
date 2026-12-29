"""Run with Python, numpy and Pillow. Branch coordinates are relative to each root."""
from geometry import *
import random
from collar import collar
from PIL import ImageFilter

def textures():
    rng = random.Random(21)
    bark = Image.new('RGB',(1024,1024),'#806e67')
    d = ImageDraw.Draw(bark)
    relief=Image.new('L',bark.size,128)
    field=ImageDraw.Draw(relief)
    for i in range(1120):
        x,y=rng.randrange(1024),rng.randrange(1024)
        for j in range(rng.randint(1,3)):
            w=rng.randint(3,17)
            coords=(x,y,x+w*.6,y-1,x+w,y+rng.choice([-1,0,1]))
            d.line(coords,rng.choice(['#685650','#a68979','#604f49']),rng.randint(1,3))
            field.line(coords,208,3)
            x+=w+rng.randint(4,13)
            y+=rng.randint(-3,3)
    for i in range(30):
        x,y=rng.randrange(1024),rng.randrange(680,990)
        for j in range(rng.randint(4,12)):
            end=(x+rng.randint(-5,5),y+rng.randint(3,10))
            d.line(((x,y),end),'#604f49',2)
            field.line(((x,y),end),35,3)
            x,y=end
    dy,dx=np.gradient(np.asarray(relief.filter(ImageFilter.GaussianBlur(1.3)),float)/95)
    n=np.stack((-dx,dy,np.ones_like(dx)),axis=2)
    normal=Image.fromarray(np.uint8(127.5+127.5*n/np.linalg.norm(n,axis=2)[:,:,None]))
    d.rectangle((0,0,1023,9),'#d89da6')
    atlas = Image.new('RGBA',(2048,2048),(246,219,228,0))
    d = ImageDraw.Draw(atlas)
    for i in range(16):
        x,y = i%4*512+256,i//4*512+256
        for j in range(7):
            a = j*2.4+i
            r = sqrt(j)*71
            cx,cy = x+cos(a)*r,y+sin(a)*r
            d.line((x,y,cx,cy),'#eebac7',3)
            for k in range(6):
                b = k*tau/6+rng.random()*.6
                px,py = cx+cos(b)*41,cy+sin(b)*41
                radius = rng.uniform(18,23)
                for l in range(5):
                    angle = l*tau/5+b
                    def pt(u,v):
                        return px+radius*(u*cos(angle)-v*sin(angle)),py+radius*(u*sin(angle)+v*cos(angle))
                    color = rng.choice([['#efaec2','#f3bdcb','#f7ccd8'],['#f6dbe4','#fbd6e2','#f5cedb'],['#fae6eb','#fff4f7','#fde8ec'],['#fffafa','#fff7f6','#fdeaf1']][i//4])
                    d.polygon([pt(*p) for p in [(0,0),(.6,-.42),(.91,-.31),(1,-.1),(.86,0),(1,.14),(.89,.33),(.5,.38)]],color)
                    d.line((pt(.1,0),pt(.52,0)),'#e26983',2)
                d.ellipse((px-3,py-3,px+3,py+3),'#ffca73')
    return [bark,atlas,normal]

def tree(seed,height,rx,rz,diam,fork,limbs,lod,small=False,weeping=False):
    rng = random.Random(seed)
    rand = rng.uniform
    street = seed==31
    wood,flowers = Mesh(),Mesh()
    start = V(.32 if street else -.12,fork,.1)
    radius = diam/2
    arms=[]
    outward=[]
    wood.twig_starts=[]
    wood.tube([V(0,0,0),V(.03,.23,0),V(-.04,.7,.04),V(.06,1.3,.06),start-1.85*radius*Y,start-1.28*radius*Y],
              radius*np.array([1.65,1.31,1.08,1,.93,.88]),18 if lod else 32,twist=.065)
    for i in range(8):
        a = tau*i/8
        e = V(cos(a),0,sin(a))
        wood.tube([Y*rand(.45,.8),e*radius*1.2+Y*.17,e*radius*rand(2.1,2.8)-Y*.04],
                  [radius*.77,radius*.53,.048],6 if lod else 11,twist=.07)
    def reach(p,q,size,k):
        mid = p*.53+q*.47+V(rand(-.12,.12),rand(-.16,.16),rand(-.12,.12))
        if seed==89 and size>.04:
            mid[1]=p[1]+.36*(q[1]-p[1])
            wood.tube([p,mid,mid*.3+q*.7-Y*.1,q],[size,.52*size,.26*size,.095*size],k)
            return mid
        wood.tube([p,mid,q],[size,.61*size,.29*size],k,uv=(0,0,1,.55),twist=.04)
        return mid
    # Each bough fans out into staggered shelves, then woody flowering spurs.
    levels = 3 if small else 5
    for i in range(limbs):
        a = tau*i/limbs+.23
        def crown(angle,r,h):
            p = V(rx*r*cos(angle)+(3.5 if street else 0),h,rz*r*sin(angle)+(.3 if street else 0))
            if street and p[0]<3: p[2]=max(-1.63,p[2])
            return p
        target = crown(a,.69 if seed==89 else .63,height*(.655 if seed==89 else .68))
        elbow = start*.6+target*.4+V(rand(-.28,.28),.48,rand(-.26,.26))
        joint = start-Y*rand(0,.19)
        arms.append((joint,elbow))
        direction=unit(elbow-joint)
        base=start+(joint-start)*.68+direction*radius*1.64
        knee=elbow*.52+target*.48-Y*(.28 if seed==89 else .14)
        wood.tube([base,base*.6+elbow*.4,elbow,knee,knee*.34+target*.66-Y*.12,target],
                  radius*np.array([.54,.51,.39,.265,.14,.047]),12 if lod else 20,uv=(0,.02,1,.52),twist=.026)
        for j in range(levels):
            b = a+(j/(levels-1)-.5)*tau/limbs
            inner = j%2
            hub = crown(b,rand(.26,.5) if inner else rand(.69,.81),height*(rand(.78,.88) if inner else rand(.58,.73)))
            if i==0 and j==1: hub = crown(b,.17,height-.95)
            if seed==89 and j==2:
                hub=target
            else:
                parent=elbow if inner else (knee if seed==89 else target)
                reach(parent,hub,.052 if seed==89 else .055*diam/.7,5 if lod else 8)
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
                    wood.twig_starts.append(len(wood.p))
                    wood.tube([origin,q],[.0045,.0016],3,uv=(0,.004,1,0))
                    for h in range(3 if small and lod else 6):
                        normal = unit(V(*(state.uniform(-1,1) for _ in range(3))))
                        radial=unit(q-tip)
                        if normal@radial<0: normal=-normal
                        u,v = frame(unit(normal+.5*radial))
                        size = (.32 if lod else .203)*min(1,scale*1.7)
                        center = q
                        center = center+u*size*.16+v*size*.09
                        col = state.randrange(4)
                        row = max(0,min(3,round(1.5+dy*1.4+state.uniform(-.7,.7))))
                        uv = [((col+x)/4,(row+y)/4) for x,y in [(0,1),(1,1),(1,0),(0,0)]]
                        outward.extend([unit(radial+Y*.53)]*4)
                        flowers.face([center+size*(x*u+y*v) for x,y in [(-1,-1),(1,-1),(1,1),(-1,1)]],
                                     uv,.85+.05*row,[0,.58,1,.64])
    collar(wood,start,radius,arms,radius*(.34 if lod else (.17 if small else .103)))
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
        if seed==89:
            # The lower trunk must stay monotone even for high first blossoms.
            p[:,1]=np.interp(p[:,1],[-.05,fork,lo[1],hi[1]],[-.05,fork,low,height])
        else:
            p[:,1] += t*(low+(p[:,1]-lo[1])*(height-low)/(hi[1]-lo[1])-p[:,1])
        if mesh is wood: p[:,1] = np.maximum(-.05,p[:,1])
        mesh.p = p
        if mesh is flowers:
            # Bound petal length even where the footprint warp stretches a card.
            cards=mesh.p.reshape(-1,4,3)
            axes=np.stack((cards[:,1]-cards[:,0],cards[:,3]-cards[:,0]),axis=2)
            span=np.linalg.svd(axes,compute_uv=False)[:,0]
            center=cards.mean(1)[:,None,:]
            cards[:]=center+(cards-center)*np.minimum(1,.84/span)[:,None,None]
            mesh.n=np.array(outward)
            print('mean Y',round(mesh.n[:,1].mean(),3))
            continue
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
    save(out,items,[material('warm-lenticel-bark',normalTexture=dict(index=2)),material('sakura-sprays',1,alphaMode='MASK',alphaCutoff=.48,doubleSided=True)],textures())

if __name__=='__main__':
    build(Path(__file__).resolve().parents[1]/'sakura.glb',
          {'sakura-street':(31,9.5,6.6,5,.7,2.6,5),'sakura-plaza':(89,10.8,8.5,8.5,1,2.35,6)})
