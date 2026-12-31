'use strict';
// Shared geometry for the panel raster and Layout Studio's SVG.
function boostMeter(sample,p){
    const value=parseFloat(sample);
    if(!Number.isFinite(value))return null;
    const k=p.size/20,w=Math.ceil(210*k),h=Math.ceil(78*k);
    const x=p.align==='left'?p.x:p.align==='right'?p.x-w:Math.round(p.x-w/2);
    const y=Math.round(p.y-h/2),end=16+178*Math.min(30,Math.max(0,value))/30;
    const lines=[],labels=[],white='#f4f7fb';
    function line(a,b,c,d,width,color){lines.push([a*k,b*k,c*k,d*k,width*k,color]);}
    function label(str,a,b,size,color){labels.push([str,a*k,b*k,size*k,color]);}
    line(12,36,190,36,1.4,'#adb4bf');
    line(16,40,194,40,4,'#58616d');
    if(value>0){
        line(16,40,end,40,4,white);
        line(end-4,36,end+2,42,2.4,white);
    }
    for(let i=0;i<=2;i++){
        const a=16+i*89;
        line(a-4,35,a+3,43,1.9,white);
        label(String(i*15),a,67,20,white);
    }
    if(p.boostNumber)label(value.toFixed(1),132,22,21,white);
    label('psi',178,22,21,white);
    return {x,y,w,h,lines,labels};
}
if(typeof module!=='undefined')module.exports=boostMeter;
