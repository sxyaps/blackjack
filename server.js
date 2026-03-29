const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(__dirname));

// ===== USER STORAGE =====
const DB_PATH = path.join(__dirname, 'users.json');

function loadDB() {
    try { return JSON.parse(fs.readFileSync(DB_PATH, 'utf8')); }
    catch { return {}; }
}

function saveDB(db) {
    fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

function hashPw(pw) {
    return crypto.createHash('sha256').update(pw + 'blackjack_salt_2024').digest('hex');
}

const THEMES = {
    default:  { name: 'Default',   price: 0,    accent: '#f59e0b', bg: '#141720',  felt: '#1c2436', card: '#263044', cardBorder: '#344258', red: '#f87171' },
    frost:    { name: 'Frost',     price: 300,  accent: '#3b82f6', bg: '#f0f2f5',  felt: '#e2e6ec', card: '#ffffff', cardBorder: '#c8cfd8', red: '#ef4444' },
    retro:    { name: '8-Bit',     price: 500,  accent: '#22c55e', bg: '#0a0a0a',  felt: '#111111', card: '#1a1a1a', cardBorder: '#22c55e', red: '#ff3333' },
    neon:     { name: 'Neon',      price: 750,  accent: '#f0abfc', bg: '#0c0014',  felt: '#140020', card: '#1e0038', cardBorder: '#6b21a8', red: '#fb7185' },
    crimson:  { name: 'Crimson',   price: 200,  accent: '#ef4444', bg: '#1a0f0f',  felt: '#2a1520', card: '#301828', cardBorder: '#4a2040', red: '#ff6b6b' },
    royal:    { name: 'Royal',     price: 400,  accent: '#a78bfa', bg: '#14101e',  felt: '#201838', card: '#2a2048', cardBorder: '#3d3060', red: '#fb7185' },
    sunset:   { name: 'Sunset',    price: 600,  accent: '#f97316', bg: '#1a1210',  felt: '#2a1e18', card: '#382820', cardBorder: '#504030', red: '#fbbf24' },
    midnight: { name: 'Midnight',  price: 1000, accent: '#e2e8f0', bg: '#08080c',  felt: '#101018', card: '#181820', cardBorder: '#282830', red: '#f87171' },
};

// ===== AUTH API =====
app.post('/api/register', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
    if (username.length < 2 || username.length > 16) return res.status(400).json({ error: 'Username must be 2-16 characters' });
    if (password.length < 3) return res.status(400).json({ error: 'Password must be at least 3 characters' });
    if (!/^[a-zA-Z0-9_]+$/.test(username)) return res.status(400).json({ error: 'Letters, numbers, underscores only' });

    const db = loadDB();
    const key = username.toLowerCase();
    if (db[key]) return res.status(400).json({ error: 'Username taken' });

    db[key] = {
        username: username,
        password: hashPw(password),
        balance: 500,
        themes: ['default'],
        activeTheme: 'default',
        lastDaily: null,
    };
    saveDB(db);

    const token = crypto.randomBytes(16).toString('hex');
    tokens[token] = key;

    res.json({ token, user: sanitizeUser(db[key]) });
});

app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

    const db = loadDB();
    const key = username.toLowerCase();
    const user = db[key];
    if (!user || user.password !== hashPw(password)) return res.status(400).json({ error: 'Invalid username or password' });

    const token = crypto.randomBytes(16).toString('hex');
    tokens[token] = key;

    res.json({ token, user: sanitizeUser(user) });
});

app.post('/api/daily', (req, res) => {
    const user = authUser(req);
    if (!user) return res.status(401).json({ error: 'Not logged in' });

    const db = loadDB();
    const u = db[user];
    const now = new Date();
    const today = now.toISOString().split('T')[0];

    if (u.lastDaily === today) return res.status(400).json({ error: 'Already claimed today' });

    let reward = 1000;
    u.lastDaily = today;
    u.balance += reward;
    saveDB(db);

    res.json({ reward, user: sanitizeUser(u) });
});

app.post('/api/buy-theme', (req, res) => {
    const userKey = authUser(req);
    if (!userKey) return res.status(401).json({ error: 'Not logged in' });

    const { themeId } = req.body;
    const theme = THEMES[themeId];
    if (!theme) return res.status(400).json({ error: 'Theme not found' });

    const db = loadDB();
    const u = db[userKey];

    if (u.themes.includes(themeId)) return res.status(400).json({ error: 'Already owned' });
    if (u.balance < theme.price) return res.status(400).json({ error: 'Not enough coins' });

    u.balance -= theme.price;
    u.themes.push(themeId);
    saveDB(db);

    res.json({ user: sanitizeUser(u) });
});

app.post('/api/set-theme', (req, res) => {
    const userKey = authUser(req);
    if (!userKey) return res.status(401).json({ error: 'Not logged in' });

    const { themeId } = req.body;
    const db = loadDB();
    const u = db[userKey];

    if (!u.themes.includes(themeId)) return res.status(400).json({ error: 'Theme not owned' });

    u.activeTheme = themeId;
    saveDB(db);

    res.json({ user: sanitizeUser(u) });
});

app.get('/api/themes', (req, res) => {
    res.json(THEMES);
});

app.get('/api/me', (req, res) => {
    const userKey = authUser(req);
    if (!userKey) return res.status(401).json({ error: 'Not logged in' });
    const db = loadDB();
    res.json({ user: sanitizeUser(db[userKey]) });
});

// save balance endpoint
app.post('/api/save-balance', (req, res) => {
    const userKey = authUser(req);
    if (!userKey) return res.status(401).json({ error: 'Not logged in' });

    const { balance } = req.body;
    if (typeof balance !== 'number' || balance < 0) return res.status(400).json({ error: 'Invalid balance' });

    const db = loadDB();
    db[userKey].balance = Math.floor(balance);
    saveDB(db);

    res.json({ user: sanitizeUser(db[userKey]) });
});

const tokens = {};

function authUser(req) {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    return tokens[token] || null;
}

function sanitizeUser(u) {
    return {
        username: u.username,
        balance: u.balance,
        themes: u.themes,
        activeTheme: u.activeTheme,
        lastDaily: u.lastDaily,
    };
}

// ===== DECK HELPERS =====
const SUITS = ['\u2665','\u2666','\u2663','\u2660'];
const RANKS = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];

function makeDeck() {
    const dk = [];
    for (const s of SUITS) for (const r of RANKS) dk.push({ s, r });
    for (let i = dk.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [dk[i], dk[j]] = [dk[j], dk[i]];
    }
    return dk;
}

function cardVal(c) { return 'JQK'.includes(c.r) ? 10 : c.r === 'A' ? 11 : +c.r; }

function handVal(h) {
    let t = 0, a = 0;
    for (const c of h) { t += cardVal(c); if (c.r === 'A') a++; }
    while (t > 21 && a > 0) { t -= 10; a--; }
    return t;
}

// ===== ROOMS =====
const rooms = {};

function genCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code;
    do { code = ''; for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)]; }
    while (rooms[code]);
    return code;
}

function roomState(room) {
    return {
        code: room.code,
        phase: room.phase,
        players: room.players.map(p => ({
            id: p.id, name: p.name, bal: p.bal, bet: p.bet,
            hand: p.hand, score: p.hand.length ? handVal(p.hand) : 0,
            done: p.done, result: p.result,
        })),
        dealer: room.phase === 'lobby' || room.phase === 'betting' ? []
            : room.phase === 'playing' ? [room.dealer[0], null]
            : room.dealer,
        dealerScore: room.phase === 'dealer' || room.phase === 'results'
            ? handVal(room.dealer)
            : room.dealer.length > 0 && room.phase === 'playing'
                ? cardVal(room.dealer[0]) : 0,
        dealerRevealed: room.phase === 'dealer' || room.phase === 'results',
        bettingIdx: room.bettingIdx,
        playingIdx: room.playingIdx,
        hostId: room.hostId,
        turnDeadline: room.turnDeadline,
        serverTime: Date.now(),
    };
}

const TURN_TIME_BETTING = 20000; // 20 seconds to bet
const TURN_TIME_PLAYING = 15000; // 15 seconds to hit/stand

function clearTurnTimer(room) {
    if (room.turnTimer) { clearTimeout(room.turnTimer); room.turnTimer = null; }
    room.turnDeadline = null;
}

function startTurnTimer(room, duration, onExpire) {
    clearTurnTimer(room);
    room.turnDeadline = Date.now() + duration;
    room.turnTimer = setTimeout(() => {
        room.turnTimer = null;
        room.turnDeadline = null;
        onExpire();
    }, duration);
}

function broadcast(room) {
    const state = roomState(room);
    room.players.forEach(p => io.to(p.id).emit('state', state));
}

function advanceBetting(room) {
    clearTurnTimer(room);
    room.bettingIdx++;
    if (room.bettingIdx >= room.players.length) dealCards(room);
    else { startBetTimer(room); broadcast(room); }
}

function startBetTimer(room) {
    startTurnTimer(room, TURN_TIME_BETTING, () => {
        // Auto-bet minimum (1) when time runs out
        const p = room.players[room.bettingIdx];
        if (p) { p.bet = 1; p.bal -= 1; broadcast(room); advanceBetting(room); }
    });
}

function dealCards(room) {
    clearTurnTimer(room);
    room.deck = makeDeck();
    room.players.forEach(p => { p.hand = [room.deck.pop(), room.deck.pop()]; p.done = false; p.result = null; });
    room.dealer = [room.deck.pop(), room.deck.pop()];
    room.phase = 'playing';
    room.playingIdx = 0;
    skipDone(room);
}

function skipDone(room) {
    clearTurnTimer(room);
    while (room.playingIdx < room.players.length) {
        if (handVal(room.players[room.playingIdx].hand) === 21) {
            room.players[room.playingIdx].done = true;
            room.playingIdx++;
        } else break;
    }
    if (room.playingIdx >= room.players.length) startDealer(room);
    else { startPlayTimer(room); broadcast(room); }
}

function startPlayTimer(room) {
    startTurnTimer(room, TURN_TIME_PLAYING, () => {
        // Auto-stand when time runs out
        const p = room.players[room.playingIdx];
        if (p) { p.done = true; room.playingIdx++; skipDone(room); }
    });
}

function startDealer(room) {
    clearTurnTimer(room);
    room.phase = 'dealer';
    broadcast(room);
    const allBust = room.players.every(p => handVal(p.hand) > 21);
    if (allBust) { setTimeout(() => resolveRound(room), 600); return; }
    function draw() {
        if (handVal(room.dealer) < 17) {
            room.dealer.push(room.deck.pop());
            broadcast(room);
            setTimeout(draw, 700);
        } else setTimeout(() => resolveRound(room), 500);
    }
    setTimeout(draw, 600);
}

function resolveRound(room) {
    const dv = handVal(room.dealer);
    room.players.forEach(p => {
        const pv = handVal(p.hand);
        const pbj = p.hand.length === 2 && pv === 21;
        const dbj = room.dealer.length === 2 && dv === 21;
        if (pv > 21) p.result = 'bust';
        else if (pbj && !dbj) { p.result = 'blackjack'; p.bal += Math.floor(p.bet * 2.5); }
        else if (dbj && !pbj) p.result = 'lose';
        else if (dv > 21 || pv > dv) { p.result = 'win'; p.bal += p.bet * 2; }
        else if (pv < dv) p.result = 'lose';
        else { p.result = 'push'; p.bal += p.bet; }
    });
    room.phase = 'results';
    broadcast(room);

    // save balances for authed players
    room.players.forEach(p => {
        if (p.userKey) {
            const db = loadDB();
            if (db[p.userKey]) {
                db[p.userKey].balance = p.bal;
                if (p.bal < 50) { p.bal += 50; db[p.userKey].balance = p.bal; }
                saveDB(db);
            }
        }
    });
}

// ===== SOCKET =====
io.on('connection', (socket) => {
    socket.on('create', ({ name, token }) => {
        const code = genCode();
        const room = { code, players: [], dealer: [], deck: [], phase: 'lobby', bettingIdx: 0, playingIdx: 0, hostId: socket.id, maxPlayers: 5, turnTimer: null, turnDeadline: null };
        const userKey = tokens[token] || null;
        let bal = 500;
        if (userKey) { const db = loadDB(); if (db[userKey]) bal = db[userKey].balance; }
        room.players.push({ id: socket.id, name, bal, bet: 0, hand: [], done: false, result: null, userKey });
        rooms[code] = room;
        socket.join(code);
        socket.roomCode = code;
        socket.emit('joined', { code, playerId: socket.id });
        broadcast(room);
    });

    socket.on('join', ({ code, name, token }) => {
        code = (code || '').toUpperCase().trim();
        const room = rooms[code];
        if (!room) return socket.emit('err', 'Room not found');
        if (room.phase !== 'lobby') return socket.emit('err', 'Game in progress');
        if (room.players.length >= room.maxPlayers) return socket.emit('err', 'Room full');

        const userKey = tokens[token] || null;
        let bal = 500;
        if (userKey) { const db = loadDB(); if (db[userKey]) bal = db[userKey].balance; }
        room.players.push({ id: socket.id, name, bal, bet: 0, hand: [], done: false, result: null, userKey });
        socket.join(code);
        socket.roomCode = code;
        socket.emit('joined', { code, playerId: socket.id });
        broadcast(room);
    });

    socket.on('start', () => {
        const room = rooms[socket.roomCode];
        if (!room || room.hostId !== socket.id || room.phase !== 'lobby') return;
        room.phase = 'betting';
        room.bettingIdx = 0;
        room.players.forEach(p => { p.bet = 0; p.hand = []; p.done = false; p.result = null; });
        startBetTimer(room);
        broadcast(room);
    });

    socket.on('bet', (amount) => {
        const room = rooms[socket.roomCode];
        if (!room || room.phase !== 'betting') return;
        const p = room.players[room.bettingIdx];
        if (p.id !== socket.id) return;
        clearTurnTimer(room);
        amount = Math.min(Math.max(1, Math.floor(amount)), p.bal);
        p.bet = amount; p.bal -= amount;
        broadcast(room);
        advanceBetting(room);
    });

    socket.on('hit', () => {
        const room = rooms[socket.roomCode];
        if (!room || room.phase !== 'playing') return;
        const p = room.players[room.playingIdx];
        if (p.id !== socket.id || p.done) return;
        p.hand.push(room.deck.pop());
        broadcast(room);
        if (handVal(p.hand) >= 21) { p.done = true; room.playingIdx++; skipDone(room); }
    });

    socket.on('stand', () => {
        const room = rooms[socket.roomCode];
        if (!room || room.phase !== 'playing') return;
        const p = room.players[room.playingIdx];
        if (p.id !== socket.id || p.done) return;
        p.done = true; room.playingIdx++; skipDone(room);
    });

    socket.on('double', () => {
        const room = rooms[socket.roomCode];
        if (!room || room.phase !== 'playing') return;
        const p = room.players[room.playingIdx];
        if (p.id !== socket.id || p.done || p.bal < p.bet) return;
        p.bal -= p.bet; p.bet *= 2;
        p.hand.push(room.deck.pop());
        p.done = true;
        broadcast(room);
        room.playingIdx++; skipDone(room);
    });

    socket.on('newRound', () => {
        const room = rooms[socket.roomCode];
        if (!room || room.hostId !== socket.id || room.phase !== 'results') return;
        room.phase = 'betting';
        room.bettingIdx = 0;
        room.dealer = [];
        room.players.forEach(p => { p.bet = 0; p.hand = []; p.done = false; p.result = null; });
        startBetTimer(room);
        broadcast(room);
    });

    socket.on('disconnect', () => {
        const code = socket.roomCode;
        if (!code || !rooms[code]) return;
        const room = rooms[code];
        room.players = room.players.filter(p => p.id !== socket.id);
        if (room.players.length === 0) { clearTurnTimer(room); delete rooms[code]; return; }
        if (room.hostId === socket.id) room.hostId = room.players[0].id;
        if (room.phase === 'betting' && room.bettingIdx >= room.players.length) { dealCards(room); return; }
        if (room.phase === 'playing' && room.playingIdx >= room.players.length) { startDealer(room); return; }
        broadcast(room);
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Running on http://localhost:${PORT}`));
