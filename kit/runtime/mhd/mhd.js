'use strict';
// SPDX-License-Identifier: MIT
const { Poller } = require('./poller');
const { DME } = require('./protocol');

// Run setup immediately, then use Flex Fuel's existing screen timer for samples.
// A new poller invalidates any replies still in flight from an earlier session.
class MhdReader {
    constructor(link, transport, enabled, interval, log) {
        this.link = link;
        this.transport = transport;
        this.enabled = enabled;
        this.interval = interval;
        this.log = log;
        this.reset();
    }
    reset() {
        const p = new Poller({
            log: this.log, config: { fuelPollMs: 0 },
            physical: (sid, data, ms, accept) => this.link.queue(() => {
                if (this.poller !== p || !this.enabled() || !this.link.available) return Promise.resolve(null);
                return this.transport.physical(DME, sid, data, ms, accept, { hardTimeoutMs: ms * 3 });
            })
        });
        this.poller = p;
    }
    async poll(identifyOnly = false) {
        if (!this.link.available) { this.reset(); return; }
        const p = this.poller;
        for (let i = 0; i < 5 && this.poller === p && this.enabled() && this.link.available; i++) {
            if (p.nextAt > Date.now() || (identifyOnly && p.profile)) break;
            const reading = p.state === 'reading';
            await p.step();
            if (reading || !['identifying', 'defining', 'reading'].includes(p.state)) break;
        }
    }
    current() {
        const p = this.poller;
        if (!this.link.available || p.state !== 'reading' || p.misses || p.can == null ||
            Date.now() - p.lastGood > this.interval() * 1000 + 3500) return null;
        return { source: 'MHD', value: p.can, active: p.active, at: p.lastGood };
    }
    status() {
        const p = this.poller;
        if (!this.link.available) return 'Waiting for diagnostic link';
        if (p.state === 'reading' && !this.current()) return 'Waiting for valid CAN data';
        return p.state === 'no-link' ? 'Checking MHD' : p.state;
    }
}
module.exports = { MhdReader };
