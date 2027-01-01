from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'shrine/source'))
from craft import *
def swatches(i,s):
    for k,c in enumerate(s.split(),i):
        x,y=k%8*256,k//8*256
        draw.rectangle((x,y,x+255,y+255),'#'+c)
swatches(0,'694832 935636 c47850 355b63 e0c99c 443129 34583c 47744a 619451 94ad58 263f35 365e4b 517759 c14836 e06840 962f34 f9b9a0 e45c70 fff1cc f5b737 754e38 b58054 293837 56453b')
def D(a):return V(cos(a),0,sin(a))
def leaf(m,p,a,l,w,h,c,arch=.3):
    d=D(a)*l
    u=D(a+pi/2)*w
    q=p+d*.48+Y*(h*.53+arch*l)
    b=p+d+Y*h
    # Closed folded blade with separate upper and lower ridges.
    ring=[p,q+u,b,q-u]
    for side in [1,-1]:
        center=q+Y*w*(.29 if side==1 else .12)
        for j in range(4):
            m.face([center,ring[j],ring[(j+side)%4]],[uv(c)]*3,.97 if side==1 else .78,[.5,[0,.5,1,.5][j],[0,.5,1,.5][(j+side)%4]])
def bloom(m,p,r,c):
    for j in range(6):leaf(m,p,j*tau/6,r,r*.35,r*.33,c,-.09)
    lathe(m,p[0],p[2],[(p[1],r*.32),(p[1]+r*.27,r*.18)],19,6)
def plant(tag,m,f):
    items[tag]={('body',0):m,('leaves',1):f}
def write(path):
    save(path,items,[material('ceramic-wood'),material('leaf-blade')],[atlas])
