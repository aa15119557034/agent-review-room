from flora import *
out=Path(__file__).resolve().parents[1]
def curved(m,p,a,l,w,h,c,arch=.3):
    d,u=D(a),D(a+pi/2)
    ids=[]
    start=len(m.f)
    for t,width in [(0,0),(.41,1),(.84,.81),(1,0)]:
        q=p+d*l*t+Y*(h*t+4*arch*l*t*(1-t))
        tangent=unit(d*l+Y*(h+4*arch*l*(1-2*t)))
        up=unit(np.cross(u,tangent))
        ring=[]
        for offset,rise in ([(0,0)] if not width else [(-1,0),(0,.32),(1,0)]):
            n=unit(up+u*offset*.52+tangent*(t-.5)*.18)
            ring.append(m.point(q+width*w*(u*offset+up*rise),n,uv(c),.83+.17*t,t))
        if ids:
            for j in range(3):
                b=(j-1)%3
                if len(ids)==1:m.f.append((ids[0],ring[j],ring[b]))
                elif len(ring)==1:m.f.append((ids[j],ring[0],ids[b]))
                else:m.quad(ids[j],ring[j],ring[b],ids[b])
        ids=ring
    # Separate the underside so shading never interpolates through the rim.
    underside={}
    for i in range(start,len(m.f)):
        tri=m.f[i]
        if i-start not in (0,3,4,9):continue
        for v in tri:
            if v not in underside:underside[v]=m.point(m.p[v],-m.n[v],m.uv[v],.79,m.wind[v][0])
        m.f[i]=tuple(underside[v] for v in tri)
def flower(m,p,r,c,bud=False):
    for j in range(5):
        curved(m,p,j*tau/5,r*(.38 if bud else 1),r*(.25 if bud else .49),r*(1.1 if bud else .29),c,-.12)
    if not bud:lathe(m,p[0],p[2],[(p[1],r*.31),(p[1]+r*.23,r*.2)],19,6)
def sprig(p,a,h,t):
    q=p+D(a)*h*.38+Y*h
    pipe(m,[p,(q+p)*.5+D(a)*.018,q],[.005,.004,.002],7,6)
    for j in range([15,10,17,18][t]):
        k=j*2.4+a
        l=.7*[.138,.066,.046,.073][t]*(1-.42*j/13)
        u=.22+.78*j/([15,10,17,18][t]-1)
        curved(f,p+(q-p)*u+D(a)*.018*(1-abs(2*u-1)),k,l,l*[.31,.26,.15,.33][t],l*(.25+.43*sin(k)),6+(j+t)%4)
    if t==1:flower(f,q,.032,16+int(a*5)%3,int(a)%3==0)
for t in range(4):
    m,f=Mesh(),Mesh()
    r=[.18,.155,.133,.197][t]
    h=r*[1.21,1.45,1.28,1.18][t]
    c=[3,2,4,1][t]
    lathe(m,0,0,[(0,.74*r),(.012,.82*r),(h-.043,r*.976),(h-.039,1.07*r),(h-.006,1.08*r),(h,1.046*r),(h,.936*r),(h-.018,.92*r)],[c,c,c,c,4,c,c,5],32)
    for idx,(point,normal) in enumerate(zip(m.p,m.n)):
        if abs(normal[1])<.999:
            u=unit(V(point[0],0,point[2]))
            m.n[idx]=u*np.sign(np.dot(u,normal))*sqrt(1-normal[1]**2)+Y*normal[1]
    lathe(m,0,0,[(h-.021,.922*r),(h-.016,.918*r)],5,24)
    for j in range([8,9,12,15][t]):
        a=j*2.4
        sprig(Y*(h-.019)+D(a)*r*(.11+.56*(j%4)/3),a,[.30,.277,.21,.34][t]*(1-.13*(j%4)),t)
    plant('pot-'+'abcd'[t],m,f)
for t,w in enumerate([.18,.84,1.12]):
    m,f=Mesh(),Mesh()
    h,d=(.1,.1) if not t else (.26,.28)
    c=[2,4,20][t]
    beam(m,Y*h*.45,(w,h*.9,d),c,.009)
    beam(m,Y*h*.93,(w*1.02,h*.14,d*1.04),c,.008)
    beam(m,Y*h,(w-.022,.005,d-.022),5)
    for s in [-1,1]:
        x=s*w*.36
        if t==0:pipe(m,[V(x,.127,-.066),V(x,-.008,-.066),V(x,-.008,.056),V(x,.044,.056)],.006,22)
        else:beam(m,V(x,.112,0),(.038,.22,d+.012),21)
    scale=.49 if not t else 1
    for j in range([4,14,16][t]):
        p=V((j/([3,13,15][t])-.5)*w*.87,h,(-1)**j*d*.15)
        a=j*2.4
        p[2]*=1.60 if t else 1
        if t:p[0]=((j//2+.5)/(7 if t==1 else 8)-.5)*w
        q=p+Y*(.103+.037*sin(a))*scale
        pipe(m,[p,q],.004*scale,7,5)
        for k in range(14 if t else 21):
            curved(f,p+(q-p)*k/(14 if t else 21),k*tau/(14 if t else 21)+a,(.06 if t!=2 else .067)*scale,(.017 if not t else .022)*scale,.041*scale*cos(k),6+k%4)
        flower(f,q,.036*scale,[17,18,19,16][(j+t)%4],j%3==0)
    if t:
        for j in range(12):
            p=V((j/11-.5)*w*.89,h,0)
            curved(f,p,0,.076,.027,.034,7)
            curved(f,p,pi,.076,.027,.034,8)
        for j in range(6):
            a=pi/2 if j%2 else -pi/2
            p=V((j/5-.5)*w*.85,h,.086*sin(a))
            q=p+D(a)*.081-Y*.047
            pipe(m,[p,p+D(a)*.054+Y*.037,q],.003,7,5)
            for k in range(4):curved(f,q,a+k-1.5,.057,.017,-.047,7+k%3)
    plant(['sill-box','planter-a','planter-b'][t],m,f)
m,f=Mesh(),Mesh()
for s in [-1,1]:
    for y in [.32,.705]:beam(m,V(s*.501,y,.16),(.172,.036,.046),20,.004,s*.8)
    for z in [-.164,.164]:beam(m,V(s*.55,.4,z),(.06,.8,.064),20)
    for y in [.38,.76]:beam(m,V(s*.55,y,0),(.064,.04,.4),20)
for y in [.42,.8]:
    for j in range(4):beam(m,V(0,y,(j-1.5)*.106),(1.2,.04,.102),21)
for i,x in enumerate([-.32,0,.32]):
    p=V(x,.44 if i==1 else .82,0)
    beam(m,p+Y*.03,(.20,.06,.14),[3,1,23][i],.018)
    beam(m,p+Y*.054,(.212,.016,.152),[3,1,23][i],.018)
    beam(m,p+Y*.062,(.18,.006,.12),5)
    path=[p+V(.05*sin(j*1.76+i)+j*(i-1)*.014,.06+j*.049,.022*sin(j)) for j in range(6)]
    pipe(m,path,[.019,.017,.013,.011,.008,.004],0,10)
    for j in range(6):
        a=j*2.4+i
        root=path[2+j//2]
        tip=root+D(a)*(.121-.009*j)+Y*.037
        pipe(m,[root,tip],[.009,.003],0,7)
        for k in range(44):
            b=k*2.4
            leaf(f,tip,b,.058+.014*(k%4),.013 if i==1 else .006,.012+.014*sin(k),[10,13,10][i]+k%3)
plant('bonsai-shelf-a',m,f)
write(out/'pots.glb')
