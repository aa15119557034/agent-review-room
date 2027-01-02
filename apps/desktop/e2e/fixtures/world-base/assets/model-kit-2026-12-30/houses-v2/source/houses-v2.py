from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'station-front/source'))
from modules import *
out=Path(__file__).resolve().parents[1]
spec=[
 ('house-green',8.2058,7.2147,.429,.5551,.45,16,0),
 ('house-row-a',4.8644,7.0292,.5306,.6366,.45,18,1),
 ('house-row-b',8.7508,7.0158,.4304,.624,.45,5,24),
 ('house-row-c',7.5601,6.8479,.5208,.578,.53,4,13)]
swatches(16,'4d6457 779080 4a5f55')
def rotate(p,start,k):
    for m,i in zip(p.meshes,start):
        for arr in (m.p,m.n):
            for j in range(i,len(arr)):
                x,y,z=arr[j]
                arr[j]=[V(x,y,z),V(z,y,-x),V(-x,y,-z),V(-z,y,x)][k]

def face(p,pts,c):
    p.meshes[0].face([V(*q) for q in pts],[uv(c)]*len(pts))
def roof(p,L,Z,H,pitch,c):
    # B27 closed roof slab, clipped tile channels and three stacked ridge courses.
    run=min(L,Z)
    u=L-run
    top=H+run*pitch
    a=[(-L,H,Z),(L,H,Z),(u,top,Z-run)]
    if u>0:a.append((-u,top,Z-run))
    b=[(x,y-.2,z) for x,y,z in a]
    face(p,a,c)
    face(p,b[::-1],0)
    for j in range(len(a)):face(p,[a[j-1],b[j-1],b[j],a[j]],c)
    if p.lod==2:return
    p.box(0,H-.125,Z+.016,L*2,.174,.055,10,1)
    p.pipe([(-L,H-.149,Z+.08),(L,H-.149,Z+.08)],.061,3)
    p.pipe([(-L,H+.077,Z),(-u,top+.077,Z-run)],.112,c,1,16)
    if u>0 and k<2:
        for y,d,col in [(.024,.28,c),(.072,.239,3),(.117,.193,c)]:
            p.box(0,top+y,Z-run,2*u,.044,d,col,1)
        p.pipe([(-u,top+.134,Z-run),(u,top+.134,Z-run)],.092,c,1,20)
        for x in np.arange(-u+.15,u,.3):
            p.pipe([(x-.016,top+.134,Z-run),(x+.016,top+.134,Z-run)],.102,3,0)
    if p.lod:return
    def tile(x,d):
        a=tau*x/.30
        return (x,H+pitch*d+.045+.026*cos(a)+.006*sin(2*a),Z-d)
    xs=np.unique(np.round(np.r_[np.arange(-L,L,.0375),-u,u,L],7))
    for x,r in zip(xs,xs[1:]):
        d=min(run,L-abs(x))
        e=min(run,L-abs(r))
        pts=[tile(x,0),tile(r,0)]
        if e>1e-6:pts.append(tile(r,e))
        if d>1e-6:pts.append(tile(x,d))
        face(p,pts,c)
        face(p,[(x,H-.034,Z),(r,H-.034,Z),tile(r,0),tile(x,0)],c)
    for d in np.arange(.25,run-.05,.25):
        p.box(0,H+pitch*d+.048,Z-d,2*(L-d),.053,.025,c,0,0)
    for x in np.arange(-L+.14,L,.45):
        p.box(x,H-.208,Z-.21,.077,.094,.45,11,0)
        p.box(x,H-.154,Z+.068,.026,.14,.16,3,0)

def side(p,k,w,z,fy,col,variant):
    b,t=p.box,p.pipe
    h=fy+5.7
    b(0,fy/2,z-.09,w,fy,.18,2)
    for i in range(2):
        y=fy+2.85*i
        c=col if i else [1,24,0,11][variant]
        centers=[0] if w<5.6 and (i or k) else [-w*.247,w*.247]
        edge=-w/2
        for j,x in enumerate(centers):
            door=not (i or k or j)
            width=1.07 if door else min(w*.32,[1.76,1.28,1.53,1.36][(k+i+variant)%4])
            l,r=x-width/2,x+width/2
            bot=.02 if door else (.69 if k==0 else .88)
            end=2.18
            mid=y+(bot+end)/2
            b((edge+l)/2,y+1.425,z-.09,l-edge,2.85,.18,c,2,0)
            b(x,y+bot/2,z-.09,width,bot,.18,c,2,0)
            b(x,y+(end+2.85)/2,z-.09,width,2.85-end,.18,c,2,0)
            edge=r
            if door:
                b(x,mid,z-.108,width,end-bot,.074,10)
                b(x,(fy-.08)/2,z+.36,1.52,fy-.08,.76,24)
                b(x,(fy-.08)/4,z+.88,1.62,(fy-.08)/2,.36,2)
                for n in range(9):b(l+.073+.115*n,mid,z-.06,.103,2.06,.028,11,0)
                t([(r-.14,y+.76,z-.023),(r-.14,y+1.31,z-.023)],.019)
                for dx in [-.59,.59]:
                    t([(x+dx,y+2.04,z),(x+dx,y+2.39,z+.62)],.03)
                b(x,y+2.41,z+.437,1.83,.132,.9,5)
                b(x,y+2.347,z+.47,1.76,.04,.79,12,1)
                b(x+.81,y+1.42,z+.04,.148,.217,.085,4,1)
                b(x+.81,y+1.46,z+.085,.073,.066,.015,7,0)
                continue
            if p.lod==2:continue
            p.pane(x,mid,z-.103,width,end-bot,23,.065)
            b(x,mid,z-.077,.043,end-bot,.061,3,1)
            b(x,y+bot,z-.01,width+.16,.063,.308,27,1)
            b(x,mid,z-.252,width,end-bot,.02,26,1)
            for s in [-1,1]:
                n=5 if not p.lod else 1
                span=width*(.26+.067*((k+j+i+variant)%4))/n
                for q in range(n):
                    b(x+s*(width/2-span*(q+.5)),mid,z-.18+.018*(q%2),span,end-bot-.034,.035,15 if q%2 else 0,1,0)
            if k==2 and not i or (variant==2 and i and not k):
                b(x,y+end+.08,z+.084,width+.24,.16,.188,3,1)
                for q in range(4 if variant!=2 else 8):
                    b(x,y+end-(q+.5)*(end-bot)/14,z+.141,width+.12,(end-bot)/15,.042,27,0,0)
            if k==0 and i:
                b(x,y+.57,z+.155,width+.3,.114,.405,23,1)
                b(x,y+1.14,z+.33,width+.29,.052,.065,10,1)
                for xx in np.linspace(l-.1,r+.1,14):b(xx,y+.85,z+.33,.029,.56,.03,3,0,0)
        b((edge+w/2)/2,y+1.425,z-.09,w/2-edge,2.85,.18,c,2,0)
        if k!=0 or i==0:
            for q in range(10):
                b(-w/2+.083+.112*q,y+1.41,z+.018,.108,2.73,.042,10+q%2,0,0)
    for y in [fy+.03,fy+2.79,fy+2.89,h-.075]:b(0,y,z+.032,w,.078,.082,23,1)
    b(w/2-.047,h/2,z+.025,.104,h,.11,10,1)
    x=w/2-.21
    t([(x,.12,z+.095),(x,h-.7,z+.095),(x,h-.47,z+.23),(x,h-.35,z+over+.08),(x,h+.20-over*pitch-.15,z+over+.08)],.045,3,1,16)
    for y in [.33,2.11,3.4,5.23]:b(x,y,z+.08,.112,.049,.18,2,0)
    # B26 rectangular hood with seven pitched louvers
    for y in [fy+2.4,fy+5.25]:
        b(.22,y,z+.058,.18,.18,.116,3,1)
        for j in range(7):
            b(.22,y+.019*(j-3),z+.119,.154,.008,.026,27,0,0)
    if k==1:
        t([(-.14,.04,z+.07),(-.14,2.1,z+.07),(.22,2.38,z+.07)],.021,3)
        b(-.14,1.29,z+.08,.32,.46,.17,27,1)
        b(-.14,1.38,z+.18,.20,.11,.03,4,0)

for variant,(key,w,d,pitch,over,fy,c,col) in enumerate(spec):
    for lod in range(3):
        p=Part(key,lod)
        for k in range(4):
            start=[len(m.p) for m in p.meshes]
            a,b=(w,d) if k%2==0 else (d,w)
            side(p,k,a,b/2,fy,col,variant)
            roof(p,a/2+over,b/2+over,fy+5.9-over*pitch,pitch,c)
            rotate(p,start,k)
        p.finish()
export(out/'houses-v2.glb')
