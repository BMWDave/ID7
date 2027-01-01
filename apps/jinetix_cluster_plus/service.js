'use strict';
const L=require('./layout');
const {shiftStage,shiftPreview,shiftConfig}=require('./shift');
const vehicle='de.bmw.infotainment.vehicle.';
function create(ctx,makePanel,makeFuel) {
    const {settings,log,signals}=ctx;
    let saved=L.read(ctx.dataDir), running=!!settings.get('autoOverlay'), panic=false;
    let screen=false,zeroUntil=0,sample=null,expiry,previewTimer,sweep,output;
    let status='Idle',blocked=false;
    const values={},subs={},raw={};
    const labels=require('./labels').open(ctx.dataDir);
    const currentMode=()=>L.driveMode(raw[0]);
    const R=require('./redline');
    const stripKeys=['redStrip','redStripB'];
    const strips=stripKeys.map((k,i)=>R.segment(i,settings.get(k)));
    let lightOptions=shiftConfig(settings.get('shiftOptions'));
    let fuel, fuelStarted=false,pressure,flap;
    function diagnosticsLink(){
        if(!fuel)fuel=(makeFuel||require('./fuel').create)(ctx,updateFuel);
        return fuel;
    }
    function updateBoost(text,from,n,reason){
        const changed=values[4]!==text;
        values[4]=text;
        raw[4]=from?from+' '+n:n;
        subs[4]={status:reason};
        if(changed)paint();
    }
    function updateFuel(reading,status){
        raw[1]=reading&&reading.value;
        values[1]=reading&&L.ethanol(reading.value,reading.active);
        subs[1]={status:reading?'Invalid value':status};
        paint();
    }
    function diagnostics(){
        return L.items.map((a,i)=>{
            const sub=subs[i===6?'rpm':i===0?'mode':i===2||i===3?'temp':i], enabled=saved[i].enabled;
            const preview=sample&&sample.id===i+1&&parked();
            const signal=!enabled?'Disabled':panic?'Paused':!running?'Stopped':
                !sub?'Inactive':sub.error?'Signal error':sub.stale?'Stale':(values[i]||(i===6&&raw[6]!=null))?'Receiving':
                sub.status|| (sub.last?'Invalid value':sub.proxy&&!sub.proxy.available?'Unavailable':'Waiting');
            const active=preview||signal==='Receiving';
            const layer=active&&output&&output.state?output.state(i+1):'—';
            return {signal,raw:enabled&&running&&raw[i]!=null?String(raw[i]).slice(0,16):'—',
                value:signal==='Receiving'?(i===6?(values[i]?'Stage '+values[i]:'Below range'):values[i]):'—',layer:preview?'Sample · '+layer:layer};
        });
    }
    function parked(){return screen&&!panic&&Date.now()<zeroUntil;}
    function stopPreview(){clearTimeout(previewTimer);clearInterval(sweep);sample=null;}
    function setLights(n){
        const target=Number(settings.get('shiftRpm'))||6500;
        raw[6]=Number.isInteger(n)&&n>=0&&n<65535?n/4:null;
        const next=shiftStage(raw[6],target,lightOptions);
        if(next!==values[6]){values[6]=next;paint();}
    }
    function paint(){
        const entries=[];
        if(!panic&&running)for(const k of Object.keys(values)){
            const i=Number(k);
            if(saved[i].enabled&&values[i]&&(!sample||sample.id!==i+1))
                entries.push({id:i+1,text:values[i],p:saved[i],color:i===0?L.modeColor(currentMode()):undefined});
        }
        const trial=sample&&parked()?sample:null;
        strips.forEach((p,i)=>{
            const id=8+i;
            if(trial&&trial.id>=8&&(trial.hide||!trial.both))return;
            if(trial&&trial.id===id)return;
            if(trial&&trial.both){
                entries.push({id,text:'strip',p,permit:trial.permit});
            }else if(!panic&&running&&p.enabled)entries.push({id,text:'strip',p});
        });
        if(trial&&!trial.hide)entries.push(Object.assign({},trial));
        for(const e of entries)if(e.id===5)e.p=Object.assign({},e.p,{boostNumber:!!settings.get('boostNumber')});
        for(const e of entries)if(e.id===7)e.p=Object.assign({},e.p,{shiftConfig:lightOptions});
        blocked=false;
        if(!entries.length){
            if(output)output.close();
            status=panic?'Paused':!running?'Off':saved[6].enabled&&raw[6]!=null?'Below shift range':saved.some(p=>p.enabled)?'Waiting for live readings':'Enable a readout';
            return;
        }
        if(!output)output=(makePanel||require('./panel').panel)(s=>{status=s;});
        blocked=output.update(entries);
    }
    function watch(key,needed,iface,field,receive,pollMs,stale) {
        if(!needed){
            const old=subs[key];
            if(old){delete subs[key];clearTimeout(old.timer);old.promise.then(s=>s.shutdown()).catch(()=>{});stale();}
            return;
        }
        if(subs[key]&&subs[key].pollMs!==pollMs)watch(key,false,null,null,null,null,stale);
        if(subs[key])return;
        const sub=subs[key]={pollMs};
        sub.promise=signals.watch(iface,'1',{[field]:v=>{
            if(subs[key]!==sub)return;
            clearTimeout(sub.timer);
            sub.last=Date.now();sub.stale=false;
            sub.timer=setTimeout(()=>{sub.stale=true;stale();paint();},pollMs*3);
            receive(v||{});
        }},log,{pollMs});
        sub.promise.then(res=>{sub.proxy=res;sub.error=res.error;}).catch(e=>{sub.error=String(e);log.warn(sub.error);});
    }
    function sync(){
        const live=running&&!panic;
        if(live&&saved[1].enabled){
            try{
                if(!fuelStarted)updateFuel(null,'Starting MHD');
                diagnosticsLink().run();
                fuelStarted=true;
            }catch(e){
                if(fuel)fuel.stop();
                fuel=null;
                fuelStarted=false;
                log.warn('MHD startup: '+String(e));
                const reason=e.code==='MODULE_NOT_FOUND'?'Missing module':
                    e.name==='SyntaxError'?'Syntax error':'Startup error';
                updateFuel(null,reason);
            }
        }else{
            if(fuel&&fuelStarted)fuel.stop();
            fuelStarted=false;
            delete subs[1];delete values[1];delete raw[1];
        }
        if(live&&saved[5].enabled){
            if(!flap){
                subs[5]={status:'Waiting'};
                try{
                    flap=require('./flap').create(diagnosticsLink().link,(state,value,reason,flag)=>{
                        raw[5]=(value||'—')+(flag==null?'':' / '+flag);
                        subs[5]={status:reason};
                        if(values[5]!==state){values[5]=state;paint();}
                    },parked);
                }catch(e){subs[5].status='Startup error';log.warn(String(e));}
            }
        }else{
            if(flap)flap.stop();
            flap=null;
            delete values[5];delete raw[5];delete subs[5];
        }
        const boost=live&&saved[4].enabled;
        if(boost&&!pressure){
            subs[4]={status:'Waiting'};
            pressure=require('./pressure').create(()=>diagnosticsLink().link,updateBoost);
        }
        watch('sport',boost,'de.bmw.infotainment.drivingexcitement.FES','statusSwitchDriveDynamicSport2',
            v=>pressure.sport(v),500,()=>{});
        const lights=live&&saved[6].enabled;
        watch('rpm',boost||lights,vehicle+'CDS','statusEngineSpeed2',v=>{
            const n=v.actualValueRPMEngineCrankshaft;
            if(pressure)pressure.rpm(n);
            if(saved[6].enabled)setLights(n);
        },lights?200:1000,()=>{
            if(pressure)pressure.rpm(null);
            delete raw[6];delete values[6];
        });
        if(!lights){delete raw[6];delete values[6];}
        if(!boost&&pressure){
            pressure.stop();pressure=null;
            delete values[4];delete raw[4];delete subs[4];
        }
        watch('speed',screen&&!panic,vehicle+'Vehicle2','statusCarSpeed2',v=>{
            zeroUntil=v.speedVehicleCentreOfGravity===0?Date.now()+3200:0;
            clearTimeout(expiry);
            if(!zeroUntil){stopPreview();paint();}
            else expiry=setTimeout(()=>{zeroUntil=0;stopPreview();paint();},3200);
        },1000,()=>{clearTimeout(expiry);zeroUntil=0;stopPreview();});
        watch('mode',live&&saved[0].enabled,'de.bmw.infotainment.drivingexcitement.FES','statusFESVehicleDynamicSwitchHMI',v=>{
            raw[0]=v.actualValueModeDrivingExperience;
            const m=labels.get(currentMode());
            values[0]=m;paint();
        },10000,()=>{delete values[0];delete raw[0];});
        watch('temp',live&&(saved[2].enabled||saved[3].enabled),vehicle+'CDS','statusEngineTemperature',v=>{
            raw[2]=v.temperatureEngineDrive;raw[3]=v.temperatureEngineOilDrive;
            const unit=settings.get('temperature')==='C'?'C':'F';
            const c=L.temperature(v.temperatureEngineDrive,unit),o=L.temperature(v.temperatureEngineOilDrive,unit);
            values[2]=c&&'C: '+c; values[3]=o&&'O: '+o;paint();
        },5000,()=>{delete values[2];delete values[3];delete raw[2];delete raw[3];});
        paint();
    }
    settings.onChange(k=>{
        // Startup preference is read only when the app starts.
        const index=stripKeys.indexOf(k);
        if(index>=0)strips[index]=R.segment(index,settings.get(k));
        if(k==='shiftOptions')lightOptions=shiftConfig(settings.get(k));
        if((k==='shiftRpm'||k==='shiftOptions')&&raw[6]!=null)setLights(raw[6]*4);
        if(k==='temperature')watch('temp',false,null,null,null,null,()=>{delete values[2];delete values[3];delete raw[2];delete raw[3];});
        sync();
    });
    if(ctx.onPanic)ctx.onPanic(on=>{panic=on;sync();});
    sync();
    return {
        parked, diagnostics, get running(){return running;},get saved(){return saved;},
        get both(){return !!(sample&&sample.both);},
        get comparing(){return !!(sample&&sample.hide);},
        get guiding(){return !!(sample&&sample.text==='guide');},
        get previewing(){return !!sample;},
        get status(){return blocked?'Outside panel':status;},
        show(on){screen=on;sync();},
        toggle(){if(parked()){running=!running;stopPreview();sync();}},
        cancel(){stopPreview();paint();},
        label:labels.get,
        saveLabel(mode,text){
            if(!parked())throw Error('Locked');
            labels.save(mode,text);
            stopPreview();
            values[0]=labels.get(currentMode());
            paint();
        },
        previewStrip(p,guide,hide,index=0,both=false){
            if(!parked())return;
            stopPreview();
            const trial={id:8+index,both,text:guide?'guide':'strip',p:R.config(p),hide,permit:()=>sample===trial&&parked()};
            sample=trial;
            previewTimer=setTimeout(()=>{stopPreview();paint();},30000);
            paint();
        },
        preview(i,p,mode,text){
            if(!parked())return;
            stopPreview();
            const source=mode||'SPORT PLUS';
            const trial={id:i+1,text:i===0?(text||labels.get(source)):L.items[i][2],
                color:i===0?L.modeColor(source):undefined,p,permit:()=>sample===trial&&parked()};
            sample=trial;
            if(i===6){
                const start=Date.now();
                trial.text=1;
                sweep=setInterval(()=>{
                    if(!parked()||sample!==trial){stopPreview();paint();return;}
                    const stage=shiftPreview(Date.now()-start,lightOptions);
                    if(stage!==trial.text){trial.text=stage;paint();}
                },100);
            }
            previewTimer=setTimeout(()=>{stopPreview();paint();},30000);
            paint();
        },
        save(points,enableIndex){
            if(!parked())return false;
            L.save(ctx.dataDir,points);
            saved=points.map(p=>Object.assign({},p));
            if(enableIndex!==undefined){
                stopPreview();
                if(saved[enableIndex].enabled)running=true;
            }
            sync();return true;
        }
    };
}
module.exports={create};
