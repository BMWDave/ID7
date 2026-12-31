'use strict';
// SPDX-License-Identifier: MIT
/**
 * Flex Fuel - the ethanol content of the fuel (E%), as the engine unit (DME) reports it from a flex fuel kit's
 * sensor (MHD's, bootmod3's, or any kit that feeds the DME).
 *
 *   Ethanol   E% big, on a 0-100 bar with E10 / E30 / E50 / E85 marked; the target; the fuel in the tank; the
 *             last 24 hours
 *   Refuel   how much E85 and pump fuel (93, ...) take a full tank to the target, from the E% measured now and
 *             the fuel in the tank, in litres, US or UK gallons (setting). The tank's size: Manual entry, or (Auto)
 *             learned from the fuel level the car reports after a fill-up (tank.js: the car reports no size)
 *   History   E% over the last days (setting), lowest, highest
 *   Source    what each way of reading E% answered (DME identifier 550D, OBD-II PID 52), raw bytes included,
 *             and whether the DME lists PID 52 as supported: which one a tune fills differs, so this page says
 *             which works on this car
 *
 * Except for MHD ECA (MHD marker and temporary dynamic identifier setup), it talks to the DME through kit/readonly-diag.js, which refuses everything but reading requests
 * (22 ReadDataByIdentifier, 01 OBD current data, 23 only inside bootmod3's own memory listed below) before they
 * leave the head unit: no writes, no sessions. It reads only while its screen is shown, every few seconds (setting), and stops at once when
 * Stop all (kit/panic.js) is pressed. Close the app while flashing the DME (any diagnostic traffic during a
 * flash is best avoided).
 *
 * Demo: only when explicitly enabled, show sample data, marked DEMO (setting "demo").
 */
const path = require('path');
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const { withAlpha } = require('./kit/canvas');
const { Diag } = require('./kit/diag');
const { MhdReader } = require('./mhd');
const MHD = { key: 'MHD', short: 'MHD CAN', label: 'MHD ECA (CAN)' };
const { ReadOnlyDiag } = require('./kit/readonly-diag');
const { SOURCES: STANDARD, DME, ramSource } = require('./ethanol');
const { FuelSources } = require('./sources');
const BLK = require('./bm3_blocks');
const { Bm3Finder, hex } = require('./bm3find');
// bootmod3's RAM channel: its address set in bm3_ram.js, or found by bm3find.js (useRam()); asked first
const SET_RAM = (() => { try { return ramSource(require('./bm3_ram')); } catch (e) { return null; } })();
let RAM = SET_RAM;
let SOURCES = RAM ? [RAM].concat(STANDARD) : STANDARD;
const byKey = (key) => key === 'MHD' ? MHD : SOURCES.filter((s) => s.key === key)[0] || null;
const { plan, migrateVolumes, unitOf, toUnit, toLitres } = require('./blend');
const { History } = require('./history');
const { TankLearner } = require('./tank');

const W = 1600, H = 520;
const TABS = ['Ethanol', 'Refuel', 'History', 'Source', 'Readiness', 'Pulls', 'Stations'];
const PG_E = 0, PG_FILL = 1, PG_HIST = 2, PG_SRC = 3, PG_READY = 4, PG_PULL = 5, PG_ST = 6;
const SC = require('./sendcheck');
const ST = require('./stations');
const { Position } = require('./position');
const PG = require('./pullguard');
const parkedWatch = require('./kit/parked').watch;
const HOUR = 3600 * 1000, DAY = 24 * HOUR;
const MARKS = [10, 30, 50, 85];
const NRC = { 0x11: 'service not supported', 0x12: 'not supported', 0x13: 'wrong length', 0x22: 'conditions not correct',
    0x31: 'not supported (out of range)', 0x33: 'access denied', 0x7F: 'not in this session' };

const isNum = (x) => typeof x === 'number' && isFinite(x);
// what the pump fuel is called on the page (setting pumpName)
const PUMP_NAMES = { pump: 'Pump fuel', 93: '93 octane', 91: '91 octane', 95: '95 (Super)', 98: '98 (Super Plus)' };
function dateLabel(d) {
    const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
    return d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
}
function ago(ms) {
    if (!isNum(ms)) return '';
    const s = Math.max(0, Math.round(ms / 1000));
    return s < 60 ? s + ' s ago' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago';
}

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        const num = (k, d) => (isNum(Number(settings.get(k))) ? Number(settings.get(k)) : d);
        /* ---------- volumes: kept in litres (as the car sends them), shown in the unit set ---------- */
        migrateVolumes(settings);
        const unit = () => unitOf(settings.get('volumeUnit'));
        /** the tank's size set manually, in litres (the setting of the unit in use) */
        const tankSet = () => num('tankSize', 60);
        /** where the size comes from: 'learned' (Auto, learned), 'waiting' (Auto, not learned yet: the setting), 'set' */
        const tankSource = () => (settings.get('tankMode') === 'manual' ? 'set' : learner.size() ? 'learned' : 'waiting');
        /** the tank's size in litres */
        const tankSize = () => (tankSource() === 'learned' ? learner.size() : tankSet());
        /** litres as the unit's number, with its decimals ("15.9", "60") */
        const vol = (l) => toUnit(l, unit()).toFixed(unit().dec);
        const pumpName = () => PUMP_NAMES[settings.get('pumpName')] || PUMP_NAMES.pump;

        /* ---------- the diagnostic link (reading only) and the reader ---------- */
        // the memory the link may read, all of it bootmod3's: its marker, the control blocks of the builds known
        // (bm3_blocks.js: the finder looks for E% in them, and a place found there is read from them), and the
        // channel's address when set manually in bm3_ram.js. Nothing else, and never more than 64 bytes a read.
        const memory = [{ target: DME, from: BLK.MARKER, length: 0xFF, piece: 0x40 }]
            .concat(BLK.BLOCKS.map((b) => ({ target: DME, from: b.base, length: BLK.BLOCK_SIZE, piece: 0x40 })));
        if (SET_RAM) [SET_RAM, SET_RAM.copy].forEach((m) => { if (m) memory.push({ target: DME, address: m.address, size: m.size }); });
        const transport = new Diag(ctx.signals, log);
        const link = new ReadOnlyDiag(ctx.signals, log, { memory, transport });
        link.init().then(() => log.info('diagnostic link ready'), (e) => log.warn('diagnostic link: ' + e));
        const READ_MS = 1500;
        // (a link that never answers, e.g. one still starting, counts as no answer after 3 x its timeout)
        const read = (s) => Promise.race([
            link.physical(DME, s.sid, s.data, READ_MS,
                (r) => (r[0] === s.sid + 0x40 && (s.ram || r[1] === s.data[0])) || (r[0] === 0x7F && r[1] === s.sid)),
            new Promise((res) => setTimeout(() => res(null), 3 * READ_MS)),
        ]);
        const sourceSet = () => {
            const s = settings.get('source');
            return s === 'manual' || s === 'RAM' || byKey(s) ? s : 'auto';
        };
        const demo = () => settings.get('demo') === 'on';
        const interval = () => num('interval', 5);
        let session, reader, calibration = null;
        const isMhd = () => session.route === 'MHD';
        const isBm3 = () => session.route === 'bm3' || sourceSet() === 'RAM';

        const current = () => session.current();
        function resetSession() {
            calibration = null;
            const enabled = () => session === next && shown && !panic && !guard.active && !demo() && link.available;
            const mhd = new MhdReader(link, transport, enabled, interval, log);
            const next = new FuelSources({ mode: sourceSet(), mhd, read, ram: RAM, enabled, interval,
                savedRom: RAM && RAM !== SET_RAM ? finder.status().rom : null });
            session = next;
            reader = next.reader;
        }
        const checkAgain = () => {
            resetSession();
            link.wake(DME);
            if (timer) clearTimeout(timer);
            timer = shown && !panic ? setTimeout(tick, 0) : null;
        };

        // A calibration draft never replaces the saved channel until a match is chosen.
        const channelFile = path.join(ctx.dataDir, 'bm3find.json');
        const draftFile = path.join(ctx.dataDir, 'bm3-calibration.json');
        const readBm3 = s => read({ sid: 0x23, data: s.data, ram: true });
        const finder = new Bm3Finder(readBm3, { file: channelFile, log }).load();
        const setAt = SET_RAM ? SET_RAM.address : null;
        /** The channel read from now on: the one set in bm3_ram.js, the one found, or none (bm3find.js place()). */
        function useRam() {
            const at = finder.place(setAt);
            RAM = at === 'set' ? SET_RAM : at ? ramSource({ address: hex(at.address), type: at.type, exact: true }) : null;
            SOURCES = RAM ? [RAM].concat(STANDARD) : STANDARD;
        }
        useRam();
        resetSession();
        let gaugeE = 0;
        function openCalibration(restart) {
            const active = session;
            if (!active.rom || !active.enabled() || BLK.baseOf(active.rom) === null) return;
            const draft = new Bm3Finder(s => calibration === draft && active.enabled() ?
                readBm3(s) : Promise.resolve(undefined), { file: draftFile, log });
            if (restart) draft.forget();
            else draft.load();
            draft.file = null; // only the active session may persist results
            if (draft.s.rom !== active.rom || draft.s.found) draft.forget();
            draft.s.rom = active.rom;
            draft.s.base = BLK.baseOf(active.rom);
            draft.s.over = setAt;
            calibration = draft;
            findScroll = 0;
            const sample = current();
            gaugeE = sample ? Math.round(sample.value) : draft.s.e == null ? 40 : draft.s.e;
            return render();
        }
        function saveCalibration(draft) {
            if (draft !== calibration || !session.enabled() || draft.s.rom !== session.rom) return;
            if (draft.s.found) {
                finder.s = draft.s;
                finder.save();
                draft.file = draftFile;
                draft.forget();
                useRam();
                checkAgain();
            } else if (!draft.why) {
                draft.save(draftFile);
            }
        }
        async function scanGauge(draft) {
            if (draft !== calibration || draft.busy || !session.enabled()) return;
            findScroll = 0;
            const pending = draft.scan(gaugeE);
            redraw();
            await pending;
            saveCalibration(draft);
            redraw();
        }

        const history = new History(path.join(ctx.dataDir, 'ethanol-history.json'), { log }).load();
        // Station Truth (stations.js): every fill-up the tank learner sees, measured once the new fuel reaches the sensor
        const stations = new ST.StationLog(path.join(ctx.dataDir, 'stations.json'), { log }).load();
        // the car's GPS fix (the navigation's positioning service, read only): the station of a fill-up is the place
        const position = new Position();
        let gpsLogged = false;
        const gps = (field) => (v) => { if (position.feed(field, v) && !gpsLogged) { gpsLogged = true; log.info('GPS: fix received (' + field + ')'); } };
        ctx.signals.watch('de.bmw.infotainment.navigation.positioning.Positioning', 'Main_Instance', {
            currentLocation: gps('currentLocation'), rawPositionData: gps('rawPositionData'),
        }, log, { pollMs: 5000 }).then((r) => log.info('GPS ' + (r.error ? 'not available: ' + r.error : 'subscribed')));
        const learner = new TankLearner(path.join(ctx.dataDir, 'tank.json'), {
            log, onFill: (f) => { if (!demo()) { stations.fill(Object.assign({}, f, { pos: parked.moving() ? null : position.fix(10 * 60000) })); redraw(); } },
        }).load();

        // Sample data is opt-in, even when the diagnostic link is down.
        const demoValue = (at) => Math.round((48 + 4 * Math.sin(at / 90000) + 2 * Math.sin(at / 23000)) * 10) / 10;
        const demoHistory = (from) => {
            const pts = [], now = Date.now();
            let e = 31;
            for (let at = from; at <= now; at += HOUR) {
                if ((at / DAY | 0) % 4 === 0 && at % DAY < HOUR) e = 25 + ((at / DAY | 0) * 37 % 45);   // a fill-up now and then
                // the last day and a half: the live sample value, so the pages agree
                pts.push([at, now - at < 36 * HOUR ? demoValue(at) : e + Math.sin(at / 7e6)]);
            }
            return pts;
        };

        /* ---------- the fuel in the tank (the cluster's, when the car sends it) ---------- */
        let tankLive = null, tankT = 0, handL = null;
        // (the instrument cluster is only talked to while this screen shows: in the background it disturbs other apps)
        let kombiSub = null;
        const watchKombi = (on) => {
            if (!on) { if (kombiSub) { const w = kombiSub; kombiSub = null; w.then((r) => r && r.shutdown && r.shutdown()).catch(() => {}); } return; }
            if (kombiSub) return;
            kombiSub = Promise.resolve(ctx.signals.watch('de.bmw.infotainment.KombiIF', '1', {
                statusRangeTankStatus: (v) => {
                    const l = v && Number(v.fluidLevelFuelTank);
                    if (isNum(l) && l > 0 && l < 255) {
                        tankLive = l; tankT = Date.now();
                        if (learner.feed(l, tankT)) redraw();
                    }
                },
                // (also read every 10 s: a level that doesn't change may not be sent again, and learning needs it held)
            }, log, { pollMs: 10000 })).then((s) => { log.info('tank level ' + (s.error ? 'not available: ' + s.error : 'subscribed')); return s; },
                (e) => { log.warn('tank level: ' + (e && e.message || e)); return null; });
        };
        const tankNow = () => {
            const tank = tankSize();
            if (demo()) return { l: 24, live: true, demo: true };
            if (isNum(tankLive) && Date.now() - tankT < 120000) return { l: Math.min(tankLive, tank), live: true };
            return { l: handL !== null ? handL : Math.round(tank / 4), live: false };
        };

        /* ---------- Automatic Pull Monitoring: the engine unit read through every full-throttle pull, then a verdict (pullguard.js) ---------- */
        const parked = parkedWatch(ctx, log);
        // driving after a fill-up counts towards the new fuel reaching the sensor (Station Truth), screen or not
        setInterval(() => { if (parked.moving()) stations.drive(10000); }, 10000);
        const guard = new PG.PullGuard({
            // (one request at a time on the link, as every read; never longer than 1.2 s)
            // (a request still queued when the 1.2 s are up is dropped, so it can't hold up the pull's next read)
            read: (dids) => {
                let timer = null;
                const late = new Promise((res) => { timer = setTimeout(() => { link.cancel(); res(null); }, 1200); });
                return Promise.race([link.readMany(DME, dids, 600).then((r) => { clearTimeout(timer); return r; }), late]);
            },
            file: path.join(ctx.dataDir, 'pulls.json'), log,
            context: () => sendFeed().snapshot(),           // Send Check's gates as the pull began: its lessons
            onBegin: () => link.cancel(),                   // the E% reads still queued go: the pull's reads come first
        });
        // the car's own broadcasts start and end a pull (nothing asked); the engine unit is read only while this screen
        // shows, not in Stop all, not in the demo, and with the setting on
        const guardOn = () => settings.get('pullGuard') !== false && shown && !panic && !demo() && link.available;
        const feedGuard = (x) => {
            guard.enabled = guardOn();
            // (the E% kept with a pull that may start now: none can while Automatic Pull Monitoring is off, e.g. the screen hidden;
            // signal() below still runs, so the full load is learned as before)
            if (!guard.active && guard.enabled) { const r = reading(); guard.e = r ? { value: r.value, source: r.source } : null; }
            const was = guard.active;
            guard.signal(x);
            if (was !== guard.active) redraw();
        };
        // the engine's torque starts and ends a pull (pullguard.js; the pedal broadcast's scaling is unknown): Nm as
        // Redline and Warm-Up read it, raw x 0.5 - 1023.5, 4095 and above no value
        ctx.signals.watch('de.bmw.infotainment.drivingexcitement.FES', '1', {
            statusActualValueTorque2: (v) => { const r = v && Number(v.actualValueTorqueCrankshaft); if (isNum(r) && r < 4095) feedGuard({ torque: r * 0.5 - 1023.5 }); },
        }, log).then((s) => log.info('pull monitoring: engine torque ' + (s.error ? 'not available: ' + s.error : 'subscribed')));
        setInterval(() => guard.saveFull(), 5 * 60000);       // the full load it learns, kept now and then
        ctx.signals.watch('de.bmw.infotainment.vehicle.CDS', '1', {
            statusEngineSpeed2: (v) => { const r = v && Number(v.actualValueRPMEngineCrankshaft); if (isNum(r) && r !== 65535) feedGuard({ rpm: r * 0.25 }); },
            // oil and coolant, as Warm-Up reads them (+ -48, 255 none): Send Check
            statusEngineTemperature: (v) => {
                const o = v && v.temperatureEngineOilDrive, c = v && v.temperatureEngineDrive;
                send.update({ oil: isNum(o) && o !== 255 ? o - 48 : null, coolant: isNum(c) && c !== 255 ? c - 48 : null });
            },
        }, log, { pollMs: 10000 }).then((s) => log.info('pull monitoring: engine speed ' + (s.error ? 'not available: ' + s.error : 'subscribed')));

        /* ---------- Send Check (sendcheck.js): READY or WAIT for a hard pull, and why ---------- */
        const send = new SC.SendCheck();
        ctx.signals.watch('de.bmw.infrastructure.EnvironmentalInformation', '1', {
            ExteriorTemperature: (v) => { const r = v && v.temperatureExterior; if (isNum(r) && r !== 255) send.update({ outside: r * 0.5 - 40 }); },
        }, log).then((s) => log.info('send check: outside temperature ' + (s.error ? 'not available: ' + s.error : 'subscribed')));
        // tyres against the car's own targets (as Warm-Up reads them): only while the screen shows
        const tyreP = {}, tyreT = {};
        const tyreKey = (o, pre, k) => { const r = o && o[pre + k + 'H']; return isNum(r) && r > 0 && r < 65532 ? r : null; };
        let tyreSub = null;
        function watchTyres(on) {
            if (on && !tyreSub) {
                tyreSub = Promise.resolve(ctx.signals.watch('de.bmw.infotainment.vehicle.TPMS', '1', {
                    statusTyrePressure: (v) => ['FL', 'FR', 'RL', 'RR'].forEach((k) => { tyreP[k] = tyreKey(v, 'actualValuePressureTyre', k); }),
                    statusTargetTyrePressure: (v) => ['FL', 'FR', 'RL', 'RR'].forEach((k) => { tyreT[k] = tyreKey(v, 'targetPressureTyre', k); }),
                }, log, { pollMs: 10000 })).catch((e) => { log.warn('tyres: ' + (e && e.message || e)); return null; });
            }
            if (!on && tyreSub) { const w = tyreSub; tyreSub = null; w.then((r) => r && r.shutdown && r.shutdown()).catch(() => {}); }
        }
        let iat = null, iatAt = 0;          // the DME's intake air (580F), read with E% while the screen shows
        /** everything Send Check weighs, now; in the demo a warm car whose blend is still settling */
        function sendFeed() {
            if (demo()) {
                const d = new SC.SendCheck({ now: () => 1e12 });
                d.update({ oil: 96, coolant: 92, outside: 14, iat: 31, e: 52, target: num('target', 40) + 20, blendSettling: true, blendLeftMin: 3,
                    lastPull: guardDemoLast(), tyres: { FL: 1, FR: 0.99, RL: 0.98, RR: 0.99 } });
                d.hotSince = 1e12 - SC.HOT_MS;
                return d;
            }
            const f = stations.pending(), r = reading();
            const tyres = {};
            ['FL', 'FR', 'RL', 'RR'].forEach((k) => { if (isNum(tyreP[k]) && isNum(tyreT[k])) tyres[k] = tyreP[k] / tyreT[k]; });
            return send.update({
                iat: Date.now() - iatAt < 60000 ? iat : null,
                e: r && !r.manual ? r.value : null, target: num('target', 40),
                blendSettling: !!(f && f.state === 'waiting' && Date.now() - f.at < 24 * 3600000),
                blendLeftMin: f ? Math.ceil(Math.max(0, ST.DRIVE_MS - f.driven) / 60000) : null,
                lastPull: guard.history[0] || null, tyres,
            });
        }
        const guardDemoLast = () => ({ at: 1e12 - 3600000, level: 'ok', reasons: [] });

        /* ---------- reading: only while the screen shows, and never during Stop all ---------- */
        let shown = false, timer = null, panic = false, busy = false;
        transport.on('available', checkAgain);
        if (ctx.onPanic) ctx.onPanic((on) => { panic = !!on; if (!panic) checkAgain(); if (panic) { resetSession(); if (guard.active) guard.end(Date.now()); link.cancel(); log.info('Stop all: not reading'); } });
        async function tick() {
            timer = null;
            if (!shown || panic || busy) return;
            busy = true;
            try {
                // (during a pull the link is reserved for recording)
                if (!demo() && !guard.active) {
                    const active = session;
                    await active.poll();
                    if (active !== session) return;
                    if (!shown || panic || demo()) return;
                    const draft = calibration;
                    if (draft && !draft.busy && active.enabled() && draft.status().count) {
                        const result = await draft.watch();
                        if (result.found) saveCalibration(draft);
                        if (active !== session) return;
                    }
                    const cur = current();
                    if (cur && cur.at > Date.now() - 1000 && sourceSet() !== 'manual') stations.reading(cur.value, cur.at);
                    // the intake air for Send Check (one short request with the E% one)
                    if (settings.get('pullGuard') !== false && !guard.active) {
                        const f = PG.decode(await Promise.race([link.readMany(DME, [0x580F], 600), new Promise((res) => setTimeout(() => res(null), 1200))]));
                        if (isNum(f.iat)) { iat = f.iat; iatAt = Date.now(); }
                    }
                    const c = sourceSet() === 'manual' ? { value: num('manualE', 10), at: Date.now() } : cur;
                    if (c && c.at > Date.now() - 1000) history.add(c.value, c.at);
                }
            } catch (e) { log.warn('read: ' + (e && e.message || e)); }
            finally {
                busy = false;
                if (shown && !panic && !timer) timer = setTimeout(tick, interval() * 1000);
            }
            redraw();
        }
        function show(on) {
            if (on === shown) return;
            shown = on;
            if (!on) resetSession();
            watchTyres(on);
            watchKombi(on);
            if (!on && guard.active) guard.end(Date.now());     // (the screen went: the pull's reading stops, what it has counts)
            if (on) { if (!timer) timer = setTimeout(tick, 0); } else {
                if (timer) { clearTimeout(timer); timer = null; }
                link.cancel();
                history.flush();
            }
        }
        if (ui.onVisible) ui.onVisible((name, visible) => { if (name === 'MAIN') show(visible); });
        settings.onChange((k) => {
            if (k === 'source' || k === 'demo') checkAgain();
            if (k === 'interval' && timer) { clearTimeout(timer); timer = setTimeout(tick, 0); }
            redraw();
        });
        process.on('exit', () => history.flush());

        /** The E% shown: { value, source, at, demo, manual } or null. */
        const manual = () => sourceSet() === 'manual';
        function reading() {
            if (demo()) return { value: demoValue(Date.now()), source: 'DEMO', at: Date.now(), demo: true };
            if (manual()) return { value: num('manualE', 10), source: 'MANUAL', at: Date.now(), manual: true };
            return current();
        }
        const fromText = (r) => (r.demo ? 'sample data (no diagnostic link)' : r.manual ? 'Set manually' : 'Source · ' + byKey(r.source).short);
        /** Every source that answered says 0 %: with a sensor fitted, the tune keeps its reading to itself (bootmod3
         * does; the DME's own identifiers then stay at 0). */
        const zeroOnly = () => {
            const ok = SOURCES.map((s) => reader.results[s.key]).filter((x) => x && x.state === 'ok');
            return ok.length > 0 && ok.every((x) => x.value === 0);
        };
        /** Why bootmod3's channel isn't believed (its two copies apart, or no percentage there), or null. */
        const ramOff = () => {
            const x = RAM && !demo() && reader.results.RAM;
            return !x ? null : x.state === 'mismatch' ? 'bootmod3\'s two E% copies disagree (' + x.first + ' and ' + (x.copy === null ? 'no %' : x.copy) + ').'
                : x.state === 'bad' ? 'bootmod3\'s E% address holds no percentage.' : null;
        };
        const setManual = () => { settings.set('source', 'manual'); return render(); };
        const stepE = (by) => () => { settings.set('manualE', Math.max(0, Math.min(100, Math.round(num('manualE', 10)) + by))); return render(); };

        /* ---------- Ethanol ---------- */
        function mhdStatus() {
            const status = session.mhd.status();
            if (status === 'reading') return 'Receiving Live Data';
            if (status === 'unsupported-rom') return 'Unsupported DME Software';
            return status.charAt(0).toUpperCase() + status.slice(1).replace(/-/g, ' ');
        }
        function drawEthanol(cv, t) {
            const r = reading(), bottom = G.pageBottom(cv);
            const p = G.panel(cv, t, 24, G.TOP, 760, bottom - G.TOP - 8, 'Ethanol Content');
            if (r) {
                const v = r.value, cx = 404;
                const n = String(Math.round(v)), wE = cv.textWidth('E', 64, { font: 'bold' }), wN = cv.textWidth(n, 150, { font: 'num' });
                const x = cx - (wE + 10 + wN) / 2;
                cv.text('E', x, 236, 64, t.dim, { font: 'bold' });
                cv.text(n, x + wE + 10, 252, 150, t.text, { font: 'num' });
                cv.text('% ethanol', cx, 292, 22, t.dim, { align: 'center', font: 'bold' });
                G.bar(cv, t, 64, 322, 680, 60, { value: v, min: 0, max: 100, head: false, ticks: [0].concat(MARKS, [100]),
                    labels: MARKS.map((m) => ({ value: m, text: 'E' + m })) });
                cv.text(fromText(r) + (r.demo || r.manual ? '' : '  ·  ' + ago(Date.now() - r.at)), cx, p.y + p.h - 22, 20, t.dim, { align: 'center' });
                if (r.manual) {
                    // Manual entry: from the flex gauge (bootmod3's, MHD's app); in steps of 1 %
                    G.button(cv, t, 64, 400, 120, 64, '-', stepE(-1), { key: 'e-minus' });
                    G.button(cv, t, 624, 400, 120, 64, '+', stepE(1), { key: 'e-plus' });
                    cv.text('Enter the reading from your ethanol gauge.', 404, 444, 20, t.dim, { align: 'center' });
                } else if (r.source === 'MHD') {
                    const warn = r.active == null || r.active === 0 || Math.abs(r.active - r.value) >= 10;
                    cv.text('MHD Active Ethanol  ' + (r.active == null ? 'unavailable' : 'E' + r.active) +
                        (r.active === 0 ? '  -  Check flex map' : warn && r.active != null ? '  -  CAN mismatch' : ''),
                        cx, 424, 22, warn ? t.warn : t.dim, { align: 'center', font: 'bold' });
                } else if (ramOff()) {
                    cv.text(ramOff(), 404, 414, 21, t.warn, { align: 'center', font: 'bold' });
                    cv.text('Check the bootmod3 calibration in Source.', 404, 442, 18, t.dim, { align: 'center' });
                } else if (zeroOnly() && !r.demo) {
                    cv.text('DME reports 0% ethanol. Verify your sensor reading.', 404, 414, 21, t.warn, { align: 'center', font: 'bold' });
                    cv.text('Your tune may require a different data source.', 404, 442, 18, t.dim, { align: 'center' });
                    G.button(cv, t, 254, 462, 300, 56, 'Set manually', setManual, { key: 'to-manual' });
                }
            } else if (isMhd()) {
                cv.text(mhdStatus(), 404, 236, 32, t.warn, { align: 'center', font: 'bold' });
                cv.text('See Source for MHD details', 404, 300, 22, t.dim, { align: 'center' });
            } else {
                const reason = !link.available ? 'Waiting for diagnostic link' :
                    session.route === 'detect' || session.route === 'identifyBM3' ? 'Checking fuel sources…' :
                    session.conflict ? 'Readings disagree' : isBm3() ? 'bootmod3 setup' : 'No verified reading';
                cv.text(reason, 404, 220, 32, t.warn, { align: 'center', font: 'bold' });
                cv.text(session.note || 'Check Source or select a reader in Settings', 404, 275, 18, t.dim, { align: 'center' });
                cv.text('Settings > Read E% from > MHD ECA or bootmod3', 404, 311, 19, t.dim, { align: 'center' });
                G.button(cv, t, 254, 350, 300, 56, 'Set manually', setManual, { key: 'to-manual' });
            }

            // right: against the target, the tank, the last 24 hours
            const q = G.panel(cv, t, 800, G.TOP, 776, bottom - G.TOP - 8, 'Fuel Overview');
            const target = num('target', 40), tank = tankNow();
            const line = (y, label, value, col) => {
                cv.text(label, 824, y, 22, t.dim, { font: 'bold' });
                cv.text(value, 1552, y, 26, col || t.text, { align: 'right', font: 'bold' });
            };
            if (r) {
                const d = Math.round(r.value - target);
                line(G.TOP + 84, 'Target E' + target, d === 0 ? 'On Target' : Math.abs(d) + (Math.abs(d) === 1 ? ' point ' : ' points ') + (d > 0 ? 'above' : 'below') + ' target', Math.abs(d) <= 3 ? t.ok || t.text : t.warn);
            } else line(G.TOP + 84, 'Target E' + target, '—', t.dim);
            const u = unit().name;
            line(G.TOP + 124, 'Current Fuel Level', vol(tank.l) + ' ' + u + ' of ' + vol(tankSize()) + ' ' + u + (tank.live ? '' : ' (manual)'), tank.live ? t.text : t.dim);
            const from = Date.now() - DAY;
            const pts = (r && r.demo ? demoHistory(from) : history.since(from)).map((pt) => [(pt[0] - Date.now()) / HOUR, pt[1]]);
            if (pts.length) {
                const ys = pts.map((pt) => pt[1]);
                line(G.TOP + 164, '24-Hour Range', 'E' + Math.round(Math.min.apply(null, ys)) + ' to E' + Math.round(Math.max.apply(null, ys)));
            } else line(G.TOP + 164, '24-Hour Range', 'No readings yet', t.dim);
            G.chart(cv, t, 816, G.TOP + 188, 744, q.y + q.h - G.TOP - 200, {
                xMin: -24, xMax: 0, yMin: 0, yMax: 100, xStep: 6, yStep: 25,
                xFmt: (v) => (v === 0 ? 'now' : -v + ' h'), yFmt: (v) => 'E' + v,
                marks: [{ y: target, label: 'target', color: t.accent }],
                series: [{ pts, color: t.accent, fill: 0.16, width: 2.5 }], empty: pts.length ? 'Waiting for a second reading to plot the trend.' : 'No readings in the last 24 hours',
            });
        }

        /* ---------- Refuel ---------- */
        function drawFill(cv, t) {
            const r = reading(), tank = tankNow(), size = tankSize(), u = unit(), pn = pumpName();
            const pnIn = pn === PUMP_NAMES.pump ? 'pump fuel' : pn;          // within a sentence
            const nowE = r ? r.value : num('manualE', 10), target = num('target', 40);
            const e85 = num('e85Share', 85), pump = num('pumpShare', 10);
            // how much the tank holds once filled: full, to an amount, or what's in it plus an amount (in the unit shown;
            // the planner rejects amounts above capacity)
            const mode = ['to', 'add'].indexOf(settings.get('fillMode')) >= 0 ? settings.get('fillMode') : 'full';
            const amount = toUnit(num('fillLitres', 37.85411784), u), nowU = toUnit(tank.l, u), sizeU = toUnit(size, u);
            const endU = mode === 'to' ? amount : mode === 'add' ? nowU + amount : sizeU;
            // (planned in the unit shown: its rounding is the unit's)
            const res = endU > sizeU || endU > nowU + 0.05 ? plan({ capacity: sizeU, tank: endU, nowL: nowU, nowE, target, e85, pump, pumpName: pnIn })
                : { room: 0, why: 'already ' + nowU.toFixed(u.dec) + ' ' + u.name + ' in the tank' };
            const bottom = G.pageBottom(cv);
            const step = (k, by, lo, hi, d) => () => { settings.set(k, Math.max(lo, Math.min(hi, num(k, d) + by))); return render(); };
            const row = (y, label, value, unit, sub, minus, plus, key) => {
                cv.text(label, 44, y + 30, 24, t.text, { font: 'bold' });
                if (sub) cv.text(sub, 44, y + 56, 18, t.dim);
                cv.text(unit, 536, y + 38, unit.length > 3 ? 18 : 26, t.dim);
                cv.text(String(value), 524, y + 38, 40, t.text, { font: 'num', align: 'right' });
                if (minus) G.button(cv, t, 590, y + 4, 64, 52, '-', minus, { key: key + '-' });
                if (plus) G.button(cv, t, 666, y + 4, 64, 52, '+', plus, { key: key + '+' });
            };
            G.panel(cv, t, 24, G.TOP, 744, bottom - G.TOP - 8, 'Fuel Tank Status');
            const src = tankSource();
            const of = ' · Capacity ' + vol(size) + ' ' + u.name + (src === 'learned' ? ' (learned)' : '');
            const stepL = toLitres(u.step, u);
            row(G.TOP + 50, 'Current Fuel Level', vol(tank.l), u.name, (tank.demo ? 'sample data' : tank.live ? 'Vehicle reading' : 'Set manually · Vehicle data unavailable') + of,
                tank.live ? null : () => { handL = Math.max(0, tank.l - stepL); return render(); },
                tank.live ? null : () => { handL = Math.min(size, tank.l + stepL); return render(); }, 'fill-l');
            const byHand = r && r.manual;
            if (!r) cv.text('Waiting for an ethanol reading', 44, G.TOP + 176, 24, t.warn);
            else row(G.TOP + 140, 'Current Ethanol %', Math.round(nowE), '%', r && !r.manual ? (r.demo ? 'sample data' : 'Sensor · ' + byKey(r.source).short) : 'Set manually' + (r ? '' : ' (no reading)'),
                byHand ? step('manualE', -1, 0, 100, 10) : null, byHand ? step('manualE', 1, 0, 100, 10) : null, 'fill-e');
            row(G.TOP + 230, 'Target Ethanol %', target, '%', 'Desired ethanol content after refueling', step('target', -5, 0, 100, 40), step('target', 5, 0, 100, 40), 'fill-target');
            row(G.TOP + 320, 'Station E85 Content', e85, '%', 'Ethanol content may vary by station and season.', step('e85Share', -5, 50, 85, 85), step('e85Share', 5, 50, 85, 85), 'fill-e85');
            cv.text(pn + ': ' + pump + '% ethanol (Settings)', 44, G.TOP + 418, 18, t.dim);
            const tankText = 'Tank ' + vol(size) + ' ' + u.name + (src === 'learned' ? ' · Learned from vehicle'
                : src === 'set' ? ' · Manual capacity' : ' · Open Flex Fuel after refueling to learn capacity');
            cv.text(tankText, 44, G.TOP + 444, 18, src === 'waiting' ? t.warn : t.dim);
            if (src === 'learned') {
                G.button(cv, t, 572, G.TOP + 406, 176, 48, 'Reset Capacity', () => { learner.forget(); return render(); }, { key: 'tank-forget', confirm: true });
            }

            const amt = (x) => Number(x.toFixed(1)) + ' ' + u.name;
            const title = mode === 'to' ? 'Fill to ' + amt(amount) : mode === 'add' ? 'Add ' + amt(amount) : 'Refuel Plan';
            G.panel(cv, t, 784, G.TOP, 792, bottom - G.TOP - 8, title + (res.room > 0 && mode === 'full' ? ' · ' + amt(res.room) : ''));
            // full tank / fill to / add, and the amount: here, and in Settings
            const MODES = ['full', 'to', 'add'], NAMES = { full: 'Full tank', to: 'Fill to', add: 'Add' };
            G.button(cv, t, 1176, G.TOP + 6, 196, 48, NAMES[mode], () => { settings.set('fillMode', MODES[(MODES.indexOf(mode) + 1) % 3]); return render(); }, { key: 'fill-mode' });
            if (mode !== 'full') {
                const by = (d) => () => { settings.set('fillLitres', Math.max(1, Math.min(200, toLitres(amount + d, u)))); return render(); };
                G.button(cv, t, 1384, G.TOP + 6, 80, 48, '-', by(-u.step), { key: 'fill-amt-' });
                G.button(cv, t, 1472, G.TOP + 6, 80, 48, '+', by(u.step), { key: 'fill-amt+' });
            }
            if (res.overCapacity) { cv.text(res.why, 808, G.TOP + 120, 28, t.warn, { font: 'bold' }); return; }
            if (!r) { cv.text('No blend estimate without a reading', 808, G.TOP + 120, 26, t.warn); return; }
            if (res.room <= 0) { cv.text(res.why || 'the tank is full', 808, G.TOP + 120, 28, t.dim, { font: 'bold' }); return; }
            cv.text('E85', 808, G.TOP + 100, 26, t.dim, { font: 'bold', spacing: 1.5 });
            const w1 = cv.text(res.e85L.toFixed(1), 808, G.TOP + 186, 84, t.text, { font: 'num' });
            cv.text(u.name, 818 + w1, G.TOP + 186, 32, t.dim);
            cv.text(pn.toUpperCase(), 1180, G.TOP + 100, 26, t.dim, { font: 'bold', spacing: 1.5 });
            const w2 = cv.text(res.pumpL.toFixed(1), 1180, G.TOP + 186, 84, t.text, { font: 'num' });
            cv.text(u.name, 1190 + w2, G.TOP + 186, 32, t.dim);
            const resultText = res.reachable ? 'To achieve your target of ' + target + '% ethanol.'
                : 'Estimated blend: ' + res.result + '% ethanol.';
            cv.text(resultText, 808, G.TOP + 250, 28, res.reachable ? t.text : t.warn, { font: 'bold' });
            if (!res.reachable) cv.text(res.why, 808, G.TOP + 282, 20, t.warn);
            cv.text('Ideally, fill with ethanol before topping off with pump fuel.', 808, G.TOP + 320, 18, t.dim);
            cv.fillRect(808, G.TOP + 344, 744, 1, withAlpha(t.tick, 0.3));
            cv.text('E85 Only', 808, G.TOP + 384, 22, t.dim, { font: 'bold' });
            cv.text('E' + Math.round(res.e85Only), 1552, G.TOP + 384, 26, t.text, { align: 'right', font: 'bold' });
            cv.text(pn + ' Only', 808, G.TOP + 422, 22, t.dim, { font: 'bold' });
            cv.text('E' + Math.round(res.pumpOnly), 1552, G.TOP + 422, 26, t.text, { align: 'right', font: 'bold' });
        }

        /* ---------- History ---------- */
        function drawHistory(cv, t) {
            const days = num('historyDays', 30), from = Date.now() - days * DAY, r = reading(), target = num('target', 40);
            const pts = (r && r.demo ? demoHistory(from) : history.since(from)).map((pt) => [(pt[0] - Date.now()) / DAY, pt[1]]);
            const bottom = G.pageBottom(cv);
            const p = G.panel(cv, t, 24, G.TOP, 1552, bottom - G.TOP - 8, 'Ethanol History · Last ' + (days === 1 ? '24 Hours' : days + ' Days') + (r && r.demo ? ' (sample data)' : ''));
            if (pts.length) {
                const ys = pts.map((pt) => pt[1]);
                const stats = [['Minimum', 'E' + Math.round(Math.min.apply(null, ys))], ['Maximum', 'E' + Math.round(Math.max.apply(null, ys))],
                    ['Current', r ? 'E' + Math.round(r.value) : '—'], ['Readings', String(pts.length)]];
                stats.forEach((s, i) => {
                    const x = 48 + i * 300;
                    cv.text(s[0].toUpperCase(), x, G.TOP + 76, 18, t.dim, { font: 'bold', spacing: 1.5 });
                    cv.text(s[1], x, G.TOP + 112, 32, t.text, { font: 'bold' });
                });
            }
            const xStep = days <= 1 ? 1 / 4 : days <= 7 ? 1 : days <= 30 ? 5 : days <= 90 ? 15 : 60;
            G.chart(cv, t, 40, G.TOP + 130, 1520, p.y + p.h - G.TOP - 140, {
                xMin: -days, xMax: 0, yMin: 0, yMax: 100, xStep, yStep: 25,
                xFmt: (v) => (v === 0 ? 'now' : days <= 1 ? Math.round(-v * 24) + ' h' : Math.round(-v) + ' d'), yFmt: (v) => 'E' + v,
                marks: [{ y: target, label: 'target E' + target, color: t.accent }],
                series: [{ pts, color: t.accent, fill: 0.16, width: 2.5 }],
                empty: pts.length ? 'Waiting for a second reading to plot the trend.' : 'No readings recorded. Keep Flex Fuel open to collect data.',
            });
        }

        /* ---------- Source ---------- */
        function drawSource(cv, t) {
            if (calibration) return drawCalibration(cv, t, calibration);
            const bottom = G.pageBottom(cv), p = G.panel(cv, t, 24, G.TOP, 1552, bottom - G.TOP - 8, 'Ethanol Content Data Source');
            const linkText = link.available ? 'Diagnostic Connection Established' : link.error ? 'No diagnostic link: ' + link.error : 'Diagnostic link: waiting';
            cv.text(linkText, 48, G.TOP + 76, 22, link.available ? t.text : t.warn, { font: 'bold', literal: true });
            const sample = current();
            const using = sample ? byKey(sample.source).label : 'none yet';
            const setting = sourceSet(), setText = setting === 'auto' ? 'Auto' : setting === 'RAM' ? 'bootmod3' :
                setting === 'manual' ? 'Manual (' + Math.round(num('manualE', 10)) + '%)' : byKey(setting).label;
            cv.text('Active Source: ' + (manual() ? 'Manual' : using) + '  ·  Mode: ' + setText, 48, G.TOP + 108, 20, t.dim);
            G.button(cv, t, 1300, G.TOP + 52, 252, 56, 'Rescan', () => { checkAgain(); return render(); }, { key: 'probe' });

            if (session.route === 'detect' || session.route === 'identifyBM3') {
                cv.text('Checking sources. You can select MHD ECA or bootmod3 in Settings > Read E% from.', 48, G.TOP + 164, 22, t.dim);
                return;
            }
            if (isMhd()) {
                const v = session.mhd.poller.view(), r = session.mhd.current();
                const lines = [demo() ? 'Demo enabled' : mhdStatus(),
                    r ? 'Sensor Reading (CAN)  E' + r.value + '     Active Ethanol  ' + (r.active == null ? 'unavailable' : 'E' + r.active) : 'No live CAN reading',
                    v.profile || 'Supported program family: 5D55',
                    v.reason, v.lastReply];
                lines.forEach((line, i) => cv.text(String(line).slice(0, 92), 48, G.TOP + 164 + i * 49,
                    i < 2 ? 28 : 20, i === 0 && !r ? t.warn : t.text, { literal: true }));
                return;
            }
            if (isBm3() && session.rom) {
                const known = BLK.baseOf(session.rom) !== null;
                const label = RAM ? 'Recalibrate' : 'Calibrate Reading';
                cv.text('bootmod3  ·  ' + session.rom, 48, G.TOP + 278, 25, t.text, { font: 'bold' });
                cv.text(known ? 'Match the ethanol reading to your independent flex gauge.' : 'Calibration unavailable for this build.',
                    48, G.TOP + 314, 20, t.dim);
                if (known && session.enabled()) G.button(cv, t, 1200, G.TOP + 258, 352, 60, label,
                    () => openCalibration(false), { key: RAM ? 'bm3-recalibrate' : 'bm3-calibrate', primary: true });
            }
            const step = 96;
            const displayed = isBm3() ? (RAM ? [RAM] : []) : STANDARD;
            displayed.forEach((s, i) => {
                const y = G.TOP + 140 + i * step, res = reader.results[s.key];
                cv.fillRect(48, y - 18, 1504, 1, withAlpha(t.tick, 0.3));
                cv.text(s.label, 48, y + 14, 26, t.text, { font: 'bold' });
                const req = (s.sid < 16 ? '0' : '') + s.sid.toString(16).toUpperCase() + ' ' + s.data.map((b) => (b < 16 ? '0' : '') + b.toString(16).toUpperCase()).join(' ');
                cv.text('DME Request (0x12): ' + req, 48, y + 46, 18, t.dim, { literal: true });
                let state = demo() ? 'not asked (demo data)' : 'not asked yet', col = t.dim;
                if (res) {
                    if (res.state === 'ok') { state = 'answers ' + res.value + '%'; col = t.ok || t.text; }
                    else if (res.state === 'refused') { state = 'refused: ' + (NRC[res.nrc] || 'NRC ' + res.nrc); col = t.warn; }
                    else if (res.state === 'none') { state = 'no answer'; col = t.warn; }
                    else if (res.state === 'mismatch') { state = 'copies disagree: ' + res.first + ' / ' + (res.copy === null ? 'no %' : res.copy); col = t.warn; }
                    else if (res.state === 'raw') { state = 'answers: set its type (below)'; col = t.text; }
                    else { state = 'unexpected reply'; col = t.warn; }
                }
                if (s.copy) {
                    const c = !res || res.copy === undefined ? 'not compared yet' : res.state === 'mismatch' ? 'reply ' + res.copyRaw + ': not the same, so neither is used'
                        : res.copy === null ? 'no answer' : res.copy + '%, agrees';
                    cv.text('Secondary Address ' + hex(s.copy.address) + ': ' + c, 48, y + 74, 17, res && res.state === 'mismatch' ? t.warn : t.dim, { literal: true });
                } else if (s.ram && res && res.candidates) {
                    // every way the bytes could be a percentage: the one matching the flex gauge is bm3_ram.js's type
                    const list = res.candidates.map((c) => c.type + ' ' + c.value + '%').join('  ·  ');
                    cv.text('Possible Values: ' + (list || 'no reading in 0–100%') + (s.type ? '  (type: ' + s.type + ')' : ''), 48, y + 74, 17, t.dim, { literal: true });
                }
                cv.text(state, 1552, y + 14, 26, col, { align: 'right', font: 'bold' });
                if (res) cv.text((res.raw ? 'reply ' + res.raw + '  ·  ' : '') + ago(Date.now() - res.at), 1552, y + 46, 18, t.dim, { align: 'right', literal: true });

            });
            const info = isBm3() && session.rom && !RAM ? '' : session.note || (session.conflict ? 'Generic readings disagree. Verify against your gauge.' :
                manual() ? 'Update the manual reading after each refueling.' :
                isBm3() ? 'bootmod3: ' + (session.rom || 'checking marker') :
                sample ? 'Standard ethanol reading. Verify against your gauge.' : 'No confirmed source. Select MHD ECA or bootmod3 in Settings > Read E% from.');
            cv.text(info, 48, G.TOP + 358, 20, sample ? t.dim : t.warn, { literal: true });
            cv.text('Close Flex Fuel before flashing the DME.', 48, p.y + p.h - 20, 18, t.dim);
        }

        function drawCalibration(cv, t, draft) {
            const bottom = G.pageBottom(cv), st = draft.status();
            G.panel(cv, t, 24, G.TOP, 1552, bottom - G.TOP - 8, 'bootmod3 Ethanol Calibration');
            const close = () => { calibration = null; return render(); };
            G.button(cv, t, 1340, G.TOP + 6, 212, 46, 'Back to Source', close, { key: 'bm3-back' });
            cv.text('Enter the current ethanol percentage from your flex gauge.', 48, G.TOP + 86, 24, t.text, { font: 'bold' });
            cv.text('This matches a reading in the DME. It does not change the sensor or tune.', 48, G.TOP + 120, 19, t.dim);
            const adjust = d => () => { gaugeE = Math.max(0, Math.min(100, gaugeE + d)); return render(); };
            const busy = draft.busy || !session.enabled();
            G.button(cv, t, 892, G.TOP + 64, 72, 56, '-', adjust(-1), { key: 'bm3-minus', busy });
            cv.text('E' + gaugeE, 1034, G.TOP + 105, 36, t.text, { font: 'bold', align: 'center' });
            G.button(cv, t, 1104, G.TOP + 64, 72, 56, '+', adjust(1), { key: 'bm3-plus', busy });
            G.button(cv, t, 1200, G.TOP + 64, 352, 56, draft.busy ? 'Checking…' : 'Scan',
                () => scanGauge(draft), { key: 'bm3-scan', primary: true, busy });
            const prompt = st.why || (st.count === 0 ? 'No matches. Reset Scan and check your gauge reading.' :
                st.count ? 'Choose a match only if it follows your gauge, or scan again after the blend changes.' :
                'Park before scanning. Keep this screen open while the readings update.');
            cv.text(prompt, 48, G.TOP + 174, 20, st.why || st.count === 0 ? t.warn : t.dim, { literal: true });
            if (st.scans) G.button(cv, t, 1340, G.TOP + 139, 212, 46, 'Reset Scan',
                () => openCalibration(true), { key: 'bm3-restart', confirm: true, busy });
            if (!st.count) return;
            const pick = key => () => {
                if (draft === calibration && !draft.busy && session.enabled() && draft.pick(key)) saveCalibration(draft);
                return render();
            };
            const list = draft.ranked(), H = 50, y0 = G.TOP + 226, hBox = bottom - 16 - y0, rows = Math.ceil(list.length / 2);
            cv.text('Last scan  E' + draft.s.e + '   ·   ' + list.length + (list.length === 1 ? ' Matching Channel' : ' Matching Channels'), 48, G.TOP + 211, 18, t.dim);
            findBox = { h: hBox, total: rows * H };
            findScroll = Math.max(0, Math.min(Math.max(0, findBox.total - hBox), findScroll));
            cv.clip(24, y0, 1552, hBox);
            const first = Math.floor(findScroll / H);
            list.slice(first * 2, (first + Math.ceil(hBox / H) + 1) * 2).forEach((c, k) => {
                const i = first * 2 + k, x = 48 + (i % 2) * 764, y = y0 + 4 + Math.floor(i / 2) * H - findScroll;
                if (!cv.own && (y < y0 || y + H > y0 + hBox)) return;     // drawn in software: no clip, so no cut rows
                cv.fillRect(x, y, 740, 1, withAlpha(t.tick, 0.3));
                cv.text(hex(c.address) + ' ' + c.type, x, y + 32, 19, t.text, { font: 'bold', literal: true });
                cv.text(typeof c.now === 'number' ? c.now.toFixed(2) + '%' : '—', x + 380, y + 32, 21, t.text, { align: 'right', font: 'bold' });
                const how = c.moves ? 'live: ' + c.min + ' to ' + c.max : c.fraction ? 'steady, a fraction' : 'steady';
                cv.text(how, x + 396, y + 32, 15, c.moves ? t.text : t.dim);
                // a Use button only where it shows whole (no tap on a half-hidden one)
                if (y + 5 >= y0 && y + 45 <= y0 + hBox) G.button(cv, t, x + 636, y + 5, 100, 40, 'Select', pick(c.key), { key: 'pick-' + c.key, confirm: true, busy: !!st.why });
            });
            cv.noclip();
            if (findBox.total > hBox) {
                const bh = Math.max(40, hBox * hBox / findBox.total), by = y0 + (hBox - bh) * (findScroll / (findBox.total - hBox));
                const bar = { x: 1580, y: by, w: 6, h: bh };
                cv.roundRect(bar.x, bar.y, bar.w, bar.h, 3, withAlpha('#ffffff', 0.3));
                const shownTo = Math.min(list.length, Math.floor((findScroll + hBox) / H) * 2);
                cv.text((first * 2 + 1) + '-' + shownTo + ' of ' + list.length + ', drag or turn to scroll', 1552, G.TOP + 211, 15, t.dim, { align: 'right', literal: true });
                cv.scroll = { y: y0, bar };
            }
        }


        /* ---------- Pulls (Automatic Pull Monitoring) ---------- */
        // the demo's pulls: made-up readings through the same verdict (one clean, one with the rail pressure falling short)
        function demoPulls() {
            const now = Date.now(), mk = (ago, e, rail) => {
                const frames = [];
                for (let rpm = 2200; rpm <= 6600; rpm += 200) {
                    frames.push({ t: rpm, rpm, boost: 2350 + rpm / 40, boostT: 2400 + rpm / 40, lam: 0.86 - rpm / 100000 + (rpm > 4000 ? 0.01 : 0), lamT: 0.86 - rpm / 100000, rail: 30 * rail(rpm), railT: 30,
                        knock: rpm > 5000 ? 0.75 : 0, ign1: 11, ign2: 11, ign3: 11.4, ign4: 10.6, ign5: 11, ign6: 11, lp: 560 - rpm / 50, iat: 38 + rpm / 400 });
                }
                const v = PG.evaluate(frames);
                return { at: now - ago, ms: 4800, n: frames.length, rpm0: 2200, rpm1: 6600, e, eSource: 'DEMO', level: v.level, reasons: v.reasons, peaks: v.peaks, trace: PG.trace(frames) };
            };
            return [mk(4 * 60000, 38, (r) => (r > 5200 ? 0.86 : 1)), mk(3 * 3600000, 12, () => 1)];
        }
        const LEVEL = { ok: 'OK', watch: 'WATCH', stop: 'STOP', unknown: 'INSUFFICIENT DATA' };
        function drawPulls(cv, t) {
            const bottom = G.pageBottom(cv), pulls = demo() ? demoPulls() : guard.history, last = pulls[0];
            const col = (lv) => (lv === 'stop' ? t.crit : lv === 'watch' ? t.warn : lv === 'ok' ? '#2fd27a' : t.dim);
            G.panel(cv, t, 24, G.TOP, 740, bottom - G.TOP - 8, guard.active ? 'Recording Pull' : 'Latest Pull');
            if (guard.active) {
                cv.text('RECORDING', 48, G.TOP + 170, 96, t.accent, { font: 'bold' });
                cv.text((guard.pull ? guard.pull.frames.length : 0) + ' samples recorded', 48, G.TOP + 220, 24, t.dim);
            } else if (!last) {
                cv.text('No Pulls Recorded', 48, G.TOP + 130, 40, t.text, { font: 'bold' });
                ['Flex Fuel records and analyzes full-load acceleration',
                    'only while visible. It monitors ignition timing, knock correction,',
                    'fuel pressure, boost, lambda and temperature.',
                    'For closed-course use only. Review results when stationary.',
                    settings.get('pullGuard') === false ? 'Automatic Pull Monitoring is off in Settings.' : link.available ? '' : 'Waiting for the diagnostic link.']
                    .forEach((l, i) => cv.text(l, 48, G.TOP + 180 + i * 32, 21, i === 4 ? t.warn : t.dim, { literal: true }));
            } else {
                cv.text(LEVEL[last.level] || last.level, 48, G.TOP + 168, last.level === 'unknown' ? 60 : 104, col(last.level), { font: 'bold' });
                const d = new Date(last.at), p2 = (n) => String(n).padStart(2, '0');
                cv.text(last.rpm0 + '-' + last.rpm1 + ' rpm  ·  ' + (isNum(last.e) ? 'E' + last.e : 'E?') + '  ·  ' + (last.ms / 1000).toFixed(1) + ' s  ·  '
                    + p2(d.getHours()) + ':' + p2(d.getMinutes()) + '  ·  ' + last.n + ' readings', 48, G.TOP + 210, 22, t.dim, { literal: true });
                const rs = last.reasons.length ? last.reasons : [{ level: 'ok', text: 'No thresholds exceeded.' }];
                rs.slice(0, 5).forEach((r, i) => {
                    const y = G.TOP + 262 + i * 40;
                    cv.roundRect(48, y - 18, 10, 10, 5, col(r.level));
                    cv.text(r.text, 72, y - 6, 24, i === 0 && r.level !== 'ok' ? t.text : t.dim, { literal: true });
                });
            }
            // the charts and the history: only when stopped (reading while driving: the verdict alone)
            const P = G.panel(cv, t, 788, G.TOP, 788, bottom - G.TOP - 8, 'Boost & Lambda Analysis');
            if (parked.moving()) { cv.text('Charts and previous pulls are available when stationary.', 812, G.TOP + 120, 22, t.dim); return; }
            const tr = last ? last.trace : [];
            const xMin = tr.length ? Math.floor(Math.min.apply(null, tr.map((x) => x.rpm)) / 1000) * 1000 : 2000;
            const xMax = tr.length ? Math.ceil(Math.max.apply(null, tr.map((x) => x.rpm)) / 1000) * 1000 : 7000;
            const ser = (k, f) => tr.filter((x) => isNum(x[k])).map((x) => [x.rpm, f(x[k])]);
            const hpaBar = (v) => (v - 1013) / 1000;
            const cH = 140;
            cv.text('Actual', 1400, P.y + 30, 18, t.accent, { literal: true });
            cv.text('Target', 1500, P.y + 30, 18, t.dim, { literal: true });
            cv.text('boost', 812, G.TOP + 62, 17, t.dim);
            cv.text('lambda', 812, G.TOP + 62 + cH + 26, 17, t.dim);
            G.chart(cv, t, 800, G.TOP + 70, 760, cH, { xMin, xMax, yMin: 0, yMax: 2, xStep: 1000, yStep: 0.5, xFmt: (v) => v / 1000 + 'k', yFmt: (v) => v + ' bar',
                series: [{ pts: ser('boostT', hpaBar), color: t.dim, width: 2 }, { pts: ser('boost', hpaBar), color: t.accent, width: 3 }], empty: 'No Pulls Recorded' });
            G.chart(cv, t, 800, G.TOP + 70 + cH + 26, 760, cH, { xMin, xMax, yMin: 0.7, yMax: 1.1, xStep: 1000, yStep: 0.1, xFmt: (v) => v / 1000 + 'k', yFmt: (v) => v.toFixed(1),
                series: [{ pts: ser('lamT', (v) => v), color: t.dim, width: 2 }, { pts: ser('lam', (v) => v), color: t.accent, width: 3 }], empty: '' });
            // earlier pulls
            const y0 = P.y + P.h - 24 - Math.min(3, Math.max(0, pulls.length - 1)) * 30;
            pulls.slice(1, 4).forEach((q, i) => {
                const d = new Date(q.at), p2 = (n) => String(n).padStart(2, '0');
                cv.text(dateLabel(d) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + '  ' + (LEVEL[q.level] || q.level) + '  '
                    + (isNum(q.e) ? 'E' + q.e : '') + (q.reasons[0] ? '  ' + q.reasons[0].text : ''), 812, y0 + i * 30, 19, col(q.level), { literal: true });
            });
        }


        /* ---------- Stations (Station Truth, stations.js) ---------- */
        // the demo's: three stations, fills worked through the same sums (one E85 that's really about E68)
        let demoLog = null;
        function demoStations() {
            if (demoLog) return demoLog;
            const mem = { readFileSync: () => { throw new Error('none'); }, writeFileSync: () => {} };
            const s = new ST.StationLog(null, { fs: mem }), D = 24 * 3600000, now = Date.now(), M = 60000;
            const PLACES = { Shell: { lat: 48.1371, lon: 11.5754 }, Costco: { lat: 48.1702, lon: 11.6189 }, 'Circle K': { lat: 48.1188, lon: 11.5402 } };
            const mk = (ago, from, to, b, a, brand, n, kind) => {
                const at = now - ago;
                s.reading(b, at - 30 * M);
                const f = s.fill({ at, from, to, pos: PLACES[brand] });
                if (!f.auto || f.kind !== kind) s.set(f.id, { brand, n, kind });     // (a known place picks itself)
                s.drive(ST.DRIVE_MS);
                [5, 6, 7].forEach((m, i) => s.reading(a + (i === 1 ? 0.4 : 0), at + m * M));
            };
            // (each after = the blend the sums give: Shell's E85 is about E72-75, Circle K's about E64-66, Costco's pump fuel E10)
            mk(40 * D, 14, 58, 12, 57.5, 'Shell', 1, 'e85');
            mk(31 * D, 18, 52, 57.5, 26.4, 'Costco', 1, 'pump');
            mk(23 * D, 16, 55, 26.4, 54.5, 'Circle K', 1, 'e85');
            mk(15 * D, 20, 57, 54.5, 67.8, 'Shell', 1, 'e85');
            mk(7 * D, 12, 54, 67.8, 45, 'Shell', 1, 'mixed');
            mk(5 * 3600000, 22, 58, 45, 56.8, 'Circle K', 1, 'e85');
            const pulls = [];
            s.fills.forEach((f, i) => { for (let k = 0; k < 3; k++) pulls.push({ at: f.at + (k + 1) * 3600000, e: f.after ? f.after.e : 50, ign: 11 - (f.brand === 'Circle K' ? 1.6 : 0) + k * 0.1, peaks: { knock: f.brand === 'Circle K' ? 2.2 : 0.4 } }); });
            demoLog = { log: s, pulls, pending: s.fills[0], here: { lat: 48.1190, lon: 11.5405 } };
            return demoLog;
        }
        const STATE = {
            nobefore: 'No prior reading. Open Flex Fuel before refueling.',
            mixed: 'Ethanol content cannot be estimated for mixed fuels.',
            odd: 'Inconsistent readings. Check the fuel level and ethanol content.',
            noafter: 'No stable reading recorded after refueling.',
        };
        function drawStations(cv, t) {
            const bottom = G.pageBottom(cv), isDemo = demo(), D = isDemo ? demoStations() : null;
            const log_ = isDemo ? D.log : stations, f = log_.pending(), u = unit();
            const at = (ms) => { const d = new Date(ms), p2 = (n) => String(n).padStart(2, '0'); return dateLabel(d) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()); };
            const P = G.panel(cv, t, 24, G.TOP, 744, bottom - G.TOP - 8, 'Latest Refueling');
            if (!f) {
                ['Fuel estimates use ethanol readings before and after refueling.',
                    '1. Open Flex Fuel before refueling.',
                    '2. Add at least ' + vol(ST.MIN_ADD) + ' ' + u.name + ' of a single fuel type.',
                    '3. Select the station and fuel type.',
                    '4. Keep Flex Fuel open until the blend stabilizes.',
                    learner.state().lastL === null ? 'Waiting for vehicle fuel level.' : 'No refueling detected.']
                    .forEach((l, i) => cv.text(l, 48, G.TOP + 80 + i * 32, 20, i === 5 ? t.text : t.dim, { literal: true }));
            } else {
                const set = (o) => () => { if (!isDemo) stations.set(f.id, o); return render(); };
                cv.text(at(f.at) + '   ' + vol(f.from) + ' to ' + vol(f.to) + ' ' + u.name + '  (+' + vol(f.to - f.from) + ' ' + u.name + ')', 48, G.TOP + 76, 22, t.text, { font: 'bold', literal: true });
                cv.text(f.before ? 'Before: E' + Math.round(f.before.e) + ' (' + at(f.before.at) + ')' : 'No E% reading from before this fill-up', 48, G.TOP + 108, 19, f.before ? t.dim : t.warn, { literal: true });
                cv.text(f.auto ? 'Previously visited station detected.' : f.pos ? 'New station detected. Select a brand.' : 'GPS unavailable. Select a station.',
                    400, G.TOP + 108, 19, f.auto ? t.ok || t.text : t.dim, { literal: true });
                // the station: brand and number, and what went in
                const bi = Math.max(0, ST.BRANDS.indexOf(f.brand || ''));
                cv.text('STATION', 48, G.TOP + 160, 16, t.dim, { font: 'bold', spacing: 1.5 });
                G.button(cv, t, 48, G.TOP + 172, 56, 48, '<', set({ brand: ST.BRANDS[(bi + ST.BRANDS.length - 1) % ST.BRANDS.length] }), { key: 'st-brand-prev' });
                cv.text(f.brand || 'Select Brand', 192, G.TOP + 205, f.brand ? 26 : 20, f.brand ? t.text : t.warn, { font: 'bold', align: 'center', literal: true });
                G.button(cv, t, 280, G.TOP + 172, 56, 48, '>', set({ brand: f.brand ? ST.BRANDS[(bi + 1) % ST.BRANDS.length] : ST.BRANDS[0] }), { key: 'st-brand-next' });
                G.button(cv, t, 372, G.TOP + 172, 48, 48, '-', set({ n: f.n - 1 }), { key: 'st-n-minus' });
                cv.text('no. ' + f.n, 470, G.TOP + 205, 24, t.text, { align: 'center' });
                G.button(cv, t, 520, G.TOP + 172, 48, 48, '+', set({ n: f.n + 1 }), { key: 'st-n-plus' });
                cv.text('FUEL', 48, G.TOP + 252, 16, t.dim, { font: 'bold', spacing: 1.5 });
                [['e85', 'E85'], ['pump', pumpName()], ['mixed', 'Mixed Fuel']].forEach((k, i) => {
                    G.button(cv, t, 48 + i * 196, G.TOP + 264, 184, 48, k[1], set({ kind: k[0] }), { key: 'st-kind-' + k[0], primary: f.kind === k[0] });
                });
                // the result
                const y = G.TOP + 360;
                if (f.state === 'done') {
                    cv.text('E' + Math.round(f.e), 48, y + 30, 84, t.accent, { font: 'bold' });
                    cv.text('± ' + Math.max(1, Math.round(f.err)) + '%  ·  the ' + (f.kind === 'e85' ? 'E85' : pumpName()) + ' you added', 260, y + 4, 22, t.dim, { literal: true });
                    cv.text('(after: E' + Math.round(f.after.e) + ', ' + at(f.after.at) + ')', 260, y + 34, 18, t.dim, { literal: true });
                } else if (f.state === 'waiting') {
                    const left = Math.max(0, Math.ceil((ST.DRIVE_MS - f.driven) / 60000));
                    cv.text('Analyzing Fuel', 48, y + 10, 40, t.text, { font: 'bold' });
                    cv.text(left > 0 ? 'Estimated time remaining: ' + left + ' min.' : 'Waiting for stable readings.', 48, y + 46, 20, t.dim, { literal: true });
                    cv.text('Keep Flex Fuel open while driving.', 48, y + 74, 20, t.dim, { literal: true });
                } else cv.text(f.state === 'small' ? 'Minimum volume for an estimate: ' + vol(ST.MIN_ADD) + ' ' + u.name : STATE[f.state] || f.why || '', 48, y + 20, 21, t.warn, { literal: true });
                if (!f.brand && f.state !== 'nobefore') cv.text('Select a station to save this refueling.', 48, P.y + P.h - 22, 18, t.warn);
            }
            // every station
            const Q = G.panel(cv, t, 784, G.TOP, 792, bottom - G.TOP - 8, 'Saved Stations');
            const here = isDemo ? D.here : position.fix(60000);
            const list = log_.stations(isDemo ? D.pulls : guard.history, here);
            if (!list.length) { cv.text('Saved stations and estimated ethanol content will appear here.', 808, G.TOP + 90, 20, t.dim); return; }
            ['STATION', 'EST. ETHANOL', 'REFUELS', 'TIMING DELTA'].forEach((h, i) => cv.text(h, [808, 1060, 1230, 1330][i], G.TOP + 76, 15, t.dim, { font: 'bold', spacing: 1.5 }));
            const rows = Math.max(1, Math.floor((Q.y + Q.h - G.TOP - 110) / 62));
            list.slice(0, rows).forEach((s, i) => {
                const y = G.TOP + 118 + i * 62;
                cv.text(s.name, 808, y, 24, t.text, { font: 'bold', literal: true });
                const away = isNum(s.m) ? (s.m <= ST.NEAR_M ? '  ·  here' : s.m < 1000 ? '  ·  ' + s.m + ' m' : '  ·  ' + (s.m / 1000).toFixed(s.m < 10000 ? 1 : 0) + ' km') : '';
                cv.text((s.kind === 'e85' ? 'E85' : s.kind === 'pump' ? pumpName() : 'both') + away, 808, y + 26, 17, isNum(s.m) && s.m <= ST.NEAR_M ? t.accent : t.dim, { literal: true });
                cv.text(isNum(s.e) ? 'E' + Math.round(s.e) : '—', 1060, y, 28, isNum(s.e) && s.kind === 'e85' && s.e < 70 ? t.warn : t.text, { font: 'bold' });
                if (isNum(s.e)) cv.text('±' + Math.max(1, Math.round(s.err)) + (s.measured > 1 ? '  (E' + Math.round(s.lo) + '-' + Math.round(s.hi) + ')' : ''), 1060, y + 26, 16, t.dim, { literal: true });
                cv.text(s.measured + ' / ' + s.fills, 1230, y, 22, t.text);
                cv.text('estimated', 1230, y + 26, 16, t.dim);
                if (s.timing) {
                    const d = s.timing.d;
                    cv.text((d >= 0 ? '+' : '-') + Math.abs(d).toFixed(1) + '°', 1330, y, 24, d <= -1 ? t.warn : t.text, { font: 'bold', literal: true });
                    cv.text(s.timing.pulls + ' pulls · knock ' + s.timing.knock.toFixed(1) + '°', 1330, y + 26, 16, t.dim, { literal: true });
                } else cv.text('—', 1330, y, 24, t.dim);
                // E85 measured: the Refuel page can plan with it
                if (s.kind === 'e85' && isNum(s.e)) {
                    const v = Math.max(50, Math.min(90, Math.round(s.e)));
                    G.button(cv, t, 1468, y - 26, 92, 44, num('e85Share', 85) === v ? 'Applied' : 'Apply', () => { settings.set('e85Share', v); return render(); },
                        { key: 'st-use-' + s.key, primary: num('e85Share', 85) === v });
                }
            });
            cv.text('Timing compares ignition angles on this fuel with other pulls at similar ethanol levels.', 808, Q.y + Q.h - 20, 16, t.dim, { literal: true });
        }


        /* ---------- Readiness (Send Check) ---------- */
        function drawReady(cv, t) {
            const bottom = G.pageBottom(cv), st = sendFeed().state();
            const green = '#2fd27a', col = (lv) => (lv === 'wait' ? t.warn : lv === 'watch' ? t.warn : lv === 'ok' ? green : t.dim);
            const P = G.panel(cv, t, 24, G.TOP, 744, bottom - G.TOP - 8, 'Engine Readiness');
            const word = st.level === 'ready' ? 'READY' : st.level === 'wait' ? 'WAIT' : st.level === 'caution' ? 'CAUTION' : 'NO DATA';
            cv.text(word, 48, G.TOP + 190, 112, st.level === 'ready' ? green : st.level === 'unknown' ? t.dim : t.warn, { font: 'bold' });
            cv.text(st.head || (st.level === 'ready' ? 'All Available Checks Passed' : ''), 52, G.TOP + 240, 24, st.level === 'ready' && !st.head ? t.dim : t.text, { literal: true });
            cv.text('Readiness is based on available vehicle data.', 52, P.y + P.h - 52, 18, t.dim);
            cv.text('Results are advisory and do not guarantee safe engine operation.', 52, P.y + P.h - 26, 18, t.dim);
            // the checks and the lessons: when stopped (the word alone while driving)
            const Q = G.panel(cv, t, 784, G.TOP, 792, bottom - G.TOP - 8, 'Readiness Checks');
            if (parked.moving()) { cv.text('Check details and pull history are available when stationary.', 808, G.TOP + 120, 22, t.dim); return; }
            st.gates.forEach((g, i) => {
                const y = G.TOP + 80 + i * 34;
                cv.roundRect(808, y - 14, 14, 14, 7, col(g.level));
                cv.text(g.label, 836, y, 22, g.level === 'unknown' ? t.dim : t.text, { literal: true });
                cv.text(g.value, 1100, y, 22, col(g.level), { font: 'bold', literal: true });
                if (g.why && g.level !== 'ok') cv.text(g.why, 1250, y, 16, t.dim, { literal: true });
            });
            const L = SC.lessons(demo() ? demoLessonPulls() : guard.history), y0 = G.TOP + 80 + st.gates.length * 34 + 10;
            cv.text('HISTORICAL ANALYSIS', 808, y0, 15, t.dim, { font: 'bold', spacing: 1.5 });
            if (!L.rows.length) {
                cv.text(L.n < SC.LESSON_MIN ? 'Recorded ' + L.n + ' of ' + SC.LESSON_MIN + ' pulls for analysis' : 'No recorded pulls with failed checks.', 808, y0 + 32, 19, t.dim, { literal: true });
                return;
            }
            const pct = (x) => (x.n ? Math.round(x.bad / x.n * 100) + '%' : '—');
            L.rows.slice(0, Math.max(1, Math.floor((Q.y + Q.h - y0 - 14) / 28))).forEach((r, i) => {
                cv.text(r.fail + ' · WATCH or STOP in ' + pct(r.off) + ' of pulls vs. ' + pct(r.on) + ' when passed',
                    808, y0 + 30 + i * 28, 18, r.off.n && r.off.bad / r.off.n > (r.on.n ? r.on.bad / r.on.n : 0) + 0.25 ? t.warn : t.text, { literal: true });
            });
        }
        // the demo's lessons: pulls with hot oil mostly clean, the ones made with the blend settling often not
        function demoLessonPulls() {
            const ps = [];
            for (let i = 0; i < 14; i++) {
                const settling = i % 4 === 0, cold = i % 5 === 1;
                ps.push({ level: settling ? (i % 8 === 0 ? 'stop' : 'watch') : cold ? (i % 2 ? 'watch' : 'ok') : 'ok',
                    ctx: { oil: cold ? 'wait' : 'ok', coolant: 'ok', blend: settling ? 'wait' : 'ok', intake: i === 6 ? 'watch' : 'ok', pull: 'ok', tyres: 'ok', target: 'ok' } });
            }
            return ps;
        }

        /* ---------- frame ---------- */
        let page = 0;
        // Scroll the candidate list inside Source.
        let findScroll = 0, findBox = { h: 0, total: 0 };
        if (ctx.onScroll) ctx.onScroll((dy) => {
            if (page !== PG_SRC || !calibration) return false;
            const max = Math.max(0, findBox.total - findBox.h), was = findScroll;
            findScroll = Math.max(0, Math.min(max, findScroll + dy));
            if (findScroll !== was) redraw();
            return findScroll !== was;
        });
        async function render() {
            const t = ctx.theme();
            const cv = ctx.canvas(W, H).clear(t.bg);
            if (page === PG_E) drawEthanol(cv, t);
            else if (page === PG_FILL) drawFill(cv, t);
            else if (page === PG_HIST) drawHistory(cv, t);
            else if (page === PG_PULL) drawPulls(cv, t);
            else if (page === PG_ST) drawStations(cv, t);
            else if (page === PG_READY) drawReady(cv, t);
            else drawSource(cv, t);
            G.frame(cv, t, TABS, page, [demo() && { text: 'DEMO' }]);
            await ui.image('MAIN_GFX', cv);
        }
        function redraw() { if (shown) render().catch((e) => log.error('render', e)); }

        let lastDraw = 0;
        ctx.loop('MAIN', 4, () => {
            show(true);
            if (Date.now() - lastDraw < 1000) return Promise.resolve();      // the values change every few seconds
            lastDraw = Date.now();
            return render();
        }, { maxFps: 10 });
        const navigate = i => { calibration = null; page = i; return render(); };
        ui.onClick('BTN_PAGE', () => navigate((page + 1) % TABS.length));
        ui.onClick('BTN_PROBE', () => { checkAgain(); });
        ctx.onTab(navigate);
        if (ctx.onLayout) ctx.onLayout(redraw);
        if (ui.isVisible && ui.isVisible('MAIN')) show(true);
        await render();
        log.info('Flex Fuel ready');
    },
});
