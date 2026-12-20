// GLSL ported from Ivaan's original game (index.html): value noise, bump mapping, facades, ground.
export const NOISE = `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vnoise(p);p*=2.03;a*=.5;}return s;}
`;
export const BUMPF = `vec3 bumpN(vec3 n,float h,vec3 vp,float fd){vec3 sx=dFdx(vp),sy=dFdy(vp);vec3 r1=cross(sy,n),r2=cross(n,sx);float det=dot(sx,r1)*fd;vec2 dh=vec2(dFdx(h),dFdy(h));vec3 g=sign(det)*(dh.x*r1+dh.y*r2);return normalize(abs(det)*n-g);}
`;
export const FACADE = `
{float st=floor(vInfo.x+.5);float flags=floor(vInfo.y+.5);float nfl=floor(vInfo.z);float seed=floor(fract(vInfo.z)*4096.+.5)/4096.;float top=vInfo.w;vec3 base=diffuseColor.rgb;float y=vWP.y-vBase;if(st>6.5&&st<7.5&&top<26.)st=4.;
bool wall=abs(vWN.y)<.5;
if(st<8.5&&wall){
  float L=vWall.y,u=vWall.x;
  float F=st==5.?4.2:st==7.?3.7:st==4.?3.4:st==8.?3.3:3.05;if(nfl>.5&&top>2.)F=clamp(top/nfl,2.6,4.6);
  float sp=st==1.?2.4:st==2.?2.6:st==3.?2.8:st==5.?3.6:st==7.?1.9:st==4.?3.1:st==8.?3.0:2.8;
  float n=max(1.,floor(L/sp+.001));float cw=L/n;float fx=fract(u/cw);float cell=floor(u/cw);
  float fi=floor(y/F);float fy=fract(y/F);
  bool brick=st==0.||st==4.||(st==5.&&base.r>base.b*1.25)||(st==8.&&base.r>base.b*1.3);
  bool wood=st==1.||st==2.||st==3.||(st==8.&&!brick&&seed>.5);
  if(brick){float pk=fract(sin(seed*4096.*12.9898+78.233)*43758.5453);vec3 bc=pk<.5?vec3(.2,.075,.048):pk<.74?vec3(.145,.055,.038):pk<.9?vec3(.32,.23,.14):vec3(.42,.38,.31);
    if(base.r>base.b*1.25&&base.r>base.g*1.1)bc=mix(bc,base,.45);base=bc;
    float row=floor(y/.075);float off=mod(row,2.)*.11;float bx=fract((u+off)/.22);float aaB=1.-smoothstep(.01,.035,fwidth(y));float mortar=clamp(step(fract(y/.075),.16)+step(bx,.05),0.,1.)*aaB+.2*(1.-aaB);
    if(uBOn.x>.5){vec3 tx=texture2D(tBrick,vec2(u,y)/uBM.x+seed*vec2(7.3,3.1)).rgb;base=bc*tx/uBrickMean;base*=.92+.16*vnoise(vec2(u*.3,y*.5)+seed*9.);pRough=.9;}
    else{base*=mix(.86+.26*h21(vec2(floor((u+off)/.22),row)+seed),.74,mortar);pH=(-mortar*.012+h21(vec2(floor((u+off)/.22),row))*.003)*aaB;base*=.92+.16*vnoise(vec2(u*.3,y*.5)+seed*9.);pRough=.93;}}
  else if(wood){if(uBOn.y>.5){vec3 tx=texture2D(tSiding,vec2(u,y)/uBM.y+seed*vec2(5.1,0.)).rgb;base*=tx/uSidingMean;base*=.95+.07*vnoise(vec2(u*.5,y*.2));pRough=.72;}
    else{float aaC=1.-smoothstep(.03,.09,fwidth(y));float cl=mix(.89,smoothstep(0.,.22,fract(y/.19)),aaC);pH=cl*.018;base*=.86+.14*cl;base*=.95+.07*vnoise(vec2(u*.5,y*.2));pRough=.72;}}
  else{if(uBOn.z>.5){vec3 tx=texture2D(tStucco,vec2(u,y)/uBM.z+seed*vec2(3.7,9.2)).rgb;base*=mix(vec3(1.),tx/uStuccoMean,.85);}
    base*=.93+.09*fbm(vec2(u*.6,y*.6)+seed*7.);pRough=.88;}
  float win=0.;float wu=0.,wv=0.;bool front=mod(flags,4.)>=2.;bool street=mod(flags,2.)>=1.;
  if(st!=6.&&L>1.6&&y>.8&&y<top-.55){
    if(st==4.&&street&&y<4.4){float g=fract(u/3.2);
      float pg=max(.04,fwidth(g)*1.6);
      if(y>.55&&y<2.75&&g>pg&&g<1.-pg)win=2.;
      else if(y>2.85&&y<3.15&&g>pg&&g<1.-pg){win=1.;wu=0.;wv=.5;}
      else if(y<3.2){base=vec3(.09,.085,.08);pRough=.45;pMetal=.3;pH=0.;}
      if(y<.55&&y>.06){base=mix(vec3(.16,.15,.14),vec3(.3,.29,.27),h21(vec2(floor(u/3.2),seed)))*(.9+.1*vnoise(vec2(u*3.,y*3.)));pRough=.35;}
      if(y>3.3&&y<4.2){float sh9=h21(vec2(floor(u/9.),seed));vec3 sc=sh9<.3?vec3(.012):sh9<.5?vec3(.01,.03,.018):sh9<.68?vec3(.05,.015,.01):sh9<.84?vec3(.08,.06,.04):vec3(.01,.015,.04);base=sc;pRough=.5;pMetal=0.;pH=0.;pEmis+=vec3(1.,.85,.6)*uNight*.06;}
      if(y<.3)base=vec3(.25,.24,.23);
    }else{
      float wx=st==7.?.9:st==5.?.5:st==1.?.42:.46;float w0=st==7.?.06:.3;float w1=st==5.?.86:st==7.?.94:.8;
      float dx=abs(fx-.5);bool inW=dx<wx*.5&&fy>w0&&fy<w1;
      float px=max(.035,fwidth(fx)*1.6),py=max(.03,fwidth(fy)*1.6);
      if(inW){win=1.;wu=(fx-.5)/(wx*.5);wv=(fy-w0)/(w1-w0);if(dx>wx*.5-px||fy<w0+py||fy>w1-py*1.3)win=.5;if(st!=7.&&abs(fy-(w0+w1)*.5)<max(.012,py*.5))win=.5;}
      else if(dx<wx*.5+.025&&fy>w0-.035&&fy<w1+.02&&st!=7.){base=wood?vec3(.86,.85,.81):brick?vec3(.5,.48,.44):base*1.12;pRough=.6;}
      if(brick&&st!=7.&&fy>w1&&fy<w1+.06&&dx<wx*.5+.05)base=vec3(.66,.63,.57);
      if(!inW&&fy>w0-.07&&fy<w0-.035&&dx<wx*.5+.06&&st!=7.)base=mix(base,vec3(.9,.92,.95),uSnow*.9);
      if(st==3.&&!inW&&dx>wx*.5+.05&&dx<wx*.5+.21&&fy>w0&&fy<w1){base=vec3(.12,.17,.15)*(.8+.4*h21(vec2(seed,1.)));pRough=.6;}
    }
  }
  if(front&&st!=4.&&st!=7.&&st!=6.&&abs(u-L*.5)<.6&&y<2.3){base=mix(vec3(.28,.14,.09),vec3(.13,.22,.33),step(.5,h21(vec2(seed,9.))));if(abs(u-L*.5)>.52||y>2.22)base=vec3(.9);win=0.;pRough=.55;}
  if(st==6.&&front&&abs(u-L*.5)<1.3&&y<2.2){base=vec3(.82,.8,.76)*(fract(y/.4)<.06?.8:1.);pRough=.6;}
  if(win>.9){float r=h21(vec2(cell+seed*37.,fi));vec3 glass=mix(vec3(.025,.03,.038),vec3(.07,.085,.1),r*.6);base=glass;pH=0.;pRough=.05;pMetal=0.;
    if(win>1.5){
      // Shop interior seen through the glass: trace the view ray into a room behind each 3.2 m bay
      // (back wall, side walls, floor and ceiling) and shade shelves, goods, tiles and ceiling lights.
      float bay=floor(u/3.2);float sh=h21(vec2(bay,seed*5.));
      vec3 N3=normalize(vec3(vWN.x,0.,vWN.z));vec2 t2=vec2(-N3.z,N3.x);
      // which way u runs: measured relative to the camera, since world coordinates are too coarse up close (it showed as static)
      vec3 tv=(viewMatrix*vec4(t2.x,0.,t2.y,0.)).xyz;
      float sgn=dFdx(u)*dot(dFdx(-vViewPosition),tv)+dFdy(u)*dot(dFdy(-vViewPosition),tv)<0.?-1.:1.;
      vec3 rd=normalize(vWP-cameraPosition);float ra=sgn*dot(rd.xz,t2),ru=rd.y,ri=max(.05,abs(dot(rd,N3)));
      float D=4.5+2.5*h21(vec2(sh,3.));float gu=fract(u/3.2)*3.2,gy=y-.15,H=2.95;
      float tx=ra>0.?(3.2-gu)/ra:-gu/min(ra,-1e-4);float ty=ru>0.?(H-gy)/ru:-gy/min(ru,-1e-4);float tz=D/ri;
      float tt=min(tz,min(tx,ty));vec3 hp=vec3(gu+ra*tt,gy+ru*tt,ri*tt);
      vec3 wc=mix(vec3(.75,.72,.66),mix(vec3(.55,.62,.6),vec3(.7,.6,.5),step(.5,fract(sh*7.))),step(.35,sh));
      vec3 rc;
      if(tt==ty&&ru<0.){vec2 q=hp.xz/(.5+.3*step(.6,sh));float ck=mod(floor(q.x)+floor(q.y),2.);rc=sh<.6?mix(vec3(.62,.6,.57),vec3(.45,.43,.4),ck):vec3(.42,.27,.15)*(.85+.25*h21(floor(q*vec2(1.,4.))));
        rc*=.6+.4*smoothstep(0.,1.5,min(hp.x,3.2-hp.x));}
      else if(tt==ty){vec2 q=hp.xz;float pan=step(.25,fract(q.x/1.6))*step(fract(q.x/1.6),.75)*step(.3,fract(q.y/2.))*step(fract(q.y/2.),.7);rc=vec3(.8,.79,.76)+pan*vec3(4.,3.7,3.2);}
      else{float a=tt==tz?hp.x:hp.z;float hy=hp.y;float row=floor((hy-.25)/.42);float fy2=fract((hy-.25)/.42);
        bool shelves=hy>.25&&hy<2.15&&sh>.12&&(tt==tz||hp.z>.6);
        rc=wc*(.85+.15*vnoise(vec2(a,hy)*2.));
        if(shelves){float slot=floor(a/.16);float pr=h21(vec2(slot+bay*31.,row+seed*17.));
          vec3 pc=.5+.5*cos(6.28*(pr+vec3(0.,.33,.67)));pc=mix(pc,vec3(.9),.25);
          float ph=.18+.18*fract(pr*9.);if(fy2<.08)rc=vec3(.3,.29,.28);else if(fy2<.08+ph/.42*.9&&pr>.18)rc=pc*(.75+.25*step(.12,fract(a/.16)));}
        if(tt==tz&&hy<1.&&abs(hp.x-1.6)<1.1&&sh>.55&&sh<.8)rc=vec3(.25,.18,.12);}
      // a known business: its own walls, floor, wall displays and the things standing in the room
      float th=shopTheme(vWP-N3*.3);
      if(th>.5){
        if(tt==ty&&ru<0.)rc=shopFloorC(th,hp.xz,rc)*(.6+.4*smoothstep(0.,1.5,min(hp.x,3.2-hp.x)));
        else if(tt!=ty){float a=tt==tz?hp.x:hp.z;vec4 bk=shopBack(th,a,hp.y,seed*37.+bay,shopWallC(th,wc)*(.85+.15*vnoise(vec2(a,hp.y)*2.)));rc=bk.rgb*bk.a;}
        for(int li=1;li>=0;li--){float zl=li==1?2.8:1.2;float t1=zl/ri;if(t1<tt){vec2 pp=vec2(gu+ra*t1,gy+ru*t1);
          if(pp.x>0.&&pp.x<3.2&&pp.y>0.&&pp.y<H){vec4 o=shopObj(th,float(li),pp,sh,seed*37.+bay);
            if(o.a>1.5)rc=o.rgb*2.;else if(o.a>.99)rc=o.rgb;else if(o.a>0.)rc=mix(rc,o.rgb,o.a);}}}
      }
      rc*=mix(1.,.6,clamp(tt/(D*1.6),0.,1.));
      vec3 lamp=mix(vec3(1.,.86,.68),vec3(.92,.96,1.),step(.7,sh));
      base=vec3(.012,.014,.017);pEmis+=rc*lamp*(.16+uNight*.55)*smoothstep(2.8,2.55,y);}
    float r2=h21(vec2(cell*1.7+seed*13.,fi*3.1+2.));
    if(win<1.5){
      if(r2<.3){float lv=.25+r2*1.6;if(wv>1.-lv){base=vec3(.55,.53,.48)*(.8+.2*step(.45,fract(wv*18.)));pRough=.75;pMetal=0.;}}
      else if(r2<.45){vec3 cc=mix(vec3(.3,.12,.1),vec3(.52,.48,.4),h21(vec2(seed,r2)));if(abs(wu)>.5-r2*.3){base=cc*(.75+.25*step(.5,fract(wu*9.)));pRough=.85;pMetal=0.;}}
      else if(r2<.62){base=mix(base,vec3(.12,.1,.08),.5);if(abs(wv-.15)<.08&&abs(wu)<.6)base=vec3(.15,.32,.12);}
      base*=mix(1.,.55,smoothstep(.86,1.,wv));base*=mix(1.,.72,smoothstep(-.82,-1.,wu));}
    float lit=step(.55,fract(r*7.13))*(win>1.5?.75:1.);vec3 warm=mix(vec3(1.,.72,.4),vec3(.75,.82,1.),step(.86,fract(r*13.7)));pEmis+=warm*lit*uNight*(.38+.3*wv)*(r2<.3&&wv>.5?.5:1.);
    if(win>1.5&&fract(u/1.6)<max(.025,fwidth(u/1.6)*1.5)){base=vec3(.06);pRough=.4;pMetal=.6;}}
  else if(win>.4){pH=0.;base=wood?vec3(.85):brick?vec3(.32,.3,.28):base*.6;pRough=.7;pMetal=0.;}
  if(brick&&st!=7.&&abs(y-F)<.1&&st!=4.)base=vec3(.8,.77,.7);
  if(y<.45&&st!=4.){base=mix(base,vec3(.46,.45,.43),.75);pRough=.95;}
  base*=.72+.28*smoothstep(0.,1.6,y);
  if(y<.35)base=mix(base,vec3(.86,.88,.92),uSnow*.8);
}else if(st>8.5&&st<9.5&&vWN.y>.5){
  // flat roofs: membrane strips with seams, gravel, tar repairs, water stains, a tone per building
  vec2 q=vWP.xz;float aa=1.-smoothstep(.02,.09,length(fwidth(q)));float k2=fract(seed*31.7);
  vec2 d=k2<.5?q:q.yx;float sw=1.05+fract(seed*7.3)*.5;float sf=fract(d.x/sw+seed*5.);float seam=(1.-smoothstep(0.,max(.018,fwidth(d.x/sw)*1.5),min(sf,1.-sf)))*aa;
  vec3 tone=k2<.34?vec3(.36,.37,.39):k2<.67?vec3(.22,.22,.23):vec3(.33,.3,.26);base=mix(base,tone,.85);
  base*=.72+.45*fbm(q*.35+seed*9.);float gr=vnoise(q*22.);base*=1.+(gr-.5)*.4*aa;
  base*=1.-.3*seam;float st2=smoothstep(.58,.82,fbm(q*.12+seed*17.));base=mix(base,base*.62,st2*.7);
  vec2 cell=floor(q/vec2(5.,3.5)+seed*13.);float rp=h21(cell);if(rp>.86){vec2 fc=fract(q/vec2(5.,3.5)+seed*13.);if(fc.x>.15&&fc.x<.8&&fc.y>.2&&fc.y<.75){base*=.66;pRough=.7;}}
  float dr=length(fract(q/9.+seed*3.)-.5)*9.;if(dr<.18){base*=.35;}else if(dr<.5)base*=.85+.15*dr/.5;
  pRough=max(pRough,.86)-st2*.1;pH=(gr*.012*aa+seam*.006);
  float sn=uSnow*(.85+.15*vnoise(q*.8));base=mix(base,vec3(.84,.87,.91)*(.94+.06*gr),sn);pRough=mix(pRough,.62,sn);
}else if(st>8.5&&st<9.5){base*=.82+.18*fbm(vWP.xz*.7);base=mix(base,base*.75,smoothstep(.6,.9,vnoise(vWP.xz*.08)));pRough=.95;
  if(vWN.y>.5){float s=uSnow*(.88+.12*vnoise(vWP.xz*.9));base=mix(base,vec3(.84,.87,.91)*(.94+.06*vnoise(vWP.xz*6.)),s);pRough=mix(pRough,.62,s);pH=fbm(vWP.xz*1.3)*.05*s;}}
else if(st>9.5&&st<10.5){vec2 t2=normalize(vec2(-vWN.z,vWN.x)+vec2(1e-4));float al=dot(vWP.xz,t2);float row=floor(vWP.y/.2);float ofs=mod(row,2.)*.17;
  // up the slope: height divided by how steep the roof is
  float upS=vWP.y/max(.25,sqrt(max(0.,1.-vWN.y*vWN.y)));bool slate=uBOn2>.5&&seed>.72;
  if(slate){vec3 tx=texture2D(tSlate,vec2(al,-upS)/uBM2).rgb;base=tx*(lumi(base)/max(.03,lumi(uSlateMean)))*mix(vec3(1.),base/max(.03,lumi(base)),.25);base*=.9+.15*vnoise(vWP.xz*.5);pRough=.8;}
  else if(uBOn.w>.5){vec3 tx=texture2D(tShingle,vec2(al,-upS)/uBM.w).rgb;base*=tx/uShingleMean;base*=.9+.15*vnoise(vWP.xz*.5);pRough=.88;}
  else{float aaR=1.-smoothstep(.03,.1,length(fwidth(vWP)));base*=.84+.2*mix(.5,h21(vec2(floor((al+ofs)/.34),row)),aaR);base*=mix(.945,(fract(vWP.y/.2)<.14||fract((al+ofs)/.34)<.04)?.68:1.,aaR);pH=fract(vWP.y/.2)*.02*aaR;base*=.9+.15*vnoise(vWP.xz*.5);pRough=.88;}
  if(vWN.y>.25){float s=uSnow*smoothstep(.25,.55,vWN.y)*(.75+.25*vnoise(vWP.xz*1.3));base=mix(base,vec3(.85,.88,.92),s);pRough=mix(pRough,.62,s);}}
else if(st>10.5&&st<11.5){base*=.94+.08*vnoise(vWP.xz*2.+vWP.y);pRough=.65;if(vWN.y>.5)base=mix(base,vec3(.86,.89,.92),uSnow*.85);}
else if(st>11.5&&st<12.5){float s=step(.5,fract(dot(vWP.xz,vec2(.707,.707))*1.4));base*=mix(1.,.82,s*step(.5,seed));pRough=.9;if(vWN.y>.3)base=mix(base,vec3(.88,.9,.93),uSnow*.7);}
else if(st>12.5&&st<13.5){float row=floor(y/.075);base*=mix(.95,(fract(y/.075)<.15)?.72:.9+.18*h21(vec2(floor((vWP.x+vWP.z)*4.5),row)),1.-smoothstep(.01,.035,fwidth(y)));pRough=.95;if(vWN.y>.5)base=mix(base,vec3(.88,.9,.93),uSnow);}
diffuseColor.rgb=base;}
`;
export const GROUND = `    {float k=floor(vKind+.5);vec2 p=vWP.xz;vec3 c;float n1=fbm(p*.045),n2=vnoise(p*.9),n3=vnoise(p*7.);float fp=length(fwidth(p)),aa=1.-smoothstep(.02,.08,fp),aaS=1.-smoothstep(.006,.02,fp),aaJ=1.-smoothstep(.02,.07,fp);n3=mix(.5,n3,aa);
    vec3 grass=mix(vec3(.14,.21,.06),vec3(.23,.28,.09),n1)*(.82+.3*n3)*(.9+.16*n2)*mix(.85,1.08,fbm(p*.33+5.));
    vec3 snow=vec3(.9,.92,.96)*(.92+.06*n2+.04*n3);
    float sAmt=uSnow*(.78+.22*smoothstep(.3,.7,fbm(p*.11)));bool soft=false;
    if(k>14.5){float w=uWet*(.55+.45*fbm(p*.1+4.));
      if(k<15.5){c=vec3(.12,.12,.125)*(.82+.3*fbm(p*.6))*(.93+.14*n3);float st=smoothstep(.55,.8,fbm(p*.18+2.));c*=1.-st*.18;
      {float sp=h21(floor(p*38.));sp=mix(.5,sp,aaS);c*=.8+.4*sp;c*=.85+.3*fbm(p*2.2);c+=vec3(.05,.048,.045)*step(.93,sp)*aaS;
       float tar=smoothstep(.035,.005,abs(fbm(p*.18+19.)-.5))*smoothstep(.4,.55,vnoise(p*.03+3.));c=mix(c,vec3(.03,.029,.028),tar*.9);
       vec2 pc=floor(p/7.+vec2(fbm(p*.05)*.6));float ph=h21(pc+71.);float pm=step(.8,ph)*step(.25,fract(p.x/7.+fbm(p*.05)*.6))*step(.3,fract(p.y/7.+fbm(p*.05)*.6));c=mix(c,vec3(.085,.082,.08)*(.85+.3*n3),pm*.9);
       float oil=smoothstep(.72,.9,vnoise(p*.55+33.))*smoothstep(.55,.75,vnoise(p*.05+8.));c*=1.-oil*.45;
       pRough=.94-tar*.4-oil*.3-pm*.08;pEnv=.45+tar*.6;}}
      else if(k<16.5){vec2 q=p*vec2(5.,10.);q.x+=step(1.,mod(floor(q.y),2.))*.5;vec2 f=fract(q);float j=mix(.86,step(.06,f.x)*step(.08,f.y),aaJ);float h=mix(.5,h21(floor(q)),aaJ);c=mix(vec3(.24,.2,.18),mix(vec3(.47,.2,.14),vec3(.58,.28,.18),h)*(.85+.2*n3),j);pRough=.86;pH=(j-1.)*.006;}
      else if(k<17.5){c=vec3(.34,.335,.32)*(.88+.14*fbm(p*.8))*(.95+.08*n3);if(fract(p.x/3.)<.012||fract(p.y/3.)<.012)c*=mix(1.,.7,aaJ);pRough=.84;}
      else if(k<18.5){c=vec3(.52,.48,.42)*(.62+.6*mix(.5,vnoise(p*14.),1.-smoothstep(.012,.045,fp)))*(.9+.15*fbm(p*.5));pRough=1.;pH=vnoise(p*14.)*.01*aaJ;}
      else if(k<19.5){vec3 wn=normalize((vec4(vNormal,0.)*viewMatrix).xyz);vec2 q=abs(wn.y)>.7?p*vec2(1.6,3.):vec2(abs(wn.x)>abs(wn.z)?vWP.z:vWP.x,vWP.y)*vec2(1.5,3.2);q.x+=step(1.,mod(floor(q.y),2.))*.5;vec2 f=fract(q);float j=mix(.9,smoothstep(.0,.06,f.x)*smoothstep(1.,.94,f.x)*smoothstep(.0,.09,f.y)*smoothstep(1.,.91,f.y),aaJ);float h=h21(floor(q));vec3 st=mix(vec3(.33,.29,.26),vec3(.5,.45,.39),h)*(.8+.35*vnoise(vWP.xz*9.+vWP.y*7.));st=mix(st,vec3(.42,.36,.33),smoothstep(.6,.8,vnoise(vWP.xy*14.+vWP.zx*11.))*.5);c=mix(vec3(.5,.49,.46),st,j);pRough=.92;pH=(j-1.)*.012;}
      else{vec2 q=p*vec2(1.1,1.6);q.x+=step(1.,mod(floor(q.y),2.))*.45;vec2 f=fract(q);float ab=1.-smoothstep(.06,.25,fp);float j=mix(.93,step(.03,f.x)*step(.04,f.y),aaJ);float h=mix(.5,h21(floor(q)),ab);c=mix(vec3(.2),vec3(.38,.4,.43)*(.8+.3*h)*(.92+.12*n3),j);pRough=.8;pH=(j-1.)*.008;}
      c*=mix(1.,.6,w);pRough=mix(pRough,.25,w);c=mix(c,snow,uSnow*.5*smoothstep(.55,.75,fbm(p*.3+1.)));}
    else if(k<.5){c=grass;soft=true;}
    else if(k<1.5){c=vec3(.118,.112,.106)*(.78+.3*fbm(p*.35))*(.9+.2*n3);c*=1.-.22*smoothstep(.6,.75,fbm(p*.11+31.));c=mix(c,vec3(.15,.15,.15),.5*smoothstep(.7,.85,fbm(p*.08+40.)));float cr=smoothstep(.008,0.,abs(fbm(p*.25+7.)-.5))*step(.62,vnoise(p*.04));c*=1.-cr*.22;
      {float sp=h21(floor(p*38.));sp=mix(.5,sp,aaS);c*=.8+.4*sp;c*=.85+.3*fbm(p*2.2);c+=vec3(.05,.048,.045)*step(.93,sp)*aaS;
       float tar=smoothstep(.035,.005,abs(fbm(p*.18+19.)-.5))*smoothstep(.4,.55,vnoise(p*.03+3.));c=mix(c,vec3(.03,.029,.028),tar*.9);
       vec2 pc=floor(p/7.+vec2(fbm(p*.05)*.6));float ph=h21(pc+71.);float pm=step(.8,ph)*step(.25,fract(p.x/7.+fbm(p*.05)*.6))*step(.3,fract(p.y/7.+fbm(p*.05)*.6));c=mix(c,vec3(.085,.082,.08)*(.85+.3*n3),pm*.9);
       float oil=smoothstep(.72,.9,vnoise(p*.55+33.))*smoothstep(.55,.75,vnoise(p*.05+8.));c*=1.-oil*.45;
       pRough=.94-tar*.4-oil*.3-pm*.08;pEnv=.45+tar*.6;}
      float wet=smoothstep(.35,.7,fbm(p*.07+3.));c*=mix(1.,.72,wet*uSnow);pRough=mix(pRough,.16,wet*uSnow);
      {float pud=smoothstep(.56,.66,fbm(p*.09+17.)+n2*.05);float w=uWet*(.6+.4*fbm(p*.05+9.));c*=mix(1.,.5,w);c*=mix(1.,.6,pud*uWet);pRough=min(pRough,mix(.85,.2,w));pRough=mix(pRough,.03,pud*uWet);pH*=1.-pud*uWet;pEnv=.45+w*2.75+pud*uWet*1.5;}
      float sl=smoothstep(.62,.8,fbm(p*.6+11.))*uSnow;c=mix(c,vec3(.55,.55,.56)*(.8+.3*n3),sl*.55);}
    else if(k<2.5){vec2 sl=floor(p/1.6);vec2 sf=fract(p/1.6);float sh=h21(sl+3.);c=vec3(.3,.295,.285)*(.88+.16*fbm(p*.7))*(.95+.08*n3)*(.9+.16*sh);c*=mix(vec3(1.),vec3(1.03,1.,.95),step(.7,h21(sl+9.)));
      float jd=min(min(sf.x,1.-sf.x),min(sf.y,1.-sf.y));c*=mix(.62,1.,smoothstep(.0,.03,jd))*mix(.9,1.,smoothstep(.03,.14,jd));
      float gum=step(.965,h21(floor(p*9.)))*aa;c*=1.-gum*.35;float stn=smoothstep(.62,.8,fbm(p*.5+sh*7.));c*=1.-stn*.12;
      float ck=smoothstep(.012,0.,abs(fbm(p*.9+sl*3.)-.5))*step(.82,sh);c*=1.-ck*.4;pRough=.86;
      float s=smoothstep(.5,.72,fbm(p*.35+4.))*uSnow;c=mix(c,snow,s*.9);pRough=mix(pRough,.6,s);{float w=uWet*(.55+.45*fbm(p*.08+2.));c*=mix(1.,.6,w);pRough=mix(pRough,.42,w);float pud=smoothstep(.6,.68,fbm(p*.12+5.))*uWet;pRough=mix(pRough,.06,pud);c*=1.-pud*.25;pEnv=1.+w*.8+pud*2.;}}
    else if(k<3.5){c=grass*1.06;soft=true;}
    else if(k<4.5){c=mix(vec3(.14,.17,.07),vec3(.27,.2,.11),smoothstep(.4,.7,fbm(p*.3)))*(.85+.3*n3);soft=true;sAmt*=.85;}
    else if(k<5.5){c=mix(vec3(.22,.36,.11),vec3(.3,.44,.15),step(.5,fract(dot(p,vec2(.6,.8))/14.)))*(.94+.1*n2);soft=true;}
    else if(k<6.5){c=vec3(.3,.5,.16)*(.95+.08*n2);soft=true;}
    else if(k<7.5){c=grass*.95;soft=true;}
    else if(k<8.5){c=mix(vec3(.22,.4,.12),vec3(.27,.46,.15),step(.5,fract(p.x/6.)))*(.95+.08*n3);soft=true;}
    else if(k<9.5){c=vec3(.25,.25,.26)*(.85+.25*fbm(p*.4));if(fract(p.x/2.6)<.04&&fract(p.y/11.)<.45)c=vec3(.85);pRough=.5;float s=smoothstep(.6,.8,fbm(p*.2))*uSnow;c=mix(c,snow,s);}
    else if(k<10.5){c=vec3(.78,.71,.52)*(.9+.15*n3);soft=true;}
    else if(k<11.5){c=vec3(.55,.49,.39)*(.85+.25*n3);float s=smoothstep(.45,.7,fbm(p*.4))*uSnow;c=mix(c,snow,s*.85);pRough=1.;}
    else if(k<12.5){c=vec3(.42,.39,.35)*(.7+.5*mix(.5,vnoise(p*9.),aa));pRough=1.;c=mix(c,snow,uSnow*.35*n2);}
    else if(k<13.5){c=vec3(.36,.355,.34)*(.9+.1*n2);if(fract(p.x*.5)<.04)c*=.9;pRough=.85;}
    else {c=vec3(.36,.355,.34)*(.9+.1*n2);pRough=.85;}
    if(k>.5&&k<1.5)pH=(n3*.004+fbm(p*1.3)*.004)*(1.-uWet*smoothstep(.56,.66,fbm(p*.09+17.)));if(k>1.5&&k<2.5){vec2 sf2=fract(p/1.6);float jd2=min(min(sf2.x,1.-sf2.x),min(sf2.y,1.-sf2.y));pH=-(1.-smoothstep(0.,.03,jd2))*.008+n3*.002+(h21(floor(p/1.6))-.5)*.004;}
    if(soft){c=mix(c,snow,sAmt);pRough=mix(.97,.7,sAmt);pSpark=sAmt*step(.985,h21(floor(p*22.)))*aaS;pH=fbm(p*.8)*.07*sAmt+n3*.004;}
    diffuseColor.rgb=c*.6;}`;

// Shop rooms seen through Coolidge Corner storefront windows, one look per kind of business. The showcase writes
// a theme number per metre of facade into tShop (see world/showcase.ts THEME): 1 restaurant, 2 pizzeria/diner,
// 3 café or bakery, 4 bar or liquor store, 5 clothing, 6 books/comics/toys/gifts, 7 salon, 8 gym or studio,
// 9 phone/eyewear/gallery/office (white room), 10 jewellery, 11 grocery or pharmacy, 12 post office or service.
// The room behind each bay is traced as a box (FACADE); these add wall colours, what hangs on the walls, and
// things standing in the room on two see-through planes (1.2 m and 2.8 m in), for parallax.
export const SHOPF = `
float shopTheme(vec3 wp){vec2 q=(wp.xz-uShopBox.xy)/uShopBox.zw;if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)return 0.;return floor(texture2D(tShop,q).r*255.+.5);}
vec3 shopHue(float h){return .5+.5*cos(6.28*(h+vec3(0.,.33,.67)));}
vec3 shopWallC(float th,vec3 wc){
  if(th==1.)return vec3(.42,.28,.2);if(th==2.)return vec3(.85,.78,.62);if(th==3.)return vec3(.62,.5,.38);if(th==4.)return vec3(.22,.16,.12);
  if(th==5.)return vec3(.86,.84,.8);if(th==6.)return vec3(.4,.32,.24);if(th==7.)return vec3(.9,.8,.82);if(th==8.)return vec3(.18,.19,.21);
  if(th==9.)return vec3(.95);if(th==10.)return vec3(.2,.17,.15);if(th==11.)return vec3(.9,.9,.88);return wc;}
vec3 shopFloorC(float th,vec2 q,vec3 rc){
  if(th==2.){float ck=mod(floor(q.x/.4)+floor(q.y/.4),2.);return mix(vec3(.85,.83,.8),vec3(.06),ck);}
  if(th==1.||th==3.||th==4.||th==6.||th==10.)return vec3(.36,.22,.12)*(.85+.25*h21(floor(q*vec2(1.,5.))));
  if(th==8.)return vec3(.08,.08,.09);if(th==9.||th==7.)return vec3(.88,.87,.85);return rc;}
// back and side walls: colour, and in .w a glow factor (0 or 1: plain)
vec4 shopBack(float th,float a,float hy,float sd,vec3 c){
  if(th>=1.&&th<=3.&&hy>1.7&&hy<2.5&&fract(a/1.6)>.15&&fract(a/1.6)<.85){float l=fract((hy-1.7)/.16);return vec4(l<.3&&fract(a*3.)<.7?vec3(.9,.88,.8):vec3(.05),1.);}
  if(th==4.&&hy>.9&&hy<2.5){float row=fract((hy-.9)/.4);float b=fract(a/.09);float pr=h21(vec2(floor(a/.09),floor((hy-.9)/.4)+sd));
    if(row<.06)return vec4(vec3(.25,.18,.12),1.);
    if(row<.7&&abs(b-.5)<.25&&(row<.5||abs(b-.5)<.08))return vec4(mix(vec3(.15,.35,.12),vec3(.55,.3,.1),pr),1.6);return vec4(vec3(.3,.2,.12),1.);}
  if(th==5.&&hy>.3&&hy<2.2){float row=fract((hy-.3)/.38);if(row<.07)return vec4(vec3(.8),1.);if(row<.55&&fract(a/.32)>.08)return vec4(shopHue(h21(vec2(floor(a/.32),floor(hy/.38)+sd)))*.6+.2,1.);}
  if(th==6.&&hy>.1&&hy<2.4){float row=fract((hy-.1)/.38);if(row<.08)return vec4(vec3(.3,.2,.12),1.);float pr=h21(vec2(floor(a/.045),floor((hy-.1)/.38)+sd*9.));
    if(row<.75+.2*pr)return vec4(mix(shopHue(pr),vec3(.35,.25,.2),.35)*(fract(a/.045)<.12?.5:1.),1.);return vec4(vec3(.18,.13,.1),1.);}
  if((th==7.||th==8.)&&hy>.8&&hy<2.2){float f=fract(a/(th==8.?3.2:1.2));if(f>.1&&f<.9)return vec4(vec3(.55,.62,.7)+.2*fract(hy*1.5+a*.7),1.3);return vec4(vec3(.2),1.);}
  if(th==9.&&hy>1.1&&hy<2.4&&abs(fract(a/3.2)-.5)<.3)return vec4(mix(vec3(.15,.25,.7),vec3(.6,.2,.6),(hy-1.1)/1.3),1.6);
  if(th==10.&&hy>1.2&&hy<2.2&&fract(a)<.7)return vec4(vec3(.12,.1,.2),1.);
  if(th==11.&&hy<2.3){if(fract(a)<.06)return vec4(vec3(.2),1.);return vec4(vec3(.75,.85,.95)*(fract(hy/.45)<.08?.5:1.)*(.8+.4*h21(vec2(floor(a/.12),floor(hy/.45)))),1.8);}
  if(th==12.&&hy>.6&&hy<2.4&&fract(a/.4)<.9&&fract(hy/.3)<.85&&a<1.6)return vec4(vec3(.7,.6,.35),1.);
  return vec4(c,1.);}
// things in the room on plane L (0 near, 1 far), x across the bay (0-3.2 m), y up from the floor.
// alpha 0: nothing there; between 0 and 1: glass; 1: solid; 2: lit
vec4 shopObj(float th,float L,vec2 p,float sh,float sd){
  float x=p.x,y=p.y;
  if(th==1.||th==2.||(th==3.&&L>.5)){
    float k=floor(x/1.6+L*.5+sh);float cx=fract(x/1.6+L*.5+sh)*1.6-.8;float ax=abs(cx);
    if(L>.5&&ax<.12&&y>2.25&&y<2.4)return vec4(vec3(1.,.8,.5),2.);
    if(L>.5&&ax<.008&&y>2.4)return vec4(vec3(.1),1.);
    if(th==1.&&L<.5&&ax<.42&&y>.45&&y<.77)return vec4(vec3(.9,.88,.84),1.);
    if(ax<.42&&y>.72&&y<.77)return vec4(th==2.?vec3(.6,.12,.1):th==3.?vec3(.85):vec3(.32,.2,.11),1.);
    if(ax<.035&&y<.72)return vec4(vec3(.1),1.);
    if(h21(vec2(k,sd+L))>.45){float px=cx-.62;if(length(vec2(px,y-1.15))<.11)return vec4(vec3(.8,.6,.48),1.);if(abs(px)<.16&&y>.45&&y<1.03)return vec4(shopHue(h21(vec2(k,sd)))*.6,1.);}
    if(abs(ax-.62)<.18&&y>.42&&y<.47)return vec4(vec3(.15,.1,.07),1.);if(abs(ax-.79)<.02&&y<.95)return vec4(vec3(.15,.1,.07),1.);if(abs(ax-.45)<.02&&y<.44)return vec4(vec3(.15,.1,.07),1.);
    return vec4(0.);}
  if(th==3.){
    if(x>.25&&x<2.95){if(y<.95)return vec4(vec3(.32,.2,.12),1.);if(y<.98)return vec4(vec3(.15),1.);
      if(y<1.3&&x<1.8){float d=length(vec2(fract(x/.16)-.5,(y-1.06)/.16));if(d<.35)return vec4(vec3(.8,.5,.22),2.);return vec4(vec3(.9,.92,.95)*.6,.5);}
      if(x>2.2&&x<2.6&&y<1.45)return vec4(vec3(.7,.7,.72),1.);}
    return vec4(0.);}
  if(th==4.){
    if(L<.5){if(y>.98&&y<1.08&&x>.1&&x<3.1)return vec4(vec3(.12,.07,.04),1.);if(y<.98&&x>.1&&x<3.1)return vec4(vec3(.25,.14,.08),1.);return vec4(0.);}
    float cx=fract(x/.7)*.7-.35;if(abs(cx)<.17&&y>.74&&y<.8)return vec4(vec3(.5,.1,.08),1.);if(abs(cx)<.02&&y<.74)return vec4(vec3(.6),1.);return vec4(0.);}
  if(th==5.){
    if(L<.5){if(abs(y-1.42)<.012&&x>.25&&x<2.95)return vec4(vec3(.7),1.);float pr=h21(vec2(floor(x/.07),sd));
      if(y<1.4&&y>1.4-(.5+.3*pr)&&fract(x/.07)>.1&&x>.3&&x<2.9)return vec4(mix(shopHue(pr),vec3(.15),.45*step(.5,fract(pr*7.))),1.);return vec4(0.);}
    float mx=x-1.6-(sh-.5);if(length(vec2(mx,y-1.62))<.1)return vec4(vec3(.85,.82,.78),1.);if(abs(mx)<.18-.04*(y-1.)&&y>.7&&y<1.5)return vec4(shopHue(sh*3.)*.5,1.);if(abs(mx)<.015&&y<.7)return vec4(vec3(.1),1.);return vec4(0.);}
  if(th==6.){
    if(L<.5&&x>.8&&x<2.4){if(y<.75)return vec4(vec3(.3,.2,.12),1.);if(y<.86)return vec4(shopHue(h21(vec2(floor(x/.2),sd)))*.6+.15,1.);}return vec4(0.);}
  if(th==7.){
    if(L>.5)return vec4(0.);float k=floor(x/1.2);float cx=fract(x/1.2)*1.2-.6;
    if(h21(vec2(k,sd))>.4){if(length(vec2(cx,y-1.3))<.1)return vec4(vec3(.42,.3,.22),1.);if(abs(cx)<.15&&y>.6&&y<1.2)return vec4(shopHue(sh)*.5+.2,1.);}
    if(abs(cx)<.24&&y>.45&&y<.62)return vec4(vec3(.15,.12,.13),1.);if(abs(cx)<.24&&y>.62&&y<1.2&&cx>.12)return vec4(vec3(.15,.12,.13),1.);if(abs(cx)<.05&&y<.45)return vec4(vec3(.65),1.);
    return vec4(0.);}
  if(th==8.){
    float k=floor(x/1.1+L*.4);float cx=fract(x/1.1+L*.4)*1.1-.55;
    if(L<.5&&h21(vec2(k,sd))>.5){if(length(vec2(cx,y-1.62))<.1)return vec4(vec3(.7,.5,.4),1.);if(abs(cx)<.14&&y>.95&&y<1.52)return vec4(shopHue(sh+.3)*.5,1.);if(abs(abs(cx)-.06)<.04&&y>.2&&y<.95)return vec4(vec3(.1),1.);}
    if(y<.2&&abs(cx)<.4)return vec4(vec3(.06),1.);if(abs(cx-.32)<.03&&y<1.2)return vec4(vec3(.25),1.);if(abs(cx-.3)<.12&&y>1.2&&y<1.32)return vec4(vec3(.2,.6,1.),2.);
    return vec4(0.);}
  if(th==9.){
    if(L>.5)return vec4(0.);float cx=fract(x/1.6+.5)*1.6-.8;
    if(abs(cx)<.6&&y>.82&&y<.88)return vec4(vec3(.8,.68,.5),1.);if(abs(cx)<.55&&y<.82&&y>.1)return vec4(vec3(.86,.84,.8),1.);
    if(y>.88&&y<1.02&&abs(fract(cx/.24)-.5)<.2&&abs(cx)<.55)return vec4(vec3(.35,.6,1.),2.);return vec4(0.);}
  if(th==10.){
    if(L<.5&&x>.15&&x<3.05){if(y<.85)return vec4(vec3(.08,.07,.06),1.);if(y<1.15){vec2 q=vec2(fract(x/.11),fract((y-.85)/.1));if(length(q-.5)<.2)return vec4(vec3(1.,.85,.4),2.);return vec4(vec3(.9,.95,1.)*.5,.5);}}return vec4(0.);}
  if(th==11.){
    if(L<.5&&x>.4&&x<2.8&&y<1.5){float row=fract(y/.37);if(row<.08)return vec4(vec3(.7),1.);return vec4(shopHue(h21(vec2(floor(x/.14),floor(y/.37)+sd)))*.55+.2,1.);}return vec4(0.);}
  if(th==12.){
    if(L<.5&&x>.2&&x<3.){if(y<1.)return vec4(vec3(.35,.38,.42),1.);if(y<1.05)return vec4(vec3(.85),1.);}return vec4(0.);}
  return vec4(0.);}
`;
