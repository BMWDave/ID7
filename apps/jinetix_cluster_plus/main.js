'use strict';
const L=require('./layout');
const {create}=require('./service');
require('./kit/mgu').run({
    background:create,
    start(ctx){
        const G=require('./kit/gauges'), service=ctx.background||create(ctx);
        const draft=service.saved.map(p=>Object.assign({},p));
        let i=0,step=1,page=0,message='',last='',shown=false;
        const tabs=['Position','Coordinates','Diagnostics'];
        function act(key){
            if(key==='LIST')page=page===1?0:1;
            else if(key==='DIAG')page=page===2?0:2;
            else if(page)return;
            else if(!service.parked())return;
            else {
                const p=draft[i];
                message='';
                if(key==='NEXT'){service.cancel();i=(i+1)%draft.length;}
                if(key==='STEP')step=step===1?5:step===5?10:1;
                if(key==='PREVIEW'){if(service.previewing)service.cancel();else service.preview(i,p);}
                if(key==='RUN')service.toggle();
                const toggle=key==='ENABLE'&&[0,4,5].includes(i);
                if(toggle)p.enabled=!p.enabled;
                const move={LEFT:['x',-1],RIGHT:['x',1],UP:['y',-1],DOWN:['y',1],SMALL:['size',-1],BIG:['size',1]}[key];
                if(move){
                    L.nudge(p,move[0],move[1]*step);
                }
                if(key==='ALIGN')p.align={center:'left',left:'right',right:'center'}[p.align];
                if(move||toggle||key==='ALIGN'){
                    try{
                        if(!service.save(draft,toggle?i:undefined))throw Error('Locked');
                        if(service.previewing)service.preview(i,p);
                        message='Saved';
                    }catch(e){
                        Object.assign(p,service.saved[i]);
                        service.cancel();message='Save failed · Change reverted';
                    }
                }
            }
            if(page===1)service.cancel();
            return draw(true);
        }
        async function draw(force){
            const idle=!service.parked(),rows=service.diagnostics();
            const state=[idle,service.status,service.previewing,service.running,page,ctx.settings.get('autoOverlay'),
                JSON.stringify(rows)].join('/');
            if(!force&&state===last)return 250;
            last=state;
            const t=ctx.theme(), cv=ctx.canvas(1600,520).clear(t.bg);
            const text=(s,x,y,size,col)=>cv.text(String(s),x,y,size||26,col||t.text,{font:'bold',literal:true});
            const button=(key,label,x,y,w,primary)=>G.button(cv,t,x,y,w,62,label,()=>act(key),{key,primary});
            if(idle){
                text('Positioning locked',52,155,44);
                text('Park the vehicle and wait for a valid zero-speed signal.',52,218,28,t.dim);
            }else if(page===2){
                const cols=[45,355,620,825,1190];
                text('Renderer · '+service.status,45,86,26,t.accent);
                text('Session '+(service.running?'on':'off')+'    /    Startup '+(ctx.settings.get('autoOverlay')?'on':'off'),1060,86,23,t.dim);
                ['Readout','Signal','Raw','Live value','Panel layer'].forEach((s,k)=>text(s,cols[k],136,22,t.dim));
                rows.forEach((r,j)=>{
                    [L.items[j][1],r.signal,r.raw,r.value,r.layer].forEach((v,k)=>
                        text(v.slice(0,28),cols[k],181+j*41,k===4?21:23,k===1&&v==='Receiving'?t.accent:t.text));
                });
                text('FES · Drive mode     /     CDS · Coolant and oil     /     Speed · 0 km/h',45,486,21,t.dim);
            }else if(page===1){
                ['Readout','Panel X','Panel Y','Size','Align','Output'].forEach((s,k)=>text(s,[62,485,685,885,1060,1270][k],91,23,t.dim));
                L.items.forEach((a,j)=>{
                    const p=draft[j],y=141+j*46;
                    [a[1],p.x,p.y,p.size,p.align,[0,4,5].includes(j)?p.enabled?'Enabled':'Off':'Preview only'].forEach((s,k)=>text(s,[62,485,685,885,1060,1270][k],y,29));
                });
                text('1920 × 720   ·   X follows alignment   ·   '+(JSON.stringify(draft)===JSON.stringify(service.saved)?'Saved':'Unsaved changes'),62,478,23,t.accent);
            }else{
                const p=draft[i],canLive=[0,4,5].includes(i);
                text(L.items[i][1],48,111,42);
                text('X  '+p.x+'     Y  '+p.y+'     Size  '+p.size,48,189,40,t.accent);
                text(service.previewing?'Sample preview · 30 s timeout':message||'Changes save automatically',48,244,24,t.dim);
                const r=rows[i];
                text((service.previewing?r.layer:r.signal+(r.layer==='—'?'':' · '+r.layer)).slice(0,34),48,291,23,t.warn);
                if(!cv.own){
                    text('Use the iDrive menu to select and move a readout.',48,365,24);
                    text('Step: '+step+' px    ·    '+(canLive?p.enabled?'Enabled':'Disabled':'Preview only'),48,415,26,t.dim);
                    text(service.running?'Overlays on':'Overlays off',1218,175,27);
                }
                button('NEXT','Next readout',48,325,242);
                button('STEP','Step  '+step+' px',305,325,218);
                button('PREVIEW',service.previewing?'End preview':'Preview sample',48,405,242,service.previewing);
                button('DIAG','Diagnostics',305,405,218);
                button('UP','Up',782,90,188);
                button('LEFT','Left',580,165,188);
                button('RIGHT','Right',984,165,188);
                button('DOWN','Down',782,240,188);
                button('SMALL','Size -',660,341,206);
                button('BIG','Size +',882,341,206);
                button('RUN',service.running?'Stop overlays':'Start overlays',1210,96,337);
                if(canLive)button('ENABLE',p.enabled?'Disable readout':'Enable readout',1210,178,337,p.enabled);
                else text('Preview only',1220,218,24,t.dim);
                button('ALIGN','Align · '+p.align,1210,254,337);
                text('Start overlays with vehicle',1218,350,23,t.dim);
                text(ctx.settings.get('autoOverlay')?'On':'Off',1218,388,28);
                text('Change in Settings',1218,426,22,t.dim);
                text('Keep warnings and factory readouts clear.',608,468,21,t.dim);
            }
            G.frame(cv,t,tabs,page,[]);
            await ctx.ui.image('MAIN_GFX',cv);
        }
        ctx.onTab(n=>{
            if(n<0||n>=tabs.length||n===page)return;
            page=n;
            if(page===1)service.cancel();
            return draw(true);
        });
        ctx.spec.screens[0].buttons.forEach(b=>{if(b[0]!=='BTN_SETTINGS'){ctx.hideButton(b[0]);ctx.ui.onClick(b[0],()=>act(b[0]));}});
        ctx.ui.onVisible((name,on)=>{if(name==='MAIN'){shown=on;service.show(on);last='';}});
        ctx.onLayout(()=>{last='';});
        ctx.loop('MAIN',2,()=>{if(!shown){shown=true;service.show(true);}return draw(false);});
    }
});
