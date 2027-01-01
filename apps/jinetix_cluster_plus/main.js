'use strict';
const L=require('./layout');
const {create}=require('./service');
require('./kit/mgu').run({
    background:create,
    start(ctx){
        const G=require('./kit/gauges'), service=ctx.background||create(ctx);
        const draft=service.saved.map(p=>Object.assign({},p));
        let i=0,step=1,page=0,message='',last='',shown=false;
        const tabs=['Position','Coordinates','Diagnostics','Labels','Shift Lights','Redline'];
        const redTab=require('./redline-tab').create(service,ctx.settings);
        const shiftTab=require('./shift-tab').create(service,ctx.settings,draft);
        const labels=require('./labels');
        let index=0,edit='',note='';
        const mode=()=>labels.modes[index];
        function loadLabel(){
            service.cancel();edit=service.label(mode());note='';
        }
        function editLabel(key){
            if(!service.parked())return;
            note='';
            if(key==='NEXT'||key==='PREV'){
                index=(index+(key==='NEXT'?1:-1)+labels.modes.length)%labels.modes.length;
                loadLabel();return;
            }
            if(key==='SAVE'||key==='PREVIEW'){
                if(!labels.valid(edit)){note='Enter a label';return;}
                if(!require('./panel').raster(edit.trim(),draft[0])){note='Outside panel limits';return;}
                if(key==='PREVIEW'){service.preview(0,draft[0],mode(),edit.trim());return;}
                try{service.saveLabel(mode(),edit);edit=service.label(mode());note='Saved';}
                catch(e){note='Could not save';}
                return;
            }
            if(service.previewing)service.cancel();
            if(key==='RESET')edit=labels.defaults[mode()];
            if(key==='CLEAR')edit='';
            if(key==='DELETE')edit=edit.slice(0,-1);
            if(key.indexOf('CHAR_')===0&&edit.length<20)edit+=labels.keys[Number(key.slice(5))];
        }
        let resetUntil=0,resetNote='';
        function resetLayout(){
            if(page!==1||!service.parked()){resetUntil=0;return;}
            if(Date.now()>=resetUntil){
                resetUntil=Date.now()+6000;
                resetNote='';
                return;
            }
            resetUntil=0;
            const points=L.defaults();
            points.forEach((p,j)=>{p.enabled=service.saved[j].enabled;});
            try{
                if(!service.save(points))return;
                points.forEach((p,j)=>{draft[j]=p;});
                resetNote='Default layout saved';
                message=resetNote;
            }catch(e){resetNote='Could not save layout';}
        }
        function act(key){
            if(key==='RESET_LAYOUT'){resetLayout();return draw(true);}
            resetUntil=0;resetNote='';
            if(key==='REDLINE'||(page===5&&['SHIFT','LIST','DIAG','LABELS'].includes(key))){
                redTab.leave();shiftTab.leave();service.cancel();
                if(key==='REDLINE'){page=page===5?0:5;return draw(true);}
            }
            if(page===5&&!['SHIFT','LIST','DIAG','LABELS'].includes(key)){redTab.change(key);return draw(true);}
            if(key==='SHIFT'||(page===4&&['LIST','DIAG','LABELS'].includes(key))){
                shiftTab.leave();service.cancel();
                if(key==='SHIFT'){page=page===4?0:4;return draw(true);}
            }
            if(key==='LIST')page=page===1?0:1;
            else if(key==='DIAG')page=page===2?0:2;
            else if(key==='LABELS'){service.cancel();page=page===3?0:3;if(page===3)loadLabel();}
            else if(page===4){shiftTab.change(key);return draw(true);}
            else if(page===3){editLabel(key);return draw(true);}
            else if(page)return;
            else if(!service.parked())return;
            else {
                const p=draft[i];
                message='';
                if(key==='NEXT'){service.cancel();i=(i+1)%draft.length;}
                if(key==='STEP')step=step===1?5:step===5?10:1;
                if(key==='PREVIEW'){if(service.previewing)service.cancel();else service.preview(i,p);}
                if(key==='RUN')service.toggle();
                const toggle=key==='ENABLE';
                if(toggle)p.enabled=!p.enabled;
                const move={LEFT:['x',-1],RIGHT:['x',1],UP:['y',-1],DOWN:['y',1],SMALL:['size',-1],BIG:['size',1]}[key];
                if(move){
                    L.nudge(p,move[0],move[1]*step);
                    if(i===6&&move[0]==='size')delete p.width;
                }
                if(key==='ALIGN')p.align={center:'left',left:'right',right:'center'}[p.align];
                if(move||toggle||key==='ALIGN'){
                    try{
                        if(!service.save(draft,toggle?i:undefined))throw Error('Locked');
                        if(service.previewing)service.preview(i,p);
                        message='Saved';
                    }catch(e){
                        Object.assign(p,service.saved[i]);
                        service.cancel();message='Could not save. Previous value restored.';
                    }
                }
            }
            if(page!==3&&service.previewing&&page!==0)service.cancel();
            return draw(true);
        }
        async function draw(force){
            const idle=!service.parked(),rows=service.diagnostics();
            if(idle||page!==1){resetUntil=0;resetNote='';}
            const confirming=Date.now()<resetUntil;
            if(idle){shiftTab.leave();redTab.leave();}
            const state=[redTab.armed(),shiftTab.armed(),ctx.settings.get('shiftRpm'),confirming,idle,service.status,service.previewing,service.running,page,ctx.settings.get('autoOverlay'),
                JSON.stringify(rows)].join('/');
            if(!force&&state===last)return 250;
            last=state;
            const t=ctx.theme(), cv=ctx.canvas(1600,520).clear(t.bg);
            const text=(s,x,y,size,col)=>cv.text(String(s),x,y,size||26,col||t.text,{font:'bold',literal:true});
            const button=(key,label,x,y,w,primary)=>G.button(cv,t,x,y,w,62,label,()=>act(key),{key,primary});
            if(idle){
                text('Controls locked',52,155,44);
                text('Park the vehicle to adjust the cluster. Waiting for a zero-speed reading.',52,218,28,t.dim);
            }else if(page===4){
                shiftTab.draw(text,button,t);
            }else if(page===5){
                redTab.draw(text,button,t);
            }else if(page===3){
                button('PREV','Previous',40,80,190);
                text(mode(),256,121,29,t.dim);
                button('NEXT','Next',625,80,150);
                text(edit+'_',810,121,32,L.modeColor(mode()));
                if(cv.own){
                    Array.from(labels.keys).forEach((c,n)=>button('CHAR_'+n,c===' '?'Space':c,
                        40+(n%14)*109,160+Math.floor(n/14)*72,101));
                    button('DELETE','Delete',40,389,176);
                    button('CLEAR','Clear',228,389,166);
                    button('RESET','Default',406,389,195);
                    button('PREVIEW','Preview',613,389,196);
                    button('SAVE','Save',821,389,178,true);
                    text(note||(service.previewing?'Preview active':'Preview before saving'),1025,430,24,t.dim);
                    text('Save each label before switching modes. Keep the speedometer clear.',40,492,22,t.dim);
                }else text('Use the touch display to edit labels.',48,245,28,t.dim);
            }else if(page===2){
                const cols=[45,310,575,865,1220];
                text('Cluster display  ·  '+service.status,45,86,26,t.accent);
                text('Overlays '+(service.running?'on':'off')+'    ·    Auto-start '+(ctx.settings.get('autoOverlay')?'on':'off')+'    ·    v'+ctx.spec.version,1010,86,23,t.dim);
                ['Readout','Signal','Raw input','Displayed value','Renderer'].forEach((s,k)=>text(s,cols[k],136,22,t.dim));
                rows.forEach((r,j)=>{
                    [L.items[j][1],r.signal,r.raw,r.value,r.layer].forEach((v,k)=>
                        text(v.slice(0,28),cols[k],175+j*40,k===4||v.length>15?21:23,k===1&&v==='Receiving'?t.accent:r.signal==='Disabled'?t.dim:t.text));
                });
                text('Boost input is in kPa. Exhaust flap shows the DME command (%) and the condition flag when available.',45,486,21,t.dim);
            }else if(page===1){
                ['Readout','X (px)','Y (px)','Size (px)','Alignment','Status'].forEach((s,k)=>text(s,[62,485,685,885,1060,1270][k],91,23,t.dim));
                L.items.forEach((a,j)=>{
                    const p=draft[j],y=134+j*41;
                    [a[1],p.x,p.y,p.size,p.align[0].toUpperCase()+p.align.slice(1),p.enabled?'On':'Off'].forEach((s,k)=>text(s,[62,485,685,885,1060,1270][k],y,27,k===5?(p.enabled?t.accent:t.dim):t.text));
                });
                text(confirming?'Reset all positions, sizes and alignments?':
                    resetNote||'1920 × 720   ·   X anchors the aligned edge or center. Y marks the center.',62,430,25,t.accent);
                text('Reset keeps enabled readouts, labels and redline calibration.',62,474,22,t.dim);
                button('RESET_LAYOUT',confirming?'Confirm reset':'Reset to defaults',1160,409,380,confirming);
            }else{
                const p=draft[i];
                text(L.items[i][1],48,111,42);
                text((i+1)+' / '+draft.length,435,109,24,t.dim);
                ['X (px)','Y (px)','Size (px)'].forEach((label,n)=>{
                    text(label,48+n*164,160,21,t.dim);
                    text([p.x,p.y,p.size][n],48+n*164,201,36,t.accent);
                });
                text(service.previewing?'Preview ends after 30 s of inactivity':message||'Changes save automatically',48,244,24,t.dim);
                const r=rows[i];
                text((service.previewing?r.layer:r.signal+(r.layer==='—'?'':' · '+r.layer)).slice(0,34),48,291,23,r.signal==='Receiving'||service.previewing?t.accent:t.dim);
                if(!cv.own){
                    text('Use the iDrive menu to select and move a readout.',48,365,24);
                    text('Step: '+step+' px    ·    '+(p.enabled?'Enabled':'Disabled'),48,415,26,t.dim);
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
                button('ENABLE',p.enabled?'Disable readout':'Enable readout',1210,178,337,p.enabled);
                button('ALIGN','Align '+p.align,1210,254,337);
                text('Automatic startup',1218,350,23,t.dim);
                text(ctx.settings.get('autoOverlay')?'On':'Off',1218,388,28);
                text('Manage in Settings',1218,426,22,t.dim);
                text('Keep factory gauges and warnings visible.',609,468,21,t.dim);
            }
            G.frame(cv,t,tabs,page,[]);
            await ctx.ui.image('MAIN_GFX',cv);
        }
        ctx.onTab(n=>{
            if(n<0||n>=tabs.length||n===page)return;
            if(page===5){redTab.leave();service.cancel();}
            if(page===4)shiftTab.leave();
            if(page===3||page===4)service.cancel();
            page=n;
            if(page===3)loadLabel();
            if(page!==3&&service.previewing&&page!==0)service.cancel();
            return draw(true);
        });
        ctx.spec.screens[0].buttons.forEach(b=>{if(b[0]!=='BTN_SETTINGS'){ctx.hideButton(b[0]);ctx.ui.onClick(b[0],()=>act(b[0]));}});
        ctx.ui.onVisible((name,on)=>{if(name==='MAIN'){shown=on;resetUntil=0;shiftTab.leave();redTab.leave();service.show(on);last='';}});
        ctx.onLayout(()=>{last='';});
        ctx.loop('MAIN',2,()=>{if(!shown){shown=true;service.show(true);}return draw(false);});
    }
});
