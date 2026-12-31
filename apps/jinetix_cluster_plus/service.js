'use strict';
const L=require('./layout');
const vehicle='de.bmw.infotainment.vehicle.';
function create(ctx,makePanel,makeFuel) {
    const {settings,log,signals}=ctx;
    let saved=L.read(ctx.dataDir), running=!!settings.get('autoOverlay'), panic=false;
    let screen=false,zeroUntil=0,sample=null,expiry,previewTimer,output;
    let status='Idle',blocked=false;
    const values={},subs={},raw={};
    let fuel, fuelStarted=false;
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
            const sub=subs[i===0?'mode':i<4?i:'temp'], enabled=saved[i].enabled;
            const live=i<6,preview=sample&&sample.id===i+1&&parked();
            const signal=!live?'Preview only':!enabled?'Disabled':panic?'Paused':!running?'Stopped':
                !sub?'Inactive':sub.error?'Signal error':sub.stale?'Stale':values[i]?'Receiving':
                sub.status|| (sub.last?'Invalid value':sub.proxy&&!sub.proxy.available?'Unavailable':'Waiting');
            const active=preview||signal==='Receiving';
            const layer=active&&output&&output.state?output.state(i+1):'—';
            return {signal,raw:live&&enabled&&running&&raw[i]!=null?String(raw[i]).slice(0,16):'—',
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
                entries.push({id:i+1,text:values[i],p:saved[i]});
        }
        if(sample&&parked())entries.push(sample);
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
                if(!fuel)fuel=(makeFuel||require('./fuel').create)(ctx,updateFuel);
                fuel.run(ethanol,map);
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
            if(fuel)fuel.stop();
            fuelStarted=false;
            for(const i of [1,2,3]){delete subs[i];delete values[i];delete raw[i];}
        }
        watch('speed',screen&&!panic,vehicle+'Vehicle2','statusCarSpeed2',v=>{
            zeroUntil=v.speedVehicleCentreOfGravity===0?Date.now()+3200:0;
            clearTimeout(expiry);
            if(!zeroUntil){stopPreview();paint();}
            else expiry=setTimeout(()=>{zeroUntil=0;stopPreview();paint();},3200);
        },1000,()=>{clearTimeout(expiry);zeroUntil=0;stopPreview();});
        watch('mode',live&&saved[0].enabled,'de.bmw.infotainment.drivingexcitement.FES','statusFESVehicleDynamicSwitchHMI',v=>{
            raw[0]=v.actualValueModeDrivingExperience;
            const m=L.driveMode(v.actualValueModeDrivingExperience);
            if(m!==values[0]){values[0]=m;paint();}
        },10000,()=>{delete values[0];delete raw[0];});
        watch('temp',live&&(saved[4].enabled||saved[5].enabled),vehicle+'CDS','statusEngineTemperature',v=>{
            raw[4]=v.temperatureEngineDrive;raw[5]=v.temperatureEngineOilDrive;
            const unit=settings.get('temperature')==='C'?'C':'F';
            const c=L.temperature(v.temperatureEngineDrive,unit),o=L.temperature(v.temperatureEngineOilDrive,unit);
            values[4]=c&&'COOLANT '+c; values[5]=o&&'OIL '+o;paint();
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
        preview(i,p){
            if(!parked())return;
            stopPreview();
            const trial={id:i+1,text:L.items[i][2],p,permit:()=>sample===trial&&parked()};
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
