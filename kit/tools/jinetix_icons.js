'use strict';
const { Canvas } = require('../runtime/canvas');

// Shared 140 px launcher tile. Keep the lower signature clear of the app symbol.
function tile(draw) {
    const c = new Canvas(140, 140);
    c.card(3, 3, 134, 134, 31, [[0, '#98aabd'], [0.46, '#435166'], [1, '#273141']]);
    c.card(5, 5, 130, 130, 29, [[0, '#283647'], [0.55, '#101925'], [1, '#070c14']]);
    draw(c);
    ['#62ccff', '#3665ec', '#ff4059'].forEach((color, i) => {
        const x = 50 + i * 13;
        c.fill([[x + 4, 115], [x + 14, 115], [x + 10, 123], [x, 123]], color);
    });
    return c;
}

// Draw FLEX on a shared baseline, then apply the same rake to all four letters.
function flexFuel(c) {
    const letter = (x, points, color = '#f5f9ff') =>
        c.fill(points.map(([u, v]) => [13 + x + u + (34 - v) * 0.32, 48 + v]), color);
    letter(0, [[0, 0], [23, 0], [23, 8], [9, 8], [9, 14], [21, 14],
        [21, 22], [9, 22], [9, 34], [0, 34]]);
    letter(26, [[0, 0], [9, 0], [9, 26], [21, 26], [21, 34], [0, 34]]);
    letter(50, [[0, 0], [23, 0], [23, 8], [9, 8], [9, 13], [21, 13],
        [21, 21], [9, 21], [9, 26], [23, 26], [23, 34], [0, 34]], '#ffd34e');
    letter(76, [[0, 0], [10, 0], [14, 9], [19, 0], [29, 0], [19, 17],
        [29, 34], [19, 34], [14, 25], [9, 34], [0, 34], [9, 17]], '#60caff');
}

function clusterPlus(c) {
    c.arc(67, 74, 40, 49, -125, 125, '#f5f9ff', { round:true });
    c.line(67, 74, 87, 48, 7, '#60caff');
    c.circle(67, 74, 7, '#f5f9ff');
    c.fillRect(89, 75, 8, 30, '#60caff');
    c.fillRect(78, 86, 30, 8, '#60caff');
}

module.exports = { 'jinetix-cluster-plus': () => tile(clusterPlus), 'jinetix-flex-fuel': () => tile(flexFuel) };
