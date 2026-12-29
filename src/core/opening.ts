/**
 * HTML の先頭に置く短い処理。アプリが動き始める前の最初の一枚から、開く日時に合う空の色を見せる。
 * 日時と場所は、リンクの中、保存した結晶の一覧へ移る前に見ていた空、覚えた場所といまの時刻、の順に探す。
 * いま雪のない場所は先の時刻から始まるので、前に開いたときに始まった時刻がまだ来ていなければ、それを使う。
 */
import { backdrop, inkIsDark, lookAt } from "./look.ts";

/** 色が変わる太陽の高さの範囲（度）と、その刻み */
const LOW = -11;
const HIGH = 11;
const STEP = 0.5;
const skies = Array.from({ length: (HIGH - LOW) / STEP + 1 }, (_, i) =>
  backdrop(lookAt(LOW + i * STEP))
    .replaceAll("linear-gradient(", "")
    .replaceAll("rgb(", "")
    .replaceAll(/\)+/g, "")
    .replaceAll(/ (26|42)%/g, ""),
);
const inks = skies.findIndex((_, i) => inkIsDark(LOW + i * STEP));

export const opening = (): string => `(()=>{
var R=Math.PI/180,D=document.documentElement,t=Date.now()/1e3,o=-Math.max(new Date(2026,0,1).getTimezoneOffset(),new Date(2026,6,1).getTimezoneOffset()),y=o===540?35.69:36,x=o===540?139.75:o/4;
var code=function(h){var m=/^#[sk]=(.+)$/.exec(h||"");if(!m)return false;try{var b=atob(m[1].replace(/-/g,"+").replace(/_/g,"/")),a=function(i,n){for(var v=0,k=0;k<n;k++)v=v*256+b.charCodeAt(i+k);return v},s=function(i){var v=a(i,2);return(v>32767?v-65536:v)/100};if(b.charCodeAt(0)!==1||b.length<17)return false;y=s(3);x=s(5);t=a(9,4);return true}catch(e){return false}};
var spot=function(p){if(p&&isFinite(p.lat)&&isFinite(p.lon)){y=+p.lat;x=+p.lon}};
var read=function(s,k){try{return JSON.parse(s().getItem(k)||"null")}catch(e){return null}};
if(!code(location.hash)){var r=/^#[sk]=/.test(location.hash)?null:read(function(){return sessionStorage},"return");
if(!(r&&code(r.hash))){var W=function(){return localStorage},p=r&&r.place||read(W,"place"),n=read(W,"opened");spot(p||n);if(r&&r.place&&r.hour)t=r.hour*3600;else if(n&&(!p||p.lat===n.lat&&p.lon===n.lon)&&n.time>t-3600)t=n.time}}
var d=t/86400-10957.5,g=(357.529+.98560028*d)*R,l=(280.459+.98564736*d+1.915*Math.sin(g)+.02*Math.sin(2*g))*R,e=23.439*R,c=Math.asin(Math.sin(e)*Math.sin(l)),h=(18.697374558+24.06570982441908*d)*15*R+x*R-Math.atan2(Math.cos(e)*Math.sin(l),Math.cos(l)),a=Math.asin(Math.sin(y*R)*Math.sin(c)+Math.cos(y*R)*Math.cos(c)*Math.cos(h))/R;
var i=Math.round((Math.min(${HIGH},Math.max(${LOW},a))-(${LOW}))/${STEP}),q="${skies.join("|")}".split("|")[i].split(", ");
D.style.setProperty("--open","linear-gradient(rgb("+q[0]+"),rgb("+q[1]+") 26%,rgb("+q[2]+") 42%)");D.dataset.sun=${LOW}+i*${STEP};if(i<${inks})D.dataset.ink="light"
})()`;
