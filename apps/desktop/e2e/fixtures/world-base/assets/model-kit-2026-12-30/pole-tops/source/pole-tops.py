from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'station-front/source'))
from modules import *
out=Path(__file__).resolve().parents[1]
links=[]
swatches(16,'9ba6a0 82908b d1dbd5 76503c adb7bf 90704c')
def make(tag,lod):
    p=Part(tag,lod)
    b,t=p.box,p.pipe
    points=[]
    whole=tag.startswith('pole-top')
    def unitpart(key,x,y,z):
        def wire(a,h,d):
            points.append([x+a,y+h,z+d])
        def box(a,h,d,w,H,D,c=3,level=2):
            b(x+a,y+h,z+d,w,H,D,c,level,0 if whole or level==0 else .003)
        def tube(path,r,c=4,k=12,level=1):
            if c in (4,6) and len(path) in (3,4,5) and not lod:
                for _ in range(2):
                    path=[path[0]]+[tuple((1-f)*np.array(l)+f*np.array(rp)) for l,rp in zip(path,path[1:]) for f in (.25,.75)]+[path[-1]]
            t([(x+a,y+h,z+d) for a,h,d in path],r,c,level,k)
        def cyl(a,h,d,r,H,c=3,k=16,level=1):
            tube([(a,h,d),(a,h+H,d)],r,c,k,level)
        def disc(a,h,d,r,H,c):
            tube([(a,h,d),(a,h+H,d)],[r,r*.56],c,10 if whole else 16)
        if key=='transformer':
            cyl(0,0,0,.231,1.02,16,32,2)
            for h in [.014,.113,.83,.986]:cyl(0,h,0,.249,.031,3,24)
            cyl(0,1.017,0,.258,.028,17,32)
            for i in range(24):
                a=tau*i/24
                tube([(.272*cos(a),.177,.272*sin(a)),(.272*cos(a),.789,.272*sin(a))],.023,17,6,0)
                for h in [.187,.782]:box(.243*cos(a),h,.243*sin(a),.064,.037,.059,17,0)
            for s in [-1,1]:
                a=.13*s
                cyl(a,1.04,0,.037,.166,18,12)
                for h in [1.07,1.114,1.158]:disc(a,h,0,.057,.022,18)
                cyl(a,1.205,0,.021,.06,21,10)
                wire(a,1.265,0)
                box(-.27,.35,.118*s,.073,.51,.051,3)
            for h in [.042,.59]:
                box(-.19,h,0,.68,.095,.16,3)
                tube([(-.43,h-.21,0),(-.085,h-.045,0)],.024,3)
            box(0,.45,.302,.146,.095,.015,20,0)
        elif key=='crossarm':
            box(0,0,0,2.1,.097,.095,3)
            box(0,.042,0,2.102,.016,.134,27,1)
            for s in [-1,1]:
                tube([(0,-.45,-.068),(.72*s,0,.002)],.019,3,10)
                for a in [.42*s,.91*s]:
                    cyl(a,.048,0,.038,.023,27,8)
                    wire(a,.071,0)
                    tube([(a,0,.045),(a,0,.067)],.024,20,6,0)
            box(0,-.43,-.064,.16,.082,.11,3)
        elif key.startswith('insulator') or key=='arrester':
            i=['insulator-a','insulator-b','insulator-c','arrester'].index(key)
            height=[.304,.304,.304,.403][i]
            count=[4,3,5,7][i]
            cyl(0,0,0,.027,height,4,12,2)
            cyl(0,.054,0,.034,height-.112,18 if i!=2 else 19,12)
            for j in range(count):
                r=[.071,.085,.061,.065][i]*(.82 if j%2 and i==3 else 1)
                disc(0,.082+j*(height-.136)/count,0,r,.028,18 if i!=2 else 19)
            cyl(0,height-.033,0,.038,.032,3,10)
            wire(0,height-.019,0)
            if i==3:
                wire(0,0,0)
                box(-.1,0,0,.235,.036,.073,3)
        elif key=='cutout':
            box(0,0,0,.054,.467,.064,3)
            for s in [-1,1]:
                box(0,.201*s,.101,.065,.047,.264,21)
                tube([(0,.162*s,0),(0,.162*s,.162)],.035,18)
                for j in range(3):
                    tube([(0,.162*s,.035+.04*j),(0,.162*s,.054+.04*j)],[.063,.041],18)
                wire(0,.201*s,.226)
            tube([(0,-.203,.191),(0,.206,.244)],.024,19,16,2)
            tube([(0,.18,.231)]+[(.04*sin(a),.13+.04*cos(a),.288) for a in np.linspace(0,tau,17)],.007,21,6,0)
        elif key=='junction':
            box(0,0,0,.32,.42,.183,17)
            box(0,0,.096,.337,.434,.023,20,1)
            box(0,.031,.113,.173,.078,.013,1,1)
            for s in [-1,1]:
                for h in [-.17,.17]:tube([(.127*s,h,.11),(.127*s,h,.125)],.014,3,6)
                cyl(.09*s,-.271,0,.029,.067,4)
                wire(.09*s,-.271,0)
                box(0,.128*s,-.117,.26,.039,.058,3)
        elif key=='cable-loop':
            box(0,.242,0,.53,.045,.071,3)
            if lod==2:
                for a in np.arange(12)*tau/12:
                    tube([(.218*cos(q),.218*sin(q),.069) for q in [a,a+tau/12]],.018,4,6,2)
            for j in range(3):
                r=.202+.014*j
                tube([(r*cos(a),r*sin(a),.061+.008*j) for a in np.linspace(0,tau,33 if not lod else 17)],.009,6,7)
            for s in [-1,1]:
                box(.124*s,.215,.041,.027,.117,.127,4)
                box(.207*s,0,.073,.087,.024,.043,4,1)
                tube([(.1*s,-.186,.066),(.247*s,-.154,.04),(.32*s,.008,.02)],.009,6,8)
                wire(.32*s,.008,.02)
        elif key=='service-clamp':
            box(0,0,0,.15,.046,.044,4)
            for s in [-1,1]:
                box(0,0,.025*s,.135,.032,.009,27,1)
                cyl(.048*s,-.033,0,.012,.066,20,6)
            tube([(.055,0,0),(.134,.04,0),(.18,.027,0),(.191,0,0),(.18,-.027,0),(.134,-.04,0),(.055,0,0)],.008,3,8)
            wire(-.075,0,0)
            wire(.191,0,0)
    if whole:
        a=tag.endswith('a')
        for h in [7.82,8.58]:
            for s in [-1,1]:
                for dx in [.42,.91]:
                    unitpart('insulator-'+('a' if a else 'b' if dx>.5 else 'c'),dx*s,h,.148)
        for h in [7.82,8.58]:unitpart('crossarm',0,h,.148)
        if a:
            unitpart('transformer',.44,5.45,0)
            for s in [-1,1]:
                unitpart('cutout',s*.31,7.16,.19)
                b(.16*s,7.16,.17,.33,.043,.051,3)
                t([(.44+.13*s,6.715,0),(.44+.13*s,6.823,.21),(.31*s,6.959,.416)],.012,4,1,8)
        else:
            unitpart('junction',0,5.68,.224)
            unitpart('cable-loop',0,6.31,.167)
            for s in [-1,1]:
                unitpart('arrester',s*.24,7.126,.08)
                unitpart('service-clamp',s*.18,5.209,.15)
            b(0,7.126,.08,.52,.036,.095,3)
        for s in [-1,1]:
            t([(s*.42,8.105,.148),(s*.47,8.05,.28),(s*.49,7.68,.44),
               (s*.4,7.55,.44),(s*.31,7.361,.416)] if a else
              [(s*.42,8.105,.148),(s*.47,8.05,.25),(s*.4,7.71,.31),(s*.24,7.51,.08)],.011,4,1,10)
        if not a:
            b(0,5.209,.111,.42,.042,.065,3)
            b(0,6.552,.111,.276,.061,.096,3)
            for s in [-1,1]:
                t([(.09*s,5.409,.224),(.129*s,5.312,.239),(.24*s,5.199,.161)],.009,6)
        if not a:
            for s in [-1,1]:
                t([(.32*s,6.318,.187),(.356*s,6.188,.215),(.288*s,5.879,.264),(.14*s,5.787,.267)],.01,6,1,10)
        for h in [5.42,6.04,7.1,7.82,8.58]:
            t([(0,h-.042,0),(0,h+.042,0)],.126,3,1,20)
    else:unitpart(tag,0,0,0)
    p.finish()
    root=tag+['','-lod1','-shadow'][lod]
    if lod!=2:
        for j,xyz in enumerate(points,1):links.append((root,None,'wire-'+str(j),xyz))
    assert len(p.meshes[0].f)<=(15000 if whole else 3000),(root,len(p.meshes[0].f))
for tag in ['transformer','crossarm','insulator-a','insulator-b','insulator-c','arrester','cutout','junction','cable-loop','service-clamp','pole-top-a','pole-top-b']:
    for lod in range(3):make(tag,lod)
file=out/'pole-tops.glb'
export(file)
pivot(file,links)
