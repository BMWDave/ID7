'use strict';
// SPDX-License-Identifier: MIT
const { EthanolReader, SOURCES } = require('./ethanol');
const { Bm3Finder, markerRom, MARKER_SIZE } = require('./bm3find');
const { MARKER } = require('./bm3_blocks');

// One session per connection/selection. Never carry a sample or detected ROM across sessions.
class FuelSources {
    constructor({ mode, mhd, read, ram, savedRom, enabled, interval }) {
        this.mode = mode;
        this.mhd = mhd;
        this.ram = ram;
        this.savedRom = savedRom;
        this.enabled = enabled;
        this.interval = interval;
        this.route = mode === 'auto' ? 'detect' : mode;
        this.reader = new EthanolReader(s => enabled() ? read(s) : Promise.resolve(undefined));
        this.note = '';
        this.sample = null;
        this.retryAt = 0;
    }

    current() {
        if (!this.enabled()) return null;
        if (this.route === 'MHD') return this.mhd.current();
        const r = this.sample;
        return r && Date.now() - r.at <= this.interval() * 1000 + 3500 ? r : null;
    }

    async poll() {
        if (!this.enabled() || this.mode === 'manual') return;
        if (this.retryAt && Date.now() >= this.retryAt) {
            this.route = 'detect';
            this.mhd.reset();
            this.sample = null;
            this.retryAt = 0;
        }
        if (this.route === 'detect' || this.route === 'MHD') {
            await this.mhd.poll();
            if (!this.enabled() || this.route === 'MHD') return;
            const p = this.mhd.poller;
            // A recognized MHD tune owns the reading, even when unsupported or temporarily silent.
            if (p.mhd) { this.route = 'MHD'; return; }
            if (p.state !== 'no-mhd' && p.state !== 'error') return;
            this.route = 'identifyBM3';
        }
        if (this.route === 'identifyBM3' || this.route === 'RAM') {
            // Probe independently so a changed build cannot inherit the finder's old address.
            const probe = new Bm3Finder(s => this.reader.read(Object.assign({ ram: true }, s)));
            let rom = null;
            try { rom = markerRom(await probe.bytes(MARKER, MARKER_SIZE)); }
            catch (e) { this.note = e.message; }
            if (!this.enabled()) return;
            if (rom || this.mode === 'RAM') {
                this.rom = rom;
                this.route = 'bm3';
                if (!rom) this.note = 'No bootmod3 marker. Check the connection and try again.';
                else if (!this.ram) this.note = 'bootmod3 ' + rom + ' detected. Open Source to calibrate.';
                else if (this.savedRom && this.savedRom !== rom) this.note = 'bootmod3 build changed. Recalibrate in Source.';
                else if (!this.savedRom && this.mode === 'auto') this.note = 'Unverified channel. Select bootmod3 to use a configured address.';
                else this.note = '';
                this.reader.setSources(this.ram ? [this.ram] : []);
            } else {
                this.route = 'generic';
                this.note = '';
            }
        }
        if (this.route === 'bm3' && this.note) return;
        const sources = this.route === 'bm3' ? [this.ram] :
            SOURCES.filter(s => this.route === 'generic' || this.route === s.key);
        const valid = [];
        this.sample = null;
        this.reader.using = null;
        for (const s of sources) {
            const r = await this.reader.tryOne(s);
            if (!this.enabled()) return;
            if (r && r.state === 'ok') valid.push({ value: r.value, source: s.key, at: r.at });
        }
        // Generic zero can mean an unpopulated PID. Never average contradictory measurements.
        const auto = this.route === 'generic';
        const candidates = auto ? valid.filter(r => r.value > 0) : valid;
        this.conflict = candidates.length > 1 && Math.abs(candidates[0].value - candidates[1].value) > 1;
        this.sample = this.conflict ? null : candidates[0] || null;
        this.reader.using = this.sample && this.sample.source;
        if (auto && !this.sample && !this.retryAt) this.retryAt = Date.now() + 30000;
        if (this.sample) this.retryAt = 0;
    }
}
module.exports = { FuelSources };
