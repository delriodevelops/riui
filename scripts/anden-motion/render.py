"""Local 3D blocking pass. Requires numpy, moderngl, OpenCV and ffmpeg."""
import json
import math
import subprocess
import sys
from pathlib import Path
import cv2
import moderngl as gl
import numpy as np

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
W,H,FPS = 1280,720,24
duration = 30
ctx=gl.create_standalone_context()
program=ctx.program(vertex_shader="""
#version 330
in vec3 p;
in vec3 normal;
in mat4 model;
in vec3 color;
uniform mat4 view,projection;
out vec3 tint;
out float distanceM;
void main(){
 vec4 v=view*model*vec4(p,1.);
 vec3 n=normalize(transpose(inverse(mat3(model)))*normal);
 tint=color*(.66+.34*max(0.,dot(n,normalize(vec3(.4,.8,-.4)))));
 distanceM=-v.z;
 gl_Position=projection*v;
}
""",fragment_shader="""
#version 330
in vec3 tint;
in float distanceM;
layout(location=0) out vec4 rgb;
layout(location=1) out vec4 depth;
void main(){
 rgb=vec4(mix(tint,vec3(.69,.78,.85),1.-exp(-distanceM*.015)),1.);
 depth=vec4(vec3(clamp(1.08/(1.+distanceM*.18),.02,1.)),1.);
}
""")
fb=ctx.framebuffer([ctx.texture((W,H),4),ctx.texture((W,H),4)],ctx.depth_renderbuffer((W,H)))
fb.use()
ctx.enable(gl.DEPTH_TEST)
V=lambda *v:np.array(v,dtype=float)
def unit(v):
    return v/max(1e-8,np.linalg.norm(v))

def mesh(round_shape):
    vertices=[]
    for i in range(20 if round_shape else 6):
        for j in range(12 if round_shape else 1):
            for a,b in [(0,0),(1,0),(1,1),(0,0),(1,1),(0,1)]:
                if round_shape:
                    u,v=(i+a)*math.pi/10,(j+b-6)*math.pi/12
                    n=V(math.cos(u)*math.cos(v),math.sin(v),math.sin(u)*math.cos(v))
                    p=n*.5
                else:
                    n=np.roll(V(1 if i<3 else -1,0,0),i%3)
                    p=n*.5+np.roll(V(0,a-.5,b-.5),i%3)
                vertices.append([*p,*n])
    stream=ctx.buffer(reserve=2048*76)
    vao=ctx.vertex_array(program,[(ctx.buffer(np.array(vertices,'f')),'3f 3f','p','normal'),
                                  (stream,'16f 3f /i','model','color')])
    return stream,vao

meshes=[mesh(False),mesh(True)]
parts=[[],[]]
def shape(p,size,c,axes=None,rounded=False):
    m=np.eye(4)
    m[:3,:3]=np.diag(size) if axes is None else axes*size
    m[:3,3]=p
    parts[rounded].append([*m.T.flat,*c])

def link(a,b,r,c):
    y=unit(b-a)
    x=unit(np.cross(y,V(0,0,1) if abs(y[2])<.9 else V(1,0,0)))
    shape((a+b)*.5,[r,np.linalg.norm(b-a)+r*.64,r],c,np.stack([x,y,np.cross(x,y)],1),True)

def ease(t,a,b):
    f=np.clip((t-a)/(b-a),0,1)
    return f*f*(3-2*f)

def mix(a,b,f):
    return a+(b-a)*f

def point(x,d,h=0):
    return V(x,h,-d)

red=V(.91,.18,.27)
blue=V(.09,.61,.94)
cream=V(1,.95,.58)
iron=V(.19,.27,.31)
train=V(.17,.43,.42)
stone=V(.65,.68,.69)
leather=V(.74,.37,.09)
up=V(0,1,0)

def station():
    shape(point(2,65,5),[140,30,1],stone)
    shape(point(2,-28,5),[140,30,1],stone)
    shape(point(-18,0,5),[1,30,70],stone)
    shape(point(2,5,-.13),[4.66,.25,47],stone)
    shape(point(4.4,6,2),[.2,4,45],V(.59,.51,.47))
    shape(point(2,6,4.2),[5,.18,45],iron)
    for i in range(-10,26,2):
        shape(point(2,i,.001),[4.6,.004,.014],iron)
        shape(point(4.26,i,1.75),[.09,2.4,1.34],iron)
        shape(point(4.2,i,1.75),[.045,2.22,1.17],V(.48,.61,.67))
        shape(point(2,i,3.98),[5,.24,.13],iron)
    for d in [-5,.25,4,7.5,11.39,16.5,21]:
        for h,w,level in [(3.9,.13,1.95),(.3,.27,.15),(.28,.29,3.77)]:
            shape(point(1.17 if d==11.39 else 1.68,d,level),[w,h,w],iron)
    if '--rig' in sys.argv:
        for batch in parts:
            batch.clear()
    shape(point(1.12,0,4.0),[.055,1.98,.05],iron)
    shape(point(1.12,0,2.86),[.91,.91,.19],iron,None,True)
    shape(point(1.12,0,2.86),[.83,.83,.21],cream,None,True)
    for side in (-1,1):
        for x,h in [(-.154,.267),(-.094,-.177)]:
            link(point(1.12,side*.11,2.86),point(1.12+x,side*.11,2.86+h),.033,iron)
    shape(point(.52,0,.29),[.47,.58,.24],leather)
    shape(point(.52,0,.61),[.16,.07,.07],iron)
    for x in [.36,.68]:
        shape(point(x,0,.29),[.03,.59,.25],iron)
    for x in [-1,-2.36]:
        shape(point(x,6,-.54),[.09,.12,64],iron)
    shape(point(0,4,-.78),[55,.1,80],V(.44,.49,.5))

station()
fixed=[v.copy() for v in parts]

def coach(d):
    if '--rig' in sys.argv:
        # Recess behind the opening in the coach side, with two iron steps.
        shape(point(-1.88,d,1.04),[.04,1.63,.89],V(.14,.11,.08))
        for side in (-1,1):
            shape(point(-1.46,d+side*.41,1.04),[.86,1.60,.055],V(.27,.20,.14))
        shape(point(-1.33,d,.35),[1.14,.10,.84],leather*.47)
        shape(point(-.69,d,.20),[.79,.10,.86],iron)
        shape(point(-.32,d,.21),[.035,.08,.86],V(.45,.42,.33))
        return
    shape(point(-1.85,d+14.9,1.51),[2.86,3.44,4.75],train)
    shape(point(-1.85,d+18,1.12),[2.71,2.38,4],iron)
    shape(point(-1.85,d+22,1.47),[2.8,3.81,3.8],iron)
    shape(point(-1.85,d+28,1.48),[2.73,2.73,10],iron,None,True)
    shape(point(-1.85,d+31,3.09),[.65,1.51,.65],iron)
    # The coach nearest the camera has a clear opening and two steps.
    for offset in [-6.5,6.5]:
        shape(point(-1.85,d+offset,1.48),[2.86,3.44,11.8],train)
        for j in range(-4,5):
            shape(point(-.409,d+offset+j*1.22,1.98),[.04,1.09,.91],iron)
            shape(point(-.379,d+offset+j*1.22,1.98),[.024,.94,.79],V(.44,.64,.68))
        for z in [-4,4]:
            shape(point(-.73,d+offset+z,-.24),[.29,.83,.83],iron,None,True)
    shape(point(-1.85,d,3.19),[3.08,.22,25],iron)
    shape(point(-1.39,d,1.54),[.06,2.96,1.32],V(.055,.105,.14))
    shape(point(-.85,d,.49),[.98,.12,1.25],iron)
    shape(point(-.17,d,.19),[.52,.12,1.18],iron)
    for z in [-.58,.58]:
        shape(point(-.29,d+z,1.3),[.05,2,.05],cream)

def person(pos,yaw,female,phase,walk,hand,grip,turn=0,lean=0,boot=0,lower=0):
    if "--rig" in sys.argv:
        return
    c=red if female else blue
    size=1 if female else 1.083
    f=V(math.sin(yaw),0,-math.cos(yaw))
    r=V(math.cos(yaw),0,math.sin(yaw))
    basis=np.stack([r,up,-f],1)
    hips=pos+up*(.88+.029*walk*math.cos(phase*2))*size
    shoulders=hips+(.48*up+f*lean)*size
    shape((hips+shoulders)*.5,[.425 if female else .51,.67,.316],c,basis,True)
    shape(hips,[.44,.42,.33],c,basis,True)
    head=shoulders+up*.20*size+f*.025
    front=V(math.sin(yaw+turn),0,-math.cos(yaw+turn))
    link(shoulders,head,.135,c)
    shape(head,[.205,.265,.223],c,None,True)
    shape(head+front*.108,[.055,.067,.059],c*1.08,None,True)
    if female:
        shape(head-front*.101,[.173,.18,.113],c*.64,None,True)
    for side in [-1,1]:
        hip=hips+r*.094*side
        stride=side*math.sin(phase)*walk
        foot=pos+r*side*.108+f*(stride*.32+.03*side)+up*(.066+.147*max(0,-side*math.cos(phase))*walk)
        if side==1:
            foot+=V(-.42,.30,0)*boot
        if not female:
            foot+=up*(lower if side==1 else -lower)
        knee=(hip+foot)*.5+f*(.084+max(0,-side*math.cos(phase))*walk*.153)
        link(hip,knee,.184,c*.86)
        link(knee,foot,.136,c*.72)
        shape(foot+f*.065,[.14,.135,.285],c*.46,basis,True)
        shoulder=shoulders+r*side*(.183 if female else .221)
        wrist=shoulder-up*.552+f*(.06-stride*.33)+r*.031*side
        if side==(-1 if female else 1) and hand is not None:
            wrist=hand
        elif side==-1 and grip is not None:
            wrist=mix(grip,shoulder-up*.552,ease(np.linalg.norm(grip-shoulder),.68,.93))
        delta=wrist-shoulder
        elbow=(wrist+shoulder)*.5
        elbow+=unit(-f*.55-up*.73+r*.23*side)*math.sqrt(max(.002,.31**2-np.dot(delta,delta)/4))
        link(shoulder,elbow,.139,c)
        link(elbow,wrist,.117,c*.91)
        shape(wrist,[.115,.141,.112],c,None,True)


# A single continuous take, with distance measured from the clock along -Z.
def world(t):
    global parts
    parts=[v.copy() for v in fixed]
    travel=.74*max(0,t-21)**2
    coach(12+travel)
    run=ease(t,2.25,11.4)
    back=ease(t,18.1,20.15)
    returning=ease(t,27.15,32)
    e=11*run-.52*back-5.3*returning
    a=point(1.09-.24*run+.56*back+.82*ease(t,27.18,28.6),e)
    step=ease(t,18.05,19.37)
    approach=ease(t,19.1,21)
    td=12-1.05*approach-4.9*ease(t,27.57,32.2)
    b=point(-.54+.93*step+.29*approach,td,.25*(1-step))
    give=ease(t,12.7,15.2)
    take=ease(t,14.95,16.25)
    release=ease(t,16.28,17.22)
    pocket=ease(t,16.53,17.93)
    meet=point(.27,11.5,1.255)
    offer=mix(a+V(-.21,1.29-.18*ease(t,1.8,2.8),-.142),meet,give)
    letter=mix(offer,b+V(.17,1.01,.04),pocket)
    if t<17.88:
        shape(letter,[.242,.154,.032],cream)
    yaw=-.83*ease(t,9.3,11.54)+.35*back-2.66*ease(t,26.8,28.12)
    stride=math.sin(math.pi*run)**.52+.44*math.sin(math.pi*back)+ease(t,27.15,28.4)
    breath=.016*math.sin(5.6*t)*ease(t,10,11.4)*(1-ease(t,13,14))
    laugh=.043*math.sin(10*t)*math.sin(math.pi*ease(t,26.65,28.13))
    person(a,yaw,True,e*4.85,stride,mix(offer,a+V(-.17,.82,0),release) if t<17.22 else None,None,
           .18*math.sin(3*t)*ease(t,11,12),.092*stride+breath+laugh+.115*give*(1-release))
    hand=mix(b+V(.13,.93,.27),letter,take) if t<17.93 else None
    grip=point(-.28,12.5,1.52) if t<19.37 else None
    angle=2.33-.96*approach+1.77*ease(t,27.27,28.48)
    turn=-1.52*(1-ease(t,7.98,10.36))-.91*math.sin(math.pi*ease(t,17.27,18.54))+1.22*math.sin(math.pi*ease(t,23.7,26.1))
    person(b,angle,False,td*4.87,.52*math.sin(math.pi*approach)+ease(t,27.57,28.74),hand,grip,
           turn,.29*take*(1-pocket),.96*(1-ease(t,8.48,10.73)),.09*math.sin(math.pi*step))
    steam=math.sin(math.pi*ease(t,6.18,8.04))
    if steam>.01 and '--rig' not in sys.argv:
        for j in range(7):
            shape(point(.24+j*.31,6.25+.17*math.sin(j),.34+steam*(.5+.32*math.sin(j))),[.92*steam,1.57*steam,.68*steam],V(.94,.97,.99),None,True)
    eye=ease(t,0,6)
    settle=ease(t,7.4,12.6)
    wide=ease(t,16.65,19.35)
    arc=ease(t,20.12,26.44)
    cam=point(2.94+.72*eye-2.55*settle-.47*wide+3.26*ease(t,20.18,22.64)-1.09*ease(t,24,26.5),
              -5+13.54*ease(t,1.8,11.75)-.30*wide+7.75*ease(t,21.04,25.85),
              1.48-.34*eye+.29*settle+.17*arc)
    target=point(1.04-.47*settle+.11*wide+.68*arc,
                 1.14+10.36*run-.15*wide-1.11*arc-3.1*returning,
                 1.47-.43*eye+.20*settle-.25*wide+.13*arc)
    # Keep the travelling camera inside the line of canopy columns.
    cam[0]=2.94-np.logaddexp(0,8*(2.94-cam[0]))/8
    lens=27+6*settle-12*wide+10*arc-4*settle*(1-wide)-3*arc
    return a,b,letter,cam,target,lens,travel

def render(t):
    a,b,letter,cam,target,lens,travel=world(t)
    back=unit(cam-target)
    right=unit(np.cross(up,back))
    view=np.eye(4)
    view[:3,:3]=np.stack([right,np.cross(back,right),back])
    view[:3,3]=-view[:3,:3]@cam
    proj=np.zeros((4,4))
    proj[0,0]=lens/18
    proj[1,1]=lens/18*W/H
    proj[2,2],proj[2,3],proj[3,2]=-1.002,-.16,-1
    program['projection'].write(proj.T.astype('f').tobytes())
    program['view'].write(view.T.astype('f').tobytes())
    fb.clear(.04,.04,.04,1)
    for batch,(stream,vao) in zip(parts,meshes):
        stream.write(np.asarray(batch,'f').tobytes())
        vao.render(instances=len(batch))
    return [np.frombuffer(fb.read(attachment=k,components=3),np.uint8).reshape(H,W,3)[::-1].copy() for k in range(2)]

def export():
    path=[]
    pipes=[subprocess.Popen(['ffmpeg','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','1280x720','-r','24','-i','-','-an','-vcodec','libx264','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',str(OUT/f'anden-{k}.mp4')],stdin=subprocess.PIPE) for k in ['rgb','depth']]
    for n in range(duration*FPS+1):
        t=n/FPS
        a,b,letter,cam,target,lens,travel=world(t)
        path.append(dict(atS=t,elena=a.tolist(),tomas=b.tolist(),letter=letter.tolist() if t<17.88 else None,
                         positionM=cam.tolist(),targetM=target.tolist(),focalLengthMm=lens,doorM=12+travel))
        if n<duration*FPS:
            for pipe,frame in zip(pipes,render(t)):
                pipe.stdin.write(frame.tobytes())
    for pipe in pipes:
        pipe.stdin.close()
        if pipe.wait(): raise RuntimeError("ffmpeg failed")
    (OUT/'motion.json').write_text(json.dumps(path,indent=1))

if __name__=='__main__':
    if '--rig' in sys.argv:
        path=[]
        with (OUT/'rig.jsonl').open('w') as stream:
            for frame in range(duration * FPS + 1):
                t=frame/FPS
                a,b,letter,cam,target,lens,travel=world(t)
                path.append(dict(atS=t,elena=a.tolist(),tomas=b.tolist(),letter=letter.tolist() if t<17.88 else None,
                                 positionM=cam.tolist(),targetM=target.tolist(),focalLengthMm=lens,doorM=12+travel))
                if frame < duration * FPS:
                    stream.write(json.dumps([np.round(batch,5).tolist() for batch in parts])+'\n')
        (OUT/'aha-motion.json').write_text(json.dumps(path))
    elif '--preview' in sys.argv:
        images=[cv2.resize(render(t)[0],(320,180)) for t in [0,4,6,7,8.8,10,11,12,15.9,18.9,20.7,22,23.7,25.5,28,29.96]]
        cv2.imwrite(str(OUT/'preview.jpg'),np.vstack([np.hstack(images[i:i+4]) for i in range(0,16,4)])[:,:,::-1])
    else:
        export()
