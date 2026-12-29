/** 画面を描くシェーダー。空を小さく描き、その絵を結晶ごしに屈折させて重ねる。 */

export const QUAD = `#version 300 es
void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0.,1.);}`;

/**
 * どの GPU でも同じ絵になるように書いた計算。
 * - 模様の元になる値は、整数で計算する。小数では、GPU ごとに丸めかたが違い、隣り合う区画の値がずれて境界線が出る
 * - pow の負の数と、smoothstep の大小が逆の範囲は、結果が GPU まかせになるので使わない
 */
const MATH = `precision highp int;
float sq(float x){return x*x;}
float ramp(float a,float b,float x){float t=clamp((x-a)/(b-a),0.,1.);return t*t*(3.-2.*t);}`;

const NOISE = `${MATH}
float at(ivec2 p){uvec2 q=uvec2(p)*uvec2(1597334673u,3812015801u);uint n=q.x^q.y;n=(n^(n>>15u))*2798796415u;n=(n^(n>>13u))*1597334673u;return float(n>>12u)/1048576.;}
float h1(vec2 p){return at(ivec2(floor(p+.5)));}
float ns(vec2 p){vec2 b=floor(p),f=p-b;ivec2 i=ivec2(b);f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(at(i),at(i+ivec2(1,0)),f.x),mix(at(i+ivec2(0,1)),at(i+ivec2(1,1)),f.x),f.y);}`;

/**
 * 六角格子の「凍った時刻」から、ある時刻の結晶の場をなめらかに起こす。
 * R 氷の濃さ / G 縁からの深さ ÷ 128 / B 凍った時刻 × 氷の濃さ / A いちばん大きかったときの形
 */
export const FIELD = `#version 300 es
precision highp float;precision highp sampler2D;
uniform sampler2D uLife;uniform float uSize,uSpan,uNow,uCells;
out vec4 o;${MATH}
void main(){
  vec2 p=(gl_FragCoord.xy/uSize-.5)*2.*uSpan;
  o=vec4(0.);if(length(p)>uSpan)return;
  float r=p.y/.8660254,q=p.x-r*.5;vec2 b=floor(vec2(q,r));
  float sum=0.,on=0.,ridge=0.,t=0.,ghost=0.;
  /* 小さいうちは格子の目が見えないように、広めにならす */
  float k2=mix(.24,.62,ramp(15.,36.,uSpan));
  int wide=uSpan<24.?3:uSpan<40.?2:1;
  for(int i=-wide;i<=wide+1;i++)for(int j=-wide;j<=wide+1;j++){
    vec2 c=b+vec2(i,j);vec2 e=vec2(c.x+c.y*.5,c.y*.8660254)-p;
    
    /* 角のある重みでならすと、枝の先が丸くならず、六角の角が残る */
    float hx=max(abs(e.y),abs(e.y)*.5+abs(e.x)*.8660254)*1.1;
    float w=exp(-mix(dot(e,e),hx*hx,.85)*k2);ivec2 k=ivec2(c)+250;
    vec4 v=(k.x<0||k.y<0||k.x>500||k.y>500)?vec4(9.,9.,9.,0.):texelFetch(uLife,k,0);
    float a=((v.x<=uNow&&v.y>uNow)||(v.z<=uNow&&uNow<2.))?1.:0.;
    sum+=w;on+=w*a;ridge+=w*a*min(v.w/128.,1.);t+=w*a*v.x;ghost+=w*(v.x<=1.?1.:0.);
  }
  o=vec4(on,ridge,t,ghost)/sum;
  /* 生まれたばかりの粒は格子が粗いので、同じ大きさの、角のある六角形で描く */
  float young=1.-ramp(9.,17.,uCells);
  if(young>0.){float m=max(abs(p.y),abs(p.y)*.5+abs(p.x)*.8660254),in0=uCells*.87-m;
    float a=clamp(.46+in0*.55,0.,1.);o=mix(o,vec4(a,a*max(in0,0.)/128.,a*uNow*clamp(m/max(uCells,1.),0.,1.),o.a),young);}
}`;

/**
 * 空。地平に光があり、その手前に雲の塊が遠近で重なる。色は線形のまま、小さく描いて引き伸ばす。
 * uFog 0 = 雲の上か、雲の切れた空 / 1 = 雲の中。uUnder 1 = 雲の下で、頭の上に雲の底が広がる
 */
export const SKY = `#version 300 es
precision highp float;
uniform vec2 uGrid;uniform float uRatio,uHor,uFog,uBanks,uUnder,uSeed,uFlow,uSunX,uGlowing;
uniform vec3 uZen,uMid,uGlow,uTop,uSide,uDeep;
out vec4 o;${NOISE}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*ns(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.5;}return s;}
void main(){
  vec2 q=vec2(gl_FragCoord.x,uGrid.y-gl_FragCoord.y)/uGrid;float x=q.x,y=q.y;
  float u=clamp(y/uHor,0.,1.);float sx=(x-uSunX)*uRatio*2.;
  vec3 c=mix(uZen,uMid,pow(u,1.35));
  float prox=exp(-sq((y-uHor)/.17))*exp(-sx*sx*.55);
  c+=(uGlow-uMid)*prox*.85*uGlowing;
  /* 高い所にたなびく薄い雲 */
  float w=ramp(.5,.85,fbm(vec2(x*2.4*uRatio*2.+uSeed,y*5.+uSeed+uFlow*.35)));
  c=mix(c,mix(uMid,uTop,.5),w*.06*ramp(.0,.2,y)*ramp(uHor,uHor-.3,y));
  /* なだらかな雲海。遠い順に、低い雲のうねりを薄く重ねる */
  if(uBanks>.01)for(int i=0;i<30;i++){
    float t=float(i)/29.;float d=14.*pow(.62/14.,t);
    float U=(x-.5)*d*1.55*uRatio*1.7+uSeed*3.+20.;
    float swell=(ns(vec2(U*.7,d*1.4+uSeed))-.5)*.20+(fbm(mat2(.8,.6,-.6,.8)*vec2(U*1.1,d*2.1))-.47)*.24;
    float top=uHor+.2/d-.004+uFlow*.02/d-swell/d;
    float dep=(y-top)*d;float fog=exp(-t*3.);
    float lit=exp(-max(dep,0.)/.06)*exp(-sx*sx*.3)*(.35+.65*uGlowing);
    vec3 b=mix(uSide,uTop,lit);b=mix(b,uDeep,ramp(.05,.5,dep)*t);
    vec3 air=(uGlow+uMid)*.5+(uGlow-uMid)*.35*uGlowing*exp(-sx*sx);
    c=mix(c,mix(b,air,fog),ramp(-.006-.012/d,.008+.03/d,y-top)*(i<29?.42:.55)*uBanks);
  }
  /* 雲の下。雲の底が奥へ続き、地平だけが明るい */
  if(uUnder>.01){
    float r=max(uHor-y,0.)/uHor,z=1./(r+.13);
    vec2 P=vec2((x-.5)*uRatio*z*1.9,z*1.5)+uSeed*2.;P.y+=uFlow*.6;
    float n=fbm(P)*.72+ns(P*.45+4.)*.38;
    vec3 base=mix(uSide,uZen,.62),lit=mix(uMid,uTop,.30);
    base=mix(base,dot(base,vec3(.2126,.7152,.0722))*vec3(.86,1.,1.24),.55);
    lit=mix(lit,dot(lit,vec3(.2126,.7152,.0722))*vec3(.90,1.,1.16),.45);
    vec3 roof=mix(base,lit,ramp(.36,.78,n)*.62);
    vec3 low=mix(uMid,uTop,.55)+(uGlow-uMid)*.38*uGlowing*exp(-sx*sx*.35);
    roof=mix(roof,low,exp(-r*6.5));
    vec3 mist=mix(low,mix(uMid,uTop,.62),ramp(uHor,1.,y));
    c=mix(c,y<uHor?roof:mist,uUnder);
  }
  /* 雲の中。遠くは何も見えず、光だけがむらに届く */
  if(uFog>.01){
    float m=fbm(vec2(x*uRatio*2.2+uSeed,y*1.7+uFlow+uSeed))+.5*fbm(vec2(x*uRatio*5.+uSeed*2.,y*4.+uFlow*1.6));
    /* 上は青く、下ほど光をふくんで白い。境目を作らず、むらだけを流す */
    float g=y+(m-.72)*.20;
    vec3 veil=mix(mix(uZen,uMid,.30),uMid,ramp(.04,.60,g));
    veil=mix(veil,mix(uMid,uTop,.66),ramp(.40,1.02,g));
    veil+=(uGlow-uMid)*.10*exp(-sq((y-.66)/.30))*exp(-sx*sx*.4)*uGlowing;
    float warm=ramp(.12,.45,uGlow.r-uGlow.b);
    veil=mix(veil,dot(veil,vec3(.2126,.7152,.0722))*vec3(.98,.98,1.07),.40*warm);
    c=mix(c,veil,uFog*.94);
  }
  o=vec4(c,1.);
}`;

/** 空の絵に、雪、結晶、地面を重ねる */
export const SCENE = `#version 300 es
precision highp float;precision highp sampler2D;
uniform sampler2D uField,uSky;
uniform vec2 uView,uCentre,uLight;
uniform vec3 uLamp,uGlow,uMid;
uniform float uDpr,uHalf,uCell,uSize,uSpin,uAlive,uWorn,uDark,uSeed,uFlow,uSway,uSnow;
uniform vec3 uRing;
/* 面の厚み、面ごとの明暗、縁の幅、縁の強さ */
uniform vec4 uLook;
uniform vec3 uLit,uShade,uDrop;
/* 地面の縁の縦の位置、0 = 雪 0.5 = 水をふくんだ雪 1 = 雨の水たまり、着いた度合い、雨、雲のない空 */
uniform float uGround,uWet,uLand,uRain,uClear,uBase;
/* 字を置く所の縁（上の下端、下の上端）と、その字が濃いか */
uniform vec4 uText;
/* 0 = 画面、1 と 2 = 背景のない絵を作るための、黒い地と白い地 */
uniform float uPlate;
out vec4 o;${NOISE}
vec3 srgb(vec3 c){return mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));}
vec3 sky(vec2 px,float lod){return textureLod(uSky,vec2(px.x,uView.y-px.y)/uView,lod).rgb;}
/* 着いた結晶は、雪の斜面にもたれて、奥へ倒れて見える */
vec2 turn(vec2 d){d=vec2(d.x+d.y*.12*uLand,d.y*(1.+.40*uLand));float c=cos(uSpin),s=sin(uSpin);return mat2(c,-s,s,c)*d;}
vec4 F1(vec2 q,float lod){return textureLod(uField,q/uHalf*.5+.5,lod);}
/* 小さくなった結晶は、まわりとならして角を丸くする */
vec4 F(vec2 d,float lod){vec2 q=turn(d);if(uWorn<.02)return F1(q,lod);
  float r=uWorn*uHalf*.13;vec4 s=F1(q,lod);
  for(int i=0;i<6;i++){float a=float(i)*1.0472+.4;s+=F1(q+vec2(cos(a),sin(a))*r*.8,lod);}
  return s/7.;}
float flakes(vec2 px,float fl){
  float g=54.+60.*fl;float k=.55+.55*fl;
  vec2 q=px+vec2(fl*131.+sin(uSway*.31+fl*2.)*(4.+5.*fl)+px.y*.02*fl,uFlow*k+fl*77.);
  vec2 id=floor(q/g),f=fract(q/g)-.5;float r=h1(id+fl*9.);
  vec2 e=(f-(vec2(h1(id+3.),h1(id+5.))-.5)*.72)*g;
  float rr=(.6+.9*h1(id+8.))*(1.+1.3*fl*fl);float soft=.5+1.3*fl*fl;
  return ramp(rr+soft,rr-soft*.6,length(e))*step(1.-uSnow*.62,r)*(.85-.28*fl);
}
/* 雨。まっすぐ落ちる細い筋 */
float rain(vec2 px){float a=0.;for(int i=0;i<3;i++){float k=float(i),g=17.+9.*k;
  float id=floor((px.x+px.y*.03)/g);float len=230.+60.*k;
  float y=px.y-uFlow*(7.+2.*k)-h1(vec2(id,k))*900.;float row=floor(y/len);
  float f=fract(y/len)*len;float x=fract((px.x+px.y*.03)/g)-.2-.6*h1(vec2(id+3.,row+k));
  a+=ramp(.7/g*1.6,0.,abs(x))*ramp(0.,16.,f)*ramp(26.+8.*k,20.,f)*step(.45,h1(vec2(id,row)))*(.5+.2*k);}
  return a*uRain;}
/* 積もった雪。細かい粒の明暗と、ところどころの光。大きな起伏はなだらかにする */
float dunes(vec2 p){return ns(p*vec2(.013,.022)+2.)*.62+ns(p*vec2(.034,.052)+5.)*.26+ns(p*vec2(.085,.11)+9.)*.12;}
vec3 snowbed(vec2 px,float dep){
  vec2 p=vec2(px.x,dep*1.2);mat2 m=mat2(.8,.6,-.6,.8);
  float near=exp(-sq((px.y-uCentre.y-uHalf*.2)/200.));
  float slope=(dunes(p+vec2(-3.,5.))-dunes(p))*2.6;
  float fine=(ns(p*.62)-.5)*.30+(ns(m*p*.37+3.)-.5)*.30+(ns(m*m*p*.17+7.)-.5)*.17;
  float t=.80+slope*mix(.62,.85,near)*mix(1.,.55,uDark)+fine*mix(.34,.95,near)*mix(1.,.8,uDark)+mix(.30,.16,uDark)*(dunes(p)-.5);
  t=clamp(t,0.,1.05)*(1.-.18*ramp(60.,460.,dep));
  vec3 c=mix(uShade,uLit,t);
  vec2 q=m*p/2.4,id=floor(q);float r=h1(id);float sp=step(.986,r)*ramp(.62,.05,length(fract(q)-.5))*(.4+.6*h1(id+5.));
  return c+(uLit*.5+uLamp*.4)*sp*(.25+.75*near);}
/* 雨にぬれた地面。一面の浅い水が空を映し、雨粒の輪が広がる */
vec3 pool(vec2 px,float dep){
  float far=1.+dep/170.;vec2 p=vec2((px.x-uView.x*.5)/far,560.*log(far))*1.5+900.;vec2 h=vec2(0.);
  for(int i=0;i<4;i++){float k=float(i),g=70.+34.*k;vec2 w=p+vec2(k*53.,k*91.),id=floor(w/g);
    float life=uFlow*.022+h1(id+k)*7.,n=floor(life),f=fract(life);
    vec2 v=w-(id+.34+.32*vec2(h1(id+n),h1(id+n+9.)))*g;float l=length(v),R=f*g*.33;
    float a=(sin((l-R)*1.5)*exp(-sq((l-R+2.)/3.4)))*(1.-f)*(1.-f)*ramp(0.,.04,f)*step(.3,h1(id+n+4.));
    h+=v/max(l,1.)*a*mix(1.,.5,ramp(140.,340.,dep));}
  h+=(vec2(ns(p*vec2(.05,.16)+uFlow*.03),ns(p*vec2(.06,.2)+40.))-.5)*.035;
  float y=uGround-dep*.62+h.y*90.;
  vec3 m=sky(vec2(px.x+h.x*60.,clamp(y,0.,uView.y)),3.);
  m*=mix(.86,.30,ramp(0.,300.,dep));
  float near=ramp(0.,30.,dep);
  return max(m+uGlow*(h.y*.55-h.x*.25)*near,m*.45);}
/* 水をふくんだ雪では、低い所に水がたまる */
vec3 ground(vec2 px,float dep){
  if(uWet>.9)return pool(px,dep);vec3 c=snowbed(px,dep);if(uWet<.1)return c;
  float far=1.+dep/240.;vec2 p=vec2((px.x-uView.x*.5)/far,430.*log(far));
  float n=ns(p*.020+uSeed)*.62+ns(p*.052+4.)*.28+ns(p*.16+8.)*.10;float a=ramp(.50,.555,n);
  c*=mix(vec3(.62,.72,.80),vec3(.72,.82,.92),uDark);
  c*=1.-.35*ramp(.44,.51,n)*(1.-a);
  return mix(c,pool(px,dep)*1.15+uGlow*.05,a*.94);}
/* 上の字のまわりの度合い。ここでは雪を控え、字を読みやすく保つ */
float head(vec2 px){return 1.-ramp(uText.x,uText.x+min(190.,uView.y*.26),px.y);}
/* 雲のない夜の星と、雪のない山なみ */
vec3 bare(vec3 c,vec2 px){
  vec2 q=px/19.,id=floor(q);float r=h1(id+3.);vec2 e=fract(q)-.5-(vec2(h1(id+7.),h1(id+11.))-.5)*.8;
  c+=vec3(.75,.85,1.)*ramp(.62,.95,uDark)*step(.80,r)*ramp(.055,.0,length(e)-.012*h1(id))*(.12+.88*pow(h1(id+21.),3.))*(1.-ramp(.30,.56,px.y/uView.y));
  for(int i=0;i<3;i++){float k=float(i),x=px.x*(.006-.0012*k)+uSeed*3.+k*31.;
    float top=uView.y*(.545+.075*k)-(ns(vec2(x,k))-.35)*(64.-8.*k)-(ns(vec2(x*3.3,k+9.))-.5)*(20.+4.*k)-(ns(vec2(x*10.,k+5.))-.5)*7.;
    vec3 hill=mix(uShade,uMid,.5)*mix(vec3(.62,.40,.24)[i],vec3(.55,.34,.17)[i],uDark)*mix(vec3(.72,.95,1.30),vec3(1.),uDark);
    hill+=mix(uGlow,uMid,.4)*.16*(1.-k*.4)*ramp(0.,120.,px.y-top);
    c=mix(c,hill,ramp(-.8,.8,px.y-top));}
  return c;}
vec3 behind(vec2 px,float lod){if(uPlate>.5)return vec3(uPlate-1.);vec3 c=sky(px,lod);vec3 w=mix(uGlow,uLamp,.5)*mix(vec3(.90,.98,1.08),vec3(1.),ramp(0.,.3,uDark));if(uClear>.01)return mix(c,bare(c,px),uClear);
  if(uRain>.01)c+=uGlow*.16*rain(px);
  if(uSnow<.01)return c;return mix(c,w,(.62*flakes(px,0.)+.5*flakes(px,1.))*(1.-.75*head(px)));}
/* 明るい線と暗い線の対。氷の段が、光を片側で通し、片側でそらす */
vec2 pair(float s,float w){return vec2(exp(-sq((s-w*.75)/w)),exp(-sq((s+w*.75)/w)));}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uView.y*uDpr-gl_FragCoord.y)/uDpr;
  vec3 col=behind(px,0.);
  float crest=uGround+(ns(vec2(px.x*.011,uSeed))-.5)*mix(26.,0.,uWet)+(ns(vec2(px.x*.05,3.))-.5)*mix(7.,0.,uWet);
  float dep=px.y-crest;
  if(dep>-4.&&uPlate<.5)col=mix(col,ground(px,max(dep,0.)),ramp(-3.,4.,dep));
  vec2 d=vec2(px.x-uCentre.x,uCentre.y-px.y);float far=length(d);
  float sink=0.,ice0=0.;
  /* 角が取れて小さくなった氷では、縁の線を弱める */
  float ink=uLook.w*(1.-.72*ramp(.40,.58,uWorn)*(1.-.6*uRain));
  if(uLand>.01&&far<uHalf*1.1){
    /* 雪に落ちる影と、雪にうもれた下の枝先 */
    float sR=max(log2(9.*uSize/(2.*uHalf)),0.);
    float sh=F(d-vec2(5.,-9.),sR).r*.6+F(d-vec2(12.,-20.),sR+1.).r*.4;
    col*=1.-vec3(.50,.42,.32)*sh*uLand*uAlive;
    float line=-uHalf*.52+(ns(vec2(px.x*.045,9.))-.5)*16.+(ns(vec2(px.x*.17,2.))-.5)*5.;
    sink=ramp(3.,-3.,d.y-line)*uLand;
    col=mix(col,mix(col,uLit,.55),exp(-sq((d.y-line+4.)/5.))*F(d,sR).r*uLand);
  }
  if(uAlive>.001&&far<uHalf*1.05&&sink<.99&&(uWorn<.02||F1(turn(d),max(log2(26.*uSize/(2.*uHalf)),0.)).r>.01)){
    /* 生まれたばかりの粒には格子の目がないので、ならさずに読み、角と輪郭をそろえる */
    float mesh=uCell*ramp(9.,17.,uHalf/(uCell*1.16));
    float cell=max(log2(max(mesh,.01)*uSize/(2.*uHalf)),0.);
    float base=max(log2(uSize/(2.*uHalf*uDpr)),0.)+uWorn*4.6;
    vec4 f=F(d,base);float aa=max(fwidth(f.r)*.7,.01);float cover=ramp(.46-aa,.46+aa,f.r)*(1.-sink);
    if(cover>.001){
      vec2 L=normalize(uLight);
      float fine=max(base,cell+.15);
      vec4 g=F(d,fine);float ice=max(g.r,.3);
      vec4 g1=uWorn<.02?F(d,fine+1.3):g;float in1=g1.g*128./max(g1.r,.3)*uCell;                   /* 縁からの距離 px */
      float e=max(mesh*.9,.7);
      vec4 gx=F(d+vec2(e,0),fine),mx=F(d-vec2(e,0),fine),gy=F(d+vec2(0,e),fine),my=F(d-vec2(0,e),fine);
      vec2 out1=-vec2(gx.r-mx.r,gy.r-my.r)/(2.*e);float steep=length(out1);vec2 n=out1/max(steep,1e-4);
      float edge=(g.r-.46)/max(steep,.02);          /* 縁のすぐ内側の、細かい距離 px */
      vec2 dg=vec2(gx.g-mx.g,gy.g-my.g);float gg=max(length(dg),1e-5);vec2 dn=-dg/gg;
      /* 縁から少し入ると濃さは変わらなくなり、濃さから求めた向きは定まらない。そこでは深さから求めた向きを使う */
      n=mix(dn,n,ramp(.012,.06,steep));n/=max(length(n),1e-4);
      float keep=1.-ramp(.10,.55,uWorn);float smoothed=ramp(.03,.4,uWorn);
      vec2 q=turn(d)/uHalf;
      float t=g.b/ice;
      vec2 dt=vec2(gx.b/max(gx.r,.3)-mx.b/max(mx.r,.3),gy.b/max(gy.r,.3)-my.b/max(my.r,.3))/(2.*e);
      float gt=max(length(dt),1e-5);vec2 tn=dt/gt;
      /* 縁が一度に凍った所では時刻の差が読み取れないほど小さく、割ると点々になる */
      gt=max(gt,.0015);
      /* 六つの枝。軸に沿った向き ax と、軸からの横のずれ off（px） */
      float an=atan(q.y,abs(q.x)+abs(q.y)<1e-6?1.:q.x),k6=floor(an/1.0471976+.5)*1.0471976;
      vec2 axq=vec2(cos(k6),sin(k6));vec2 sdq=vec2(-axq.y,axq.x);
      float off=dot(q,sdq)*uHalf,along=dot(q,axq);
      float cs=cos(uSpin),sn=sin(uSpin);mat2 back=mat2(cs,sn,-sn,cs);
      vec2 ax=back*axq,sd=back*sdq;
      /* 面の傾き。中央の板は平ら、そのまわりは六方へ、枝は稜線の両側へわずかに傾く */
      float hub=uRing.x>0.?1.-ramp(-.6,.6,(t-uRing.x)/gt):0.;
      float mid=uRing.y>0.?(1.-ramp(-.6,.6,(t-uRing.y)/gt))*(1.-hub):0.;
      float arm=(1.-hub)*(1.-mid);
      float near1=exp(-abs(off)/(uHalf*mix(.045,.02,ramp(.3,.95,along))));          /* 稜線のそばほど、強く傾く */
      vec2 out2=d/max(far,1.);
      vec2 tilt=vec2(.10,.16)*hub+out2*.8*mid+(sd*clamp(off/2.5,-1.,1.)*.8*near1+out2*.30*ramp(.1,.9,far/uHalf))*arm;
      tilt=mix(vec2(.1,.16),tilt,keep);
      float face1=dot(tilt,L);                        /* 光を向く面は明るく、そむく面は暗い */
      /* 氷の厚みで、うしろの空は上下が入れかわって見える。面の傾きだけ、見える所がずれる */
      vec2 far1=vec2(px.x,2.*uCentre.y-px.y)+vec2(tilt.x,-tilt.y)*uHalf*.7;
      vec3 thru=mix(behind(px+vec2(3.,-5.)+vec2(tilt.x,-tilt.y)*9.,0.),col,uLand);
      /* 水の膜におおわれるほど、向こうが透ける */
      float solid=uLook.x*(1.-.5*uRain*ramp(.0,.25,uWorn));
      vec3 body=mix(thru,mix(sky(far1,1.5),mix(uShade,uLit,.30),uLand*.8),solid);
      float haze1=ramp(.28,.78,ns(q*1.7+uSeed)*.65+ns(q*4.1+uSeed*3.)*.35);
      float sweep=exp(-sq((dot(d,L)/uHalf-.28+.12*ns(q*2.+9.))/.30));   /* 平らな面に映る、光の帯 */
      float grain=mix(.25,.02,uDark)+.55*haze1*haze1+mix(.8,1.25,uDark)*sweep;body*=mix(vec3(.92,.98,1.05),vec3(.88,1.,1.16),uLand);
      vec3 c=body*(1.-solid*.10)+uLamp*mix(vec3(1.),vec3(.62,.92,1.25),uDark)*solid*mix(.30,.20,uDark)*grain;
      c*=1.+uLook.y*face1*mix(.5,.6,uDark);
      c+=uLamp*uLook.y*max(face1,0.)*mix(.16,.15,uDark);
      /* 朝夕は、低い光が氷の中を通り、光の側は暖かく、陰の側は空の青を帯びる */
      float dusk=max(0.,1.-abs(uDark-.45)/.45);
      if(dusk>.01){float to=ramp(-.75,.75,-d.y/uHalf*.7+face1*1.5+(haze1-.5)*.4);
        vec3 tint=mix(vec3(.74,.93,1.34),vec3(1.30,.98,.80),to);
        c=mix(c,(dot(c,vec3(.2126,.7152,.0722))*1.12+.02)*tint,.78*dusk);}
      /* 角が取れてきた氷は、縁へ向かって丸く落ちこむ。光の側に照り、反対側に陰が出る */
      float swell=ramp(.15,1.,far/(uHalf*.80));float fallen=1.-ramp(0.,uHalf*.12,in1);
      float face2=dot(out2,L)*max(swell,fallen);
      c*=1.+smoothed*(.26*face2-.06*fallen)-uRain*smoothed*.30*fallen*(.6-.6*dot(out2,L));
      c+=uLamp*smoothed*(.10*sq(max(face2,0.))+.42*uRain*exp(-sq((far/uHalf-.42)/.10))*ramp(.72,1.,dot(out2,L)));
      /* 融けた水は縁に厚くたまり、光を集めて明るい帯をつくる */
      float film=uRain*ramp(.02,.2,uWorn);
      if(film>.01){float up1=ramp(-.5,.9,dot(n,L));
        c=mix(c,c*1.10+uLamp*mix(.10,.05,uDark),film);
        c+=uLamp*film*(.30*up1*exp(-sq((in1-5.5)/2.6))+.13*(1.-up1)*exp(-sq((in1-9.)/4.5)));
        /* 氷の上に残る水の粒。下の縁が明るく、左上に照りがある */
        for(int i=0;i<2;i++){float k=float(i),g1=34.-13.*k;vec2 w1=q*uHalf+k*17.+300.,id1=floor(w1/g1);
          float r1=g1*(.13+.15*h1(id1+k+floor(uSeed*97.)));vec2 v1=back*(w1-(id1+.5+.4*(vec2(h1(id1+3.),h1(id1+8.))-.5))*g1)/r1;float l1=length(v1);
          float on1=step(.42,h1(id1+13.))*film*ramp(r1*.4,r1*1.1,in1);if(l1>1.15||on1<.01)continue;
          vec3 b1=c*(.86+.42*ramp(-.2,1.,-v1.y+v1.x*.4)*l1)-c*.22*ramp(.6,1.,l1)*ramp(-.2,.8,v1.y);
          b1+=uLamp*.8*ramp(.34,.1,length(v1-vec2(-.34,.40)));
          c=mix(c,b1,on1*ramp(1.+.7/r1,1.-.7/r1,l1));}}
      /* 段差。板の縁は、光の側で明るく、反対側で暗い */
      vec2 o1=vec2(n.x,n.y);
      /* 後ろを通る雪の粒で縁の線の明暗が入れかわらないように、空の明るさで決める */
      float lum=uPlate>.5?.12:dot(uLand>.01?col:sky(px,0.),vec3(.21,.72,.07));float bright=ramp(.22,.55,lum);
      float s=dot(o1,L);float side=ramp(-.35,.55,s);
      float part=.55+.45*ramp(.3,.7,ns(q*2.6+uSeed));
      /* 縁の斜面。幅があり、光の側は遠くの明るい空を、反対側は暗い空を映す */
      float w=uLook.z*mix(.75,1.25,side);
      float bev=ramp(w+1.,w-1.2,in1)*(.45+.55*ramp(.25,.6,ns(q*5.+uSeed*2.)));
      vec3 hi=mix(uLamp,vec3(.80,.91,1.),uDark*.6),lo=sky(vec2(px.x,uView.y*.04),2.)*mix(.55,.35,uDark);
      bev*=mix(.2,1.,mesh/uCell);
      c=mix(c,mix(lo,mix(c,hi,.55),side),bev*ink*mix(.72,.85,side)*mix(1.,part,uDark*.5));
      /* 輪郭。明るい空の前では暗い線、暗い空の前では明るい線 */
      float line=exp(-sq((edge-.7)/.75));
      c=mix(c,lo*.8,line*bright*(1.-.35*side)*.9*ink);
      c+=hi*line*(1.-bright)*(mix(.30,.38,uDark)+mix(1.1,1.5,uDark)*side*part)*ink;
      /* 斜面の内側の折れ目 */
      float fold=exp(-sq((in1-w-1.)/.7))*part;
      c*=1.-fold*mix(.30,.10,1.-side)*ink;c+=hi*fold*(1.-side)*.20*ink;
      if(keep>.01){
        float deep=ramp(w+1.5,w+4.,in1)*ramp(1.5,4.5,edge)*keep;
        /* 重なった板の段差。内側の二本は中央の六角、外の一本は枝の付け根 */
        float ts=-dot(tn,L);
        for(int i=0;i<3;i++){float T=uRing[i];if(T<=0.)continue;
          float f1=(t-T)/gt;if(abs(f1)>7.)continue;
          float pw=i==0?1.05:.8;vec2 p=mix(pair(-f1,pw),pair(f1,pw),ramp(-.6,.6,ts));
          float sunny=ramp(-.55,.75,ts)*(.7+.3*part);float k=deep*(i==2?.55:1.)*mix(.22,1.,sunny);
          c=mix(c,lo,p.y*k*mix(.55,.65,uDark)*ink);c+=hi*p.x*k*mix(.45,.70,uDark)*ink;
        }
        /* 枝の中心の稜線。付け根で太く、先で細く消える */
        float run=ramp(hub>0.||mid>0.?1.:.0,0.,hub+mid)*ramp(w+2.,w+7.,in1);
        float rs=dot(sd,L)>0.?1.:-1.;vec2 rp=pair(off*rs,mix(1.15,.7,ramp(.3,.95,along)));
        c=mix(c,lo,rp.y*run*keep*.6*ink);c+=hi*rp.x*run*keep*mix(.55,.75,uDark)*ink;
        /* 切れこみと枝の付け根。育つ途中の縁が細かく重なり、明暗がいちばん鋭い */
        float R=max(log2(13.*uSize/(2.*uHalf)),0.);
        float hollow=F(d+dn*in1,R).r;
        float root=ramp(.57,.70,hollow)*ramp(uLook.z*2.+17.,8.,in1)*ramp(w+.5,w+2.,in1)*keep;
        if(root>.01){float ds=dot(dn,L),lean=ramp(-.35,.35,ds);
          for(int i=0;i<3;i++){float at=w+3.+3.7*float(i)+(ns(q*15.+float(i)*3.)-.5)*3.4;vec2 p=mix(pair(in1-at,.62),pair(at-in1,.62),lean);
            float bit=ramp(.30,.42,ns(q*8.+float(i)*5.+uSeed));float k=root*bit*(.5+.5*abs(ds));
            c=mix(c,lo,p.y*k*.75);c+=hi*p.x*k*mix(.7,.85,uDark);}
        }
      }
      ice0=cover*uAlive;col=mix(col,c,ice0);
    }
  }
  /* 雪が融けきった雫。丸い水は、うしろの景色を上下さかさに映す */
  if(uDrop.z>.5){vec2 v=(px-uDrop.xy)/uDrop.z;float l=length(v);if(l<1.2){
    vec3 b=behind(uDrop.xy-v*uDrop.z*7.,1.);float rim=ramp(.55,1.,l);
    b*=1.-.55*rim*ramp(.4,-.6,v.y+v.x*.4);b+=uLamp*(.5*ramp(.30,.0,length(v-vec2(-.34,-.42)))+.22*rim*ramp(-.1,.9,v.y));
    col=mix(col,b,ramp(1.+.8/uDrop.z,1.-.8/uDrop.z,l)*min(1.,uDrop.z/6.));}}
  if(uPlate<.5&&uSnow>.01){vec3 w=mix(uGlow,uLamp,.4);col=mix(col,w,.34*uSnow*flakes(px,2.4)*mix(1.,ramp(.8,1.1,far/uHalf),uAlive)*(1.-.85*head(px)));}
  /* 字のうしろは、濃い字なら明るく、淡い字なら暗く保つ */
  if(uPlate<.5){float l=dot(col,vec3(.2126,.7152,.0722));
    float a=head(px)*(1.-ramp(-3.,4.,dep))*(1.-ice0*.85),b=ramp(max(uText.y-130.,uText.x+4.),max(uText.y,uText.x+34.),px.y)*(1.-ice0*.85);
    float up=max(a*uText.z,b*uText.w),dn=max(a*(1.-uText.z),b*(1.-uText.w));
    float k=mix(1.,min(1.,.135/max(l,1e-4)),dn);vec3 hue=mix(mix(uShade,uMid,.35),uMid*uMid*2.,.6*(1.-uDark)*(1.-uBase));col=mix(col*k,hue*l*k/dot(hue,vec3(.2126,.7152,.0722)),1.-k*k*k);l=dot(col,vec3(.2126,.7152,.0722));
    col+=max(0.,.36-l)*up;}
  vec3 s=srgb(clamp(col,0.,1.));
  s+=(h1(gl_FragCoord.xy-.5)+h1(gl_FragCoord.yx+4096.5)-1.)/255.;
  o=vec4(s,1.);
}`;
