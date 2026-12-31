'use strict';
const L=require('./layout');
const {create}=require('./service');
require('./kit/mgu').run({
    background:create,
    start(ctx){
        const G=require('./kit/gauges'), service=ctx.background||create(ctx);
        const draft=service.saved.map(p=>Object.assign({},p));
        let i=0,step=1,page=0,message='',last='',shown=false;
        const tabs=['Position','Coordinates'];
        function act(key){
            if(key==='LIST')page=1-page;
            else if(page)return;
            else if(!service.parked())return;
            else {
                const p=draft[i];
                message='';
                if(key==='NEXT'){service.cancel();i=(i+1)%draft.length;}
                if(key==='STEP')step=step===1?5:step===5?10:1;
                if(key==='PREVIEW'){if(service.previewing)service.cancel();else service.preview(i,p);}
                if(key==='RUN')service.toggle();
                if(key==='ENABLE'&&[0,4,5].includes(i))p.enabled=!p.enabled;
                if(key==='SAVE'){
                    try{if(service.save(draft))message='Positions saved';}catch(e){message='Save failed';}
                }
                const move={LEFT:['x',-1],RIGHT:['x',1],UP:['y',-1],DOWN:['y',1],SMALL:['size',-1],BIG:['size',1]}[key];
                if(move){
                    L.nudge(p,move[0],move[1]*step);
                    if(service.previewing)service.preview(i,p);
                }
            }
            if(page)service.cancel();
            return draw(true);
        }
        async function draw(force){
            const idle=!service.parked(),state=[idle,service.status,service.previewing,service.running,page].join('/');
            if(!force&&state===last)return 250;
            last=state;
            const t=ctx.theme(), cv=ctx.canvas(1600,520).clear(t.bg);
            const text=(s,x,y,size,col)=>cv.text(String(s),x,y,size||26,col||t.text,{font:'bold',literal:true});
            const button=(key,label,x,y,w,primary)=>G.button(cv,t,x,y,w,62,label,()=>act(key),{key,primary});
            if(idle){
                text('Positioning locked',52,155,44);
                text('Park the vehicle and wait for a valid zero-speed signal.',52,218,28,t.dim);
            }else if(page){
                ['Readout','Panel X','Panel Y','Size','Output'].forEach((s,k)=>text(s,[62,535,765,995,1210][k],91,23,t.dim));
                L.items.forEach((a,j)=>{
                    const p=draft[j],y=141+j*46;
                    [a[1],p.x,p.y,p.size,[0,4,5].includes(j)?p.enabled?'Enabled':'Off':'Preview only'].forEach((s,k)=>text(s,[62,535,765,995,1210][k],y,29));
                });
                text('1920 × 720   ·   Center coordinates   ·   '+(JSON.stringify(draft)===JSON.stringify(service.saved)?'Saved':'Unsaved changes'),62,478,23,t.accent);
            }else{
                const p=draft[i],canLive=[0,4,5].includes(i);
                text(L.items[i][1],48,111,42);
                text('X  '+p.x+'     Y  '+p.y+'     Size  '+p.size,48,189,40,t.accent);
                text(service.previewing?'Sample preview · 30 s timeout':message||(JSON.stringify(draft)===JSON.stringify(service.saved)?'Panel coordinates · 1920 × 720':'Unsaved changes · Select Save all'),48,244,24,t.dim);
                text(service.status,48,291,25,t.warn);
                if(!cv.own){
                    text('Use the iDrive menu to select and move a readout.',48,365,24);
                    text('Step: '+step+' px    ·    '+(canLive?p.enabled?'Enabled':'Disabled':'Preview only'),48,415,26,t.dim);
                    text(service.running?'Overlays on':'Overlays off',1218,175,27);
                }
                button('NEXT','Next readout',48,325,242);
                button('STEP','Step  '+step+' px',305,325,218);
                button('PREVIEW',service.previewing?'End preview':'Preview sample',48,405,242,service.previewing);
                button('SAVE','Save all',305,405,218,true);
                button('UP','Up',782,90,188);
                button('LEFT','Left',580,165,188);
                button('RIGHT','Right',984,165,188);
                button('DOWN','Down',782,240,188);
                button('SMALL','Size -',660,341,206);
                button('BIG','Size +',882,341,206);
                button('RUN',service.running?'Stop overlays':'Start overlays',1210,96,337);
                if(canLive)button('ENABLE',p.enabled?'Readout enabled':'Readout disabled',1210,178,337,p.enabled);
                else text('Preview only',1220,218,24,t.dim);
                text('Start overlays with vehicle',1218,304,23,t.dim);
                text(ctx.settings.get('autoOverlay')?'On':'Off',1218,345,28);
                text('Change in Settings',1218,389,22,t.dim);
                text('Keep clear of warnings and the lower status strip.',608,468,21,t.dim);
            }
            G.frame(cv,t,tabs,page,[]);
            await ctx.ui.image('MAIN_GFX',cv);
        }
        ctx.onTab(n=>{if(n!==page)return act('LIST');});
        ctx.spec.screens[0].buttons.forEach(b=>{if(b[0]!=='BTN_SETTINGS'){ctx.hideButton(b[0]);ctx.ui.onClick(b[0],()=>act(b[0]));}});
        ctx.ui.onVisible((name,on)=>{if(name==='MAIN'){shown=on;service.show(on);last='';}});
        ctx.onLayout(()=>{last='';});
        ctx.loop('MAIN',2,()=>{if(!shown){shown=true;service.show(true);}return draw(false);});
    }
});
