(() => {
    'use strict';

    const COLS = 13, ROWS = 11, T = 60;
    const EMPTY = 0, WALL = 1, BRICK = 2;
    const ITEM_ICON = { bomb: '💣', fire: '🔥', speed: '👟', life: '❤️', kick: '🦶', remote: '📡', shield: '🛡️', pass: '👻', freeze: '❄️', coin: '🪙', pierce: '🗡️', mystery: '❓' };
    const ITEM_LABEL = { bomb: 'BOMB+', fire: 'FIRE+', speed: 'SPEED+', life: '1UP', kick: 'KICK', remote: 'REMOTE', shield: 'SHIELD', pass: 'BOMB PASS', freeze: 'FREEZE!', coin: '+100', pierce: 'PIERCE', mystery: '?' };
    const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
    const FUSE = 2.4, BLAST = 0.5;

    const canvas = document.getElementById('game');
    const ctx = canvas.getContext('2d');
    const $ = id => document.getElementById(id);
    const overlay = $('overlay');

    let grid, bombs, flames, items, enemies, player, exit, particles = [];
    let level = 1, lives = 3, score = 0, state = 'menu', stateTimer = 0;
    let timeLeft = 0, shake = 0, hurryUp = false, floaters = [], combo = 0, comboTimer = 0, theme = -1, freezeT = 0, portals = [];
    let barrels = new Set(), debris = [], rings = [], toasts = [], corpses = [], confetti = [], flash = 0;
    let curse = null, curseT = 0, stats = null, introT = 0, ambient = [], trail = [];
    const newStats = () => ({ kills: 0, bricks: 0, coins: 0, bestCombo: 0, bosses: 0 });
    const STAGE_TIME = 180;
    const held = [];
    const store = {
        get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
        set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
    };
    const CONFIG = window.NQBOMB || {};
    let best = Math.max(+store.get('nqbomb.best', 0), CONFIG.best || 0);
    function submitScore() {
        if (!CONFIG.scoreUrl || score <= 0) return;
        const token = document.querySelector('meta[name="csrf-token"]')?.content;
        fetch(CONFIG.scoreUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-CSRF-TOKEN': token },
            body: JSON.stringify({ score, level }),
        }).catch(() => { /* offline: ignore */ });
    }
    let muted = store.get('nqbomb.muted', '0') === '1';

    // ---------- sound (synthesised, no assets) ----------
    let actx;
    function tone(freq, dur, type = 'square', vol = 0.15, slide = 0) {
        if (muted) return;
        try {
            actx = actx || new (window.AudioContext || window.webkitAudioContext)();
            const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
            o.type = type; o.frequency.setValueAtTime(freq, t);
            if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
            g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
            o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur);
        } catch { /* audio unavailable */ }
    }
    function noise(dur, vol = 0.3) {
        if (muted) return;
        try {
            actx = actx || new (window.AudioContext || window.webkitAudioContext)();
            const len = actx.sampleRate * dur, buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
            for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
            const s = actx.createBufferSource(), g = actx.createGain();
            s.buffer = buf; g.gain.value = vol; s.connect(g).connect(actx.destination); s.start();
        } catch { /* audio unavailable */ }
    }
    const sfx = {
        place: () => tone(220, 0.08, 'square', 0.1),
        boom: () => { noise(0.45, 0.35); tone(90, 0.4, 'sine', 0.3, -60); },
        pickup: () => { tone(660, 0.08); setTimeout(() => tone(990, 0.12), 70); },
        kill: (n = 1) => tone(500 + (n - 1) * 150, 0.2, 'sawtooth', 0.1, -400),
        die: () => tone(400, 0.9, 'triangle', 0.2, -350),
        clear: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.15, 'square', 0.12), i * 110)),
        kick: () => tone(160, 0.12, 'triangle', 0.2, 200),
        shield: () => { tone(300, 0.3, 'sine', 0.2, 600); noise(0.2, 0.15); },
        warp: () => tone(300, 0.25, 'sine', 0.15, 900),
        hurry: () => [880, 660, 880, 660].forEach((f, i) => setTimeout(() => tone(f, 0.1), i * 120)),
    };

    function burst(x, y, color, n = 8, spd = 4) {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, v = (0.4 + Math.random()) * spd;
            particles.push({ x: x + 0.5, y: y + 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0.6 + Math.random() * 0.4, color });
        }
    }

    // ---------- helpers ----------
    const key = (x, y) => y * COLS + x;
    const inside = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
    const bombAt = (x, y) => bombs.find(b => b.x === x && b.y === y);
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

    function walkable(x, y, forEnemy, ghost, bombPass) {
        if (!inside(x, y)) return false;
        const cell = grid[key(x, y)];
        if (cell === WALL || (cell === BRICK && !ghost)) return false;
        if (bombAt(x, y) && !bombPass) return false;
        if (forEnemy && flames.some(f => f.x === x && f.y === y)) return false;
        return true;
    }

    // Grid mover: tx/ty is target tile, px/py is current pixel-ish tile position (float)
    function makeMover(x, y, speed) {
        return { x, y, px: x, py: y, tx: x, ty: y, speed, dir: 'down', moving: false };
    }

    function stepMover(m, dt) {
        if (!m.moving) return true;
        const dx = m.tx - m.px, dy = m.ty - m.py;
        const dist = Math.abs(dx) + Math.abs(dy);
        const step = m.speed * dt;
        if (step >= dist) {
            m.px = m.tx; m.py = m.ty; m.x = m.tx; m.y = m.ty; m.moving = false;
            return true;
        }
        m.px += Math.sign(dx) * step;
        m.py += Math.sign(dy) * step;
        // logical tile = the one we're mostly in
        m.x = Math.round(m.px); m.y = Math.round(m.py);
        return false;
    }

    function tryMove(m, dir, forEnemy) {
        const [dx, dy] = DIRS[dir];
        m.dir = dir;
        if (!walkable(m.tx + dx, m.ty + dy, forEnemy, m.ghost, m.bombPass)) return false;
        m.tx += dx; m.ty += dy; m.moving = true;
        return true;
    }

    // ---------- level ----------
    let dailySeed = null;
    /** Seeded PRNG so every player gets the same Daily Challenge layout. */
    function mulberry32(a) {
        return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    }
    function todaySeed() {
        const d = new Date().toISOString().slice(0, 10);
        let h = 2166136261; for (const c of d) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
        return h >>> 0;
    }
    function buildLevel() {
        if (dailySeed === null) return generateLevel();
        const random = Math.random;
        Math.random = mulberry32(dailySeed + level * 7919);
        try { generateLevel(); } finally { Math.random = random; }
    }
    function generateLevel() {
        grid = new Array(COLS * ROWS).fill(EMPTY);
        bombs = []; flames = []; items = new Map(); enemies = [];
        for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
            if (x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1 || (x % 2 === 0 && y % 2 === 0)) grid[key(x, y)] = WALL;
        }
        const safe = (x, y) => x + y < 4; // player start corner
        const open = [];
        for (let y = 1; y < ROWS - 1; y++) for (let x = 1; x < COLS - 1; x++) {
            if (grid[key(x, y)] !== EMPTY || safe(x, y)) continue;
            if (Math.random() < 0.55 + Math.min(level, 6) * 0.02) grid[key(x, y)] = BRICK; else open.push([x, y]);
        }
        const bricks = shuffle(grid.map((v, i) => v === BRICK ? i : -1).filter(i => i >= 0));
        exit = { i: bricks.pop(), open: false };
        const pool = ['bomb', 'bomb', 'fire', 'fire', 'speed'];
        if (level % 3 === 0) pool.push('life');
        if (level >= 2) pool.push('kick');
        if (level % 2 === 0) pool.push('shield');
        if (level >= 3 && level % 3 !== 1) pool.push('remote');
        if (level >= 4 && level % 2 === 1) pool.push('pass');
        if (level >= 2) pool.push('freeze');
        if (level >= 5 && level % 2 === 0) pool.push('pierce');
        if (level >= 3) pool.push('mystery');
        pool.forEach(t => { if (bricks.length) items.set(bricks.pop(), { type: t, shown: false }); });
        barrels = new Set(level >= 2 ? bricks.splice(0, Math.min(2 + (level >> 1), 7)) : []);

        const p = player;
        player = makeMover(1, 1, p ? p.baseSpeed : 4);
        player.baseSpeed = player.speed;
        player.maxBombs = p ? p.maxBombs : 1;
        player.fire = p ? p.fire : 2;
        player.invuln = 2;
        player.kick = !!p?.kick; player.remote = !!p?.remote; player.bombPass = !!p?.bombPass; player.pierce = !!p?.pierce; player.shield = false;
        curse = null; curseT = 0;
        const nextTheme = Math.floor((level - 1) / 4) % THEMES.length;
        if (nextTheme !== theme) { theme = nextTheme; TILES = buildTiles(THEMES[theme]); }

        portals = [];
        if (level >= 6) {
            const spots = shuffle(open.filter(([x, y]) => x + y > 4));
            const a = spots.pop(), b = spots.find(([x, y]) => Math.abs(x - a[0]) + Math.abs(y - a[1]) >= 8);
            if (a && b) { portals = [key(a[0], a[1]), key(b[0], b[1])]; open.splice(0, open.length, ...open.filter(([x, y]) => !portals.includes(key(x, y)))); }
        }
        const far = shuffle(open.filter(([x, y]) => x + y > 7));
        const bossLevel = level % 5 === 0;
        if (bossLevel) {
            const spot = far.sort((a, b) => (b[0] + b[1]) - (a[0] + a[1])).shift();
            if (spot) spawnEnemy(spot[0], spot[1], 'boss');
            shuffle(far);
        }
        const count = bossLevel ? 3 : Math.min(3 + level, 10);
        for (let i = 0; i < count && far.length; i++) {
            const [x, y] = far.pop();
            const roll = Math.random();
            spawnEnemy(x, y, level >= 3 && roll < 0.2 ? 'ghost' : level >= 4 && roll < 0.35 ? 'splitter' : null);
        }
        particles = []; floaters = []; introT = 2; trail = [];
        ambient = Array.from({ length: 40 }, () => spawnAmbient(true)); timeLeft = STAGE_TIME; hurryUp = false; combo = 0; freezeT = 0;
        if (level % 5 === 0) floatText(6, 5, 'BOSS STAGE!', '#ff5a4f');
        hud();
    }

    function spawnEnemy(x, y, kind) {
        const smart = kind === 'fast' || (!kind && Math.random() < Math.min(0.15 * (level - 1), 0.6));
        const ghost = kind === 'ghost';
        if (kind === 'boss') {
            const e = makeMover(x, y, 1.8 + level * 0.05);
            e.smart = true; e.ghost = false; e.boss = true; e.hue = 330; e.hurt = 0;
            e.hp = e.maxHp = 3 + Math.floor(level / 5);
            e.points = 1000 * Math.floor(level / 5);
            enemies.push(e); return;
        }
        if (kind === 'splitter' || kind === 'mini') {
            const e = makeMover(x, y, kind === 'mini' ? 3.4 : 2.2);
            e.smart = false; e.ghost = false; e.splitter = kind === 'splitter'; e.mini = kind === 'mini';
            e.hue = 140; e.points = kind === 'mini' ? 150 : 250;
            enemies.push(e); return e;
        }
        const speed = ghost ? 1.6 : kind === 'fast' ? 4 : (smart ? 2.6 : 2) + level * 0.15;
        const e = makeMover(x, y, speed);
        e.smart = smart; e.ghost = ghost;
        e.hue = ghost ? 200 : kind === 'fast' ? 50 : smart ? 300 : 10;
        e.points = ghost ? 300 : kind === 'fast' ? 400 : smart ? 200 : 100;
        enemies.push(e);
    }

    // ---------- bombs & fire ----------
    function placeBomb() {
        const x = player.x, y = player.y;
        if (bombs.filter(bb => !bb.barrel).length >= player.maxBombs || bombAt(x, y)) return;
        bombs.push({ born: performance.now(), x, y, t: FUSE, range: player.fire, remote: player.remote, pierce: player.pierce, slide: null, slideT: 0 });
        sfx.place();
    }

    function explode(b) {
        bombs.splice(bombs.indexOf(b), 1);
        sfx.boom(); shake = Math.min(12, shake + 6);
        rings.push({ x: b.x, y: b.y, t: 0.45, r: b.range });
        flash = Math.min(0.35, flash + 0.12 + b.range * 0.015);
        burst(b.x, b.y, '#ffd76a', 14, 5);
        addFlame(b.x, b.y);
        for (const [dx, dy] of Object.values(DIRS)) {
            for (let r = 1; r <= b.range; r++) {
                const x = b.x + dx * r, y = b.y + dy * r, i = key(x, y);
                if (grid[i] === WALL) break;
                if (grid[i] === BRICK) {
                    grid[i] = EMPTY; score += 10;
                    burst(x, y, '#a0522d', 10, 3);
                    if (items.has(i)) items.get(i).shown = true;
                    else if (i !== exit.i && Math.random() < 0.12) items.set(i, { type: 'coin', shown: true, fresh: true });
                    if (exit.i === i) exit.open = true;
                    addFlame(x, y); stats.bricks++; shatter(x, y);
                    if (barrels.delete(i)) {
                        bombs.push({ x, y, t: 0.15, range: 2, barrel: true, slide: null, slideT: 0 });
                        floatText(x, y, 'KABOOM!', '#ff7a3d');
                        if (enemies.some(e => Math.abs(e.x - x) + Math.abs(e.y - y) <= 2)) achieve('barrel');
                    }
                    if (b.pierce) continue;
                    break;
                }
                // flames destroy uncovered power-ups
                if (items.has(i) && items.get(i).shown && !items.get(i).fresh) items.delete(i);
                addFlame(x, y);
                const other = bombAt(x, y);
                if (other) { other.t = Math.min(other.t, 0.05); break; }
            }
        }
    }

    function addFlame(x, y) { flames.push({ x, y, t: BLAST }); }

    function detonate() {
        const b = bombs.find(bb => bb.remote);
        if (b) b.t = 0;
    }

    const KICK_SPEED = 9; // tiles per second
    function kick(b, dir) { b.slide = DIRS[dir]; b.slideT = 0; sfx.kick(); }
    function slideBomb(b, dt) {
        if (!b.slide) return;
        b.slideT += dt * KICK_SPEED;
        while (b.slideT >= 1 && b.slide) {
            const nx = b.x + b.slide[0], ny = b.y + b.slide[1];
            const blocked = !walkable(nx, ny, false) || enemies.some(e => e.x === nx && e.y === ny) || (player.x === nx && player.y === ny);
            if (blocked) { b.slide = null; b.slideT = 0; break; }
            b.x = nx; b.y = ny; b.slideT -= 1;
        }
    }

    /** Ambient weather particle for the current world (pollen, sand, snow, embers). */
    function spawnAmbient(anywhere) {
        const w = canvas.width, h = canvas.height, k = Math.max(0, theme);
        const p = { x: Math.random() * w, y: anywhere ? Math.random() * h : (k === 3 ? h + 5 : -5), r: 1 + Math.random() * 2.5, ph: Math.random() * 7 };
        p.vx = [8, 45, -10, 5][k] * (0.5 + Math.random()); p.vy = [12, 6, 35, -30][k] * (0.6 + Math.random() * 0.8);
        p.color = ['255,250,200', '240,210,150', '255,255,255', '255,140,40'][k];
        return p;
    }

    // ---------- achievements (saved per browser) ----------
    const ACHIEVEMENTS = {
        first: 'First Blood', combo3: 'Triple Threat', combo5: 'Chain Master', boss: 'Giant Slayer',
        demolition: 'Wrecking Crew', coins10: 'Treasure Hunter', level10: 'Veteran', gamble: 'Feeling Lucky', barrel: 'Powder Keg', daily: 'Daily Grinder',
    };
    let unlocked = new Set(); try { unlocked = new Set(JSON.parse(store.get('nqbomb.ach', '[]'))); } catch { /* ignore */ }
    function achieve(id) {
        if (unlocked.has(id)) return;
        unlocked.add(id); store.set('nqbomb.ach', JSON.stringify([...unlocked]));
        toasts.push({ text: ACHIEVEMENTS[id], t: 3 });
        [784, 988, 1318].forEach((f, n) => setTimeout(() => tone(f, 0.12, 'triangle', 0.12), n * 90));
    }
    /** Brick shards that tumble and fall with gravity. */
    function shatter(x, y) {
        const c = THEMES[Math.max(0, theme)].brick;
        for (let n = 0; n < 7; n++) {
            debris.push({ x: x + 0.5, y: y + 0.5, vx: (Math.random() - 0.5) * 5, vy: -2 - Math.random() * 3, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 14, s: 5 + Math.random() * 7, t: 0.9, color: `rgb(${c.map(v => v * (0.7 + Math.random() * 0.4) | 0)})` });
        }
    }

    /** Mystery box: usually a reward, sometimes a short curse. */
    function mystery() {
        const roll = Math.random();
        const say = (t, c) => floatText(player.x, player.y - 0.5, t, c);
        if (roll < 0.2) { score += 1000; say('JACKPOT +1000', '#ffd76a'); }
        else if (roll < 0.4) { player.maxBombs = Math.min(8, player.maxBombs + 1); player.fire = Math.min(8, player.fire + 1); say('BOMB+ FIRE+', '#9ff59f'); }
        else if (roll < 0.55) { freezeT = 5; say('FREEZE!', '#8fd8ff'); }
        else if (roll < 0.65) { lives++; say('1UP', '#ff8fa3'); }
        else if (roll < 0.83) { curse = 'reverse'; curseT = 6; say('REVERSED!', '#ff5a4f'); sfx.die(); }
        else { curse = 'slow'; curseT = 8; player.speed = 2.5; say('SLOWED!', '#ff5a4f'); sfx.die(); }
    }

    function floatText(x, y, text, color = '#ffd76a') {
        floaters.push({ x: x + 0.5, y: y + 0.3, text, color, t: 1.1 });
    }

    // ---------- enemy AI ----------
    function enemyThink(e) {
        const options = Object.keys(DIRS).filter(d => walkable(e.x + DIRS[d][0], e.y + DIRS[d][1], true));
        if (!options.length) return;
        let dir;
        if (e.smart && Math.random() < 0.7) {
            options.sort((a, b) => distTo(e, a) - distTo(e, b));
            dir = options[0];
        } else {
            const forward = options.includes(e.dir) && Math.random() < 0.75;
            dir = forward ? e.dir : options[Math.random() * options.length | 0];
        }
        tryMove(e, dir, true);
    }
    const distTo = (e, d) => Math.abs(e.x + DIRS[d][0] - player.x) + Math.abs(e.y + DIRS[d][1] - player.y);

    // ---------- game flow ----------
    function hud() {
        $('level').textContent = level; $('lives').textContent = lives; $('score').textContent = score;
        $('bombs').textContent = player ? player.maxBombs : 1; $('fire').textContent = player ? player.fire : 2;
        const t = Math.max(0, Math.ceil(timeLeft));
        $('time').textContent = `${t / 60 | 0}:${String(t % 60).padStart(2, '0')}`;
        $('time').classList.toggle('warn', t <= 30);
        if (score > best) { best = score; store.set('nqbomb.best', best); }
        $('best').textContent = best;
        $('mute').textContent = muted ? '🔇' : '🔊';
        const powers = $('powers');
        if (powers && player) {
            powers.textContent = [player.kick && ITEM_ICON.kick, player.remote && ITEM_ICON.remote, player.shield && ITEM_ICON.shield, player.bombPass && ITEM_ICON.pass, player.pierce && ITEM_ICON.pierce, curse && '☠️'].filter(Boolean).join(' ') || '–';
        }
    }

    function showOverlay(title, text, btn) {
        $('overlay-title').textContent = title; $('overlay-text').textContent = text; $('start').textContent = btn;
        overlay.classList.remove('hidden');
    }

    function start(daily = false) {
        if (state === 'menu' || state === 'over') {
            dailySeed = daily === true ? todaySeed() : null;
            if (dailySeed !== null) achieve('daily');
            level = 1; lives = 3; score = 0; player = null; stats = newStats();
            buildLevel(); state = 'play';
        } else if (state === 'paused') state = 'play';
        overlay.classList.add('hidden');
    }

    function die() {
        if (state !== 'play' || player.invuln > 0) return;
        if (player.shield) {
            player.shield = false; player.invuln = 2; sfx.shield(); shake = 8;
            burst(player.px, player.py, '#7fe3ff', 18, 5); floatText(player.px, player.py, 'SHIELD!', '#7fe3ff');
            return;
        }
        state = 'dying'; stateTimer = 1.4; lives--;
        sfx.die(); burst(player.x, player.y, '#2b7bd6', 16, 4);
        hud();
    }

    function update(dt) {
        shake = Math.max(0, shake - dt * 40);
        introT = Math.max(0, introT - dt);
        flash = Math.max(0, flash - dt * 1.6);
        for (const c of corpses) c.t -= dt;
        corpses = corpses.filter(c => c.t > 0);
        for (const c of confetti) { c.x += c.vx * dt; c.y += c.vy * dt; c.vy += 9 * dt; c.vx *= 0.98; c.rot += c.vr * dt; c.t -= dt; }
        confetti = confetti.filter(c => c.t > 0);
        for (const d of debris) { d.x += d.vx * dt; d.y += d.vy * dt; d.vy += 14 * dt; d.rot += d.vr * dt; d.t -= dt; }
        debris = debris.filter(d => d.t > 0);
        for (const g of rings) g.t -= dt;
        rings = rings.filter(g => g.t > 0);
        for (const q of toasts) q.t -= dt;
        toasts = toasts.filter(q => q.t > 0);
        if (player && state === 'play' && player.moving && Math.random() < dt * 10) {
            particles.push({ x: player.px + 0.5, y: player.py + 0.9, vx: (Math.random() - 0.5) * 0.8, vy: -0.4, t: 0.35, color: 'rgba(230,220,200,.5)' });
        }
        for (let n = 0; n < ambient.length; n++) {
            const a = ambient[n]; a.x += a.vx * dt; a.y += a.vy * dt; a.ph += dt * 2;
            if (a.y > canvas.height + 10 || a.y < -10 || a.x > canvas.width + 10 || a.x < -10) ambient[n] = spawnAmbient(false);
        }
        if (player && state === 'play' && player.moving && player.baseSpeed >= 5.5) trail.push({ x: player.px, y: player.py, t: 0.25 });
        for (const t of trail) t.t -= dt;
        trail = trail.filter(t => t.t > 0);
        for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92; p.t -= dt; }
        particles = particles.filter(p => p.t > 0);
        for (const f of floaters) { f.y -= dt * 0.9; f.t -= dt; }
        floaters = floaters.filter(f => f.t > 0);
        if (state === 'dying') {
            stateTimer -= dt;
            if (stateTimer <= 0) {
                if (lives <= 0) { state = 'over'; submitScore(); showOverlay(dailySeed !== null ? 'Daily Over' : 'Game Over', `Score ${score} · Level ${level} · ${stats.kills} kills · ${stats.bricks} bricks · ${stats.coins} coins · best combo x${stats.bestCombo}${stats.bosses ? ` · ${stats.bosses} boss${stats.bosses > 1 ? 'es' : ''}` : ''}`, 'Play again'); }
                else {
                    player.maxBombs = Math.max(1, player.maxBombs - 1);
                    player.fire = Math.max(2, player.fire - 1);
                    player.kick = player.remote = player.bombPass = player.pierce = false;
                    buildLevel(); state = 'play';
                }
            }
            return;
        }
        if (state === 'clear') {
            stateTimer -= dt;
            if (stateTimer <= 0) { level++; score += 500; buildLevel(); state = 'play'; }
            return;
        }
        if (state !== 'play') return;

        player.invuln = Math.max(0, player.invuln - dt);

        // stage timer: when it runs out, fast hunters pour in from the corners
        timeLeft -= dt;
        if (timeLeft <= 0 && !hurryUp) {
            hurryUp = true; sfx.hurry();
            [[COLS - 2, ROWS - 2], [COLS - 2, 1], [1, ROWS - 2]].forEach(([x, y]) => {
                if (grid[key(x, y)] === BRICK) grid[key(x, y)] = EMPTY;
                spawnEnemy(x, y, 'fast');
            });
        }

        // player
        if (stepMover(player, dt)) {
            const REV = { up: 'down', down: 'up', left: 'right', right: 'left' };
            const dir = curse === 'reverse' ? REV[held[held.length - 1]] : held[held.length - 1];
            if (dir && !tryMove(player, dir, false)) {
                player.dir = dir;
                const [dx, dy] = DIRS[dir], b = bombAt(player.x + dx, player.y + dy);
                if (b && player.kick && !b.slide) kick(b, dir);
            }
        }

        const here = key(player.x, player.y);
        if (player.warpLock !== undefined && player.warpLock !== here) player.warpLock = undefined; // stepped off
        if (!player.moving && player.warpLock === undefined && portals.includes(here)) {
            const to = portals[1 - portals.indexOf(here)];
            burst(player.x, player.y, '#b48cff', 12, 4);
            player.x = player.tx = player.px = to % COLS; player.y = player.ty = player.py = to / COLS | 0;
            player.warpLock = to; sfx.warp(); burst(player.x, player.y, '#b48cff', 12, 4);
        }
        // pick up
        const pi = key(player.x, player.y);
        const it = items.get(pi);
        if (it && it.shown) {
            items.delete(pi); score += 50; sfx.pickup();
            floatText(player.x, player.y, ITEM_LABEL[it.type], '#9ff59f');
            if (it.type === 'kick') player.kick = true;
            if (it.type === 'remote') player.remote = true;
            if (it.type === 'shield') player.shield = true;
            if (it.type === 'pass') player.bombPass = true;
            if (it.type === 'bomb') player.maxBombs = Math.min(8, player.maxBombs + 1);
            if (it.type === 'fire') player.fire = Math.min(8, player.fire + 1);
            if (it.type === 'coin' && ++stats.coins >= 10) achieve('coins10');
            if (it.type === 'mystery') achieve('gamble');
            if (it.type === 'pierce') player.pierce = true;
            if (it.type === 'mystery') mystery();
            if (it.type === 'speed') player.baseSpeed = Math.min(7, player.baseSpeed + 0.75); if (curse !== "slow") player.speed = player.baseSpeed;
            if (it.type === 'life') lives++;
            if (it.type === 'coin') score += 50;
            if (it.type === 'freeze') { freezeT = 5; sfx.shield(); }
        }
        if (exit.open && pi === exit.i && enemies.length === 0) {
            state = 'clear'; stateTimer = 1.5; sfx.clear();
            for (let n = 0; n < 90; n++) confetti.push({ x: player.px + 0.5, y: player.py + 0.5, vx: (Math.random() - 0.5) * 9, vy: -4 - Math.random() * 6, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 20, t: 1.6, hue: Math.random() * 360 });
            score += Math.max(0, Math.ceil(timeLeft)) * 5; // time bonus
            if (level >= 10) achieve('level10');
            if (!grid.includes(BRICK)) { achieve('demolition'); score += 1000; floatText(player.x, player.y - 0.5, 'DEMOLITION +1000', '#ffd76a'); }
        }

        // bombs
        for (const b of [...bombs]) {
            slideBomb(b, dt);
            if (!b.remote || b.t <= 0) b.t -= dt;
            if (b.t <= 0 && bombs.includes(b)) explode(b);
        }
        comboTimer -= dt;
        if (comboTimer <= 0) combo = 0;

        // flames
        for (const f of flames) f.t -= dt;
        flames = flames.filter(f => f.t > 0);
        const burning = new Set(flames.map(f => key(f.x, f.y)));
        if (!flames.length) for (const v of items.values()) v.fresh = false;
        freezeT = Math.max(0, freezeT - dt);
        if (curse && (curseT -= dt) <= 0) { if (curse === 'slow') player.speed = player.baseSpeed; curse = null; floatText(player.x, player.y, 'CURSE LIFTED', '#9ff59f'); }

        // enemies
        for (const e of enemies) {
            e.hurt = Math.max(0, (e.hurt || 0) - dt);
            if (freezeT <= 0 && stepMover(e, dt)) enemyThink(e);
            if (e.invuln > 0) { e.invuln -= dt; continue; }
            if (burning.has(key(e.x, e.y)) && e.boss && e.hp > 1) {
                if (e.hurt <= 0) {
                    e.hp--; e.hurt = 1.2; shake = 10; sfx.kill(1);
                    floatText(e.px, e.py, `BOSS ${e.hp}/${e.maxHp}`, '#ff5a4f');
                    burst(e.px, e.py, '#ff5a4f', 10, 4);
                }
            }
            else if (burning.has(key(e.x, e.y))) {
                combo = comboTimer > 0 ? combo + 1 : 1; comboTimer = 0.8;
                const gained = e.points * combo;
                e.dead = true; corpses.push({ e, t: 0.5 }); score += gained; sfx.kill(combo);
                floatText(e.px, e.py, combo > 1 ? `+${gained} x${combo}` : `+${gained}`, combo > 1 ? '#ff9af0' : '#ffd76a');
                burst(e.px, e.py, `hsl(${e.hue},70%,55%)`, 12, 4);
                if (e.splitter) e.split = true;
                stats.kills++; achieve('first'); if (combo >= 3) achieve('combo3'); if (combo >= 5) achieve('combo5'); if (e.boss) achieve('boss'); stats.bestCombo = Math.max(stats.bestCombo, combo); if (e.boss) stats.bosses++;
            }
            else if (Math.abs(e.px - player.px) + Math.abs(e.py - player.py) < 0.7) die();
        }
        for (const e of enemies.filter(en => en.split)) {
            // splits into two quick minis on neighbouring open tiles, outside the current flames
            const spots = Object.values(DIRS).map(([dx, dy]) => [e.x + dx, e.y + dy])
                .filter(([x, y]) => walkable(x, y, true) && !burning.has(key(x, y)));
            spots.slice(0, 2).forEach(([x, y]) => { const m = spawnEnemy(x, y, 'mini'); m.invuln = 0.6; });
            if (spots.length) floatText(e.px, e.py - 0.4, 'SPLIT!', '#7dff9a');
        }
        enemies = enemies.filter(e => !e.dead);
        if (burning.has(pi)) die();
        hud();
    }

    // ---------- render ----------
    function draw(now) {
        ctx.fillStyle = THEMES[Math.max(0, theme)].ground[0]; ctx.fillRect(0, 0, canvas.width, canvas.height);
        if (!grid) return;
        ctx.save();
        if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
        for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
            const i = key(x, y), X = x * T, Y = y * T;
            if (grid[i] !== WALL) ctx.drawImage((x + y) % 2 ? TILES.groundA : TILES.groundB, X, Y);
            if (grid[i] === EMPTY && y > 0 && grid[key(x, y - 1)] !== EMPTY) { ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(X, Y, T, 10); }
            if (i === exit.i && exit.open) drawExit(X, Y, now);
            if (portals.includes(i)) drawPortal(X, Y, now);
            const it = items.get(i);
            if (it && it.shown && grid[i] === EMPTY) drawItem(it.type, X, Y, now);
            if (grid[i] === WALL) drawWall(X, Y);
            if (grid[i] === BRICK) { if (barrels.has(i)) drawBarrel(X, Y, now); else drawBrick(X, Y); }
        }
        for (const b of bombs) drawBomb(b, now);
        for (const f of flames) drawFlame(f);
        for (const e of enemies) drawEnemy(e, now);
        for (const c of corpses) {
            const k = 1 - c.t / 0.5, cx = c.e.px * T + T / 2, base = c.e.py * T + T - 8;
            ctx.save(); ctx.globalAlpha = c.t * 2;
            ctx.translate(cx, base); ctx.scale(1 + k * 0.6, Math.max(0.05, 1 - k)); ctx.translate(-cx, -base);
            if (k < 0.25) ctx.filter = 'brightness(3)';
            drawEnemy(c.e, now);
            ctx.restore(); ctx.filter = 'none';
        }
        for (const t of trail) { ctx.globalAlpha = t.t * 1.6; ctx.fillStyle = '#7fb8ff'; ctx.beginPath(); ctx.arc(t.x * T + T / 2, t.y * T + T / 2, 14 * t.t * 4, 0, 7); ctx.fill(); }
        ctx.globalAlpha = 1;
        drawPlayer(now);
        drawLighting(now);
        for (const g of rings) {
            const k = 1 - g.t / 0.45, cx = g.x * T + T / 2, cy = g.y * T + T / 2;
            ctx.strokeStyle = `rgba(255,230,170,${g.t * 1.6})`; ctx.lineWidth = 6 * (1 - k) + 1;
            ctx.beginPath(); ctx.arc(cx, cy, T * (0.4 + k * (g.r + 0.6)), 0, 7); ctx.stroke();
        }
        for (const d of debris) {
            ctx.save(); ctx.globalAlpha = Math.min(1, d.t * 2); ctx.translate(d.x * T, d.y * T); ctx.rotate(d.rot);
            ctx.fillStyle = d.color; ctx.fillRect(-d.s / 2, -d.s / 2, d.s, d.s * 0.7);
            ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(-d.s / 2, d.s * 0.1, d.s, d.s * 0.25);
            ctx.restore();
        }
        for (const p of particles) {
            ctx.globalAlpha = Math.min(1, p.t * 2); ctx.fillStyle = p.color;
            ctx.fillRect(p.x * T - 3, p.y * T - 3, 6, 6);
        }
        ctx.globalAlpha = 1;
        ctx.font = '16px "Press Start 2P", system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const f of floaters) {
            ctx.globalAlpha = Math.min(1, f.t * 2);
            ctx.fillStyle = '#000'; ctx.fillText(f.text, f.x * T + 2, f.y * T + 2);
            ctx.fillStyle = f.color; ctx.fillText(f.text, f.x * T, f.y * T);
        }
        ctx.globalAlpha = 1;
        ctx.restore();
        for (const c of confetti) {
            ctx.save(); ctx.globalAlpha = Math.min(1, c.t * 2); ctx.translate(c.x * T, c.y * T); ctx.rotate(c.rot);
            ctx.fillStyle = `hsl(${c.hue},90%,62%)`; ctx.fillRect(-5, -3, 10, 6 * Math.abs(Math.cos(c.rot * 1.7)) + 1);
            ctx.restore();
        }
        drawVignette();
        if (flash > 0) { ctx.fillStyle = `rgba(255,244,214,${flash})`; ctx.fillRect(0, 0, canvas.width, canvas.height); }
        if (state === 'play' && hurryUp) {
            const a = 0.25 + 0.2 * Math.sin(now / 180), w = canvas.width, h = canvas.height, edge = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.4, w / 2, h / 2, Math.max(w, h) * 0.72);
            edge.addColorStop(0, 'rgba(255,30,30,0)'); edge.addColorStop(1, `rgba(255,30,30,${a})`);
            ctx.fillStyle = edge; ctx.fillRect(0, 0, w, h);
        }
        toasts.forEach((q, n) => {
            const a = Math.min(1, q.t * 2, (3 - q.t) * 4), w = 300, x = canvas.width - w - 14, y = 14 + n * 58;
            ctx.save(); ctx.globalAlpha = a; ctx.translate((1 - a) * 40, 0);
            ctx.fillStyle = 'rgba(14,12,26,.88)'; roundRect(ctx, x, y, w, 48, 10); ctx.fill();
            ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 2; roundRect(ctx, x, y, w, 48, 10); ctx.stroke();
            ctx.font = '22px system-ui'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('🏆', x + 12, y + 25);
            ctx.font = '8px "Press Start 2P", system-ui'; ctx.fillStyle = '#9aa0b8'; ctx.fillText('ACHIEVEMENT', x + 48, y + 16);
            ctx.font = '11px "Press Start 2P", system-ui'; ctx.fillStyle = '#ffd76a'; ctx.fillText(q.text.toUpperCase(), x + 48, y + 33);
            ctx.restore();
        });
        if (introT > 0 && state === 'play') stageCard(introT);
        if (state === 'play' && hurryUp && Math.floor(now / 400) % 2) banner('Hurry up!');
        if (state === 'clear') banner('Stage clear!');
        if (state === 'play' && curse) { ctx.fillStyle = `rgba(120,0,90,${0.08 + 0.05 * Math.sin(now / 150)})`; ctx.fillRect(0, 0, canvas.width, canvas.height); }
        if (state === 'play' && freezeT > 0) { ctx.fillStyle = `rgba(140,210,255,${0.12 * Math.min(1, freezeT)})`; ctx.fillRect(0, 0, canvas.width, canvas.height); }
        if (state === 'dying' && lives > 0) banner('Ouch!');
    }

    // ---------- pre-rendered tile textures ----------
    function makeTile(paint) {
        const c = document.createElement('canvas'); c.width = c.height = T;
        paint(c.getContext('2d')); return c;
    }
    const rnd = (seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(42);
    const THEMES = [
        { name: 'Meadow', ground: ['#3f8a4c', '#3a8146'], blade: ['#4a9a57', '#459150'], wall: ['#9aa3c0', '#5b6283'], brick: [178, 86, 44] },
        { name: 'Desert', ground: ['#d8b26a', '#cfa75f'], blade: ['#e6c482', '#c99c52'], wall: ['#c79a6b', '#7c5a3a'], brick: [190, 120, 70] },
        { name: 'Ice', ground: ['#bfe3f0', '#b0d8e8'], blade: ['#e6f7ff', '#9fcde0'], wall: ['#7fa8d9', '#3d5f99'], brick: [120, 160, 200] },
        { name: 'Lava', ground: ['#3a2a2e', '#33242a'], blade: ['#5a2a20', '#ff5a1f'], wall: ['#6b6070', '#2e2633'], brick: [120, 50, 40] },
    ];
    let TILES;
    function buildTiles(th) {
        return {
            groundA: makeTile(g => grass(g, th.ground[0], th.blade[0])),
            groundB: makeTile(g => grass(g, th.ground[1], th.blade[1])),
            wall: makeTile(g => {
                const grd = g.createLinearGradient(0, 0, T, T);
                grd.addColorStop(0, th.wall[0]); grd.addColorStop(1, th.wall[1]);
                g.fillStyle = '#1e2030'; g.fillRect(0, 0, T, T);
                g.fillStyle = grd; roundRect(g, 3, 3, T - 6, T - 6, 8); g.fill();
                g.fillStyle = 'rgba(255,255,255,.35)'; roundRect(g, 7, 6, T - 14, 8, 4); g.fill();
                g.fillStyle = 'rgba(0,0,0,.25)'; roundRect(g, 7, T - 14, T - 14, 7, 4); g.fill();
                g.fillStyle = 'rgba(255,255,255,.18)';
                [[14, 24], [40, 30], [24, 40]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); });
            }),
            brick: makeTile(g => {
                const [r0, g0, b0] = th.brick;
                g.fillStyle = `rgb(${r0 / 2 | 0},${g0 / 2 | 0},${b0 / 2 | 0})`; g.fillRect(0, 0, T, T);
                const rows = 4, h = T / rows;
                for (let r = 0; r < rows; r++) {
                    const off = r % 2 ? -T / 4 : 0;
                    for (let c = -1; c < 3; c++) {
                        const x = off + c * T / 2 + 1.5, y = r * h + 1.5, w = T / 2 - 3, hh = h - 3;
                        const shade = 0.85 + rnd() * 0.3;
                        g.fillStyle = `rgb(${r0 * shade | 0},${g0 * shade | 0},${b0 * shade | 0})`;
                        g.fillRect(x, y, w, hh);
                        g.fillStyle = 'rgba(255,240,220,.25)'; g.fillRect(x, y, w, 2);
                        g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x, y + hh - 2, w, 2);
                    }
                }
                const v = g.createLinearGradient(0, 0, 0, T);
                v.addColorStop(0, 'rgba(255,255,255,.08)'); v.addColorStop(1, 'rgba(0,0,0,.2)');
                g.fillStyle = v; g.fillRect(0, 0, T, T);
            }),
        };
    }
    function grass(g, base, blade) {
        g.fillStyle = base; g.fillRect(0, 0, T, T);
        for (let i = 0; i < 26; i++) {
            g.fillStyle = i % 3 ? blade : 'rgba(255,255,255,.07)';
            g.fillRect(rnd() * T, rnd() * T, 2, 3 + rnd() * 3);
        }
    }
    function roundRect(g, x, y, w, h, r) {
        g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
        g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    }
    function shadow(cx, cy, rx, alpha = 0.3) {
        ctx.fillStyle = `rgba(0,0,0,${alpha})`;
        ctx.beginPath(); ctx.ellipse(cx, cy, rx, rx * 0.35, 0, 0, Math.PI * 2); ctx.fill();
    }

    function drawWall(X, Y) { ctx.drawImage(TILES.wall, X, Y); }
    function drawBrick(X, Y) { ctx.drawImage(TILES.brick, X, Y); }
    function drawBarrel(X, Y, now) {
        drawBrick(X, Y);
        const cx = X + T / 2, cy = Y + T / 2;
        shadow(cx, Y + T - 8, 16, 0.3);
        const g = ctx.createLinearGradient(cx - 17, 0, cx + 17, 0);
        g.addColorStop(0, '#7a1410'); g.addColorStop(0.45, '#e0402f'); g.addColorStop(1, '#5a0d0a');
        ctx.fillStyle = g; roundRect(ctx, cx - 17, cy - 21, 34, 42, 8); ctx.fill();
        ctx.fillStyle = '#3a3e52'; ctx.fillRect(cx - 17, cy - 12, 34, 4); ctx.fillRect(cx - 17, cy + 8, 34, 4);
        ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.moveTo(cx, cy - 7); ctx.lineTo(cx + 7, cy + 5); ctx.lineTo(cx - 7, cy + 5); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#111'; ctx.font = 'bold 9px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', cx, cy + 1);
        if (Math.floor(now / 500 + X) % 4 === 0) { ctx.fillStyle = 'rgba(255,255,255,.25)'; roundRect(ctx, cx - 12, cy - 19, 6, 38, 3); ctx.fill(); }
    }
    function drawExit(X, Y, now) {
        const locked = enemies.length > 0, cx = X + T / 2, cy = Y + T / 2;
        ctx.fillStyle = '#2a2140'; roundRect(ctx, X + 6, Y + 6, T - 12, T - 12, 8); ctx.fill();
        if (locked) {
            ctx.fillStyle = '#4b4560'; ctx.beginPath(); ctx.arc(cx, cy, 16, 0, 7); ctx.fill();
            ctx.fillStyle = '#7a7393'; ctx.fillRect(cx - 6, cy - 2, 12, 10);
            ctx.strokeStyle = '#7a7393'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy - 3, 5, Math.PI, 0); ctx.stroke();
            return;
        }
        const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 22);
        g.addColorStop(0, '#fff'); g.addColorStop(0.3, `hsl(${(now / 6) % 360},90%,65%)`); g.addColorStop(1, 'rgba(60,0,120,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 22, 0, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
            ctx.beginPath(); ctx.arc(cx, cy, 8 + i * 5, now / 300 + i * 2, now / 300 + i * 2 + 2.5); ctx.stroke();
        }
    }
    function drawPortal(X, Y, now) {
        const cx = X + T / 2, cy = Y + T / 2;
        for (let k = 3; k > 0; k--) {
            ctx.strokeStyle = `hsla(${270 + k * 15},90%,${55 + k * 8}%,${0.35 + 0.2 * k})`; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.ellipse(cx, cy, 8 + k * 6 + 2 * Math.sin(now / 150 + k), (8 + k * 6) * 0.6, now / 600 * (k % 2 ? 1 : -1), 0, 7); ctx.stroke();
        }
        ctx.fillStyle = '#e6d6ff'; ctx.beginPath(); ctx.arc(cx, cy, 4, 0, 7); ctx.fill();
    }
    function drawItem(type, X, Y, now) {
        const bob = 3 * Math.sin(now / 200 + X), cx = X + T / 2, cy = Y + T / 2 + bob;
        const col = { bomb: '#4a6fa5', fire: '#e8742a', speed: '#2fa3c9', life: '#d6455d', kick: '#8e6bd6', remote: '#3fae6a', shield: '#4fc3e8', pass: '#9a9aae', freeze: '#8fd8ff', coin: '#e0a800', pierce: '#c94f7c', mystery: '#7a5cff' }[type];
        shadow(X + T / 2, Y + T - 10, 16, 0.25);
        const g = ctx.createLinearGradient(0, cy - 20, 0, cy + 20);
        g.addColorStop(0, '#fff'); g.addColorStop(0.15, col); g.addColorStop(1, '#00000060');
        ctx.fillStyle = col; roundRect(ctx, cx - 20, cy - 20, 40, 40, 9); ctx.fill();
        ctx.fillStyle = g; ctx.globalAlpha = 0.5; roundRect(ctx, cx - 20, cy - 20, 40, 40, 9); ctx.fill(); ctx.globalAlpha = 1;
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; roundRect(ctx, cx - 20, cy - 20, 40, 40, 9); ctx.stroke();
        ctx.font = '24px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(ITEM_ICON[type], cx, cy + 2);
    }
    function drawBomb(b, now) {
        const ox = b.slide ? b.slide[0] * Math.min(1, b.slideT) * T : 0, oy = b.slide ? b.slide[1] * Math.min(1, b.slideT) * T : 0;
        const cx = b.x * T + T / 2 + ox, cy = b.y * T + T / 2 + 2 + oy;
        const pop = b.born ? Math.min(1, (now - b.born) / 140) : 1, popS = pop < 1 ? 0.4 + 0.75 * Math.sin(pop * Math.PI / 2) + 0.15 * Math.sin(pop * Math.PI) : 1;
        const urgent = !b.remote && b.t < 0.8, s = popS * (1 + (urgent ? 0.12 : 0.06) * Math.sin(now / (urgent ? 35 : 110)));
        shadow(cx, cy + 18, 18 * s, 0.35);
        const g = ctx.createRadialGradient(cx - 7, cy - 7, 2, cx, cy, 22 * s);
        g.addColorStop(0, urgent && Math.floor(now / 80) % 2 ? '#ff6b5a' : '#5d6378'); g.addColorStop(0.5, '#1d2030'); g.addColorStop(1, '#07080d');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 20 * s, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.ellipse(cx - 8, cy - 9, 5, 3, -0.6, 0, 7); ctx.fill();
        ctx.fillStyle = '#3a3e52'; ctx.fillRect(cx + 7, cy - 19, 8, 6);
        ctx.strokeStyle = '#d9b26a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(cx + 11, cy - 19); ctx.quadraticCurveTo(cx + 16, cy - 28, cx + 22, cy - 24); ctx.stroke();
        const sp = ctx.createRadialGradient(cx + 22, cy - 25, 0, cx + 22, cy - 25, 9);
        sp.addColorStop(0, '#fff'); sp.addColorStop(0.3, '#ffe066'); sp.addColorStop(1, 'rgba(255,90,0,0)');
        ctx.fillStyle = sp; ctx.beginPath(); ctx.arc(cx + 22, cy - 25, 7 + Math.random() * 3, 0, 7); ctx.fill();
    }
    function drawFlame(f) {
        const a = Math.min(1, f.t / BLAST * 1.6), cx = f.x * T + T / 2, cy = f.y * T + T / 2;
        const r = T * 0.62 * (0.85 + 0.15 * Math.random());
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, '#fff2a8'); g.addColorStop(0.55, '#ff9a1f'); g.addColorStop(1, 'rgba(255,40,0,0)');
        ctx.fillStyle = g; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        ctx.restore();
    }
    function drawEnemy(e, now) {
        const cx = e.px * T + T / 2, bob = 2 * Math.sin(now / 120 + e.x), cy = e.py * T + T / 2 + bob;
        if (e.boss) {
            ctx.save(); ctx.translate(cx, cy); ctx.scale(1.45, 1.45); ctx.translate(-cx, -cy);
            if (e.hurt > 0 && Math.floor(now / 70) % 2) ctx.globalAlpha = 0.35;
        }
        if (e.mini) { ctx.save(); ctx.translate(cx, cy + 6); ctx.scale(0.65, 0.65); ctx.translate(-cx, -cy - 6); }
        if (freezeT > 0) ctx.filter = 'hue-rotate(180deg) saturate(.5) brightness(1.3)';
        shadow(cx, e.py * T + T - 8, 17, e.ghost ? 0.12 : 0.3);
        if (e.ghost) ctx.globalAlpha = 0.55 + 0.25 * Math.sin(now / 200);
        const body = ctx.createLinearGradient(0, cy - 24, 0, cy + 18);
        body.addColorStop(0, `hsl(${e.hue},85%,70%)`); body.addColorStop(1, `hsl(${e.hue},70%,38%)`);
        ctx.fillStyle = body;
        ctx.beginPath(); ctx.arc(cx, cy - 4, 20, Math.PI, 0); ctx.lineTo(cx + 20, cy + 18);
        const wave = Math.floor(now / 150) % 2;
        for (let i = 0; i < 4; i++) ctx.lineTo(cx + 20 - (i * 2 + 1) * 5, cy + ((i + wave) % 2 ? 18 : 11));
        ctx.lineTo(cx - 20, cy + 18); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = `hsl(${e.hue},60%,25%)`; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.ellipse(cx - 8, cy - 16, 6, 3, -0.5, 0, 7); ctx.fill();
        const [dx, dy] = DIRS[e.dir];
        for (const ex of [-7, 7]) {
            ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(cx + ex, cy - 5, 5.5, 7, 0, 0, 7); ctx.fill();
            ctx.fillStyle = e.smart ? '#c0002a' : '#111'; ctx.beginPath(); ctx.arc(cx + ex + dx * 2.5, cy - 4 + dy * 3, 3, 0, 7); ctx.fill();
        }
        if (e.smart) { // angry brows
            ctx.strokeStyle = '#111'; ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.moveTo(cx - 12, cy - 15); ctx.lineTo(cx - 3, cy - 11); ctx.moveTo(cx + 12, cy - 15); ctx.lineTo(cx + 3, cy - 11); ctx.stroke();
        }
        ctx.filter = 'none';
        if (e.mini) ctx.restore();
        if (e.splitter) { ctx.strokeStyle = '#0a3d1c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, cy - 24); ctx.lineTo(cx - 3, cy - 12); ctx.lineTo(cx + 3, cy - 4); ctx.stroke(); }
        if (e.boss) { // crown
            ctx.fillStyle = '#ffd76a'; ctx.beginPath();
            ctx.moveTo(cx - 12, cy - 22); ctx.lineTo(cx - 12, cy - 32); ctx.lineTo(cx - 6, cy - 26); ctx.lineTo(cx, cy - 34);
            ctx.lineTo(cx + 6, cy - 26); ctx.lineTo(cx + 12, cy - 32); ctx.lineTo(cx + 12, cy - 22); ctx.closePath(); ctx.fill();
            ctx.restore();
            const w = 50, hx = cx - w / 2, hy = e.py * T - 22;
            ctx.fillStyle = '#000a'; ctx.fillRect(hx, hy, w, 6);
            ctx.fillStyle = '#ff5a4f'; ctx.fillRect(hx, hy, w * e.hp / e.maxHp, 6);
        }
        ctx.globalAlpha = 1;
    }
    function drawPlayer(now) {
        if (player.invuln > 0 && Math.floor(now / 100) % 2) return;
        const cx = player.px * T + T / 2, walking = player.moving;
        const step = walking ? Math.sin(now / 70) : 0, cy = player.py * T + T / 2 - Math.abs(step) * 2;
        if (state === 'dying') {
            ctx.globalAlpha = Math.max(0, stateTimer / 1.4);
            ctx.save(); ctx.translate(cx, cy); ctx.rotate((1.4 - stateTimer) * 8); ctx.translate(-cx, -cy);
        } else shadow(cx, player.py * T + T - 6, 15, 0.35);
        const [dx, dy] = DIRS[player.dir];
        if (player.shield && state !== 'dying') {
            const a = ctx.createRadialGradient(cx, cy, 10, cx, cy, 34);
            a.addColorStop(0, 'rgba(127,227,255,0)'); a.addColorStop(0.8, `rgba(127,227,255,${0.25 + 0.15 * Math.sin(now / 150)})`); a.addColorStop(1, 'rgba(127,227,255,0)');
            ctx.fillStyle = a; ctx.beginPath(); ctx.arc(cx, cy, 34, 0, 7); ctx.fill();
        }
        // feet
        ctx.fillStyle = '#2a2e45';
        roundRect(ctx, cx - 13, cy + 17 + step * 2, 11, 7, 3); ctx.fill();
        roundRect(ctx, cx + 2, cy + 17 - step * 2, 11, 7, 3); ctx.fill();
        // body
        const bg = ctx.createLinearGradient(0, cy, 0, cy + 22);
        bg.addColorStop(0, '#4aa3ff'); bg.addColorStop(1, '#1f5fb8');
        ctx.fillStyle = bg; roundRect(ctx, cx - 13, cy + 1, 26, 19, 7); ctx.fill();
        ctx.fillStyle = '#ffd76a'; ctx.fillRect(cx - 13, cy + 9, 26, 3); // belt
        // arms
        ctx.fillStyle = '#f2f2f7';
        ctx.beginPath(); ctx.arc(cx - 15, cy + 9 - step * 2, 4.5, 0, 7); ctx.arc(cx + 15, cy + 9 + step * 2, 4.5, 0, 7); ctx.fill();
        // head
        const hg = ctx.createRadialGradient(cx - 5, cy - 14, 2, cx, cy - 8, 17);
        hg.addColorStop(0, '#ffffff'); hg.addColorStop(1, '#c9cbe0');
        ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(cx, cy - 8, 16, 0, 7); ctx.fill();
        ctx.strokeStyle = '#8b8fa8'; ctx.lineWidth = 1.5; ctx.stroke();
        // antenna
        ctx.strokeStyle = '#8b8fa8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, cy - 24); ctx.lineTo(cx, cy - 29); ctx.stroke();
        ctx.fillStyle = '#ff6b9a'; ctx.beginPath(); ctx.arc(cx, cy - 31, 4.5, 0, 7); ctx.fill();
        // face
        if (player.dir !== 'up') {
            ctx.fillStyle = '#ffcfa3'; roundRect(ctx, cx - 11 + dx * 3, cy - 14 + dy * 2, 22, 13, 6); ctx.fill();
            ctx.fillStyle = '#1a1a2e';
            ctx.fillRect(cx - 6 + dx * 4, cy - 11 + dy * 2, 3, 7); ctx.fillRect(cx + 3 + dx * 4, cy - 11 + dy * 2, 3, 7);
            ctx.fillStyle = '#ff9a9a'; ctx.globalAlpha *= 0.6;
            ctx.beginPath(); ctx.arc(cx - 8 + dx * 3, cy - 4 + dy * 2, 2.5, 0, 7); ctx.arc(cx + 8 + dx * 3, cy - 4 + dy * 2, 2.5, 0, 7); ctx.fill();
            ctx.globalAlpha = state === 'dying' ? Math.max(0, stateTimer / 1.4) : 1;
        }
        if (state === 'dying') { ctx.restore(); ctx.globalAlpha = 1; }
    }
    /** Warm additive glow from flames and fuses, plus the world's weather. */
    function drawLighting(now) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        for (const f of flames) {
            const cx = f.x * T + T / 2, cy = f.y * T + T / 2, r = T * 1.6, g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
            g.addColorStop(0, `rgba(255,140,40,${0.18 * f.t / BLAST})`); g.addColorStop(1, 'rgba(255,80,0,0)');
            ctx.fillStyle = g; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        }
        for (const b of bombs) {
            const cx = b.x * T + T / 2 + 22, cy = b.y * T + T / 2 - 23, g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 40);
            g.addColorStop(0, `rgba(255,200,80,${0.22 + 0.08 * Math.sin(now / 60)})`); g.addColorStop(1, 'rgba(255,120,0,0)');
            ctx.fillStyle = g; ctx.fillRect(cx - 40, cy - 40, 80, 80);
        }
        ctx.restore();
        for (const a of ambient) {
            ctx.fillStyle = `rgba(${a.color},${0.35 + 0.25 * Math.sin(a.ph)})`;
            ctx.beginPath(); ctx.arc(a.x + Math.sin(a.ph) * 4, a.y, a.r, 0, 7); ctx.fill();
        }
    }
    let vignette;
    function drawVignette() {
        if (!vignette) {
            const w = canvas.width, h = canvas.height;
            vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
            vignette.addColorStop(0, 'rgba(0,0,0,0)'); vignette.addColorStop(1, 'rgba(0,0,0,.45)');
        }
        ctx.fillStyle = vignette; ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    /** Slide-in title card at the start of each stage. */
    function stageCard(t) {
        const slide = t > 1.6 ? (2 - t) / 0.4 : t < 0.4 ? t / 0.4 : 1, ease = 1 - Math.pow(1 - slide, 3);
        const w = canvas.width, y = canvas.height * 0.38;
        ctx.save(); ctx.globalAlpha = ease; ctx.translate((1 - ease) * -80, 0);
        ctx.fillStyle = 'rgba(10,8,20,.7)'; ctx.fillRect(0, y - 40, w, 80);
        ctx.fillStyle = '#ffb347'; ctx.fillRect(0, y - 40, w, 3); ctx.fillRect(0, y + 37, w, 3);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '26px "Press Start 2P", system-ui'; ctx.fillStyle = '#ffd76a';
        ctx.fillText(dailySeed !== null ? `DAILY ${level}` : `STAGE ${level}`, w / 2, y - 8);
        ctx.font = '12px "Press Start 2P", system-ui'; ctx.fillStyle = '#cfd3ea';
        ctx.fillText(`${THEMES[Math.max(0, theme)].name.toUpperCase()}${level % 5 === 0 ? ' · BOSS' : ''}`, w / 2, y + 22);
        ctx.restore();
    }

    function banner(text) {
        const y = canvas.height / 2;
        const g = ctx.createLinearGradient(0, y - 45, 0, y + 45);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.2, 'rgba(10,8,20,.75)'); g.addColorStop(0.8, 'rgba(10,8,20,.75)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(0, y - 45, canvas.width, 90);
        ctx.font = '28px "Press Start 2P", system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#7a3b00'; ctx.fillText(text, canvas.width / 2 + 4, y + 4);
        ctx.fillStyle = '#ffd76a'; ctx.fillText(text, canvas.width / 2, y);
    }

    // ---------- input ----------
    const KEYMAP = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
    const press = d => { if (!held.includes(d)) held.push(d); };
    const release = d => { const i = held.indexOf(d); if (i >= 0) held.splice(i, 1); };

    addEventListener('keydown', e => {
        if (KEYMAP[e.code]) { press(KEYMAP[e.code]); e.preventDefault(); }
        else if (e.code === 'Space') { if (state === 'play') placeBomb(); e.preventDefault(); }
        else if (e.code === 'Enter' && state !== 'play') start();
        else if (e.code === 'KeyM') toggleMute();
        else if ((e.code === 'KeyX' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && state === 'play') detonate();
        else if (e.code === 'KeyP') {
            if (state === 'play') { state = 'paused'; showOverlay('Paused', 'Take a breather.', 'Resume'); }
            else if (state === 'paused') start();
        }
    });
    addEventListener('keyup', e => { if (KEYMAP[e.code]) release(KEYMAP[e.code]); });
    addEventListener('blur', () => { held.length = 0; });
    function toggleMute() { muted = !muted; store.set('nqbomb.muted', muted ? '1' : '0'); hud(); }
    $('mute').addEventListener('click', toggleMute);
    $('start').addEventListener('click', () => start());
    $('daily')?.addEventListener('click', e => { e.stopPropagation(); start(true); });
    overlay.addEventListener('touchend', e => { e.preventDefault(); start(e.target.closest?.('#daily') ? true : false); });
    document.querySelectorAll('[data-dir]').forEach(btn => {
        btn.addEventListener('pointerdown', e => { e.preventDefault(); press(btn.dataset.dir); });
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => btn.addEventListener(ev, () => release(btn.dataset.dir)));
    });
    $('tbomb').addEventListener('pointerdown', e => { e.preventDefault(); if (state === 'play') placeBomb(); });
    $('tdet')?.addEventListener('pointerdown', e => { e.preventDefault(); if (state === 'play') detonate(); });

    // ---------- gamepad ----------
    const padPrev = {};
    function pollGamepad() {
        const pad = navigator.getGamepads?.()[0];
        if (!pad) return;
        const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0, b = i => !!pad.buttons[i]?.pressed;
        const want = { up: ay < -0.5 || b(12), down: ay > 0.5 || b(13), left: ax < -0.5 || b(14), right: ax > 0.5 || b(15) };
        for (const d of Object.keys(want)) { if (want[d] && !padPrev[d]) press(d); if (!want[d] && padPrev[d]) release(d); padPrev[d] = want[d]; }
        const edge = (i, fn) => { const p = b(i); if (p && !padPrev['b' + i]) fn(); padPrev['b' + i] = p; };
        edge(0, () => (state === 'play' ? placeBomb() : start()));
        edge(1, () => state === 'play' && detonate());
        edge(9, () => { if (state === 'play') { state = 'paused'; showOverlay('Paused', 'Take a breather.', 'Resume'); } else start(); });
    }

    // ---------- loop ----------
    let last = performance.now();
    function frame(now) {
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        if (typeof navigator !== 'undefined') pollGamepad();
        update(dt); draw(now);
        requestAnimationFrame(frame);
    }
    buildLevel();
    requestAnimationFrame(frame);
})();
