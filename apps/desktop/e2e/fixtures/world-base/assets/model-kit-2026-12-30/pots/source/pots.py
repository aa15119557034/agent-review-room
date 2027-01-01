from flora import *
out=Path(__file__).resolve().parents[1]
def sprig(p,a,h,t):
    q=p+D(a)*h*.38+Y*h
    pipe(m,[p,(q+p)*.5+D(a)*.018,q],[.005,.004,.002],7,6)
    for j in range([8,6,12,13][t]):
        k=j*2.4+a
        l=[.138,.066,.046,.073][t]*(1-.42*j/13)
        u=.22+.78*j/([8,6,12,13][t]-1)
        leaf(f,p+(q-p)*u+D(a)*.018*(1-abs(2*u-1)),k,l,l*[.31,.26,.15,.33][t],l*(.25+.43*sin(k)),6+(j+t)%4)
    if t==1:bloom(f,q,.046,16+int(a*5)%3)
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
    for j in range([4,10,12][t]):
        p=V((j/([3,9,11][t])-.5)*w*.87,h,(-1)**j*d*.15)
        a=j*2.4
        q=p+Y*(.103+.037*sin(a))*scale
        pipe(m,[p,q],.004*scale,7,5)
        for k in range(11):
            leaf(f,p+(q-p)*k/13,k*2.4+a,.085*scale,.023*scale,.041*scale*cos(k),6+k%4)
        bloom(f,q,.052*scale,[17,18,19,16][(j+t)%4])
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
        for k in range(40):
            b=k*2.4
            leaf(f,tip,b,.058+.014*(k%4),.013 if i==1 else .023,.018+.027*sin(k),[10,13,10][i]+k%3)
plant('bonsai-shelf-a',m,f)
write(out/'pots.glb')
