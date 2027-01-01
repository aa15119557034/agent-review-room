from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'sakura/source'))
from geometry import *
from junction import collar

# Ground-relative canopy extents measured from B1 and B8.
specs=[
 ('street',9.5,6.6,5,.7,2.6,5,4.36),
 ('plaza',10.8,8.5,8.5,1,2.35,6,4.36),
 ('medium-a',7,4.2,4.2,.55,2.1,5,3.0913),
 ('medium-b',7.45,4.5,4.5,.55,2.25,5,3.3225),
 ('medium-c',8.05,4.9,4.9,.55,2.34,6,3.542),
 ('medium-d',8.5,5.2,5.2,.55,2.5,6,3.7153)]
def D(a):return V(cos(a),0,sin(a))
def grow(idx):
    name,h,rx,rz,dbh,fork,k,low=specs[idx]
    rng=np.random.default_rng(220+idx)
    street=not idx
    center=V(3.5 if street else 0,(h+low)/2,.3 if street else 0)
    span=V(rx,(h-low)/2,rz)
    # Separate attraction volumes leave skylights through the canopy.
    clouds=[]
    for j in range(37):
        a=j*2.4
        r=.21+.69*((j+.5)/37)**.54
        y=rng.uniform(-.65,.78)*sqrt(1-r*r)+.42-r*.54
        clouds.append(D(a)*r+Y*y)
    v=np.repeat(clouds,36,axis=0)+rng.normal(size=(1332,3))*[.116,.19,.116]
    points=center+v[np.linalg.norm(v,axis=1)<1]*span
    if street:points=points[(points[:,0]>2.1)|(points[:,2]>-2.3)]
    root=V(.18 if street else -.085,fork,.065)
    pos=[root]
    child=[[]]
    parent=[-1]
    step=rx*.066
    def add(i,p):
        child[i].append(len(pos))
        parent.append(i)
        pos.append(p)
        child.append([])
    # Assign initial scaffold sectors from the attraction field.
    for j in range(k):
        angle=tau*j/k+idx*.49
        d=D(angle)
        add(0,root+unit(d+Y*rng.uniform(.54,1.05))*dbh*.73)
    mind=np.full(len(points),np.inf)
    owner=np.zeros(len(points),int)
    frontier=list(range(1,len(pos)))
    for iteration in range(48):
        if not frontier or not len(points) or len(pos)>1070:break
        for i in frontier:
            dist=np.sum((points-pos[i])**2,axis=1)
            take=dist<mind
            owner[take]=i
            mind[take]=dist[take]
        live=mind>(step*.99)**2
        points,mind,owner=points[live],mind[live],owner[live]
        frontier=[]
        for i in np.unique(owner):
            if len(child[i])>=3:continue
            p=pos[i]
            prev=unit(p-pos[parent[i]])
            delta=points[owner==i]-p
            vec=(delta/np.linalg.norm(delta,axis=1)[:,None]).mean(0)
            if iteration<3:vec+=prev*.74
            direction=unit(vec+prev*.20+rng.normal(size=3)*.098-Y*.047)
            if direction@prev<-.6:continue
            if any(unit(pos[c]-p)@direction>.89 for c in child[i]):continue
            q=p+direction*step*rng.uniform(.81,1.06)
            if q[1]<fork+.1:continue
            add(i,q)
            frontier.append(len(pos)-1)
    # Infer pipe radii from the terminal load.
    power=np.zeros(len(pos))
    depth=np.zeros(len(pos),int)
    for i in reversed(range(len(pos))):
        if child[i]:power[i]=sum(power[c] for c in child[i])
        else:power[i]=rng.uniform(.42,1.48)
    for i in range(1,len(pos)):depth[i]=depth[parent[i]]+int(len(child[parent[i]])>1)
    rad=(power/power[0])**.4*.44*dbh
    tips=np.array([i for i,c in enumerate(child) if not c])
    assert depth.max()>=3
    for i,cs in enumerate(child):
        if cs:assert abs(sum(rad[c]**2.5 for c in cs)-rad[i]**2.5)<1e-8
    p=np.array(pos)
    # Fit only crown nodes. Preserve the fork origin and breast height.
    margin=.41 if idx<2 else .33
    lo,hi=p[tips].min(0),p[tips].max(0)
    fit=center+(2*(p-lo)/(hi-lo)-1)*(span-margin)
    w=np.clip((p[:,1]-fork)/max(.5,lo[1]-fork),0,1)[:,None]
    p+=w*(fit-p)
    if street:
        p[:,2]=np.maximum(p[:,2],-2.21-3*np.clip((p[:,0]-2.3)/1.7,0,1))
    for _ in range(3):
        prev=p.copy()
        for i,cs in enumerate(child):
            if i and cs:
                q=np.average(prev[cs],axis=0,weights=power[cs])
                p[i]=.54*prev[i]+.23*(q+prev[parent[i]])
    # Open the lower scaffolds before their ascending outer shoots.
    for i in range(1,len(p)):
        w=np.clip((p[i,1]-fork)/(low+.44-fork),0,1)
        d=p[i]-root
        p[i]+=sin(pi*w)*(.155*d*V(1,0,1)+D(2.7*w+idx)*.115-Y*.113)
    print(name,'nodes/tips/orders',len(pos),len(tips),depth.max(),flush=True)
    return p,child,parent,rad,tips,center,span

def wood(idx,tree,lod):
    p,child,parent,rad,tips,center,span=tree
    name,h,rx,rz,dbh,fork,k,low=specs[idx]
    m=Mesh()
    r=dbh/2
    rng=np.random.default_rng(716+idx)
    path=[p[0]*(u**2)+Y*fork*(u-u*u)+D(4*u+idx)*(.10*sin(pi*u)) for u in np.linspace(0,1,14)]
    path[0][1]=-.05
    radii=[r*(.884+.34*exp(-4*u)+.074*sin(u*pi)) for u in np.linspace(0,1,14)]
    m.tube(path,radii,12 if lod else 28,(0,.05,1,.91),twist=.047)
    for j in range(8):
        d=D(j*2.4)
        m.tube([path[4],d*r*.91+Y*.29,d*r*1.67+Y*.09,d*r*2.43-Y*.02],
               [r*.51,r*.42,r*.19,.024],6 if lod else 13,(0,.59,.4,.38),twist=.05)
    arms=[(p[0],p[c],rad[c]) for c in child[0]]
    collar(m,p[0],r,arms,r*(.35 if lod else .133))
    # Follow the dominant daughter through each fork. Flare the side
    # branch base and blend its root normals toward the parent surface.
    stack=[(0,c) for c in child[0]]
    while stack:
        start,i=stack.pop()
        ids=[start,i]
        while child[i]:
            cont=max(child[i],key=lambda c:rad[c])
            stack.extend((i,j) for j in child[i] if j!=cont)
            i=cont
            ids.append(i)
        pts=p[ids].copy()
        rr=rad[ids].copy()
        rr[0]=rr[1]*(1.24 if start else 1.08)
        if start:
            tangent=unit(p[start]-p[parent[start]])
            side=unit(pts[1]-pts[0])
            pts[0]+=tangent*(-rr[0]*.29)
            pts=np.insert(pts,1,pts[0]+side*min(rad[start]*1.13,np.linalg.norm(pts[1]-pts[0])*.65),axis=0)
            rr=np.insert(rr,1,rr[0]*.94)
        rr[-1]*=.27
        smooth=[]
        widths=[]
        for j,(b,c) in enumerate(zip(pts,pts[1:])):
            a,d=pts[max(0,j-1)],pts[min(j+2,len(pts)-1)]
            stages=1 if lod else (3 if rr[j]>.067 else 2)
            for f in range(stages):
                t=f/stages
                smooth.append(b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*b-a-3*c+d)))-Y*(.041*sin(pi*t)*np.linalg.norm(c-b)))
                widths.append(rr[j]*(1-t)+rr[j+1]*t)
        smooth.append(pts[-1])
        widths.append(rr[-1])
        count=(7 if rr[0]>.088 else 4) if lod else (15 if rr[0]>.112 else 9 if rr[0]>.056 else 6)
        length=sum(np.linalg.norm(a-b) for a,b in zip(smooth,smooth[1:]))
        first=len(m.p)
        m.tube(smooth,widths,count,(.035,.035,min(1,tau*rr[0]/1.6),length/2.45),twist=.052)
        if start:
            for j in range(first,len(m.p)):
                delta=m.p[j]-p[start]
                a=delta-tangent*(delta@tangent)
                mix=.82*max(0,1-np.linalg.norm(delta)/(2.1*rad[start]))
                if mix and np.linalg.norm(a)>1e-6:m.n[j]=unit((1-mix)*m.n[j]+mix*unit(a))
    if not lod:
        for j in range(4):
            a=j*2.4+idx
            d=D(a)
            q=path[5+j]+d*r*.83
            u=r*rng.uniform(.12,.26)
            m.tube([q,q+d*u*1.3+Y*u*.48,q+d*u*1.67+Y*u*.64],[u*1.53,u,u*.85],13,(.1,.18,.18,.09),twist=.072)
    m.p=np.array(m.p)
    m.p[:,1]=np.maximum(m.p[:,1],-.05)
    tex=np.asarray(m.uv)
    tex[:,1]=.044+.91*(1-abs(1-tex[:,1]%2))
    m.uv=tex
    return m
