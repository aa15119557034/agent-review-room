from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'cars/source'))
from kit import *
out=Path(__file__).resolve().parents[1]
swatches(0,'76432c 9e5531 c47433 e0994c f6cb7a f8e7ba fff6e5 9e4e54 e08087 f6bcc6 75904d 557343 376053 a7c681 b64845 5a3734 426171 85999f d7d6bf f3ad42 b79cd3')
def D(a):return V(cos(a),0,sin(a))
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

def ball(p,r,c,n=14,h=7):
    rows=[]
    for a in np.linspace(-pi/2+.02,pi/2-.02,h):
        row=[]
        for b in np.arange(n)*tau/n:
            normal=D(b)*cos(a)+Y*sin(a)
            row.append(m.point(p+normal*r,unit(normal/r),uv(c),.87+.12*sin(a)))
        if rows:
            prev=rows[-1]
            for j in range(n):m.quad(prev[j-1],row[j-1],row[j],prev[j])
        rows.append(row)
    for row in [rows[0],rows[-1][::-1]]:
        for j in range(2,n):m.f.append((row[0],row[j-1],row[j]))
def tray(w,d,c,slot):
    beam(m,Y*.006,(w,.012,d),c,.009)
    beam(m,Y*.013,(w-.022,.003,d-.022),6)
    for s in [-1,1]:
        beam(m,V(0,.021,s*(d-.009)/2),(w,.028,.01),c)
        beam(m,V(s*(w-.01)/2,.021,0),(.01,.028,d-.016),c)
    beam(m,V(w*.31,.033,d*.5+.004),(.054,.054,.006),5)
    panel(m,V(w*.31,.033,d*.5+.0072),V(.049,0,0),Y*.049,slot)
for i in range(2):
    m=Mesh()
    tray(.46,.27,0,i)
    for k in range(6):
        x,z=(k%3-1)*.14,(k//3-.5)*.117
        if i==0:
            ball(V(x,.047,z),V(.06,.037,.049),3,24,10)
            for j in [-1,0,1]:
                pts=[]
                for u in np.linspace(-1,1,8):
                    a,b=j*.39+u*.17,.64*u
                    pts.append(V(x+a*.06,.047+.037*sqrt(1-a*a-b*b),z+b*.049))
                pipe(m,pts,.003,5,4)
        else:
            path=[V(x+.057*sin(a),.021+.023*cos(a*.77),z+.039*cos(a)-.013) for a in np.linspace(-1.91,1.91,17)]
            pipe(m,path,[.005+.023*sin(pi*j/16)**.68 for j in range(17)],2,12)
            for j in [4,6,8,10,12]:
                t=.007+.023*sin(pi*j/16)**.68
                pipe(m,[(path[j-1]+path[j])*.5,path[j],(path[j]+path[j+1])*.5],[t-.004,t,t-.005],3,13)
    pack('bread-tray-'+'ab'[i],m)
for i in range(2):
    m=Mesh()
    tray(.46+.04*i,.27,15,2+i)
    if not i:
        for j in range(12):
            p=V((j%4-1.5)*.104,.039,(j//4-1)*.076)
            ball(p,V(.034,.024,.027),9 if j%2 else 6,18,8)
            if j%2:
                curved(m,p+V(-.043,-.022,0),0,.086,.028,.004,11,.47)
                pipe(m,[p+V(-.04,-.016,0),p+Y*.02,p+V(.044,-.015,0)],.001,10,5)
            else:lathe(m,p[0],p[2],[(.015,.029),(.023,.038),(.025,.035)],5,16)
    else:
        for j in range(10):
            p=V((j%2-.5)*.215,.032,(j//2-2)*.047)
            pipe(m,[p+V(-.092,0,0),p+V(.083,0,0)],.0022,4,6)
            for k,c in enumerate([10,6,9]):ball(p+V(.034*k-.017,0,0),V(.017,.0165,.017),c,12,6)
    pack('wagashi-tray-'+'ab'[i],m)
m=Mesh()
tray(.58,.17,16,4)
for i in range(5):
    x=(i-2)*.109
    y=.015
    for c,h in [(3,.022),(6,.007),(4,.02),(6,.012)]:
        beam(m,V(x,y+h*.5,0),(.09,h,.109),c,.008)
        y+=h
    for k in range(6):
        p=V(x+.03*cos(k*tau/6),y+.007,.039*sin(k*tau/6))
        ball(p,V(.012,.01,.012),6,9,4)
    ball(V(x,y+.014,0),V(.017,.019,.016),[14,7,10,14,15][i],16,7)
pack('cake-case-row',m)
for t in range(3):
    m,f=Mesh(),Mesh()
    lathe(m,0,0,[(0,.088),(.24,.118),(.243,.125),(.252,.125),(.252,.115),(.2,.107)],16+t,32)
    for j in range(11):
        a=j*2.4+t*.8
        p=D(a)*.057+Y*.195
        q=D(a)*(.046+.014*j)+Y*(.623-.014*j+.024*sin(3*j))
        pipe(m,[p,q],[.004,.003],11,7)
        for k in range(8):
            curved(f,p+(q-p)*(.24+.086*k),a+k*2.4,.089,.021,.034,10+k%3,.16)
        n=[13,8,16][t]
        for k in range(n):
            b=k*tau/n
            curved(f,q,b,[.059,.037,.05][t],[.016,.022,.011][t],[.019,.051,.023][t]+.007*sin(k),[[6,19],[8,9],[20,6]][t][j%2],-.06)
        ball(q+Y*.009,V(.016,.014,.016),15 if t==0 else 19,10,5)
    items['flower-bucket-'+'abc'[t]]={('body',0):m,('leaves',1):f}
m=Mesh()
y=0
for i,c in enumerate([16,7,12,4,15,17,11]):
    h=.015+.004*(i%4)
    x=.009*sin(i*5)
    w=.204-i*.006
    beam(m,V(x,y+h/2,0),(w-.006,h-.003,.111),5)
    for dy in [.001,h-.001]:beam(m,V(x,y+dy,0),(w,.002,.115),c)
    beam(m,V(x,y+h/2,.056),(w,h,.004),c)
    for s in [-1,1]:beam(m,V(x+s*w*.41,y+h/2,.058),(.003,h*.93,.001),4,0)
    for j in range(3):
        beam(m,V(x,y+h*(j+1)/4,-.0556),(w-.008,.00047,.0006),18,0)
    y+=h
pack('book-stack',m)
m=Mesh()
tray(.46,.27,0,5)
first=len(m.p)
lathe(m,-.041,-.041,[(.015,.048),(.028,.065),(.074,.083),(.12,.073),(.142,.05),(.148,.055),(.152,.047),(.158,.018),(.172,.013)],12,36)
for k in range(first,len(m.p)):
    p,n=m.p[k],m.n[k]
    radial=unit(V(p[0]+.041,0,p[2]+.041))
    if abs(n[1])<.999:
        m.n[k]=radial*np.sign(radial@n)*sqrt(1-n[1]**2)+Y*n[1]
arc(m,V(-.041,.148,-.041),.053,.003,4,'xz',count=36)
pipe(m,[V(.015,.066,-.041),V(.062,.099,-.041),V(.086,.139,-.041),V(.112,.144,-.041)],[.027,.016,.012,.014],12,20)
arc(m,V(-.104,.084,-.041),.047,.012,12,start=pi/2,end=pi*1.5,count=24,k=12)
for x in [-.136,-.026,.084]:
    lathe(m,x,.076,[(.015,.024),(.021,.029),(.067,.041),(.071,.039),(.071,.035),(.06,.034)],[6,6,16,16,6,1],24)
for x in [-.136,-.026,.084]:
    arc(m,V(x,.026,.076),.031,.0017,16,'xz',count=24,k=5)
arc(m,V(-.041,.049,-.041),.075,.0028,4,'xz',count=36)
pipe(m,[V(.112,.144,-.041),V(.113,.1442,-.041)],.01,15,20)
for x in [-.136,-.026,.084]:lathe(m,x,.076,[(.0602,.033),(.062,.034)],1,24)
pack('tea-set',m)
save(out/'shop-goods.glb',items,[material('display'),material('petal-leaf')],[atlas])
