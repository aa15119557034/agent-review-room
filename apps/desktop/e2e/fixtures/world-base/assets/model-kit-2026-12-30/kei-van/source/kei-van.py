from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'station-front/source'))
from modules import *
out=Path(__file__).resolve().parents[1]
import tempfile,subprocess,os
with tempfile.TemporaryDirectory() as tmp:
    dst=Path(tmp)/'shell.json'
    subprocess.run([os.environ.get('BLENDER','blender'),'-b','--factory-startup','-t','6','--python-exit-code','1','-P',str(Path(__file__).with_name('shell.py')),'--',str(dst)],check=True)
    palette,records=json.loads(dst.read_text())
swatches(0,' '.join('%02x%02x%02x'%tuple(rgb[:3]) for rgb in palette.values())+' e8b83d')
links=[]
for lod,suffix in enumerate(['','-lod1']):
    name='kei-van'+suffix
    parts=items[name]={}
    for level,line,col,group,verts,normals,faces in records:
        if level!=lod:continue
        index={'body':0,'glass':1,'lamp-head':2,'lamp-reverse':2,'lamp-turn':2,'lamp-tail':3}[group]
        key={119:'bumper-front',124:'bumper-rear'}.get(line,['body','glass','head','tail'][index])
        m=parts.setdefault((key,index),Mesh())
        for vs,ns,mat in faces:
            q=[V(*verts[j]) for j in vs]
            f=np.cross(q[1]-q[0],q[2]-q[0])
            if f@f<1e-20:continue
            c=list(palette).index('rubber' if mat else col)
            tri=[]
            for v,j in zip(q,ns):
                n=V(*normals[j])
                tri.append(m.point(v,unit(n if n@n>.1 else f),uv(c),.88 if v[1]<.55 else .98))
            m.f.append(tri)
    m=parts['body',0]
    for s in [-1,1]:
        for z in [-1.215,1.215]:
            wheel=Mesh()
            key='wheel-'+('f' if z>0 else 'r')+('l' if s>0 else 'r')
            def spin(profile,c,n):
                pipe(wheel,[V(x*s,0,0) for x,r in profile],[r for x,r in profile],c,n)
            n=16 if lod else 40
            spin([(-.0725,.25),(-.048,.285),(.048,.285),(.0725,.25)],4,n)
            spin([(.069,.175),(.078,.18),(.081,.151)],5,n)
            spin([(.08,.07),(.098,.053)],6,n//2)
            if not lod:
                for j in range(8):
                    a=(j+.5)*tau/8
                    p=V(s*.081,.127*sin(a),.127*cos(a))
                    pipe(wheel,[p,p+V(s*.003,0,0)],.0165,13,8)
                for j in range(4):
                    p=V(s*.094,.052*sin(j*pi/2),.052*cos(j*pi/2))
                    pipe(wheel,[p,p+V(s*.012,0,0)],.009,5,6)
            parts[key,0]=wheel
            links.append((name,'kei-van-'+key+suffix,'kei-van-'+key+suffix,[s*.632,.285,z]))
        # Sliding-door guide channel and inset grips
        for y,c,r in [(.889,3,.009),(.902,5,.005)]:
            pipe(m,[V(s*x,y,z) for x,z in [(.746,-.25),(.746,-.94),(.744,-1.27),(.739,-1.48)]],r,c,6 if lod else 10)
        for z in [.225,.43]:
            pipe(m,[V(s*.742,.957,z-.042),V(s*.76,.96,z-.031),V(s*.76,.96,z+.031),V(s*.742,.957,z+.042)],.009,5,6)
        for y,z in [(.483,1.783),(.748,-1.712)]:
            if s==1:rounded(m,V(0,y,z),(.33,.165,.006),.007,21,2)
    def seat(x,y,z,w,h,d,c):
        if lod:beam(m,V(x,y,z),(w,h,d),c,0)
        else:rounded(m,V(x,y,z),(w,h,d),min(.04,d*.34),c,3)
    seat(0,.66,-.21,1.07,.18,.45,7)
    seat(0,.97,-.41,1.08,.54,.13,7)
    for x in [-.31,.31]:
        seat(x,1.317,-.41,.237,.164,.101,8)
        if not lod:
            for dx in [-.064,.064]:pipe(m,[V(x+dx,1.22,-.41),V(x+dx,1.31,-.41)],.009,5,8)
            for dx in [-.14,0,.14]:seat(x+dx,.98,-.346,.032,.37,.02,8)
    seat(0,.831,-.59,1.305,.60,.04,9)
    for x in [-.61,.61]:seat(x,1.4,-.59,.038,.63,.038,5)
    for y in np.linspace(1.14,1.69,3 if lod else 7):
        pipe(m,[V(-.61,y,-.59),V(.61,y,-.59)],.011,5,6)
    seat(.195,.701,-1.15,.59,.34,.6,10)
    seat(-.337,.754,-1.14,.399,.448,.64,10)
    if not lod:
        for x,y in [(.195,.871),(-.337,.978)]:seat(x,y,-1.15,.055,.005,.60,11)
    assert sum(len(m.f) for m in parts.values())<=(8000 if lod else 40000)
m=Mesh()
for y,z,w,h,d in [(.569,.01,1.31,.57,3.29),(1.214,-.26,1.235,.909,2.4),(1.719,-.32,1.13,.137,1.98),(1.036,1.11,1.15,.36,.375)]:
    beam(m,V(0,y,z),(w,h,d),0,0)
for s in [-1,1]:
    for z in [-1.215,1.215]:pipe(m,[V(.57*s,.285,z),V(.69*s,.285,z)],.276,0,16)
items['kei-van-shadow']={('body',4):m}
file=out/'kei-van.glb'
mat=material('enamel')
mat['pbrMetallicRoughness']['roughnessFactor']=.31
save(file,items,[mat,transparent('car-glass',.26),material('lamp-head',emissiveFactor=[.23,.19,.12]),material('lamp-tail',emissiveFactor=[.19,.012,.01]),dict(name='shadow-only',alphaMode='OPAQUE')],[atlas])
pivot(file,links)
