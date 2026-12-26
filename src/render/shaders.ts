export const QUAD = `#version 300 es
void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0.,1.);}`;

/**
 * 六角格子の「凍った時刻」から、ある時刻の結晶の場をなめらかに起こす。
 * R 氷の濃さ / G 稜線の高さ / B 凍った時刻 × 氷の濃さ / A いちばん大きかったときの形
 */
export const FIELD = `#version 300 es
precision highp float;precision highp sampler2D;
uniform sampler2D uLife;uniform float uSize,uSpan,uNow;
out vec4 o;
void main(){
  vec2 p=(gl_FragCoord.xy/uSize-.5)*2.*uSpan;
  o=vec4(0.);if(length(p)>uSpan)return;
  float r=p.y/.8660254,q=p.x-r*.5;vec2 b=floor(vec2(q,r));
  float sum=0.,on=0.,ridge=0.,t=0.,ghost=0.;
  /* 小さいうちは格子の目が見えないように、広めにならす */
  float k2=mix(.44,.62,smoothstep(12.,40.,uSpan));
  int wide=uSpan<40.?2:1;
  for(int i=-wide;i<=wide+1;i++)for(int j=-wide;j<=wide+1;j++){
    vec2 c=b+vec2(i,j);vec2 e=vec2(c.x+c.y*.5,c.y*.8660254)-p;
    float w=exp(-dot(e,e)*k2);ivec2 k=ivec2(c)+250;
    vec4 v=(k.x<0||k.y<0||k.x>500||k.y>500)?vec4(9.,9.,9.,0.):texelFetch(uLife,k,0);
    float a=((v.x<=uNow&&v.y>uNow)||(v.z<=uNow&&uNow<2.))?1.:0.;
    sum+=w;on+=w*a;ridge+=w*a*(1.-exp(-v.w/5.));t+=w*a*v.x;ghost+=w*(v.x<=1.?1.:0.);
  }
  o=vec4(on,ridge,t,ghost)/sum;
}`;

const NOISE = `
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y);}`;

/** 雲の濃淡。ゆるやかな模様なので、小さく描いて引き伸ばす */
export const FOG = `#version 300 es
precision highp float;
uniform vec2 uView,uGrid;uniform float uFlow;
out vec4 o;${NOISE}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uGrid.y-gl_FragCoord.y)/uGrid*uView;
  vec2 q=vec2(px.x,px.y*1.9+uFlow*.55)/max(uView.y,700.);
  float w=ns(q*1.3+4.);
  o=vec4(ns(q*2.1+w*1.4)*.58+ns(q*4.7+w*2.)*.28+ns(q*10.+w)*.14-.5);
}`;

/** 空と氷。色はすべて uStrip（空の帯）から取る。 */
export const VIEW = `#version 300 es
precision highp float;precision highp sampler2D;
uniform sampler2D uField,uStrip,uAir,uFog;
uniform vec2 uView,uCentre,uLight;
uniform vec3 uGlow;
uniform float uDpr,uHalf,uCell,uSize,uSpin,uAt,uSee,uFlow,uStreak,uDay,uRead,uReading,uSteps,uMelt,uLost,uAlive,uPlate,uSway,uCells,uLift,uGhost;
uniform vec4 uText[2];
out vec4 o;
${NOISE}
vec3 srgb(vec3 c){return mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));}
vec4 strip(float u){return texture(uStrip,vec2(clamp(u,.002,.998),.5));}
float at(vec2 px){return uAt+(px.y/uView.y-.5)*uSee;}
/* 空気: 帯の色に、その高さの雲の濃さだけの濃淡を足す */
vec3 air(vec2 px,out float body){
  vec4 s=strip(at(px));
  body=texture(uFog,vec2(px.x,uView.y-px.y)/uView).r*s.a;
  return s.rgb*(1.+body*mix(.95,.34,uDay));
}
vec4 F(vec2 d,float lod){
  float c=cos(uSpin),s=sin(uSpin);vec2 p=mat2(c,-s,s,c)*d;vec4 f=textureLod(uField,p/uHalf*.5+.5,lod);
  /* 格子の目が数えられるほど小さいうちは、角の立った六角板として描く */
  float young=smoothstep(11.,6.,uCells);if(young<.001)return f;
  vec2 b=abs(p)/uCell;float r=(uCells-max(b.y,b.y*.5+b.x*.8660254)/.8660254)*.8660254;
  float w=.55*exp2(max(lod-max(log2(uCell*uSize/(2.*uHalf)),0.)+1.,0.)*.6);
  float on=smoothstep(-w,w,r);
  return mix(f,vec4(on,on*.5,on*f.b/max(f.r,.05),on),young);}
vec2 slope(vec2 d,float e,float lod,vec2 w){
  return vec2(dot(F(d+vec2(e,0),lod).rg-F(d-vec2(e,0),lod).rg,w),dot(F(d+vec2(0,e),lod).rg-F(d-vec2(0,e),lod).rg,w))/(2.*e)*uCell;}
/* 融けたあとの水滴。空を上下さかさまに映す小さなレンズ */
vec4 drop(vec2 d){
  float R=uHalf*.21;vec2 q=d/R;q.y*=q.y<0.?1.05:1.;float l=length(q);float a=smoothstep(1.+1.5/R,1.-1.5/R,l);
  vec3 c=strip(uAt-q.y*l*.55).rgb;c=mix(c,strip(uAt).rgb*mix(.35,.45,uDay),smoothstep(.72,1.,l)*.75);
  c+=uGlow*mix(.35,.9,uDay)*smoothstep(.17,.1,length(q-uLight*.52));
  return vec4(c,a);
}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uView.y*uDpr-gl_FragCoord.y)/uDpr;
  float body;vec3 sky=air(px,body);vec3 col=sky;
  /* 雲のない夜の星。落ちるにつれて、地平の明るさに消える */
  if(uDay<.4&&uPlate<.5){
    vec2 g=px/46.;vec2 id=floor(g);float r=h1(id+31.);
    vec2 e=(fract(g)-.5-(vec2(h1(id+11.),h1(id+17.))-.5)*.8)*46.;float b=h1(id+23.);
    float clear=(1.-smoothstep(.02,.3,strip(at(px)).a))*smoothstep(1.02,.35,at(px))*smoothstep(.4,.0,uDay);
    col+=uGlow*step(.72,r)*smoothstep(1.15+b*.5,.1,length(e))*(.05+.6*b*b*b)*clear;
  }
  /* 字のうしろでは、雪を薄くする */
  float calm=1.;
  for(int i=0;i<2;i++){vec4 r=uText[i];vec2 e=max(max(r.xy-px,px-r.zw),0.);calm*=mix(.2,1.,smoothstep(0.,26.,length(e)));}
  vec4 a=texture(uAir,vec2(clamp(at(px),0.,1.),.5));
  /* まわりの雪。大きさの違う三つの層が、同じ 1 つの速さで動く */
  if(a.r>.01&&uPlate<.5)for(int L=0;L<3;L++){
    float fl=float(L);float g=74.+58.*fl;float k=.55+.55*fl;
    vec2 q=px+vec2(fl*131.+sin(uSway*.31+fl*2.)*(4.+5.*fl)+px.y*.02*fl,uFlow*k+fl*77.);
    vec2 id=floor(q/g),f=fract(q/g)-.5;float r=h1(id+fl*9.);
    vec2 of=(vec2(h1(id+3.),h1(id+5.))-.5)*.72;vec2 e=(f-of)*g;
    float len=1.+uStreak*k;e.y/=len;
    float rr=(.6+.9*h1(id+8.))*(1.+.75*fl);float soft=.7+.5*fl;
    float m=smoothstep(rr+soft,rr-soft,length(e))*step(1.-.6*a.r,r)*(.85-.16*fl)/sqrt(len);
    col=mix(col,sky*1.12+uGlow*mix(.20,.40,uDay),m*calm);
  }
  /* 雨 */
  if(a.g>.01&&uPlate<.5)for(int L=0;L<2;L++){
    float fl=float(L);float w=26.+20.*fl;float c=floor(px.x/w+fl*.5);float sp=360.+240.*h1(vec2(c,fl));
    float y=(px.y-uFlow*(1.5+.9*fl))/sp+h1(vec2(c,7.+fl))*9.;float s=fract(y);
    float on=step(1.-.7*a.g,h1(vec2(floor(y),c+fl*40.)));
    float x=abs(fract(px.x/w+fl*.5)-.5-(h1(vec2(c,2.))-.5)*.7)*w;
    float len=.04+.10*fl+.05*uStreak;
    col=mix(col,sky*1.1+uGlow*.22,on*smoothstep(0.,len*.8,s)*smoothstep(len+.02,len,s)*smoothstep(1.1,.3,x)*.5*calm);
  }
  vec2 d=vec2(px.x-uCentre.x,uCentre.y-px.y);
  float alpha=0.;
  if(length(d)<uHalf*1.02&&uAlive>.001){
    float base=max(log2(uSize/(2.*uHalf*uDpr)),0.);float cell=max(log2(uCell*uSize/(2.*uHalf)),0.);
    vec4 f=F(d,base);float aa=max(fwidth(f.r)*.75,.012);float cover=smoothstep(.5-aa,.5+aa,f.r);
    if(cover>.001){
      vec4 g1=F(d,max(base,cell-.4));float t=g1.b/max(g1.r,.05);
      float unit=1.;
      vec2 gA=slope(d,uCell*.8,max(base,cell-.9),vec2(1.,0.));
      vec2 gM=slope(d,uCell*.8,max(base,cell-.3),vec2(0.,1.05));
      vec2 gB=slope(d,uCell*2.4,cell+1.5,vec2(.55,.75));
      vec2 gC=slope(d,uCell*6.,cell+2.7,vec2(1.,.4));
      vec2 g=-(gA*.8+gM+gB*.5+gC*.45);
      /* 高さ 250m ごとの段。育った順が、氷の厚みの筋として残る */
      vec4 g2=F(d,cell+.2);float k=g2.b/max(g2.r,.05)*uSteps;float fw=max(length(vec2(dFdx(k),dFdy(k))),1e-4);
      float near=abs(fract(k-.5)-.5)/fw;
      float line=(1.-smoothstep(.35,1.35,near))*smoothstep(.42,.12,fw)*smoothstep(.62,.9,g2.r);
      vec2 n=g/sqrt(1.+dot(g,g));float m=length(n);
      /* 平らな面は、その部分が凍った高さの空の色。傾いた面は後ろの空を曲げて見せる */
      vec3 own=strip(t).rgb;
      vec3 seen=strip(at(px)-n.y*.42).rgb;
/* 面の明るさは、うしろの空から必ず離す。明るい空では沈み、暗い空では浮かぶ */
      const vec3 Y=vec3(.2126,.7152,.0722);
      float ls=dot(sky,Y),lo=dot(own,Y);
      vec3 hue=own/max(lo,1e-4);
      vec3 flat_=mix(hue*mix(vec3(.86,1.,1.12),vec3(.8,1.,1.18),uDay),hue,.35)*mix(ls*.71,ls*1.75+.022,uLift)*mix(1.,clamp(lo/max(ls,1e-4),.8,1.2),.4);
      vec3 lit=mix(sky*1.6+uGlow*.34,vec3(.94,.965,.985),uDay*.8);
      vec3 shade=mix(strip(0.).rgb*.5,sky*vec3(.36,.47,.62),uDay);
      float s=dot(n,normalize(uLight));
      vec3 e=mix(seen,lit,smoothstep(.0,.42,s));
      e=mix(e,shade,smoothstep(.02,.44,-s)*.9);
      vec3 ice=mix(flat_,e,smoothstep(.03,.34,m));
      ice=mix(ice,ice*mix(1.45,1.14,uDay)+uGlow*.02,line*.75);
      /* いちばん外の、光が抜けない細い縁 */
      float rim=1.-smoothstep(.5,.74,f.r);
      ice=mix(ice,mix(lit*.7,shade*.9,uDay),rim*mix(.5,.62,uDay));
      ice+=uGlow*pow(max(0.,1.-length(n-uLight*.62)*1.25),16.)*mix(.55,.5,uDay);
      /* 読む: 触れた高さより後に凍った氷は薄れ、その高さの輪だけが光る */
      float tr=g2.b/max(g2.r,.05);float ft=max(length(vec2(dFdx(tr),dFdy(tr))),2e-4);
      float later=smoothstep(uRead,uRead+max(ft*2.,.004),tr)*uReading;
      float ring=exp(-pow((tr-uRead)/(ft*1.5+.0012),2.))*uReading*smoothstep(.55,.8,g2.r);
      ice=mix(ice,mix(vec3(.97,.985,1.),vec3(1.),uDay),ring*.92);
      float keep=mix(1.,.13,later);
      alpha=cover*uAlive*keep*(1.-uMelt)*mix(1.,mix(.02,1.,uReading),uLost);
      col=mix(col,ice,alpha);
    }
  }
  /* なくなった氷の輪郭。いちばん大きかったときの姿を、細い線だけで残す */
  if(uGhost>.001&&length(d)<uHalf*1.02){
    float g=F(d,max(log2(uSize/(2.*uHalf*uDpr)),0.)).a;float gw=max(fwidth(g),.004);
    float edge=(1.-smoothstep(.5,1.5,abs(g-.5)/gw))*uGhost*uAlive;
    vec3 pale=mix(sky*1.9+uGlow*mix(.16,.34,uPlate),vec3(.97,.985,1.),uDay);
    float b=max(edge*mix(.5,.85,uLost),smoothstep(.45,.55,g)*mix(.07,.03,uLost)*uGhost*uAlive)*(1.-alpha);
    col=mix(col,pale,b);if(uPlate>.5){col=mix(pale,col,alpha/max(alpha+b,1e-3));}alpha=max(alpha,b);
  }
  if(uMelt>.001){vec4 w=drop(d);float b=w.a*uMelt*uAlive;col=mix(col,w.rgb,b);}
  vec3 s=srgb(clamp(col,0.,1.));
  s+=(h1(gl_FragCoord.xy*.731)+h1(gl_FragCoord.xy*.413+9.)-1.)/255.;
  o=uPlate>.5?vec4(s*alpha,alpha):vec4(s,1.);
}`;

/** 紙に刷るときの図。高さ 100m ごとの輪郭を、年輪のように細い線で描く。 */
export const RINGS = `#version 300 es
precision highp float;precision highp sampler2D;
uniform sampler2D uField;uniform vec2 uView;uniform float uSteps;
out vec4 o;
void main(){
  vec2 q=gl_FragCoord.xy/uView;vec4 f=textureLod(uField,q,0.),g=textureLod(uField,q,1.6);
  float aa=max(fwidth(f.r),.01);float cover=smoothstep(.5-aa,.5+aa,f.r);
  float k=g.b/max(g.r,.05)*uSteps*2.5;float w=max(length(vec2(dFdx(k),dFdy(k))),1e-4);
  float ln=(1.-smoothstep(.4,1.4,abs(fract(k-.5)-.5)/w))*smoothstep(.45,.2,w)*smoothstep(.6,.85,g.r);
  float ed=1.-smoothstep(.5,1.6,abs(f.r-.5)/aa);
  float ink=max(ln*.62,ed)*step(.02,f.r);
  o=vec4(mix(vec3(1.),vec3(.03,.12,.27),ink),1.);
}`;
