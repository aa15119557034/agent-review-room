from pathlib import Path
import sys, random
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'sakura/source'))
from geometry import *
out = Path(__file__).resolve().parents[1]

def box(m,p,size,uv,bevel=0,angle=0):
    """Chamfered rectangular profile extruded along Y. Optional local Z rotation."""
    x,y,z=np.array(size)*.5
    b=min(bevel,x*.8,z*.8)
    ring=[(-x+b,-z),(x-b,-z),(x,-z+b),(x,z-b),(x-b,z),(-x+b,z),(-x,z-b),(-x,-z+b)] if b else [(-x,-z),(x,-z),(x,z),(-x,z)]
    def point(a,h,c):
        return p+V(a*cos(angle)-h*sin(angle),a*sin(angle)+h*cos(angle),c)
    lo=[point(a,-y,c) for a,c in ring]
    hi=[point(a,y,c) for a,c in ring]
    m.face(lo,[uv]*len(lo),.55)
    m.face(hi[::-1],[uv]*len(lo))
    for i in range(len(lo)):
        m.face([lo[i-1],hi[i-1],hi[i],lo[i]],[uv]*4,.9)
