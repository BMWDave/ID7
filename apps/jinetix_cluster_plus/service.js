'use strict';
const L=require('./layout');
const vehicle='de.bmw.infotainment.vehicle.';
function create(ctx,makePanel,makeFuel) {
    const {settings,log,signals}=ctx;
    let saved=L.read(ctx.dataDir), running=!!settings.get('autoOverlay'), panic=false;
    let screen=false,zeroUntil=0,sample=null,expiry,previewTimer,output;
    let status='Idle',blocked=false;
    const values={},subs={},raw={};
    const labels=require('./labels').open(ctx.dataDir);
    const currentMode=()=>L.driveMode(raw[0]);
    let fuel, fuelStarted=false,pressure,flap;
    function diagnosticsLink(){
        if(!fuel)fuel=(makeFuel||require('./fuel').create)(ctx,updateFuel);
        return fuel;
    }
    function updateBoost(text,from,n,reason){
        const changed=values[6]!==text;
        values[6]=text;
        raw[6]=from?from+' '+n:n;
        subs[6]={status:reason};
        if(changed)paint();
    }
    function updateFuel(reading,result,status){
        const data=[reading&&reading.value,reading&&reading.active,result.index];
        const labels=[L.ethanol(data[0],data[1]),'ACTIVE E'+data[1],'MAP '+result.slot];
        data.forEach((v,k)=>{
            const i=k+1;
            raw[i]=v;
            values[i]=v==null?null:labels[k];
            subs[i]={status:k===2?result.status||status:reading?'Invalid value':status};
        });
        paint();
    }
    function diagnostics(){
        return L.items.map((a,i)=>{
            const sub=subs[i===0?'mode':i===4||i===5?'temp':i], enabled=saved[i].enabled;
            const preview=sample&&sample.id===i+1&&parked();
            const signal=!enabled?'Disabled':panic?'Paused':!running?'Stopped':
                !sub?'Inactive':sub.error?'Signal error':sub.stale?'Stale':values[i]?'Receiving':
                sub.status|| (sub.last?'Invalid value':sub.proxy&&!sub.proxy.available?'Unavailable':'Waiting');
            const active=preview||signal==='Receiving';
            const layer=active&&output&&output.state?output.state(i+1):'—';
            return {signal,raw:enabled&&running&&raw[i]!=null?String(raw[i]).slice(0,16):'—',
                value:signal==='Receiving'?values[i]:'—',layer:preview?'Sample · '+layer:layer};
        });
    }
    function parked(){return screen&&!panic&&Date.now()<zeroUntil;}
    function stopPreview(){clearTimeout(previewTimer);sample=null;}
    function paint(){
        const entries=[];
        if(!panic&&running)for(const k of Object.keys(values)){
            const i=Number(k);
            if(saved[i].enabled&&values[i]&&(!sample||sample.id!==i+1))
                entries.push({id:i+1,text:values[i],p:saved[i],color:i===0?L.modeColor(currentMode()):undefined});
        }
        if(sample&&parked())entries.push(Object.assign({},sample));
        for(const e of entries)if(e.id===7)e.p=Object.assign({},e.p,{boostNumber:!!settings.get('boostNumber')});
        blocked=false;
        if(!entries.length){
            if(output)output.close();
            status=panic?'Paused':!running?'Off':saved.some(p=>p.enabled)?'Waiting for live readings':'Enable a readout';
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
        if(subs[key])return;
        const sub=subs[key]={};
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
        const ethanol=live&&(saved[1].enabled||saved[2].enabled),map=live&&saved[3].enabled;
        if(ethanol||map){
            try{
                if(!fuelStarted)updateFuel(null,{},'Starting MHD');
                diagnosticsLink().run(ethanol,map);
                fuelStarted=true;
            }catch(e){
                if(fuel)fuel.stop();
                fuel=null;
                fuelStarted=false;
                log.warn('MHD startup: '+String(e));
                const reason=e.code==='MODULE_NOT_FOUND'?'Missing module':
                    e.name==='SyntaxError'?'Syntax error':'Startup error';
                updateFuel(null,{},reason);
            }
        }else{
            if(fuel&&fuelStarted)fuel.stop();
            fuelStarted=false;
            for(const i of [1,2,3]){delete subs[i];delete values[i];delete raw[i];}
        }
        if(live&&saved[7].enabled){
            if(!flap){
                subs[7]={status:'Waiting'};
                try{
                    flap=require('./flap').create(diagnosticsLink().link,(state,value,reason,flag)=>{
                        raw[7]=(value||'—')+(flag==null?'':' / '+flag);
                        subs[7]={status:reason};
                        if(values[7]!==state){values[7]=state;paint();}
                    },parked);
                }catch(e){subs[7].status='Startup error';log.warn(String(e));}
            }
        }else{
            if(flap)flap.stop();
            flap=null;
            delete values[7];delete raw[7];delete subs[7];
        }
        const boost=live&&saved[6].enabled;
        if(boost&&!pressure){
            subs[6]={status:'Waiting'};
            pressure=require('./pressure').create(()=>diagnosticsLink().link,updateBoost);
        }
        watch('sport',boost,'de.bmw.infotainment.drivingexcitement.FES','statusSwitchDriveDynamicSport2',
            v=>pressure.sport(v),500,()=>{});
        watch('rpm',boost,vehicle+'CDS','statusEngineSpeed2',
            v=>pressure.rpm(v.actualValueRPMEngineCrankshaft),1000,()=>{if(pressure)pressure.rpm(null);});
        if(!boost&&pressure){
            pressure.stop();pressure=null;
            delete values[6];delete raw[6];delete subs[6];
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
        watch('temp',live&&(saved[4].enabled||saved[5].enabled),vehicle+'CDS','statusEngineTemperature',v=>{
            raw[4]=v.temperatureEngineDrive;raw[5]=v.temperatureEngineOilDrive;
            const unit=settings.get('temperature')==='C'?'C':'F';
            const c=L.temperature(v.temperatureEngineDrive,unit),o=L.temperature(v.temperatureEngineOilDrive,unit);
            values[4]=c&&'C: '+c; values[5]=o&&'O: '+o;paint();
        },5000,()=>{delete values[4];delete values[5];delete raw[4];delete raw[5];});
        paint();
    }
    settings.onChange(k=>{
        // Startup preference is read only when the app starts.
        if(k==='temperature')watch('temp',false,null,null,null,null,()=>{delete values[4];delete values[5];delete raw[4];delete raw[5];});
        sync();
    });
    if(ctx.onPanic)ctx.onPanic(on=>{panic=on;sync();});
    sync();
    return {
        parked, diagnostics, get running(){return running;},get saved(){return saved;},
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
        preview(i,p,mode,text){
            if(!parked())return;
            stopPreview();
            const source=mode||'SPORT PLUS';
            const trial={id:i+1,text:i===0?(text||labels.get(source)):L.items[i][2],
                color:i===0?L.modeColor(source):undefined,p,permit:()=>sample===trial&&parked()};
            sample=trial;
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
