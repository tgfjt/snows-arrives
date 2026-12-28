export const QUAD = `#version 300 es
void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0.,1.);}`;

/**
 * 六角格子の「凍った時刻」から、ある時刻の結晶の場をなめらかに起こす。
 * R 氷の濃さ / G 縁からの深さ ÷ 128 / B 凍った時刻 × 氷の濃さ / A いちばん大きかったときの形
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
  float k2=mix(.24,.62,smoothstep(15.,36.,uSpan));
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
}`;

const NOISE = `
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y);}`;

/** 雲の形。ゆるやかな模様なので、小さく描いて引き伸ばす。R 濃さ / G 光の当たりかた */
export const FOG = `#version 300 es
precision highp float;
uniform vec2 uView,uGrid,uLight;uniform float uFlow,uSeed;
out vec4 o;${NOISE}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*ns(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.5;}return s;}
/* もくもくとした丸みと、そのあいだの深い切れこみ */
float ball(vec2 p){vec2 i=floor(p),f=fract(p);float m=1.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y);
  vec2 e=g+vec2(h1(i+g),h1(i+g+37.))-f;m=min(m,dot(e,e));}return 1.-m;}
float bulge(vec2 p){p=mat2(.83,.56,-.56,.83)*p;return ball(p)*.52+ball(p*2.1+3.1)*.28+ball(p*4.3+9.7)*.14+ball(p*8.9+1.3)*.06;}
float puff(vec2 q){q+=uSeed;vec2 w=vec2(fbm(q*1.1+3.),fbm(q*1.1+19.))-.5;return fbm(q*1.5+w*.9)*.62+(bulge(q*2.6+w*1.1)-.55)*.5+.17;}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uGrid.y-gl_FragCoord.y)/uGrid*uView;
  float m=max(uView.y,700.);
  vec2 q=vec2(px.x,px.y*1.55+uFlow*.85)/m;
  float d=puff(q);
  vec2 to=vec2(uLight.x,-uLight.y);
  float lit=d-.6*puff(q+to*.03)-.4*puff(q+to*.09);
  o=vec4(d,.5+lit*3.,0.,1.);
}`;

/** 空と氷。色はすべて uStrip（空の帯）と、そのときの光の色から作る。 */
export const VIEW = `#version 300 es
precision highp float;precision highp sampler2D;
uniform sampler2D uField,uStrip,uAir,uFog;
uniform vec2 uView,uCentre,uLight;
uniform vec3 uGlow,uLit,uShade;
uniform float uDpr,uHalf,uCell,uSize,uSpin,uAt,uSee,uFlow,uStreak,uDay,uRead,uReading,uSteps,uMelt,uAlive,uPlate,uSway,uCells,uGround,uHill,uPuff,uWarm,uDawn,uSpark;uniform vec3 uSun;
uniform vec4 uText[3];
out vec4 o;
${NOISE}
const vec3 Y=vec3(.2126,.7152,.0722);
vec3 srgb(vec3 c){return mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));}
vec4 strip(float u){return texture(uStrip,vec2(clamp(u,.002,.998),.5));}
/* 地上に近づくと、画面の上のほうに高い空まで見上げる */
float at(vec2 px){return uAt+(px.y/uView.y-.5)*uSee-min(uHill,1.4)*.24*(1.-px.y/uView.y);}
/* 字のある所からの近さ。1 = 字のうしろ */
float words(vec2 px){float w=0.;
  for(int i=0;i<3;i++){vec4 r=uText[i];vec2 e=max(max(r.xy-px,px-r.zw),0.);w=max(w,smoothstep(110.,0.,length(e)));}return w;}
vec3 air(vec2 px){
  vec4 s=strip(at(px));vec4 f=texture(uFog,vec2(px.x,uView.y-px.y)/uView);
  /* 雲の層の上と下の境目を、雲の形のとおりに波打たせる。落ちると、この縁を突き抜けていく */
  float bend=(f.r-.5)*.24;float cov=(smoothstep(.2,.8,strip(at(px)+bend).a)+smoothstep(.2,.8,strip(at(px)+bend-.035).a)+smoothstep(.2,.8,strip(at(px)+bend+.035).a))/3.;
  float over=smoothstep(.3,.72,strip(at(px)+bend-.05).a);
  float d=cov*(.24+.76*smoothstep(.4,.58,f.r));float rim=max(cov-over,0.);
  /* 地平の見える高さでは、うすい雲が光を受けてたなびく */
  float thin=min(uHill,1.)*smoothstep(.4,.72,f.r)*smoothstep(.95,.3,px.y/uView.y);d=max(d,.75*thin);
  /* 雲の層の下にも、遠くの雲がうすくかかる */
  d=max(d,.34*smoothstep(.42,.72,f.r)*mix(.4,1.,uDay));
  float lit=clamp(f.g+rim*.55,0.,1.);
  vec3 shade=s.rgb*mix(.52,.46,uDay),bright=s.rgb*mix(1.8,1.5,uDawn)+uGlow*mix(vec3(.7,.95,1.2),vec3(1.12,.74,.84),uDawn)*mix(.016,.105,uDay);
  vec3 c=mix(s.rgb*(1.-.16*s.a),mix(shade,bright,smoothstep(.28,.78,lit)),d*.92);
  /* 手前を流れる雲。奥の雲より大きく、速く、うすい */
  vec2 q=vec2(px.x,uView.y-px.y)/uView;vec4 g=texture(uFog,(q-.5)*.5+.5);
  float near=smoothstep(.46,.68,g.r)*cov;
  c=mix(c,mix(shade*1.2,bright*1.12,smoothstep(.25,.85,g.g)),near*.4);
  /* 日の差してくる上の隅から、光がひろがる */
  float beam=exp(-1.9*length((px-vec2(.5+uLight.x*1.1,-.06)*uView)/uView.y));
  c=max(mix(vec3(dot(c,Y)),c,1.18),0.);
  c+=uGlow*mix(vec3(.55,.85,1.2),vec3(1.15,.66,.6),uDawn)*beam*mix(.01,.15,uDay)*(.55+.6*d*lit);
  /* 画面の端を落とし、結晶のまわりへ目を集める */
  vec2 v=(px-vec2(.5,.42)*uView)/max(uView.x,uView.y);
  return c*(1.12-1.1*dot(v,v));
}
/* 遠くの山と野。地上が近づくと、下からせり上がる */
vec3 land(vec2 px,vec3 col){
  if(uHill<.001)return col;
  vec3 low=strip(1.).rgb;
  for(int i=0;i<3;i++){float k=float(i);
    float x=px.x/uView.y*(1.6+.5*k)+k*9.;
    float h=(ns(vec2(x*1.2,k))*.6+ns(vec2(x*2.7,k+4.))*.28+ns(vec2(x*7.,k+8.))*.12)*(.17-.045*k);
    /* 雪の届かない日は、結晶のすぐ下に地平を置く。文の後ろは、静かな地面だけにする */
    float open=step(8e4,uGround);h*=mix(1.,k<.5?.6:.3,open);
    float top=uView.y*(1.16-mix(.34-.075*k,.395-.018*k,open)*uHill-h*uHill);
    float lie=top;/* 木を除いた、地面そのものの高さ */
    /* 手前の二つの尾根には、林が小さく並ぶ。雪国では針葉樹、ほかでは丸い木立 */
    if(k>.5){float s1=mix(5.,8.5,k-1.);float tx=px.x/s1+k*31.+floor(uSteps*7.)*13.;float id=floor(tx);float wood=smoothstep(.42,.62,ns(vec2(tx*.045,k+20.)));
      float tall=h1(vec2(id,k+3.));float side=abs(fract(tx)-.5-(h1(vec2(id,k+5.))-.5)*.34)*mix(2.5,1.7,tall);top-=wood*s1*min(uHill,1.)*(.35+(.5+1.7*tall*tall)*mix(pow(max(1.-side,0.),1.5),.55*sqrt(max(1.-side*side,0.)),open));}
    float a=smoothstep(-1.5-1.*(2.-k),1.5+1.*(2.-k),px.y-top);
    vec3 c=mix(low,vec3(dot(low,Y))*mix(vec3(.66,.96,1.45),vec3(.96,.92,1.2),uDawn),.85)*(mix(.78,1.5,uDay*step(8e4,uGround))-.24*k)+uShade*vec3(.5,.9,1.3)*(.006+.012*k);
    /* 雪が届く土地では、遠くの野にも雪がある */
    float roll=ns(vec2(px.x/60.+k*5.,(px.y-lie)/16.));/* 足もとの雪と同じ色を、遠いほど空の色にかすませる */
    vec3 snow=mix(uLit,uShade,clamp(.3+.55*smoothstep(0.,uView.y*.16,px.y-lie)-.35*(roll-.5),0.,1.));c=mix(c,mix(snow,low,.52-.17*k),step(uGround,8e4));
    c*=1.-.3*smoothstep(0.,uView.y*.2,px.y-lie)*step(uGround,8e4);
    /* 斜面のうねり。月や日に向く側が明るく、裏は沈む */
    vec2 dq=vec2(px.x/(210.-40.*k)+k*7.,(px.y-lie)/(44.-8.*k)+px.x/420.);float dune=ns(dq)*.65+ns(dq*2.4+4.)*.35;float dlit=dune-(ns(dq+vec2(-.22,-.2))*.65+ns(dq*2.4+4.+vec2(-.5,-.45))*.35);
    /* 雪のない土地では、山なみのふもとに靄がたまり、奥ほどかすむ */
    float bare=step(8e4,uGround);c=mix(c,mix(low,uGlow*mix(.02,.3,uDay)+low*.7,.5)*(1.05-.16*k),bare*(.25+.6*smoothstep(0.,uView.y*(.1+.03*k),px.y-lie)*(1.-.28*k)));
    c*=1.+(1.-bare)*clamp(dlit*.4,-.1,.14)+(1.-bare)*.08*(ns(px*.4)-.5);
    float dark=smoothstep(.0,3.,px.y-top)*smoothstep(mix(3.,5.,k*.5),0.,px.y-lie)*step(.5,k)*smoothstep(.42,.62,ns(vec2((px.x/mix(5.,8.5,k-1.)+k*31.+floor(uSteps*7.)*13.)*.045,k+20.)));c=mix(c,low*.35,.75*dark);
    /* 日のそばの稜線は、光を受けて縁が明るむ */
    c+=uGlow*uSun.z*.3*exp(-length((px-uSun.xy)/uView.y)*7.)*exp(-max(px.y-top,0.)/(8.+9.*(2.-k)))*a;
    col=mix(col,c,a);
  }
  /* 雪の届かない日の地面。ぬれた野が空を映し、日の暮れたあとは、遠くに人家の明かりがともる */
  if(uGround>=8e4){
    float y0=uView.y*(1.16-.352*uHill);float far=max(px.y-y0,0.)/uView.y;
    float gy=1./(far+.035);float wetland=ns(vec2((px.x-uView.x*.5)*gy*.006+4.,gy*2.2))*.6+ns(vec2((px.x-uView.x*.5)*gy*.013,gy*5.))*.4;
    vec3 mirror=mix(low,strip(.9).rgb,.5)*mix(1.1,1.35,uDay)+uGlow*mix(.012,.05,uDay);
    float on=smoothstep(0.,.012,far)*min(uHill,1.);
    col=mix(col,mix(col*.84,mirror,smoothstep(.3,.8,wetland)*smoothstep(.17,.02,far)),on*.85);col*=1.-.25*on*smoothstep(.03,.2,far);
    /* 雨の日は、水面に輪がひろがる */
    float wetsky=texture(uAir,vec2(.99,.5)).g;
    if(wetsky>.01&&far>0.&&far<.2){for(int i=0;i<2;i++){float cell=mix(46.,70.,float(i));vec2 q=vec2((px.x-uView.x*.5),(px.y-y0)*4.2)/cell;vec2 id=floor(q);
      float t=fract(uSway*.55+h1(id+float(i)*9.));vec2 e=fract(q)-.5-(vec2(h1(id+3.),h1(id+5.))-.5)*.3;float l=length(e);
      col+=uGlow*mix(.1,.2,uDay)*smoothstep(.035,.0,abs(l-t*.42))*(1.-t)*smoothstep(.2,.1,far)*step(.35,h1(id+7.))*min(uHill,1.);}}
    float dusk=1.-smoothstep(.35,.8,uDay);
    if(dusk>.01)for(int i=-1;i<=1;i++){float cx=floor(px.x/17.)+float(i);float q=h1(vec2(cx,51.));if(q<.62)continue;
      vec2 at=vec2((cx+.2+.6*h1(vec2(cx,53.)))*17.,y0-3.-9.*h1(vec2(cx,57.)));float l=length(px-at);
      float pool=exp(-abs(px.x-at.x)/2.2)*exp(-max(px.y-y0,0.)/26.)*step(y0,px.y);
      col+=vec3(1.,.66,.32)*dusk*min(uHill,1.)*(1.-words(px))*(smoothstep(1.5,.5,l)*.8+.12*exp(-l/5.)+.05*pool);}
  }
  return col;
}
/* 足もとの雪。粒の見える近さで、奥の縁に光が当たる */
float crest(float x){float u=x/uView.x;float by=mix(.2,1.,smoothstep(uHalf*.7,uHalf*1.8,abs(x-uCentre.x))*step(.5,uAlive)+step(uAlive,.5));
  return by*(ns(vec2(u*1.7+2.,3.))-.5)*34.+(ns(vec2(x*.03,7.))-.5)*6.+(ns(vec2(x*.24,1.))-.5)*1.6;}
vec4 snowbed(vec2 px){
  float d=px.y-uGround-crest(px.x);
  float a=smoothstep(-1.2,1.,d);if(a<=0.)return vec4(0.);
  float deep=smoothstep(0.,uView.y*.30,d);
  vec2 q=px/vec2(260.,92.)+vec2(3.,uGround*-.0135);
  float roll=ns(q)*.6+ns(q*2.3+5.)*.4-.5;
  float grain=(ns(px*.62)-.5)*.6+(h1(floor(px*1.3))-.5)*.25;
  float near=exp(-d/46.);
  vec3 c=mix(uLit,uShade,clamp(.34+.62*deep-roll*.6*(1.-.75*deep)-near*.45,0.,1.));
  c*=1.+grain*mix(.05,.2,near);
  vec2 gc=floor(px/9.);float gl=step(.86,h1(gc+3.))*smoothstep(1.,.2,length((fract(px/9.)-.5-(vec2(h1(gc+5.),h1(gc+8.))-.5)*.7)*9.))*exp(-d/90.);c+=uGlow*gl*mix(.4,.3,uDay);
  return vec4(c,a);
}
vec4 F(vec2 d,float lod){
  float c=cos(uSpin),s=sin(uSpin);vec2 p=mat2(c,-s,s,c)*d;vec4 f=textureLod(uField,p/uHalf*.5+.5,lod);
  /* 格子の目が数えられるほど小さいうちは、縁を斜めに落とした六角板として描く */
  float young=smoothstep(22.,12.,uCells);if(young<.001)return f;
  vec2 b=abs(p)/uCell;float r=(uCells-max(b.y,b.y*.5+b.x*.8660254)/.8660254)*.8660254;
  float w=.4*exp2(max(lod-max(log2(uCell*uSize/(2.*uHalf)),0.)+1.,0.)*.6);
  float on=smoothstep(-w,w,r);float rr=r/max(uCells,1.);
  float hill=on*min(r,uCells*.24)/128.;
  return mix(f,vec4(on,hill,on*f.b/max(f.r,.05),on),young);}
/* 場の傾き。x は氷の縁、y は縁からの深さ（1 セルで 1） */
vec4 H(vec2 d,float lod){vec4 f=F(d,lod);f.g/=max(f.r,.25);return f;}
vec4 slope(vec2 d,float e,float lod){
  vec4 h=H(d+vec2(e,0),lod)-H(d-vec2(e,0),lod),v=H(d+vec2(0,e),lod)-H(d-vec2(0,e),lod);
  return vec4(h.r,v.r,h.g*128.,v.g*128.)/(2.*e)*uCell;}
/* 融けていく形。枝は先から縮み、切れこみは水で埋まり、最後にひとつの丸い滴になる。0.5 が水の縁 */
float wet(vec2 d,float lod){
  lod+=2.6*smoothstep(.1,.7,uMelt);
  lod+=1.2;float b=F(d,lod).r*2.;for(int i=0;i<6;i++){float t=float(i)*1.0472;b+=F(d+vec2(cos(t),sin(t))*uHalf*.022*(1.+3.6*uMelt),lod).r;}
  float R=uHalf*mix(1.25,.19,smoothstep(0.,1.,uMelt));
  /* 融けはじめは、枝のすき間に水を張らない */
  return b/8.*mix(1.,.0,smoothstep(.75,1.,uMelt))-.2*smoothstep(.45,.25,uMelt)+.5*smoothstep(.75,1.,uMelt)+(R-length(d))/uHalf*mix(.12,7.,uMelt*uMelt);}
vec4 water(vec2 d,float lod,vec3 behind){
  float e=max(uHalf*.012,1.);float v=wet(d,lod);if(v<.3)return vec4(0.);
  vec2 g=vec2(wet(d+vec2(e,0),lod)-wet(d-vec2(e,0),lod),wet(d+vec2(0,e),lod)-wet(d-vec2(0,e),lod))/(2.*e);
  float gl=max(length(g),1e-5);float a=smoothstep(-.8,.8,(v-.5)/gl);
  float thick=mix(.5,.19*7.,smoothstep(.5,1.,uMelt));float q=clamp((v-.5)/thick,0.,1.);
  vec2 n=-g/gl*(1.-q);float l=1.-q;float z=sqrt(max(0.,1.-l*l));
  vec3 c=mix(strip(uAt-n.y*.5*(1.6-z)).rgb,behind,.72)*mix(1.45,1.05,l);
  c*=1.-.5*smoothstep(.7,1.,l);
  c+=uGlow*mix(.55,.8,uDay)*smoothstep(.2,.06,length((n-uLight*.6)*vec2(1.,1.5)));
  c+=vec3(.5,.7,1.)*mix(.16,.1,uDay)*smoothstep(.72,.98,l);
  c+=uGlow*.22*smoothstep(.45,.95,l)*smoothstep(.0,1.,-dot(n,uLight));
  return vec4(c,a);
}
/* まわりの雪。大きさの違う層が、同じ 1 つの速さで動く。手前の層は大きくぼける */
float flakes(vec2 px,float fl){
  float g=70.+62.*fl;float k=.55+.55*fl;
  vec2 q=px+vec2(fl*131.+sin(uSway*.31+fl*2.)*(4.+5.*fl)+px.y*.02*fl,uFlow*k+fl*77.);
  vec2 id=floor(q/g),f=fract(q/g)-.5;float r=h1(id+fl*9.);
  vec2 e=(f-(vec2(h1(id+3.),h1(id+5.))-.5)*.72)*g;
  vec2 centre=px-e;float len=1.+uStreak*k;e.y/=len;
  float rr=(.7+.9*h1(id+8.))*(1.+.8*fl*fl);float soft=.6+1.1*fl*fl;
  float on=smoothstep(rr+soft,rr-soft,length(e));if(on<=0.)return 0.;
  /* 雲の境目で粒が切れないように、量は粒の中心の高さで決める */
  float amount=textureLod(uAir,vec2(clamp(at(centre),0.,1.),.5),0.).r;
  return on*step(.01,amount)*step(1.-.62*amount,r)*(.95-.3*fl)/sqrt(len);
}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uView.y*uDpr-gl_FragCoord.y)/uDpr;
  vec3 col=vec3(0.);float calm=1.;vec4 a=vec4(0.);
  if(uPlate<.5){
    float w=words(px);calm=1.-w;
    col=air(px);
    /* 雲のない夜の星。落ちるにつれて、地平の明るさに消える */
    if(uDay<.5){
      vec2 g=px/38.;vec2 id=floor(g);float r=h1(id+31.);
      vec2 e=(fract(g)-.5-(vec2(h1(id+11.),h1(id+17.))-.5)*.8)*38.;float b=h1(id+23.);
      float clear=(1.-smoothstep(.02,.3,strip(at(px)).a))*smoothstep(1.1,.4,at(px))*smoothstep(.5,.0,uDay);
      col+=uGlow*step(.62,r)*smoothstep(1.05+b*.6,.1,length(e))*(.1+1.2*b*b*b*b)*clear;
    }
    /* 朝夕は、地平のすぐ上だけが明るく焼ける */
    float low=min(uGround,uView.y*.9);
    float up=max(low-px.y,0.)/uView.y;
    vec3 fire=mix(vec3(1.,.56,.3),vec3(.74,.36,.46),smoothstep(.0,.3,up));
    col=mix(col,fire*mix(.34,.62,uDay),min(uHill,1.)*uWarm*(.72*exp(-up*7.)+.16*exp(-up*2.2)));
    /* 晴れた空では、低い日のまわりが広く明るむ */
    if(uSun.z>.001){float q=length((px-uSun.xy)/uView.y);col+=uGlow*uSun.z*(.07*exp(-q*3.6)+.4*exp(-q*13.)+1.2*smoothstep(.021,.009,q));}
    col=land(px,col);
    /* 白い字が読める暗さを、字のうしろでは必ず保つ。切りそろえずに圧縮して、雲や雪の濃淡を残す */
    float y=dot(col,Y);col*=mix(1.,.165*(1.-exp(-y/.165))/max(y,1e-4),w);
    a=texture(uAir,vec2(clamp(at(px),0.,1.),.5));
    vec3 white=uGlow*mix(.34,.62,uDay);
    for(int L=0;L<2;L++)col+=white*flakes(px,float(L))*calm*.8;
    float dry=mix(1.,smoothstep(1.,1.3,length(px-uCentre)/uHalf),uAlive*(1.-smoothstep(.3,.85,uMelt)));
    if(a.g>.01)for(int L=0;L<2;L++){
      float fl=float(L);float g=26.+20.*fl;float c=floor(px.x/g+fl*.5);float sp=360.+240.*h1(vec2(c,fl));
      float yy=(px.y-uFlow*(1.5+.9*fl))/sp+h1(vec2(c,7.+fl))*9.;float s=fract(yy);
      float on=step(1.-.7*a.g,h1(vec2(floor(yy),c+fl*40.)));
      float x=abs(fract(px.x/g+fl*.5)-.5-(h1(vec2(c,2.))-.5)*.7)*g;
      float len=.04+.10*fl+.05*uStreak;
      col+=uGlow*.27*on*smoothstep(0.,len*.8,s)*smoothstep(len+.02,len,s)*smoothstep(1.1,.3,x)*calm*dry;
    }
  }
  vec2 d=vec2(px.x-uCentre.x,uCentre.y-px.y);float far=length(d);
  /* 積もった雪は結晶のうしろにあり、下の 2 本の枝の先が雪に載る */
  vec4 bed=vec4(0.);vec2 tip[2];float close=0.;
  if(uPlate<.5&&uGround<uView.y+60.){
    bed=snowbed(px);
    float lean=mod(uSpin+.5236,1.0472)-.5236;close=smoothstep(50.,0.,uGround-uCentre.y-uHalf*.61)*uAlive;
    float sh=.5*smoothstep(uHalf*.95,0.,length((px-vec2(uCentre.x-uLight.x*uHalf*.3,uCentre.y+uHalf*.77))/vec2(1.,.2)));
    for(int i=0;i<2;i++){float q=lean-1.0472*(1.+float(i));tip[i]=uCentre+vec2(cos(q),-sin(q))*uHalf*.858;
      sh+=.9*smoothstep(uHalf*.2,0.,length((px-tip[i]-vec2(-uLight.x*uHalf*.06,2.))/vec2(1.,.34)));}
    bed.rgb*=mix(vec3(1.),vec3(.5,.6,.76),.85*min(sh,1.)*close);
    col=mix(col,bed.rgb,bed.a);
  }
  vec3 sky=uPlate>.5?strip(.72).rgb:col;
  float alpha=0.;float shown=uAlive*(1.-smoothstep(.3,.85,uMelt));
  if(uMelt>.001&&far<uHalf*1.2){float cl=max(log2(uCell*uSize/(2.*uHalf)),0.);vec4 w=water(d,cl+1.,col);col=mix(col,w.rgb,w.a*uAlive*smoothstep(0.,.12,uMelt));}
  if(shown>.001&&far<uHalf*1.5){
    float base=max(log2(uSize/(2.*uHalf*uDpr)),0.);float cell=max(log2(uCell*uSize/(2.*uHalf)),0.);
    float top=log2(uSize);vec2 L0=normalize(uLight);vec3 lamp=mix(mix(uGlow,vec3(.62,.86,1.22),.7)*1.22,mix(uGlow,vec3(.9,.97,1.05),.45)*vec3(.92,.98,1.05),uDay);
    /* 氷が散らす光。輪郭のまわりだけ、空気がうすく明るむ */
    float halo=0.;for(int i=0;i<6;i++){float t=float(i)*1.0472+.4;halo+=F(d*.96+vec2(cos(t),sin(t))*uHalf*.075,top-4.6).r;}
    /* 明るい空と雪の前では、結晶のうしろがわずかに翳って、輪郭が立つ */
    if(uPlate<.5)col*=1.-vec3(.5,.36,.2)*halo/6.*shown*mix(.45,1.,uDay)*mix(.75+.35*uDawn,1.1,bed.a);
    if(uPlate<.5)col+=lamp*halo/6.*smoothstep(1.5,.8,far/uHalf)*mix(.035,.06,uDay)*shown;
    if(far<uHalf*1.02){
    vec4 f=F(d,base);float aa=max(fwidth(f.r)*.75,.012);float cover=smoothstep(.42-aa,.42+aa,f.r);
    if(uMelt>.001)cover*=smoothstep(.45,.7,wet(d,cell+1.));
    if(cover>.001){
      vec4 g2=F(d,cell+.2);float t=g2.b/max(g2.r,.05);
      vec2 L=normalize(uLight);
      /* 縁から稜までを、屋根のような平らな面とみなす。面の向きは六角の辺にそろう */
      vec2 roof=-slope(d,uCell*1.3,max(base,cell+.3)).zw;float steep=min(length(roof),1.);
      /* 氷の面は、六角の辺にそろった平らな面。丸くふくらんで見えないように、向きを 6 つにそろえる */
      if(steep>.05){float q=atan(roof.y,roof.x)-uSpin-.5236;float w=(fract(q/1.0472+.5)-.5)*1.0472;q=w*.8;roof=mat2(cos(q),-sin(q),sin(q),cos(q))*roof;}
      vec2 lip=-slope(d,uCell*(.8+.8*smoothstep(80.,40.,uCells)),max(base,cell-.4+1.3*smoothstep(80.,40.,uCells))).xy;
      float depth=g2.g*128./max(g2.r,.3);float thick=1.-exp(-depth/9.);
      float s=dot(roof,L);float e=dot(lip,L);float em=min(length(lip)*1.6,1.);
      /* 縁のそばだけが斜めに削れた、うすい板。奥まった所は平らで、うしろの空がそのまま透ける */
      float flatly=smoothstep(mix(1.2,3.5,smoothstep(3.,9.,uCells*.05)),mix(5.5,11.,smoothstep(3.,9.,uCells*.05)),depth);/* 縁の斜めの面は、幅が一定だと切り抜いた板に見える。場所ごとに広くも狭くもなる */
      float uneven=ns(d/uHalf*5.+uSteps);flatly=smoothstep(.0,1.,flatly+(uneven-.5)*1.1*(1.-abs(flatly*2.-1.)));float broad=mix(1.,.03,flatly);
      vec3 back=uPlate>.5?strip(.72-roof.y*.3).rgb:mix(sky,strip(at(px)-roof.y*.5).rgb,.55*steep*(1.-.8*flatly));
      /* 光を通す面: うしろの空より明るく、光に向く面はさらに明るい。陰の側も、空と雪からの返しの光で沈まない */
      vec3 ice=back*mix(1.12,1.26,thick)+lamp*mix(.035,.06,uDay);
      /* 厚い所は、光に向く面が奥へ向かってゆるやかに明るむだけ */
      float sweep=smoothstep(-1.1,1.1,dot(d,L)/uHalf);ice+=lamp*mix(.1,.12,uDay)*flatly*(1.5*sweep*sweep+.9*exp(-pow((dot(d,L)/uHalf-.22)/.17,2.)));
      /* 平らな所は暗く澄み、縁の斜めの面だけが明るい。この差で、氷の厚みが見える */
      ice*=1.-.2*flatly;
      /* 平らな氷は 6 つの面に分かれる。向きの違いだけ明るさが変わり、うしろの雲がずれて透ける */
      float pa=atan(d.y,d.x)-uSpin;float sec=(floor(pa/1.0472)+.5)*1.0472+uSpin;vec2 fn=vec2(cos(sec),sin(sec));float s6=dot(fn,L);
      float off=abs(fract(pa/1.0472+.5)-.5)*1.0472*far;float edge=dot(d,fn)/uHalf;
      vec4 thru=texture(uFog,fract(vec2(px.x,uView.y-px.y)/uView*.7+d/uHalf*.17+.1));
      float plain=flatly*smoothstep(26.,60.,uCells);
      /* 中心ほど澄んで暗く、外へ向かって白く曇る。場所ごとの厚みのむらは、ゆるやかに */
      float haze=ns(d/uHalf*2.3+uSteps);
      float sm=cos(pa+uSpin-atan(L.y,L.x));/* 面から面へは、なだらかに移る */
      ice*=1.+plain*(.05*s6+.16*sm+1.1*(thru.g-.5)-.24*smoothstep(.55,.05,edge)+.16*(haze-.5));
      ice+=lamp*mix(.06,.07,uDay)*plain*pow(max(sm,0.),2.);
      /* 面をななめに横切る、窓の光のような反射 */
      float sheen=dot(d,normalize(L+vec2(.35,-.1)))/uHalf+.05*s6;
      ice+=lamp*mix(.2,.24,uDay)*plain*(exp(-pow((sheen-.34)/.09,2.))+.5*exp(-pow((sheen-.12)/.035,2.)))*(.55+.45*haze);
      ice+=lamp*mix(.13,.16,uDay)*plain*smoothstep(1.4,.3,off)*smoothstep(uHalf*.02,uHalf*.08,far);
      /* 育ちはじめの小さな六角形だけが、中心に残る */
      float core=(edge-(.13+.05*h1(vec2(uSteps,2.))))*uHalf;
      ice+=lamp*mix(.09,.11,uDay)*plain*(smoothstep(2.,.2,abs(core-1.))*(.5+.5*max(s6,0.))-.7*smoothstep(2.,.2,abs(core+1.2)));
      /* 稜の両わきを角へ向かって走る浅い溝と、育った跡の段。段は一周せず、とぎれとぎれに残る */
      float qa=(fract(pa/1.0472+.5)-.5)*1.0472;float ab=abs(off),rr=far/uHalf;
      float fan=ab-uHalf*(.012+.085*smoothstep(.2,.8,rr));float fan2=ab-uHalf*(.03+.17*smoothstep(.3,.95,rr));
      float ribs=(smoothstep(1.6,.2,abs(fan-.7))-.6*smoothstep(1.6,.2,abs(fan+.9)))*smoothstep(.24,.4,rr)+.6*(smoothstep(1.6,.2,abs(fan2-.7))-.6*smoothstep(1.6,.2,abs(fan2+.9)))*smoothstep(.36,.55,rr);
      ice+=lamp*mix(.1,.12,uDay)*plain*ribs*(.45+.7*haze);
      for(int i=0;i<3;i++){float fi=float(i);float at0=.27+.17*fi+.07*h1(vec2(uSteps,fi+4.));float e0=(edge-at0-.012*sin(qa*6.+fi))*uHalf;
        float bit=smoothstep(.42,.62,ns(vec2(qa*2.2+fi*5.,floor((pa+uSpin)/1.0472)*3.+uSteps)));
        ice+=lamp*mix(.09,.11,uDay)*plain*bit*(smoothstep(2.4,.2,abs(e0-1.2))-.8*smoothstep(2.4,.2,abs(e0+1.3)));
        /* 段の内側は、すこしくぼんで暗い */
        ice*=1.-.07*plain*bit*smoothstep(0.,-uHalf*.05,e0)*smoothstep(-uHalf*.14,-uHalf*.05,e0);}
      /* 結晶が、空より明るく立つ */
      ice+=lamp*mix(.045,.05,uDay)*flatly*uAlive;
      /* 斜めの縁と平らな所の境目に走る、細い光の線 */
      float inner=exp(-pow((depth-6.5)/1.1,2.))*smoothstep(7.,11.,uCells*.12+depth*.6+3.);
      ice+=lamp*mix(.2,.2,uDay)*inner*(.35+.65*smoothstep(-.5,.8,-s));
      ice+=lamp*mix(.56,.6,uDay)*broad*pow(smoothstep(-.35,1.05,s),3.2);
      float side=dot(roof,vec2(L.y,-L.x));
      ice+=lamp*vec3(.8,.94,1.12)*mix(.10,.11,uDay)*broad*smoothstep(.1,1.,-s);
      ice+=lamp*vec3(.86,.96,1.08)*mix(.06,.06,uDay)*broad*smoothstep(.2,1.,abs(side));
      ice*=mix(vec3(1.),mix(vec3(.84,1.,1.24),vec3(.9,1.02,1.17),uDay),flatly);
      /* 育った跡。氷の中に、同じころ凍った所をつなぐ細い筋が見える */
      float gk=t*uSteps*3.2;float gw=max(length(vec2(dFdx(gk),dFdy(gk))),1e-4);
      float groove=(1.-smoothstep(.0,2.2,abs(fract(gk)-.5)/gw))*smoothstep(.22,.05,gw)*smoothstep(1.5,4.,depth)*smoothstep(1.4,2.4,gk);
      ice+=lamp*mix(.1,.08,uDay)*(1.-flatly)*groove*(.35+.65*smoothstep(-.4,.9,s));
      /* 稜。二つの面が出会う細い線 */
      float ridge=mix(smoothstep(.62,.12,steep),.14*smoothstep(1.,.1,length(slope(d,max(uCell*1.6,1.1),max(base,cell+.5)).zw)),flatly)*smoothstep(1.6,4.5,depth)*mix(1.,.35,smoothstep(26.,60.,depth));
      ice+=lamp*mix(.6,.42,uDay)*ridge;
      /* 光の向きにそろった面だけが、鏡のように光る */
      ice+=lamp*.45*pow(max(0.,1.-length(roof-L*.98)*1.5),3.)*broad;
      /* 氷の厚みで、色がわずかに分かれる */
      vec3 film=.5+.5*cos(6.2832*(vec3(.0,.33,.67)+thick*.8+s*.35*(1.-flatly)+dot(d,L)/uHalf*.6));
      ice*=mix(vec3(1.),.6+.8*film,mix(.13,.05,flatly));
      /* 縁。すれすれの角度では、氷は光をほとんど跳ね返す。内側には暗い線が沿う */
      ice*=1.-.5*smoothstep(.15,.7,em)*smoothstep(.5,-.4,e);
      float rim=1.-smoothstep(.55,.98,f.r);
      ice=mix(ice,sky*.6+lamp*mix(1.,1.,uDay)*(.42+.58*smoothstep(-.4,.4,e)),rim);
      /* 読む: 触れた高さより後に凍った氷は薄れ、その高さの輪だけが光る */
      vec4 g3=F(d,cell+1.1);float tr=g3.b/max(g3.r,.05);
      /* 縁では隣との差が跳ねて点線に見えるので、上限を置く */
      float ft=clamp(length(vec2(dFdx(tr),dFdy(tr))),1e-5,.012);
      float later=smoothstep(uRead,uRead+max(ft*2.,.004),tr)*uReading;
      float ring=smoothstep(1.7,.5,abs(tr-uRead)/ft/uDpr)*uReading*smoothstep(.55,.8,g2.r);
      /* 光るのは、その高さで育った帯だけ。それより前にできた内側も、すこし沈める */
      float band=smoothstep(uRead-.045,uRead-.03,tr)*(1.-later/max(uReading,.01));
      ice=mix(ice,ice*1.25+lamp*.3,band*uReading*.8);
      ice=mix(ice,vec3(.97,.985,1.),ring*.92);
      alpha=cover*shown*mix(1.,.22,later)*mix(1.,.5,(1.-band)*(1.-ring)*uReading*step(later,.01));
      col=mix(col,ice,alpha);
    }}
    /* 融けかけた氷には、枝の先と縁に水の滴がつく。滴は背景をさかさに映し、上に小さな光、下に明るい縁を持つ */
    float damp=smoothstep(.08,.3,uMelt)*(1.-smoothstep(.4,.6,uMelt))*shown;
    if(damp>.01&&far<uHalf*1.15)for(int i=0;i<30;i++){float k=float(i);
      float arm=mod(k,6.)*1.0472+uSpin,ring=floor(k/6.);float r1=h1(vec2(k,31.+uSteps)),r2=h1(vec2(k,37.+uSteps));
      float R=ring<1.?.95-.03*r1:.2+.68*r1;float g=arm+(ring<1.?0.:(r2-.5)*.75);vec2 c=vec2(cos(g),sin(g))*R*uHalf;
      if(F(c,cell+2.).r<.25)continue;
      float rad=uHalf*(ring<1.?.075:.022+.038*h1(vec2(k,41.)))*(.55+.45*damp);vec2 e=(d-c)/rad;e.y*=e.y>0.?.88:1.;float l=length(e);if(l>1.25)continue;
      float on=smoothstep(1.+1./rad,1.-1./rad,l)*damp;
      vec3 inner=mix(strip(clamp(uAt+e.y*.12,0.,1.)).rgb,col,.55)*mix(1.,.62,smoothstep(.45,.95,l));
      inner+=lamp*mix(.16,.22,uDay)*smoothstep(.1,.95,l)*smoothstep(.1,-.9,e.y)+lamp*mix(.8,.9,uDay)*smoothstep(.27,.12,length(e-L0*.48));
      col=mix(col*(1.-.3*smoothstep(1.25,1.,l)*damp),inner,on);if(uPlate>.5)alpha=max(alpha,on);
    }
  }
  if(uPlate<.5){
    /* 結晶が消えるとき、最後の氷が細かな光になって昇っていく */
    if(uSpark>0.&&uSpark<1.){float q=0.;
      for(int i=0;i<22;i++){float k=float(i);float r=h1(vec2(k,12.)),v=h1(vec2(k,15.));float t=clamp(uSpark*1.5-.5*v,0.,1.);
        float g=k*2.4+r;vec2 c=uCentre+vec2(cos(g),sin(g))*(4.+34.*r*sqrt(t))-vec2(0.,(20.+80.*v)*t*t);
        q+=smoothstep(2.6-1.4*t,.2,length(px-c))*t*(1.-t)*4.;}
      col+=uGlow*q*mix(.5,.7,uDay)+uGlow*.25*exp(-length(px-uCentre)/22.)*pow(1.-uSpark,3.);}
    col+=uGlow*mix(.2,.34,uDay)*flakes(px,2.)*calm*mix(1.,smoothstep(.8,1.15,far/uHalf),shown);
    if(uGround<uView.y+60.){
      /* 枝の先に、押しのけられた雪が少しかぶる */
      for(int i=0;i<2;i++){float x=px.x-tip[i].x;float y=px.y-tip[i].y+5.-x*x/70.-(ns(vec2(px.x*.3,float(i)))-.5)*3.;
        col=mix(col,bed.rgb*1.06,smoothstep(-1.,2.5,y)*smoothstep(22.,9.,y)*smoothstep(26.,14.,abs(x))*bed.a*close);}
      /* 着いたときに舞い上がる粉雪 */
      if(uPuff>0.&&uPuff<1.){float q=0.;
        for(int i=0;i<52;i++){float k=float(i);float r=h1(vec2(k,2.)),v=h1(vec2(k,5.));
          vec2 foot=tip[i%2];vec2 c=vec2(foot.x+(r-.5)*uHalf*.2+(r-.5)*sqrt(uPuff)*170.,foot.y+3.-(34.+78.*v)*(uPuff*4.4-uPuff*uPuff*4.6)+6.+14.*(1.-smoothstep(0.,.08,uPuff)));
          q+=smoothstep(1.8+4.6*v*v,.2,length(px-c))*(1.-uPuff)*smoothstep(.0,.07,uPuff-.03*r);}
        col+=uGlow*q*mix(.45,.85,uDay);}
    }
  }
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
