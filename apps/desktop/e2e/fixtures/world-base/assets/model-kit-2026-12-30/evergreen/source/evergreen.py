from pathlib import Path
import sys, random
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'sakura/source'))
from geometry import *
out = Path(__file__).resolve().parents[1]

# One twig atlas. Lower, middle and sunlit foliage share silhouettes.
def paint():
    img=Image.new('RGBA',(2048,2048),(111,153,86,0))
    draw=ImageDraw.Draw(img)
    rng=random.Random(515)
    for row,palette in enumerate([['#406951','#4c805d','#578760'],
                                  ['#629548','#77a755','#679253'],
                                  ['#a3c956','#bad875','#95bb52'],
                                  ['#42765a','#608f53','#82af64']]):
        for col in range(4):
            origin=V(512*col+256,512*row+462)
            for stem in [-1,0,1]:
                end=origin+V(stem*110,-290+abs(stem)*55)
                draw.line([tuple(origin),tuple(end)],'#708952',5)
                for j in range(7):
                    p=origin+(end-origin)*(.21+.13*j)
                    a=-pi/2+stem*.41+(-1)**j*rng.uniform(.62,1.12)
                    if j==6:a=-pi/2+stem*.29
                    k=rng.uniform(104,112)
                    u=V(cos(a),sin(a))*k
                    side=V(-u[1],u[0])*rng.uniform(.18,.24)
                    edge=[tuple(p+u*t+side*w) for t,w in [(0,0),(.22,.72),(.47,1),(.71,.74),(1,0),(.65,-.78),(.31,-.86)]]
                    draw.polygon(edge,rng.choice(palette))
                    draw.line([tuple(p),tuple(p+u*.78)],palette[-1],2)
            if row==3:
                for j in range(2):
                    x,y=origin+V((-1)**j*92,-200-j*90)
                    for a in np.arange(6)*tau/6:
                        cx,cy=x+17*cos(a),y+17*sin(a)
                        draw.ellipse((cx-15,cy-15,cx+15,cy+15),'#ed4451' if col%2 else '#fff4e3')
                    draw.ellipse((x-8,y-8,x+8,y+8),'#f6bc44')
    bark=Image.new('RGB',(512,512),'#87715b')
    d=ImageDraw.Draw(bark)
    for i in range(450):
        x,y=rng.randrange(512),rng.randrange(512)
        d.line((x,y,x-2,y+10,x+3,y+23,x,y+36),rng.choice(['#75604e','#978268','#95795c']),rng.randint(1,4))
    return [bark,img]

def tree(name,seed,height,radius,fork,lod):
    large='kusu' in name
    bush='shrub' in name
    cloud=name=='garden-a'
    narrow=name=='garden-c'
    wood,leaf=Mesh(),Mesh()
    rng=random.Random(seed)
    rand=rng.uniform
    trunk=.15 if large else .021 if bush else .069
    lean=V(.09*(-1)**seed,fork,.1 if large else .02)
    wood.tube([V(0,0,0),Y*fork*.18,lean*.65,lean,lean+Y*trunk],
              [1.58*trunk,trunk*1.15,trunk,.97*trunk,.55*trunk],12 if lod else 22,twist=.05)
    anchors=[]
    count=10 if large else 6 if bush else 8
    for i in range(count):
        t=i/(count-1)
        angle=i*2.4+seed
        factor=(1-t**1.7)*(.52 if narrow else .77)
        if seed==1:factor=(1-t**3)*(.9 if i%3 else .62)
        if seed==2:factor*=.89+.29*sin(angle)
        if cloud:factor=[.82,.84,.7,.63,.68,.57,.5,.05][i]
        dy=(.21+.66*t) if not cloud else [.2,.2,.2,.46,.46,.69,.69,.89][i]
        hub=V(cos(angle)*radius*factor,fork+dy*(height-fork),sin(angle)*radius*factor)
        if large:
            hub+=V((.37 if seed==1 else -.72)*t,.13*cos(i),.29)
            if seed==1:hub[1]+=.21*sin(i*3.3)
            else:hub[1]+=.4*cos(angle)
        if cloud:hub[1]=[1,1,1,1.6,1.6,2.05,2.05,2.42][i]
        origin=lean+Y*(trunk*(i%3)*.17)
        mid=origin*.46+hub*.54+V(.09*sin(i),-.06,.04)
        wood.tube([origin,mid,hub],np.array([.49,.31,.13])*trunk,6 if lod else 10,twist=.03)
        fans=(4 if large else 3) if lod else (7 if large else 4)
        for j in range(fans):
            a=tau*j/fans+i
            extent=radius*(.18 if large else .19)
            tip=hub+extent*V(cos(a),random.Random(seed*100+i*10+j).uniform(-.35,.75) if not cloud else .06,sin(a))
            wood.tube([hub,tip],[.13*trunk,.045*trunk],4 if lod else 6)
            shoots=([9,4,2] if lod else [24,14,7])[0 if large else 2 if bush else 1]
            state=random.Random(seed*1000+i*100+j)
            for l in range(shoots):
                b=l*2.4+a
                y=state.uniform(-.95,1)
                s=sqrt(1-y*y)
                delta=V(s*cos(b),y*(.13 if cloud else .72),s*sin(b))
                q=tip+delta*radius*state.uniform(.10,.29)
                wood.tube([tip,q],[.005,.0018],3,uv=(.4,.21,.02,.15))
                normal=unit(delta+.51*Y)
                for k in range(6 if lod else 9):
                    direction=unit(normal+V(state.uniform(-1,1),state.uniform(-1,1),state.uniform(-1,1)))
                    sideways=unit(np.cross(direction,V(cos(k),.24,sin(k))))
                    if cloud:
                        direction=unit(direction*V(1,.28,1))
                        sideways=unit(np.cross(direction,Y))
                    size=.355
                    anchors.append(q)
                    center=q+direction*size*.4
                    strip=state.randrange(4)
                    band=min(2,max(0,round(1+y*.83+t*.73-.32)))
                    if name=='shrub-b' and k%3==0 and y>-.4:band=3
                    uv=[((strip+x)*.25,(band+z)*.25) for x,z in [(0,1),(1,1),(1,0),(0,0)]]
                    pts=[center+size*(x*sideways+z*direction) for x,z in [(-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5)]]
                    if np.dot(np.cross(sideways,direction),normal)<0:pts=pts[::-1];uv=uv[::-1]
                    leaf.face(pts,uv,.79+.21*t,[1-v[1]*4+band for v in uv])
                    leaf.n[-4:]=[normal]*4
    points=np.array(anchors)
    low,high=points.min(0),points.max(0)
    def fit(points):
        p=np.array(points)
        weight=np.clip((p[:,1]-fork)/(.12*height),0,1)
        for axis in [0,2]:
            left=-radius if not large or axis==0 else -1.51
            right=radius
            dest=left+.335+(p[:,axis]-low[axis])*(right-left-.67)/(high[axis]-low[axis])
            p[:,axis]+=(dest-p[:,axis])*weight
        p[:,1]=np.where(p[:,1]>fork,fork+(p[:,1]-fork)*(height-.326-fork)/(high[1]-fork),p[:,1])
        if bush:
            p[:,1]=np.interp(points[:,1] if isinstance(points,np.ndarray) else np.array(points)[:,1],
                              [0,max(.04,low[1]),high[1]],[0,.37,height-.32])
        return p
    wood.p=fit(wood.p)
    wood.p[:,1]=np.maximum(0,wood.p[:,1])
    cards=np.array(leaf.p).reshape(-1,4,3)
    cards+=(fit(points)-points)[:,None,:]
    if bush:cards[:,:,1]+=np.maximum(.005-cards[:,:,1].min(1),0)[:,None]
    leaf.p=cards.reshape(-1,3)
    for axis,half in [(0,radius),(1,height),(2,radius)]:
        lo,hi=leaf.p[:,axis].min(),leaf.p[:,axis].max()
        start=-half if axis==0 or not large else -1.56
        if axis==1:start=max(0,lo)
        for mesh in (wood,leaf):
            a=mesh.p[:,axis]
            if axis==1:
                if not bush:
                    a[:]=np.where(a<=fork,a,fork+(a-fork)*(height-fork)/(hi-fork))
                else:a[:]*=height/hi
            else:
                a[:]=np.where(a<0,a*start/lo,a*half/hi)
    if large:assert min(leaf.p[:,2])>=-1.6
    assert leaf.p[:,1].min()>=0
    return {('body',0):wood,('leaves',1):leaf}

items={}
for i,(name,h,r,f) in enumerate([('kusu-a',5.6,2,2.3),('kusu-b',6.4,2.3,2.6),
        ('garden-a',2.58,1.12,.7),('garden-b',2.24,1.02,.69),('garden-c',3.18,.81,.72),
        ('shrub-a',.74,.46,.13),('shrub-b',.88,.53,.15)],1):
    for lod in [False,True]:
        items['evergreen-'+name+('-lod1' if lod else '')]=tree(name,i,h,r,f,lod)
save(out/'evergreen.glb',items,[material('camphor-bark'),material('petals-leaf-sprigs',1,alphaMode='MASK',alphaCutoff=.5,doubleSided=True)],paint())
