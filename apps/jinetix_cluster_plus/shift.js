'use strict';
const shiftColors=[
    ['Amber / red','#ff801a','#ff0917'],
    ['Yellow / red','#ffda30','#ff1526'],
    ['Blue / red','#339cff','#ff1526'],
    ['White / red','#f4f7fb','#ff1526'],
    ['Green / amber','#34e883','#ff8618']
];
function shiftConfig(input){
    const c=input||{};
    const number=(key,min,max,fallback)=>Number.isInteger(c[key])&&c[key]>=min&&c[key]<=max?c[key]:fallback;
    const offsets=Array.isArray(c.offsets)&&c.offsets.length===8&&c.offsets.every((n,i)=>
        Number.isInteger(n)&&n>=50&&n<=3500&&n%50===0&&(!i||c.offsets[i-1]-n>=50))
        ?c.offsets.slice():[1200,1050,900,750,600,450,300,150];
    return {offsets,reverse:!!c.reverse,warning:number('warning',1,8,2),
        finish:number('finish',0,2,0),palette:number('palette',0,shiftColors.length-1,0),
        pace:number('pace',100,600,250)};
}
function shiftStage(rpm,target,config){
    if(!Number.isFinite(rpm))return 0;
    if(rpm>=target)return 9;
    const offsets=(config||shiftConfig()).offsets;
    for(let i=7;i>=0;i--)if(rpm>=target-offsets[i])return i+1;
    return 0;
}
function shiftLights(stage,p){
    const h=p.size,w=p.width||Math.min(450,Math.round(h*8.2));
    const x=p.align==='left'?p.x:p.align==='right'?p.x-w:Math.round(p.x-w/2);
    const y=Math.round(p.y-h/2),parts=[];
    const gap=0.008*w,slant=0.065*w,step=(w/2-slant)/8;
    const c=p.shiftConfig||shiftConfig(),colors=shiftColors[c.palette];
    if(stage>=9&&c.finish===0){
        return {x,y,w,h,parts:[{points:[[0,h],[slant,0],[w-slant,0],[w,h]],color:colors[2]}]};
    }
    for(let i=0;i<Math.min(8,stage);i++){
        const a=(c.reverse?7-i:i)*step,b=a+step-gap;
        const points=[[a,h],[a+slant,0],[b+slant,0],[b,h]];
        const color=colors[(stage>=9&&c.finish===1)||i>=8-c.warning?2:1];
        parts.push({points,color},{points:points.map(q=>[w-q[0],q[1]]),color});
    }
    return {x,y,w,h,parts};
}
function shiftPreview(ms,config){
    const pace=config?config.pace:250;
    const t=ms%(pace*8+900);
    if(!config)return Math.min(9,1+Math.floor(t/pace));
    // Keep the total preview duration fixed while honoring custom RPM gaps.
    const span=config.offsets[0];
    return shiftStage(t*span/(pace*8),span,config);
}
if(typeof module!=='undefined')module.exports={shiftStage,shiftLights,shiftPreview,shiftConfig,shiftColors};
