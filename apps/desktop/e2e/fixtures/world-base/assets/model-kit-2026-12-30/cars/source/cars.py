from kit import *
swatches(0,'f0e9da c47a8f 9fd4c2 c5d2d7 333440 555260 a9c8d0 eee3c9 eeb65b c2474a 887e77 645665 393044 858593 c4bbb0 92707a')
links=[]
def shell(m,rows,paints):
    p=np.array(rows)
    # Cross sections go up the right side and across the top.
    for j,c in enumerate(paints):
        if c is None:continue
        k=len(m.p)
        for i,row in enumerate(p):
            for b in [j,j+1]:
                tangent=p[min(i+1,len(p)-1),b]-p[max(i-1,0),b]
                across=row[j+1]-row[j]
                if 1<=b<len(row)-1:
                    a=unit(row[b]-row[b-1])
                    d=unit(row[b+1]-row[b])
                    if a@d>.52:across=a+d
                m.point(row[b],unit(np.cross(across,tangent)),uv(c))
            if i:
                a=k+2*i
                m.quad(a-2,a-1,a+1,a)

def car(taxi,lod):
    name='taxi' if taxi else 'kei-car'
    suffix='-lod1' if lod else ''
    m,g,h,t=Mesh(),Mesh(),Mesh(),Mesh()
    W,B,R,A,T,D,F,E,H=(.8475,1.34,.30,.355,.70,.185,2.26,-2.43,1.42) if taxi else (.7375,1.23,.28,.33,.62,.155,1.73,-1.665,1.56)
    paint=1 if taxi else 2
    L,U=(-1.40,1.0) if taxi else (-1.55,1.08)
    rl,ru=(-.79,.30) if taxi else (-1.48,.46)
    def width(z):
        return W-(.048 if taxi else .072)*max(0,1-min(F-z,z-E)/.38)**2
    def waist(z):
        return np.interp(z,[E,E+.12,L,U,F-.12,F],[.80,.89,.91,.89,.82,.71] if taxi else [.69,.876,.896,.875,.735,.58])
    n=8 if lod else 28
    zs=sorted(set([E,E+.032,E+.096,F-.102,F-.044,F,L,U,0]+[i*B+j*(A+.015) for i in [-1,1] for j in [-1,1]]+[i*B+cos(a)*A for i in [-1,1] for a in np.linspace(0,pi,n+1)]))
    rows=[]
    for z in zs:
        w,y=width(z),waist(z)
        d=abs(abs(z)-B)
        low=R+sqrt(max(0,A*A-d*d)) if d<=A+1e-6 else .205
        side=[(w-.205,low),(w-.012,low),(w,low+.018),(w,y-.118),(w-.006,y-.082),(w-.009,y-.065),(w-.021,y-.024),(w-.056,y)]
        row=[V(x,h,z) for x,h in side]
        rows.append(row+[V(0,y+.014,z)]+[V(-x,h,z) for x,h in side[::-1]])
    cs=[4,paint,paint,paint,3,0 if taxi else paint,0 if taxi else paint]
    shell(m,rows,cs+[None,None]+cs[::-1])
    for i,(a,b) in enumerate(zip(rows,rows[1:])):
        if zs[i]>=L and zs[i+1]<=U:continue
        for j in [7,8]:m.face([a[j],a[j+1],b[j+1],b[j]],[uv(0 if taxi else paint)]*4)
    for ring in [rows[0][-2:0:-1],rows[-1][1:-1]]:
        m.face(ring,[uv(paint)]*len(ring))
    for z in [F,E]:
        rounded(m,V(0,.344,z),((width(z)-.008)*2,.246,.064),.035,paint,2)
    beam(m,V(0,.214,(F+E)/2),((W-.19)*2,.065,F-E-.06),4)
    for i in [-1,1]:
        for k in [-1,1]:
            z=k*B
            arc(m,V(i*(W-.015),R,z),A+.004,.015,paint,'yz',-pi/2,pi/2,n,5 if lod else 8)
            wheel=Mesh()
            key='wheel-'+('f' if k>0 else 'r')+('l' if i>0 else 'r')
            count=16 if lod else 44
            def axle(a,b,r,c):
                pipe(wheel,[V(a*i,0,0),V(b*i,0,0)],r,c,count)
            q=D*.5
            pipe(wheel,[V(i*x,0,0) for x in [-q,-q+.023,q-.023,q]],[R-.028,R,R,R-.028],4,count)
            axle(q-.004,q+.007,R*.715,3)
            if not lod:
                axle(q+.006,q+.009,R*.602,5)
                axle(q+.009,q+.022,R*.28,3)
                for j in range(12):
                    a=tau*j/12
                    v=V(0,cos(a),sin(a))*R
                    pipe(wheel,[V(i*(q+.016),0,0)+v*.24,V(i*(q+.011),0,0)+v*.61],[.026,.017],3,6)
                arc(wheel,V(i*(q+.008),0,0),R*.69,.009,13,'yz',count=32)
            items.setdefault(name+suffix,{})[key,0]=wheel
            links.append((name+suffix,name+'-'+key+suffix,name+'-'+key+suffix,[i*T,R,z]))
    a=W-.05
    b=W-(.135 if taxi else .084)
    floor=.886
    top=H-.079
    for i in [-1,1]:
        x=a*i
        p=[V(x,floor,L),V(x,floor,U),V(i*b,top,ru),V(i*b,top,rl)]
        g.face(p[::-1] if i>0 else p,[uv(6)]*4)
        for j in [1,2,3]:
            pipe(m,[p[j],p[(j+1)%4]],.038 if j!=3 else .065,0,8)
        pipe(m,[V(x,floor,-.138),V(i*b,top,-.138)],.042,4,6)
        pipe(m,[V(x,.903,L),V(x,.903,U)],.014,3)
        beam(m,V(i*(W-.014),.236,0),(.047,.044,(B-A)*1.97),3 if taxi else paint)
        if lod:
            pipe(m,[V(x,.94,.813),V(x+i*.132,1.006,.781)],.021,4,5)
            beam(m,V(x+i*.131,1.026,.775),(.172,.101,.079),0)
        if not lod:
            if taxi:
                for y,c,r in [(.711,3,.011),(.685,0,.008)]:
                    pipe(m,[V(i*(width(z)+.002),y,z) for z in [E+.17,E+.26,E+.39,F-.39,F-.26,F-.19]],r,c)
            pipe(m,[V(x,floor,-.764),V(i*b,top,-.764)],.015,3,6)
            for z in [-.848,-.138,.931]:
                end=max(.26,R+sqrt(max(0,A*A-(abs(z)-B)**2))+.02)
                pipe(m,[V(i*W,end,z),V(i*W,.77,z),V(i*(W-.013),.857,z)],.005,5,5)
            for z in [-.722,.017]:
                pipe(m,[V(x+i*.04,.744,z-.071),V(x+i*.077,.744,z-.053),V(x+i*.077,.744,z+.053),V(x+i*.04,.744,z+.071)],.013,3,8)
            pipe(m,[V(x,.94,.813),V(x+i*.132,1.006,.781)],.021,4)
            rounded(m,V(x+i*.131,1.026,.775),(.172,.101,.079),.035,0)
            rounded(m,V(x+i*.131,1.026,.734),(.145,.082,.012),.032,3)
    for i,Z,Y0 in [(1,U,ru),(-1,L,rl)]:
        p=[V(-a,floor,Z),V(a,floor,Z),V(b,top,Y0),V(-b,top,Y0)]
        g.face(p if i>0 else p[::-1],[uv(6)]*4)
        pipe(m,p[:2],.021,4)
    roof=[]
    for z in np.linspace(rl-.048,ru+.048,5 if lod else 16):
        f=abs((z-(rl+ru)/2)/((ru-rl)/2+.048))
        y=H-.025*f**4
        r=b-.034*f**6
        roof.append([V(r*x,y-d,z) for x,d in [(1,.082),(1.023,.048),(.985,.021),(.88,.01),(0,0),(-.88,.01),(-.985,.021),(-1.023,.048),(-1,.082)]])
    shell(m,roof,[0]*8)
    for ring in [roof[0][::-1],roof[-1]]:m.face(ring,[uv(0)]*len(ring))
    beam(m,V(0,top-.012,(ru+rl)/2),(b*2,.03,ru-rl+.08),10)
    for i in [-1,1]:
        x=i*.346
        for z in [.04,-.721]:
            beam(m,V(x,.535,z),(.536,.141,.438),11)
            beam(m,V(x,.792,z-.165),(.505,.55,.132),10,.042)
            if not lod:
                rounded(m,V(x,.816,z-.095),(.442,.462,.069),.081,14)
                for u in range(-2,3):
                    pipe(m,[V(x+.066*u,.643,z-.058),V(x+.066*u,.99,z-.058)],.004,10,5)
                rounded(m,V(x,1.133,z-.165),(.293,.161,.108),.058,14)
                for k in [-1,1]:
                    pipe(m,[V(x+.083*k,1,z-.165),V(x+.083*k,1.15,z-.165)],.01,3)
        if not lod:
            pipe(m,[V(i*.34,.92,U-.011),V(i*.34+.183,.964,U-.063)],.008,4)
            pipe(m,[V(i*.34-.175,.956,U-.047),V(i*.34+.265,.977,U-.082)],.01,4)
    beam(m,V(0,.808,U-.164),(a*1.92,.212,.313),5)
    if not lod:
        pipe(m,[V(-.346,.86,.781),V(-.346,.963,.522)],.039,4)
        arc(m,V(-.346,.963,.522),.167,.016,4)
        for u in [0,pi,1.5*pi]:pipe(m,[V(-.346,.963,.522),V(-.346+.166*cos(u),.963+.166*sin(u),.522)],.016,5)
        rounded(m,V(-.346,.95,.775),(.361,.144,.152),.058,4)
        rounded(m,V(0,top-.074,ru+.044),(.211,.074,.051),.021,5)
        pipe(m,[V(0,top,ru),V(0,top-.074,ru+.044)],.01,4)
    if taxi:
        beam(m,V(0,H+.032,.016),(.334,.069,.142),5)
        rounded(h,V(0,H+.14,.016),(.424,.18,.152),.052,7,2)
        if not lod:
            for side in [-1,1]:
                beam(m,V(0,H+.14,.016+side*.076),(.268,.061,.004),1)
    for i,z in [(1,F),(-1,E)]:
        end=(2.36 if taxi else 1.81) if i==1 else (-2.52 if taxi else -1.74)
        bumper=end-i*.023
        rounded(m,V(0,.383,bumper-i*.072),(W*2-.025,.141,.144),.047,3 if taxi else 0,2)
        if not lod:rounded(m,V(0,.383,bumper), (W*1.93,.046,.016),.016,4,2)
        beam(m,V(0,.404,end-i*.009),(.348,.184,.017),4)
        panel(m,V(0,.404,end),V(i*.327,0,0),V(0,.161,0),(0 if taxi else 2)+int(i<0))
    for i in [-1,1]:
        x=(.585 if taxi else .446)*i
        if taxi:
            rounded(m,V(x,.649,F+.012),(.381,.218,.058),.038,3,2)
            rounded(h,V(x,.649,F+.046),(.339,.163,.022),.026,7,2)
        else:
            pipe(m,[V(x,.585,F-.044),V(x,.585,F+.035)],.15,3,16)
            pipe(h,[V(x,.585,F+.035),V(x,.585,F+.054)],[.125,.106],7,16)
        rounded(t,V(x,.654,E-.018),(.326,.159,.049),.032,9,2)
        if not lod:
            rounded(m,V(x+i*.104,.654,E-.044),(.061,.126,.009),.013,8,2)
            rounded(m,V(x,.512,F+.016),(.095,.044,.039),.012,8,2)
        if not lod and not taxi:
            arc(m,V(x,.585,F+.047),.127,.007,3)
    w=.743 if taxi else .536
    rounded(m,V(0,.624,F+.024),(w,.214,.057),.033,4,2)
    for y in np.linspace(.545,.703,5):
        beam(m,V(0,y,F+.056),(w-.024,.012,.012),3,0)
    if not lod:
        for x in np.linspace(-w*.46,w*.46,13):beam(m,V(x,.623,F+.053),(.008,.184,.012),13,0)
    items[name+suffix].update({('body',0):m,('glass',1):g,('head',2):h,('tail',3):t})
for taxi in [True,False]:
    for lod in [False,True]:car(taxi,lod)
file=out/'cars.glb'
mat=material('enamel')
mat['pbrMetallicRoughness']['roughnessFactor']=.34
save(file,items,[mat,transparent('car-glass',.33),material('lamp-head',emissiveFactor=[.23,.19,.12]),material('lamp-tail',emissiveFactor=[.19,.012,.01])],[atlas])
pivot(file,links)
