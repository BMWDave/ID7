'use strict';
const {shiftConfig,shiftColors,shiftLights}=require('./shift');
const L=require('./layout');
const wrap=(v,n)=>(v+n)%n;
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
function create(service,settings,draft){
    let section=0,stage=0,step=1,note='',resetUntil=0;
    const target=()=>Number(settings.get('shiftRpm'))||6500;
    const config=()=>shiftConfig(settings.get('shiftOptions'));
    function change(key){
        if(!service.parked())return;
        const p=Object.assign({},draft[6]),c=config(),rpm=target();
        const delta=key.endsWith('_MINUS')?-1:1;
        const field=key.replace(/_(PLUS|MINUS)$/,'');
        note='';
        if(key!=='SHIFT_DEFAULT')resetUntil=0;
        if(key.startsWith('VIEW_')){section=Number(key.slice(5));return;}
        if(key==='PREVIEW'){
            if(service.previewing)service.cancel();else service.preview(6,p);
            return;
        }
        if(key==='RUN'){service.toggle();return;}
        if(key==='ENABLE')p.enabled=!p.enabled;
        else if(key==='SHIFT_DEFAULT'){
            if(Date.now()>=resetUntil){resetUntil=Date.now()+6000;return;}
            resetUntil=0;service.cancel();
            Object.assign(p,L.defaults()[6],{enabled:p.enabled});delete p.width;
        }else if(section===0){
            if(field==='RPM'){
                settings.set('shiftRpm',String(clamp(rpm+delta*100,4500,7500)),'user');return;
            }
            if(field==='STAGE'){stage=wrap(stage+delta,8);return;}
            if(field==='POINT'){
                const lo=stage===7?50:c.offsets[stage+1]+50;
                const hi=stage===0?3500:c.offsets[stage-1]-50;
                const next=clamp(c.offsets[stage]-delta*50,lo,hi);
                if(next===c.offsets[stage]){note='Keep stages at least 50 rpm apart';return;}
                c.offsets[stage]=next;
            }else if(field==='SPACING'){
                const spacing=clamp(c.offsets[7]+delta*50,50,400);
                c.offsets=c.offsets.map((_,j)=>(8-j)*spacing);
            }else return;
            settings.set('shiftOptions',c,'user');return;
        }else if(section===1){
            if(field==='DIRECTION')c.reverse=!c.reverse;
            else if(field==='WARNING')c.warning=clamp(c.warning+delta,1,8);
            else if(field==='FINISH')c.finish=wrap(c.finish+delta,3);
            else if(field==='COLOR')c.palette=wrap(c.palette+delta,shiftColors.length);
            else if(field==='PACE')c.pace=clamp(c.pace+50*delta,100,600);
            else return;
            settings.set('shiftOptions',c,'user');return;
        }else{
            if(key==='STEP'){step=step===1?5:step===5?10:1;return;}
            const width=shiftLights(9,p).w;
            if(field==='X'||field==='Y')L.nudge(p,field.toLowerCase(),delta*step);
            else if(field==='WIDTH')p.width=clamp(width+step*delta,96,450);
            else if(field==='HEIGHT'){p.width=width;L.nudge(p,'size',step*delta);}
            else if(field==='ANCHOR')p.align=['left','center','right'][wrap(['left','center','right'].indexOf(p.align)+delta,3)];
            else return;
        }
        const points=draft.slice();points[6]=p;
        try{
            if(!service.save(points,key==='ENABLE'?6:undefined))return;
            draft[6]=p;
            if(key==='SHIFT_DEFAULT'){
                settings.set('shiftOptions',shiftConfig(),'user');settings.set('shiftRpm','6500','user');
                note='Shift light defaults restored';
            }
            if(service.previewing)service.preview(6,p);
        }catch(e){note='Could not save changes';}
    }
    function draw(text,button,t){
        const p=draft[6],rpm=target(),c=config(),box=shiftLights(9,p);
        const even=c.offsets.every((v,j)=>v===(8-j)*c.offsets[7]);
        const rows=[
            [['RPM','Redline',rpm+' rpm'],['STAGE','Select pair',(stage+1)+' of 8'],
             ['POINT','Pair '+(stage+1)+' lights at',(rpm-c.offsets[stage])+' rpm'],
             ['SPACING','Space all pairs',even?c.offsets[7]+' rpm':'Custom']],
            [['DIRECTION','Direction',c.reverse?'Outward':'Inward'],['WARNING','Warning pairs',c.warning+' of 8'],
             ['FINISH','At redline',['Solid bar','Warning bars','Hold colors'][c.finish]],
             ['COLOR','Colors',shiftColors[c.palette][0]],['PACE','Preview speed',(c.pace*8/1000).toFixed(1)+' s sweep']],
            [['X','Horizontal',p.x+' px'],['Y','Vertical',p.y+' px'],['WIDTH','Width',box.w+' px'],
             ['HEIGHT','Height',p.size+' px'],['ANCHOR','Alignment',p.align]]
        ][section];
        ['RPM points','Behavior','Position'].forEach((s,j)=>button('VIEW_'+j,s,40+j*290,67,275,section===j));
        rows.forEach(([id,label,value],j)=>{
            const y=144+j*73;
            text(label,48,y+41,27,t.dim);
            button(id+'_MINUS','-',365,y,96);
            text(value,493,y+41,27,t.text);
            button(id+'_PLUS','+',795,y,96);
        });
        if(section===0)text('Spacing changes all eight points. Redline moves the whole sequence.',46,481,22,t.dim);
        button('ENABLE',p.enabled?'Disable lights':'Enable lights',965,67,280,p.enabled);
        button('PREVIEW',service.previewing?'End preview':'Preview sweep',1260,67,300,service.previewing);
        const colors=shiftColors[c.palette];
        c.offsets.forEach((offset,j)=>{
            const x=975+j%4*149,y=175+Math.floor(j/4)*72;
            text('Pair '+(j+1),x,y,20,section===0&&stage===j?t.accent:t.dim);
            text(rpm-offset,x,y+31,28,colors[j>=8-c.warning?2:1]);
        });
        text('Redline   '+rpm+' rpm',975,330,30,colors[2]);
        button('SHIFT_DEFAULT',Date.now()<resetUntil?'Confirm reset':'Restore defaults',965,357,280);
        if(section===2)button('STEP','Step   '+step+' px',1260,357,300);
        else button('RUN',service.running?'Stop overlays':'Start overlays',1260,357,300);
        const outside=box.x<0||box.y<0||box.x+box.w>1920||box.y+box.h>720;
        text(note||(outside?'Outside panel · adjust position':service.previewing?'Preview active · 30 s timeout':'Changes save automatically'),975,466,22,outside?t.warn:t.dim);
    }
    return {change,draw,armed:()=>Date.now()<resetUntil,leave(){resetUntil=0;note='';}};
}
module.exports={create};
