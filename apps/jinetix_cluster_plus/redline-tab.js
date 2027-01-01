'use strict';
const R=require('./redline');
function create(service,settings){
    let section=0,step=1,guide=false,until=0,note='';
    const current=()=>R.config(settings.get('redStrip'));
    function leave(){guide=false;until=0;note='';}
    function change(key){
        if(!service.parked())return;
        guide=service.guiding;
        let c=current();
        note='';
        if(key!=='RESTORE')until=0;
        if(key.startsWith('SECTION_')){section=Number(key.slice(-1));return;}
        if(key==='STEP'){step=step===1?5:step===5?10:1;return;}
        if(key==='PREVIEW'){
            if(service.previewing)service.cancel();else service.previewStrip(c,guide);
            return;
        }
        if(key==='COMPARE'){service.previewStrip(c,false,!service.comparing);return;}
        if(key==='GUIDE'){guide=!guide;service.previewStrip(c,guide);return;}
        if(key==='ENABLE'){
            if(!c.enabled&&!R.fits(R.raster(c))){note='Check endpoints and panel bounds';return;}
            service.cancel();guide=false;c.enabled=!c.enabled;
        }else if(key==='RESTORE'){
            if(Date.now()>=until){until=Date.now()+6000;return;}
            leave();service.cancel();c=R.config();
        }else{
            const [field,dir]=key.split('_');
            if(!R.fields[field])return;
            c[field]+=(dir==='PLUS'?1:-1)*step*(R.fields[field][4]||1);
            c=R.config(c);
        }
        settings.set('redStrip',c,'user');
        if(key==='ENABLE'&&c.enabled&&!service.running)service.toggle();
        if(service.previewing)service.previewStrip(c,guide);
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
        button('ENABLE',c.enabled?'Disable strip':'Enable strip',945,67,295,c.enabled);
        button('PREVIEW',service.previewing?'End preview':'Preview strip',1250,67,305,service.previewing);
        button('GUIDE',service.guiding?'Show color':'Green guide',945,145,295,service.guiding);
        button('COMPARE',service.comparing?'Show strip':'Show factory',1250,145,305,service.comparing);
        button('STEP','Step × '+step,945,223,295);
        button('RESTORE',Date.now()<until?'Confirm reset':'Restore defaults',1250,223,305);
        text('X '+c.x+'   Y '+c.y+'     '+c.width+' × '+c.thickness+' px',955,341,26,t.text);
        text('Angle '+c.angle+'°     Curve '+c.bend+' px',955,381,25,t.dim);
        text(note||(!valid?'Check endpoints and panel bounds':service.previewing?'Preview · 30 s timeout':c.enabled&&!service.running?'Overlays stopped':'Changes save automatically'),955,430,23,valid?t.dim:t.warn);
        text('Static marking only. Keep factory warnings and changing RPM limits visible.',45,497,22,t.warn);
    }
    return {draw,change,leave,armed:()=>Date.now()<until};
}
module.exports={create};
