import * as T from 'three'

// Linear, packed PBR swatches. R is fibre reflectance, G roughness, B cavity.
// Relief, wear and pattern registration stay attached to the moving fabric.
import { colours } from './strain-colour.js'
const textures = {
  axisYarn: 'axis-panels.webp',
  axisCuff: 'axis-cuff.webp',
  cavities: 'cavities.jpg',
  jersey: 'panels-surface.jpg',
  yarnN: 'panels-normal.jpg',
  elastic: 'cuff-surface.jpg',
  cuffN: 'cuff-normal.jpg',
  coat: 'grip-surface.jpg',
  coatN: 'grip-normal.jpg',
  deposits: 'lint.jpg',
}
export async function textile() {
  const loader = new T.TextureLoader()
  const uniforms = { layer: { value: 0 }, correction: { value: 1 }, macro: { value: 0 } }
  await Promise.all(
    Object.entries(textures).map(async ([name, path]) => {
      const tex = await loader.loadAsync(new URL('../assets/' + path, import.meta.url).href)
      tex.wrapS = tex.wrapT = T.RepeatWrapping
      tex.anisotropy = 4
      uniforms[name] = { value: tex }
    }),
  )
  const mat = new T.MeshPhysicalMaterial({
    color: 0x343434,
    roughness: 0.8,
    sheen: 0.27,
    sheenColor: 0xb6aea1,
    sheenRoughness: 0.71,
  })
  mat.name = 'Tensioned jersey · elastic cuff · bonded reinforcement'
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms)
    const fields =
      'varying vec3 vLay,vG,vCut,vGrip,vRegion,vLoad; varying vec4 vTrim; varying float vTailor; varying float vRoll;\n'
    s.vertexShader =
      'attribute vec3 lay,grainDir,pattern,sew,region,strain;attribute float cut; attribute vec4 trim; attribute float crest;\n' +
      fields +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        `
    #include <begin_vertex>
    vLay=lay;vG=grainDir;vCut=pattern;vGrip=sew;vRegion=region;vLoad=strain;vTailor=cut;vTrim=trim;vRoll=crest;
    `,
      )
    s.fragmentShader =
      fields +
      colours +
      `
    uniform float layer,correction,macro;
    uniform sampler2D axisYarn,axisCuff;
    uniform sampler2D cavities,jersey,elastic,coat,yarnN,cuffN,coatN,deposits;
    // The physical separation of two iso-distance lines is area / tangent
    // length. Evaluate this ratio on both surfaces, including oblique charts.
    // A positive shift samples farther out on a yarn flank when a gap opens.
    vec2 adjustYarn(vec2 uv,vec3 axis,vec2 size,vec2 ds,vec2 dt,vec3 x,vec3 y,vec3 X,vec3 Y,float width) {
      vec2 delta=(axis.rg*255.-128.)*.125;
      vec2 m=delta*size;
      vec2 dw=vec2(dot(m,ds),dot(m,dt));
      float before=length(cross(x,y))*length(Y*dw.x-X*dw.y);
      float after=length(cross(X,Y))*length(y*dw.x-x*dw.y);
      float ratio=(after+1.e-8)/(before+1.e-8);
      return uv+(delta/size)*axis.b*clamp(ratio-1.,-.17,.25)*width*correction;
    }
    // Offset vectors stay in bake texels, even when stored at half resolution.
    // 512² periodic fields with 16 texel aprons. The same UV drives
    // reflectance, cavity, roughness and local normals within each tile.
    const float atlasScale=1024./2176.;
    vec2 panel(vec2 tile,vec2 uv,vec2 dx,vec2 dy,vec3 x0,vec3 y0,vec3 x1,vec3 y1,float spring){
      vec2 base=.5*tile+vec2(32./2176.);
      vec2 place=base+fract(uv)*atlasScale;
      vec3 axis=textureGrad(axisYarn,place,dx*atlasScale,dy*atlasScale).rgb;
      return adjustYarn(place,axis,vec2(2176.),dx,dy,x0,y0,x1,y1,spring);
    }
    vec3 surfaceAt(vec2 p,vec2 dx,vec2 dy){
      return textureGrad(jersey,p,dx*atlasScale,dy*atlasScale).rgb;
    }
    vec2 loftAt(vec2 p,vec2 dx,vec2 dy){
      return textureGrad(yarnN,p,dx*atlasScale,dy*atlasScale).xy*2.-1.;
    }
    float peak(float d,float w){return exp(-d*d/(w*w));}
    vec3 relief(vec2 slopes,vec2 ds,vec2 dt,vec3 dx,vec3 dy) {
      vec3 tangent=dy*dot(slopes,ds)-dx*dot(slopes,dt);
      vec3 face=normalize(cross(dx,dy)+vec3(1.e-14));
      return length(slopes)*normalize(cross(tangent,face)+vec3(1.e-14));
    }
    ` +
      s.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
      #include <color_fragment>
      float digit=smoothstep(.04,.94,vRegion.x);
      float palm=1.-smoothstep(-5.,2.,vCut.z);
      float back=1.-palm;
      float thumb=smoothstep(39.,44.,vCut.x);
      float a=vGrip.z;
      float tipDist=-vRegion.z;
      float capJoin=vTrim.x;
      float cap=smoothstep(-.37,.34,capJoin)*smoothstep(.986,.999,vRegion.x);
      float tip=smoothstep(-17.6,-16.1,-tipDist-3.5*vRegion.y)*(1.-smoothstep(-.26,-.1,vRegion.y))*cap;
      float thumbPatch=.28*smoothstep(32.,41.,vCut.x)*peak(a-20.,9.)*(1.-smoothstep(-.5,-.17,vRegion.y))*step(vCut.y,76.);
      float band=smoothstep(-.32,.26,vTailor);
      float edge=peak(vTailor,.3);
      float pad=max(thumbPatch,max(tip,band*palm));
      float applique=band*back;
      float rubber=max(pad,max(.76*applique,.48*cap));
      float cuff=smoothstep(-.76,.7,vTrim.z)*(1.-digit);
      float seam=vTrim.y;
      float side=peak(seam,.069)*digit;
      float root=(1.-smoothstep(5.,16.,a))*digit;
      // The curved row at the four finger roots continues through the
      // thumb in the flat cutting pattern. Terminate it at the palm edge.
      float web=peak(vCut.y-94.+.012*vCut.x*vCut.x,8.)*peak(sin((vCut.x-.3)*.148),.83)*(1.-thumb);
      float extension=clamp((vLoad.x-1.)*.73+(vLoad.y-1.)*.94,-.4,.52);
      // Tubular coordinates mirror about the needle lines on either side.
      // Stretch is the mesh Jacobian itself. Avoid scrolling the stitches.
      float tube=smoothstep(.67,.99,vRegion.x)*smoothstep(.38,.87,length(vGrip.xy));
      // The narrow
      // finger gets fewer wales so the thread gauge stays similar.
      float circumference=mix(62.,55.,1.-smoothstep(-25.,-21.,vCut.x));
      circumference=mix(circumference,71.,smoothstep(44.,51.,vCut.x));
      float wraps=circumference/32.;
      float ax=atan(vGrip.x,vGrip.y+.0001)*.159154943;
      float col=fract(ax+.25)-.5;
      vec2 finger=vec2(abs(col)*wraps,-a/32.);
      vec2 fdx=dFdx(vec2(ax,finger.y)),fdy=dFdy(vec2(ax,finger.y));
      fdx.x=(fdx.x-round(fdx.x))*sign(col)*wraps;
      fdy.x=(fdy.x-round(fdy.x))*sign(col)*wraps;
      float saddle=smoothstep(17.,28.,vCut.x)*smoothstep(4.,14.,vCut.y);
      vec3 cuffChart=vCut;
      cuff*=1.-saddle*smoothstep(.46,.82,abs(vG.y));
      float rot=atan(cuffChart.x,cuffChart.z+.0001)*.159154943;
      vec2 cuffUV=vec2(rot,-cuffChart.y/90.+.017*sin(18.*rot)+.008*sin(cuffChart.y*.33+rot*23.));
      vec2 cdx=dFdx(cuffUV),cdy=dFdy(cuffUV);
      cdx.x-=round(cdx.x);cdy.x-=round(cdy.x);
      // Keep the doubled rib pitch along the wrist, and broaden the
      // cross rib. The inside seam mirrors instead of discontinuously
      // jumping by a half repeat.
      cuffUV.x=.5*abs(rot);
      cdx.x*=.5*sign(rot);cdy.x*=.5*sign(rot);
      // Rest-space projections overlap near the thumb saddle and webbing.
      // Lock both weights and coordinates to the initially fitted hand.
      // The thumb moves through a much larger arc than the fingers. Fit
      // its chart between abduction and opposition (calibration in mm).
      float rootMix=smoothstep(19.,26.,vCut.x)*(1.-smoothstep(74.,83.,vCut.y));
      vec3 garment=vLay+rootMix*(vec3(-2.56,.04,.90)*vGrip.x+vec3(2.42,.01,-4.15)*vGrip.y+vec3(-4.73,.16,-3.57)*vRegion.x);
      vec3 weight=abs(vG);
      weight.x*=1.+rootMix*smoothstep(.01,.15,vRegion.x);
      vec3 chart=pow(weight,vec3(5.));
      chart/=max(dot(chart,vec3(1.)),.0001);
      vec2 flatUV=garment.xy/vec2(32.,-32.);
      vec2 sideUV=garment.zy/vec2(32.,-32.);
      vec2 endUV=garment.xz/vec2(32.,-32.);
      flatUV+=.008*sin(flatUV.yx*9.)+.003*sin(flatUV.xy*17.);
      vec3 x0=dFdx(vLay),y0=dFdy(vLay),x1=dFdx(-vViewPosition),y1=dFdy(-vViewPosition);
      vec2 bx=dFdx(flatUV),by=dFdy(flatUV),sx=dFdx(sideUV),sy=dFdy(sideUV),ex=dFdx(endUV),ey=dFdy(endUV);
      vec2 size=vec2(2048.);
      float spring=1.-.72*rubber;
      vec2 plain=panel(vec2(0.),flatUV,bx,by,x0,y0,x1,y1,spring);
      vec2 flank=panel(vec2(0.),sideUV,sx,sy,x0,y0,x1,y1,spring);
      vec2 endgrain=panel(vec2(0.),endUV,ex,ey,x0,y0,x1,y1,spring);
      vec2 shaft=panel(vec2(0.,1.),finger,fdx,fdy,x0,y0,x1,y1,spring);
      vec2 pressed=panel(vec2(1.),finger,fdx,fdy,x0,y0,x1,y1,spring);
      vec2 vent=panel(vec2(1.,0.),flatUV,bx,by,x0,y0,x1,y1,spring);
      float openKnit=peak(vCut.y-91.+.01*vCut.x*vCut.x,12.)*smoothstep(.03,.7,chart.z)*(1.-.92*band)*(1.-thumb);
      openKnit=max(openKnit,.42*rootMix*chart.z*(1.-tube)*digit);
      cuffUV=adjustYarn(cuffUV,textureGrad(axisCuff,cuffUV,cdx,cdy).rgb,size,cdx,cdy,x0,y0,x1,y1,1.);
      vec3 body=surfaceAt(plain,bx,by)*chart.z+surfaceAt(flank,sx,sy)*chart.x+surfaceAt(endgrain,ex,ey)*chart.y;
      vec3 sleeve=mix(surfaceAt(shaft,fdx,fdy),surfaceAt(pressed,fdx,fdy),cap);
      vec3 swatch=mix(mix(body,sleeve,tube),surfaceAt(vent,bx,by),openKnit);
      swatch=mix(swatch,textureGrad(elastic,cuffUV,cdx,cdy).rgb,cuff);
      // Keep stipple round at contact tips, even when the fingertip faces
      // the camera end-on. Reduce the slow color variation of the compound.
      vec2 facePU=flatUV*.89,sidePU=sideUV*.89,endPU=endUV*.89;
      vec3 pu=chart.z*texture2D(coat,facePU).rgb+chart.x*texture2D(coat,sidePU).rgb+chart.y*texture2D(coat,endPU).rgb;
      vec3 weather=texture2D(deposits,vec2(flatUV.x*.44,flatUV.y*.43)+.07*vCut.z/16.).rgb;
      float grain=swatch.r-.5;
      // The visible thread lobes stay narrow. Break up aliasing at
      // grazing angles without losing the long courses on top.
      float viewDot=abs(dot(normalize(vNormal),normalize(vViewPosition)));
      float grazing=smoothstep(.09,.48,viewDot);
      float ridge=mix(2.59,2.21,clamp(.7*extension+.33*abs(vLoad.z),0.,1.));
      float structure=grain*ridge*(1.+.17*cuff+.14*openKnit);
      structure*=mix(.74,1.,grazing);
      float raised=max(0.,structure);
      float valley=min(0.,structure);
      float crestWear=max(0.,vRoll)*.57+vTrim.w;
      float abrasion=crestWear*(.36+.85*weather.b)*(.71+.46*swatch.r);
      float contact=clamp(.13+.6*cap+.55*side+.45*cuff+.85*crestWear,0.,1.);
      float dust=smoothstep(.18,.55,weather.r)*smoothstep(.34,.74,weather.g)*smoothstep(.42,.68,swatch.r)*contact;
      // Flakes catch along the handled sides of the dipped tips where
      // the underlying yarn remains proud. Use the filament signal to
      // interrupt scuffs instead of drawing an unbroken pale outline.
      float rolledTip=cap*peak(tipDist-4.8,3.1)*peak(vGrip.y+.07,.39);
      float grit=clamp(1.12*weather.r+1.2*(pu.r-.39),0.,1.);
      float flakes=smoothstep(.18,.72,grit)*(.38+.62*weather.g);
      float capScuff=peak(capJoin-.75,1.6)*cap;
      float pile=smoothstep(.11,.74,raised)*weather.g;
      float tuft=peak(length(vCut.xy-vec2(-20.5,73.84)),.78)*applique;
      float tears=peak(a-76.6,1.7)*thumb;
      float stitchPhase=fract(a/3.5+.02*sin(3.*a))-.5;
      float needle=side*peak(stitchPhase,.126)*smoothstep(4.,7.,tipDist);
      float joint=peak(seam,.028)*digit;
      float openness=1.+.8*extension+.2*web+.14*abs(vLoad.z);
      float knitLight=max(.12,1.+(raised+valley*openness)*mix(1.,.77,cap)*(1.-.36*applique));
      vec3 visibility=textureGrad(cavities,cuffUV,cdx,cdy).rgb;
      float openSky=mix(mix(visibility.g,visibility.r,clamp(-extension/.24,0.,1.)),visibility.b,clamp(extension/.34,0.,1.));
      knitLight*=mix(mix(1.,swatch.b,.6),mix(1.,openSky*openSky,smoothstep(.055,.225,1.-openSky)),cuff);
      float mottling=1.+.22*(weather.b-.5);
      float wearMask=cap*(.13+.87*peak(seam+.06,.39))+.38*crestWear;
      float scuffs=wearMask*smoothstep(.545,.82,weather.b)*smoothstep(.40,.70,swatch.r);
      mottling+=.40*scuffs;
      vec3 dye=mix(vec3(.027,.027,.027),vec3(.027,.026,.026),cuff);
      dye=mix(dye,vec3(.057,.055,.049),cap);
      dye=mix(dye,vec3(.045,.044,.041),applique);
      dye*=knitLight*mottling*(1.+.46*openKnit+.22*web+.16*root);
      dye=mix(dye,vec3(.061,.059,.053)*(.86+.28*pu.r)*mix(1.,knitLight,.19),pad);
      dye*=1.+(pu.r-.5)*rubber*mix(1.32,.90,pad);
      dye*=1.+.39*abrasion+.18*capScuff+.16*pile;
      dye+=vec3(.13,.124,.106)*(2.1*dust+.59*tuft+flakes*(1.11*rolledTip+.38*cap*peak(vGrip.y-.22,.35)));
      float recess=1.-min(.7,max(0.,-vRoll)*.83);
      recess*=1.-joint*mix(.35,.19,cap)-needle*mix(.15,.6,thumb)*(1.-tears);
      recess*=1.-.32*peak(vTailor+.64,.5);
      recess*=1.-.44*(1.-smoothstep(-39.,-29.,vCut.y));
      // Grazing light dies quickly in the recessed join between the palm
      // and the finger sleeves, and on the inside of the cuff.
      recess*=1.-.24*peak(vRegion.y+.39,.45)*digit*(1.-cap);
      recess=mix(recess,1.,.24*openKnit);
      recess*=1.-.19*peak(vGrip.y-.05,.37)*tube*(1.-cap)*(1.-thumb);
      recess*=1.-.047*peak(vRoll-.36,.7)*applique;
      diffuseColor.rgb=dye;
    `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
      float roughnessFactor=clamp(mix(swatch.g,pu.g,rubber)-.045*abrasion+.055*cap+.08*pad+.1*applique,.29,.95);
    `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
      vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
      vec3 clothN=chart.z*relief(loftAt(plain,bx,by),bx,by,dx,dy)+chart.x*relief(loftAt(flank,sx,sy),sx,sy,dx,dy)+chart.y*relief(loftAt(endgrain,ex,ey),ex,ey,dx,dy);
      vec2 n1=mix(loftAt(shaft,fdx,fdy),loftAt(pressed,fdx,fdy),cap);
      vec2 n2=textureGrad(cuffN,cuffUV,cdx,cdy).xy*2.-1.;
      vec3 n3=chart.z*relief(texture2D(coatN,facePU).xy*2.-1.,bx,by,dx,dy)
             +chart.x*relief(texture2D(coatN,sidePU).xy*2.-1.,sx,sy,dx,dy)
             +chart.y*relief(texture2D(coatN,endPU).xy*2.-1.,ex,ey,dx,dy);
      vec3 bump=mix(clothN,relief(n1,fdx,fdy,dx,dy),tube);
      bump=mix(bump,relief(loftAt(vent,bx,by),bx,by,dx,dy),openKnit);
      bump=mix(bump,relief(n2,cdx,cdy,dx,dy),cuff);
      bump=mix(bump,n3,rubber*.88);
      bump*=.68*(1.-.48*extension)*mix(.51,1.,grazing);
      float lip=band*.31+.08*edge+.083*cap+.10*side-.27*needle;
      vec2 slope=vec2(dFdx(lip),dFdy(lip));
      normal=normalize(normal+bump-1.3*(normalize(dx)*slope.x+normalize(dy)*slope.y));
    `,
        )
        .replace(
          '#include <lights_physical_fragment>',
          `
      #include <lights_physical_fragment>
      material.sheenColor*=mix(1.,.09,pad)*(1.-.55*cap)*max(.32,knitLight);
    `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
      outgoingLight*=recess;
      if (layer==1.) outgoingLight=heatLayer(outgoingLight,vLoad.x-1.,1.);
      if (layer==2.) outgoingLight=pow(.5+.5*normal,vec3(2.));
      if (layer==3.) outgoingLight=vec3(pow(roughnessFactor,3.));
      if (layer==4.) outgoingLight=vec3(.47*pow(mix(swatch.b,openSky,cuff),7.));
      if (layer==5.) outgoingLight=vec3(pow(clamp(1.8*swatch.r-.4,0.,1.),2.));
      outgoingLight*=1.-macro*.86;
      #include <opaque_fragment>
    `,
        )
  }
  return { mat, uniforms }
}
