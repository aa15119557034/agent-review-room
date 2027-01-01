from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'cars/source'))
from kit import *
out=Path(__file__).resolve().parents[1]
swatches(0,'39424f 545e6d 6e7784 293341 7d8890 4e5b5c 9b8363')
def box(x,y,z,w,h,d,c,b=0):
    beam(m,V(x,y,z),(w,h,d),c,b)
def barrel(x,y,z,r,h,L,c,front=False):
    u=V(1,0,0) if front else V(0,0,-1)
    d=V(0,0,1) if front else V(1,0,0)
    p=V(x,y,z)
    n=6 if lod else 24
    rings=[]
    for l in [-L/2,L/2]:
        row=[]
        for sign in [1,-1]:
            for a in np.linspace(-pi/2*sign,pi/2*sign,n+1):
                normal=unit(u*sin(a)*h+Y*cos(a)*r)*sign
                offset=u*sin(a)*r+Y*cos(a)*h
                q=p+d*l+offset*(1 if sign==1 else .76)
                row.append(m.point(q,normal,uv(c if sign==1 else 3)))
        rings.append(row)
    a,b=rings
    for i in range(len(a)):m.quad(a[i-1],b[i-1],b[i],a[i])
    if not front and abs(L-.30)<1e-6:return
    for j,row in enumerate(rings):
        for i in range(n):
            m.quad(*([row[i],row[i+1],row[-i-2],row[-i-1]][::1 if j==0 else -1]))
def wave(x):
    a=tau*x/.30
    return .045+.026*cos(a)+.006*sin(2*a)
def tiled(width,rows):
    count=round(width/.3)*(4 if lod and rows==4 else 5 if lod else 21)
    grid=np.linspace(-width/2,width/2,count+1)
    for j in range(rows):
        z=j*.25-rows*.125
        path=[(0,0),(.245,.021),(.25,0)] if lod else [(0,0),(.237,.021),(.245,.019),(.25,0)]
        for k in range(1,len(path)):
            strip=[]
            for dz,dy in path[k-1:k+1]:
                row=[]
                for x in grid:
                    a=tau*(x)/.30
                    slope=(.026*sin(a)-.012*cos(2*a))*tau/.30
                    normal=unit(V(slope,1,(-.09 if k==1 else 2)))
                    row.append(m.point(V(x,wave(x)+dy,z+dz),normal,uv(1 if k==1 else 0)))
                strip.append(row)
            a,b=strip
            for i in range(count):m.quad(a[i],b[i],b[i+1],a[i+1])
            for idx in [0,-1]:
                left,right=m.p[a[idx]],m.p[b[idx]]
                points=[left,right,V(right[0],0,right[2]),V(left[0],0,left[2])]
                m.face(points if idx==-1 else points[::-1],[uv(3)]*4)
        m.face([V(-width/2,0,z),V(width/2,0,z),V(width/2,0,z+.25),V(-width/2,0,z+.25)],[uv(3)]*4)
    for x0,x1 in zip(grid,grid[1:]):
        for sign in [-1,1]:
            path=[V(x0,0,.125*rows*sign),V(x1,0,.125*rows*sign),V(x1,wave(x1),.125*rows*sign),V(x0,wave(x0),.125*rows*sign)]
            m.face(path if sign>0 else path[::-1],[uv(0)]*4)
    if rows==1:
        for x in [-.30,0,.30]:
            pipe(m,[V(x,.042,.122),V(x,.042,.149)],.033,1,12 if lod else 32)
            if not lod:arc(m,V(x,.042,.151),.024,.003,2,count=24,k=4)
for lod in [False,True]:
    suffix='-lod1' if lod else ''
    m=Mesh()
    box(0,-.035,-.104,.90,.025,.277,3)
    for x in [-.30,0,.30]:
        previous=[]
        for dx in np.linspace(-.5,.5,5 if lod else 17):
            row=[]
            for dy,dz in [(.014,.021),(.014,-.241),(-.014,-.241),(-.014,.021)]:
                q=V(x+dx*.296,.012+.027*cos(tau*dx)+dy,dz)
                row.append(m.point(q,unit(V(.573*sin(tau*dx),1,0))*np.sign(dy),uv(1)))
            if previous:
                for k in range(4):m.quad(previous[k-1],row[k-1],row[k],previous[k])
            else:m.quad(*row[::-1])
            previous=row
        m.quad(*row)
        if not lod:
            box(x,-.033,.022,.289,.028,.023,2,.006)
        barrel(x,.026,-.077,.069,.065,.332,1,True)
        pipe(m,[V(x,.032,.079),V(x,.032,.099)],.065,0,10 if lod else 32)
        if not lod:
            arc(m,V(x,.032,.10),.052,.005,2,count=28)
            pipe(m,[V(x,.032,.098),V(x,.032,.106)],.023,1,24)
    pack('eave-tile-temple'+suffix,m)
    m=Mesh()
    tiled(.90,1)
    pack('eave-tile'+suffix,m)
    m=Mesh()
    tiled(1.20,4)
    pack('roof-field'+suffix,m)
    m=Mesh()
    for y,d,c in [(.024,.28,0),(.072,.239,2),(.117,.193,0)]:
        box(0,y,0,.9,.044,d,c)
    for x in [-.30,0,.30]:
        barrel(x,.134,0,.107,.085,.30,1)
        if not lod:barrel(x+.122,.134,0,.115,.094,.032,2)
    pack('ridge-tile'+suffix,m)
    m=Mesh()
    rounded(m,V(0,0,.048),(.396,.246,.096),.054,0,2 if lod else 6)
    pipe(m,[V(0,.069,0),V(0,.069,.112)],.131,1,16 if lod else 48)
    arc(m,V(0,.069,.114),.108,.012,2,count=14 if lod else 40,k=4 if lod else 8)
    for s in [-1,1]:
        arc(m,V(s*.128,-.044,.099),.046,.013,2,start=-pi/2,end=pi*1.36,count=10 if lod else 26,k=4 if lod else 8)
    for i in range(5):
        a=tau*i/5+pi/2
        beam(m,V(.054*cos(a),.069+.054*sin(a),.12),(.069,.032,.022),4,0 if lod else .009,a)
    pipe(m,[V(0,.069,.112),V(0,.069,.131)],.023,2,8 if lod else 24)
    if not lod:
        for j in range(10):
            a=tau*j/10
            pipe(m,[V(.086*cos(a),.069+.086*sin(a),.109),V(.086*cos(a),.069+.086*sin(a),.121)],.006,4,10)
    pack('ridge-end'+suffix,m)
    m=Mesh()
    box(0,.02,0,.9,.04,.20,0)
    for x in [-.3,0,.3]:
        box(x,-.018,.088,.293,.103,.031,1,.006)
        barrel(x,.04,.016,.068,.054,.30,1)
        if not lod:barrel(x-.124,.04,.016,.078,.062,.031,2)
    pack('gable-edge'+suffix,m)
    m=Mesh()
    for s in [-1,1]:
        first=len(m.p)
        box(0,0,0,.9,.012,.169,5)
        for k in range(first,len(m.p)):
            p=m.p[k]
            m.p[k]=p+V(0,.032+s*p[2]*.38,s*.0845)
            n=m.n[k]
            m.n[k]=unit(n-V(0,0,n[1]*s*.38))
        box(0,.081,s*.169,.9,.044,.013,1)
    pipe(m,[V(-.45,.008,0),V(.45,.008,0)],.012,0,8 if lod else 20)
    pack('roof-valley'+suffix,m)
    m=Mesh()
    for x in [-.30,0,.30]:
        box(x,.007,0,.055,.014,.282,5,.004)
        box(x,.061,.074,.049,.11,.025,5)
        if not lod:
            for z in [-.086,.026]:lathe(m,x,z,[(.013,.012),(.024,.012)],2,8)
    pipe(m,[V(-.45,.113,.074),V(.45,.113,.074)],.022,1,10 if lod else 32)
    if not lod:
        for x in [-.30,0,.30]:pipe(m,[V(x,.013,-.036),V(x,.105,.074)],.012,5,12)
    pack('snow-guard'+suffix,m)
save(out/'roof-parts.glb',items,[material('roof-ceramic')],[atlas])
