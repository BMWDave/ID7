'use strict';
const R=require('./redline');
function create(service,settings){
    let section=0,step=1,guide=false,until=0,note='';
    let index=0;
    const slot=()=>index?'redStripB':'redStrip';
    const current=()=>R.segment(index,settings.get(slot()));
    const preview=(c,green,hide=false,both=service.both)=>service.previewStrip(c,green,hide,index,both);
    function leave(){guide=false;until=0;note='';}
    function change(key){
        if(!service.parked())return;
        guide=service.guiding;
        let c=current();
        note='';
        if(key!=='RESTORE')until=0;
        if(key.startsWith('SECTION_')){section=Number(key.slice(-1));return;}
        if(key==='STRIP_A'||key==='STRIP_B'){
            index=key==='STRIP_B'?1:0;
            if(service.previewing)preview(current(),guide);
            return;
        }
        if(key==='BOTH'){preview(c,false,false,!service.both);return;}
        if(key==='STEP'){step=step===1?5:step===5?10:1;return;}
        if(key==='PREVIEW'){
            if(service.previewing)service.cancel();else preview(c,guide);
            return;
        }
        if(key==='COMPARE'){preview(c,false,!service.comparing);return;}
        if(key==='GUIDE'){guide=!guide;preview(c,guide);return;}
        if(key==='ENABLE'){
            if(!c.enabled&&!R.fits(R.raster(c))){note='Check endpoints and panel bounds';return;}
            service.cancel();guide=false;c.enabled=!c.enabled;
        }else if(key==='RESTORE'){
            if(Date.now()>=until){until=Date.now()+6000;return;}
            leave();service.cancel();c=R.segment(index);
        }else{
            const [field,dir]=key.split('_');
            if(!R.fields[field])return;
            c[field]+=(dir==='PLUS'?1:-1)*step*(R.fields[field][4]||1);
            c=R.config(c);
        }
        settings.set(slot(),c,'user');
        if(key==='ENABLE'&&c.enabled&&!service.running)service.toggle();
        if(service.previewing)preview(c,guide);
    }
    function draw(text,button,t){
        const c=current(),valid=R.fits(R.raster(c));
        ['Position','Shape','Endpoints','Color'].forEach((label,i)=>button('SECTION_'+i,label,36+220*i,67,210,section===i));
        const groups=[['x','y','width','thickness'],['angle','bend','smooth'],['left','rise','right','fall'],['red','green','blue','opacity']];
        groups[section].forEach((k,i)=>{
            const y=145+73*i;
            text(R.fields[k][0],45,y+41,27,t.dim);
            button(k+'_MINUS','-',360,y,100);
            text(c[k],500,y+41,28,t.text);
            button(k+'_PLUS','+',785,y,100);
        });
        button('ENABLE',c.enabled?'Disable '+(index?'B':'A'):'Enable '+(index?'B':'A'),945,67,295,c.enabled);
        button('PREVIEW',service.previewing?'End preview':'Preview strip',1250,67,305,service.previewing);
        button('GUIDE',service.guiding?'Show color':'Green guide',945,145,295,service.guiding);
        button('COMPARE',service.comparing?(service.both?'Show both':'Show strip'):'Show factory',1250,145,305,service.comparing);
        button('STEP','Step × '+step,945,223,295);
        button('RESTORE',Date.now()<until?'Confirm reset':'Reset strip '+(index?'B':'A'),1250,223,305);
        button('STRIP_A','Strip A',945,301,146,index===0);
        button('STRIP_B','Strip B',1100,301,146,index===1);
        button('BOTH',service.both?'Selected only':'Preview both',1255,301,300,service.both);
        text((index?'B':'A')+'    X '+c.x+'    Y '+c.y+'    '+c.width+' × '+c.thickness+' px    '+c.angle+'°',951,404,24,t.text);
        text(note||(!valid?'Check endpoints and panel bounds':service.comparing?'Factory view · both strips hidden':service.previewing?'Preview ends after 30 s of inactivity':c.enabled&&!service.running?'Overlays stopped':'Changes save automatically'),951,448,23,valid?t.dim:t.warn);
        text('These markers stay fixed. Keep factory warnings and variable RPM limits visible.',45,497,22,t.warn);
    }
    return {draw,change,leave,armed:()=>Date.now()<until};
}
module.exports={create};
