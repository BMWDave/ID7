'use strict';
// Shared panel-pixel geometry. Endpoint offsets are local to the rotated strip.
const Redline=(()=>{
    // Label, default, low, high, units per click
    const fields={
        x:['Center X',1410,0,1920],y:['Center Y',134,0,720],
        width:['Width',78,12,320],thickness:['Thickness',6,1,24,0.1],
        angle:['Rotation (°)',6,-90,90,0.1],bend:['Curve',-1,-60,60,0.1],
        left:['Left X',0,-60,60],rise:['Left Y',0,-60,60],
        right:['Right X',0,-60,60],fall:['Right Y',0,-60,60],
        red:['Red',255,0,255],green:['Green',24,0,255],blue:['Blue',28,0,255],
        opacity:['Opacity (%)',100,0,100],smooth:['Edge softness',1,0,3,0.1]
    };
    function config(input={}){
        input=input||{};
        const c={enabled:input.enabled===true};
        for(const k of Object.keys(fields)){
            const [,initial,min,max,unit=1]=fields[k],v=input[k];
            c[k]=Number.isFinite(v)?Math.round(Math.max(min,Math.min(max,v))/unit)*unit:initial;
            c[k]=Number(c[k].toFixed(1));
        }
        return c;
    }
    function raster(input,guide=false){
        const c=config(input),a=c.angle*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a);
        const l=-c.width/2+c.left,r=c.width/2+c.right,span=r-l;
        if(span<2)return null;
        const pad=c.thickness/2+2;
        // A quadratic stays within its three control points.
        const pts=[[l,c.rise],[r,c.fall],[(l+r)/2,(c.rise+c.fall)/2+2*c.bend]];
        const xs=pts.map(([u,v])=>u*cos-v*sin),ys=pts.map(([u,v])=>u*sin+v*cos);
        const dx=Math.floor(Math.min(...xs)-pad),dy=Math.floor(Math.min(...ys)-pad);
        const w=Math.ceil(Math.max(...xs)+pad)-dx,h=Math.ceil(Math.max(...ys)+pad)-dy;
        const pixels=new Uint8ClampedArray(w*h*4);
        for(let j=0;j<h;j++)for(let i=0;i<w;i++){
            const x=i+dx+0.5,y=j+dy+0.5,u=x*cos+y*sin,v=y*cos-x*sin;
            const t=Math.max(0,Math.min(1,(u-l)/span));
            const mid=c.rise+(c.fall-c.rise)*t+4*c.bend*t*(1-t);
            const dist=Math.min(u-l,r-u,c.thickness/2-Math.abs(v-mid));
            const coverage=c.smooth?Math.min(1,Math.max(0,0.5+dist/c.smooth)):Number(dist>=0);
            if(!coverage)continue;
            const n=4*(j*w+i);
            pixels[n]=guide?30:c.red;pixels[n+1]=guide?255:c.green;pixels[n+2]=guide?90:c.blue;
            pixels[n+3]=255*coverage*(guide?1:c.opacity/100);
        }
        return {x:c.x+dx,y:c.y+dy,w,h,pixels};
    }
    const fits=b=>!!b&&b.x>=0&&b.y>=0&&b.x+b.w<=1920&&b.y+b.h<=720&&b.w<=450;
    function segment(index,saved){
        // Preserve the original strip as A. B starts just past its right edge.
        const defaults=index===1?{x:1470,y:141,width:30,angle:8,bend:-0.2}:{};
        return config(Object.assign(defaults,saved));
    }
    return {fields,config,raster,fits,segment};
})();
if(typeof module!=='undefined')module.exports=Redline;
