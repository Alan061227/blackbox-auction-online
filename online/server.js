'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const { WebSocketServer } = require('ws');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(__dirname, 'public');
const ASSETS = path.join(ROOT, 'game', 'assets');
const PORT = Number(process.env.PORT) || 3000;
const TARGET = 3000000;
const START_CASH = 400000;
const MIN_CASH = 10000;
const ROUND_MS = 18000;
const ROUND_REVEAL_MS = 3500;
const MAX_HUMANS = 4;

// Reuse the exact item/venue catalogue from the single-player build.
const dataCtx = {};
vm.createContext(dataCtx);
vm.runInContext(
  fs.readFileSync(path.join(ROOT, 'game', 'js', 'data.js'), 'utf8') +
    ';this.__D = { ITEMS, VENUES, RARITY, CATEGORIES, OPPONENTS };',
  dataCtx
);
const { ITEMS, VENUES, RARITY, CATEGORIES, OPPONENTS } = dataCtx.__D;
const ITEM_MAP = Object.fromEntries(ITEMS.map(a => [a[0], {
  id: a[0], name: a[1], category: a[2], rarity: a[3], base: a[4], desc: a[5],
}]));

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8', '.webp': 'image/webp',
};

function sendFile(res, filePath) {
  fs.readFile(filePath, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': path.extname(filePath) === '.html' ? 'no-store' : 'public, max-age=3600',
    });
    res.end(buf);
  });
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, sockets: wss?.clients.size || 0 }));
    return;
  }
  let rel = decodeURIComponent(u.pathname);
  if (rel === '/' || rel === '/online') rel = '/index.html';
  let file;
  if (rel.startsWith('/assets/')) {
    file = path.normalize(path.join(ASSETS, rel.slice('/assets/'.length)));
    if (!file.startsWith(ASSETS)) { res.writeHead(403); res.end(); return; }
  } else {
    file = path.normalize(path.join(PUBLIC, rel.replace(/^\/+/, '')));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); res.end(); return; }
  }
  sendFile(res, file);
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192 });
const rooms = new Map();
const uid = () => crypto.randomBytes(8).toString('hex');
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const rand = (a, b) => a + Math.random() * (b - a);
const int = n => Math.max(0, Math.round(Number(n) || 0));
const safeName = n => String(n || '').replace(/[<>]/g, '').trim().slice(0, 12) || '玩家';
const code4 = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
};

function send(ws, obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}
function fail(ws, message) { send(ws, { type: 'error', message }); }

function newHuman(name) {
  return {
    id: uid(), token: uid(), name: safeName(name), cash: START_CASH, alive: true,
    connected: true, isBot: false, ws: null, lastProfit: 0, lotsWon: 0,
    hasBid: false, folded: false,
  };
}
function newBot(name) {
  return {
    id: 'bot_' + uid(), token: null, name, cash: START_CASH, alive: true,
    connected: true, isBot: true, ws: null, lastProfit: 0, lotsWon: 0,
    hasBid: false, folded: false,
  };
}

function publicVenue(v) {
  return { id: v.id, name: v.name, tag: v.tag, entry: v.entry, premium: v.premium,
    feeRate: v.feeRate, rounds: v.rounds, desc: v.desc, risk: v.risk };
}

function publicState(room) {
  const current = room.players.map(p => ({
    id: p.id, name: p.name, cash: Math.round(p.cash), alive: p.alive,
    connected: p.connected, isBot: p.isBot, isHost: p.id === room.hostId,
    hasBid: !!p.hasBid, folded: !!p.folded, lastProfit: p.lastProfit || 0,
    lotsWon: p.lotsWon || 0, participant: !!(room.participants && room.participants.includes(p.id)),
  })).sort((a, b) => b.cash - a.cash);
  const lot = room.lot ? {
    no: room.lot.no, estimate: room.lot.estimate, itemCount: room.lot.items.length,
    hotName: room.lot.hotName, hotBonus: room.lot.hotBonus,
  } : null;
  let result = null;
  if (room.result && (room.phase === 'reveal' || room.phase === 'gameover')) {
    result = {
      winnerId: room.result.winnerId, winnerName: room.result.winnerName,
      bid: room.result.bid, actualTotal: room.result.actualTotal,
      marketRoll: room.result.marketRoll, jackpot: room.result.jackpot,
      items: room.result.items, commission: room.result.commission,
      settleFee: room.result.settleFee, profit: room.result.profit,
      entry: room.result.entry, skipped: room.result.skipped || [],
    };
  }
  return {
    type: 'room', code: room.code, hostId: room.hostId, phase: room.phase,
    lotNo: room.lotNo, round: room.round, maxRounds: room.maxRounds,
    timerEnd: room.timerEnd || null, now: Date.now(), target: TARGET,
    minCash: MIN_CASH, started: room.started, players: current,
    venue: room.venue ? publicVenue(room.venue) : null, lot,
    roundMin: room.roundMin || 100, lastRound: room.lastRound || null,
    result, gameOver: room.gameOver || null, message: room.message || null,
    skipped: room.skipped || [],
  };
}
function broadcast(room) {
  if (!room) return;
  const msg = JSON.stringify(publicState(room));
  for (const p of room.players) {
    if (!p.isBot && p.ws && p.ws.readyState === 1) p.ws.send(msg);
  }
}
function clearPhaseTimer(room) {
  if (room.phaseTimer) { clearTimeout(room.phaseTimer); room.phaseTimer = null; }
}
function clearBotTimers(room) {
  for (const t of room.botTimers || []) clearTimeout(t);
  room.botTimers = [];
}
function clearRoomTimers(room) {
  clearPhaseTimer(room); clearBotTimers(room);
  if (room.cleanupTimer) { clearTimeout(room.cleanupTimer); room.cleanupTimer = null; }
}

function hostIdFor(room, skipId) {
  const humans = room.players.filter(x => !x.isBot && x.id !== skipId);
  const p = humans.find(x => x.connected && x.alive) || humans.find(x => x.alive) ||
    humans.find(x => x.connected) || humans[0];
  return p ? p.id : null;
}
function ctxOf(ws) {
  const room = rooms.get(ws._roomCode);
  const player = room && room.players.find(p => p.id === ws._playerId && p.ws === ws);
  return { room, player };
}
function roomForCode(code) { return rooms.get(String(code || '').toUpperCase()); }

function deliverJoined(ws, room, player) {
  ws._roomCode = room.code; ws._playerId = player.id;
  send(ws, { type: 'joined', code: room.code, id: player.id, token: player.token });
  broadcast(room);
}
function leaveHuman(room, player) {
  if (!room || !player) return;
  room.players = room.players.filter(p => p.id !== player.id);
  if (room.hostId === player.id) room.hostId = hostIdFor(room, player.id);
  if (!room.players.some(p => !p.isBot)) {
    clearRoomTimers(room); rooms.delete(room.code);
  } else broadcast(room);
}

function createHuman(ws, name) {
  const old = ctxOf(ws);
  if (old.room && old.player) leaveHuman(old.room, old.player);
  let code;
  do { code = code4(); } while (rooms.has(code));
  const player = newHuman(name);
  const room = {
    code, players: [player], hostId: player.id, phase: 'lobby', lotNo: 0, round: 0,
    maxRounds: 3, started: false, venue: null, lot: null, roundMin: 100,
    lastRound: null, result: null, gameOver: null, message: null,
    timerEnd: null, phaseTimer: null, botTimers: [], skipped: [], createdAt: Date.now(),
  };
  player.ws = ws;
  rooms.set(code, room);
  deliverJoined(ws, room, player);
}
function joinHuman(ws, code, name) {
  const room = roomForCode(code);
  if (!room) return fail(ws, '房间不存在');
  if (room.phase !== 'lobby' || room.started) return fail(ws, '这局已经开始了，不能中途加入');
  if (room.players.filter(p => !p.isBot).length >= MAX_HUMANS) return fail(ws, '房间已满（最多 4 名玩家）');
  const old = ctxOf(ws);
  if (old.room && old.player) leaveHuman(old.room, old.player);
  const player = newHuman(name); player.ws = ws;
  room.players.push(player);
  deliverJoined(ws, room, player);
}
function resumeHuman(ws, code, token) {
  const room = roomForCode(code);
  if (!room) return fail(ws, '房间已解散');
  const player = room.players.find(p => !p.isBot && p.token === token);
  if (!player) return fail(ws, '无法恢复座位，请重新加入');
  if (player.ws && player.ws !== ws) { try { player.ws.close(); } catch (e) {} }
  player.ws = ws; player.connected = true; player.isHost = false;
  if (!room.hostId || !room.players.some(p => p.id === room.hostId)) room.hostId = player.id;
  deliverJoined(ws, room, player);
}

// ---------- auction generation ----------
function weightedRarity(v) {
  const entries = Object.entries(v.weights || {});
  let total = entries.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [k, w] of entries) { r -= w; if (r <= 0) return k; }
  return entries[0]?.[0] || 'common';
}
function makeLot(v, no) {
  const count = Math.round(rand(v.items[0], v.items[1]));
  const pool = ITEMS.filter(a => v.cats.includes(a[2]));
  const picked = [];
  const used = new Set();
  for (let i = 0; i < count; i++) {
    let rarity = weightedRarity(v);
    let candidates = pool.filter(a => a[3] === rarity && !used.has(a[0]));
    if (!candidates.length) candidates = pool.filter(a => !used.has(a[0]));
    if (!candidates.length) candidates = pool;
    const a = pick(candidates);
    used.add(a[0]);
    let value = Math.round(a[4] * (RARITY[a[3]]?.mult || 1) * (v.mult || 1) * rand(0.78, 1.28));
    if (a[2] === v.hot) value = Math.round(value * (1 + (v.hotBonus || 0)));
    if (i === 0) value = Math.round(value * (Math.random() < 0.15 ? 1.1 : Math.random() > 0.84 ? 0.78 : 1));
    picked.push({ id: a[0], name: a[1], rarity: a[3], rarityName: RARITY[a[3]]?.name || a[3],
      color: RARITY[a[3]]?.color || '#a79c88', value, image: `/assets/items/${a[0]}.jpg` });
  }
  const jackpotChance = { port: 0.04, dock: 0.06, bonded: 0.09, military: 0.07, antique: 0.12, secret: 0.18 }[v.id] || 0.05;
  let jackpot = null;
  if (Math.random() < jackpotChance) {
    const eligible = picked.filter(x => x.rarity !== 'legendary');
    const it = pick(eligible.length ? eligible : picked);
    const mult = rand(2.5, 6);
    it.value = Math.round(it.value * mult);
    it.jackpot = +mult.toFixed(2);
    jackpot = { name: it.name, mult: +mult.toFixed(2), value: it.value };
  }
  const nominal = picked.reduce((s, x) => s + x.value, 0);
  const estimate = Math.round(nominal * rand(0.82, 1.16));
  const rollR = Math.random();
  const marketRoll =
    rollR < 0.08 ? rand(2.2, 3.5) :
    rollR < 0.20 ? rand(1.25, 1.9) :
    rollR < 0.35 ? rand(0.55, 0.90) :
    rollR < 0.42 ? rand(0.25, 0.50) : 1;
  return {
    no, estimate, items: picked, nominal, marketRoll, jackpot,
    hotName: CATEGORIES[v.hot]?.name || '', hotBonus: v.hotBonus || 0,
  };
}

// ---------- timers / phases ----------
function schedule(room, ms, fn) {
  clearPhaseTimer(room);
  room.phaseTimer = setTimeout(() => { room.phaseTimer = null; fn(); }, ms);
}
function fillBots(room) {
  const humans = room.players.filter(p => !p.isBot).length;
  const need = Math.max(0, 4 - humans);
  const taken = new Set(room.players.map(p => p.name));
  const names = OPPONENTS.map(o => o.name).filter(n => !taken.has(n));
  for (let i = 0; i < need && names.length; i++) {
    const b = newBot(names.shift());
    room.players.push(b);
  }
}
function startAuction(room, venueId) {
  const hostWs = room.players.find(p => p.id === room.hostId)?.ws;
  if (!['lobby', 'reveal'].includes(room.phase)) return fail(hostWs, '当前不能开下一场');
  if (room.phase === 'lobby' && room.started) return fail(hostWs, '当前不能开拍');
  const v = VENUES.find(x => x.id === venueId);
  if (!v) return fail(hostWs, '未知拍卖场');
  const host = room.players.find(p => p.id === room.hostId);
  if (!host || host.cash < v.entry) return fail(host?.ws, `你的资金不足以支付 ${v.name} 入场费 ${fmt(v.entry)}`);
  if (!host.alive) return fail(host.ws, '你已经出局了');
  if (!room.started) { fillBots(room); room.started = true; }
  // Players who cannot afford this venue sit out; they are not charged.
  const skipped = room.players.filter(p => p.alive && p.cash < v.entry);
  const participants = room.players.filter(p => p.alive && p.cash >= v.entry);
  if (!participants.length) return fail(host.ws, '没有人付得起这个场次');
  for (const p of participants) {
    p.cash -= v.entry;
    p.hasBid = false; p.folded = false; p.lastProfit = 0;
  }
  room.venue = v;
  room.skipped = skipped.map(p => p.name);
  room.participants = participants.map(p => p.id);
  room.maxRounds = v.rounds;
  room.lotNo++;
  room.lot = makeLot(v, room.lotNo);
  room.round = 0; room.roundMin = 100; room.lastRound = null; room.result = null;
  room.gameOver = null; room.phase = 'briefing'; room.timerEnd = null;
  room.message = skipped.length ? `${skipped.map(p => p.name).join('、')} 资金不足，本场旁观` : null;
  clearPhaseTimer(room); clearBotTimers(room);
  broadcast(room);
}
function beginBidding(room) {
  if (room.phase !== 'briefing') return;
  startRound(room, 1);
}
function startRound(room, round) {
  clearPhaseTimer(room); clearBotTimers(room);
  room.round = round; room.phase = 'bidding';
  room.roundMin = round > 1 && room.lastRound ? Math.max(100, room.lastRound.top + 100) : 100;
  room.timerEnd = Date.now() + ROUND_MS;
  for (const p of room.players) {
    if (room.venue && p.alive && p.cash >= 0 && room.participants?.includes(p.id)) {
      p.hasBid = false; p.folded = false;
    }
  }
  // participants are all currently alive players who paid this entry
  if (!room.participants) room.participants = room.players.filter(p => p.alive && p.cash >= 0).map(p => p.id);
  for (const p of room.players) { if (room.participants.includes(p.id)) { p.hasBid = false; p.folded = false; } }
  room.bids = new Map();
  schedule(room, ROUND_MS, () => resolveRound(room));
  broadcast(room);
  for (const p of room.players) {
    if (!p.isBot || !room.participants.includes(p.id) || p.folded) continue;
    const delay = 900 + Math.random() * 2600;
    room.botTimers.push(setTimeout(() => botBid(room, p), delay));
  }
}
function rate(room) { return (room.venue?.premium || 0) + (room.venue?.feeRate || 0); }
function maxHammer(p, room) { return Math.floor(p.cash / (1 + rate(room))); }
function botBid(room, bot) {
  if (room.phase !== 'bidding' || !room.participants?.includes(bot.id) || bot.hasBid || bot.folded) return;
  const est = room.lot.estimate;
  let target = Math.round(est * rand(0.62, 0.87));
  const max = maxHammer(bot, room);
  target = Math.min(max, Math.max(target, room.roundMin));
  if (bot.cash < 100 || target < room.roundMin || target > max) { fold(room, bot); return; }
  placeBid(room, bot, target);
}
function maybeResolve(room) {
  const ids = room.participants || [];
  const all = ids.every(id => { const p = room.players.find(x => x.id === id); return p && (p.hasBid || p.folded); });
  if (all && !room.resolveQueued) {
    room.resolveQueued = true;
    schedule(room, 500, () => { room.resolveQueued = false; resolveRound(room); });
  }
}
function placeBid(room, p, amount) {
  if (room.phase !== 'bidding' || !room.participants?.includes(p.id) || !p.alive) return fail(p.ws, '现在不能出价');
  if (p.folded || p.hasBid) return fail(p.ws, '本轮已经提交过了');
  const val = Math.round(Number(amount));
  if (!Number.isFinite(val) || val < room.roundMin) return fail(p.ws, `出价不能低于 ${fmt(room.roundMin)}`);
  if (val * (1 + rate(room)) > p.cash + 0.5) return fail(p.ws, '落槌价 + 佣金/交割费超过你的现金');
  room.bids.set(p.id, val); p.hasBid = true; p.folded = false;
  broadcast(room); maybeResolve(room);
}
function fold(room, p) {
  if (room.phase !== 'bidding' || !room.participants?.includes(p.id) || !p.alive) return;
  if (p.hasBid || p.folded) return;
  p.folded = true; p.hasBid = false;
  broadcast(room); maybeResolve(room);
}
function resolveRound(room) {
  if (room.phase !== 'bidding') return;
  clearPhaseTimer(room); clearBotTimers(room);
  room.timerEnd = null;
  const bids = [];
  for (const id of room.participants || []) {
    const p = room.players.find(x => x.id === id);
    if (!p) continue;
    const amount = room.bids?.get(id) || 0;
    if (!p.hasBid && amount === 0) p.folded = true;
    bids.push({ id: p.id, name: p.name, isBot: p.isBot, amount, folded: p.folded || !p.hasBid });
  }
  const live = bids.filter(b => !b.folded && b.amount > 0).sort((a, b) => b.amount - a.amount);
  room.lastRound = { round: room.round, bids, top: live[0]?.amount || 0,
    topName: live[0]?.name || '', topId: live[0]?.id || null };
  if (room.round < room.maxRounds) {
    room.phase = 'roundReveal'; room.timerEnd = Date.now() + ROUND_REVEAL_MS;
    broadcast(room);
    schedule(room, ROUND_REVEAL_MS, () => startRound(room, room.round + 1));
  } else {
    finishAuction(room);
  }
}
function finishAuction(room) {
  clearPhaseTimer(room); clearBotTimers(room);
  const lr = room.lastRound || { bids: [], top: 0, topId: null };
  const live = lr.bids.filter(b => !b.folded && b.amount > 0).sort((a, b) => b.amount - a.amount);
  let winner = null;
  if (live.length) {
    // Ties are settled by a random pick, not by join order.
    const top = live[0].amount;
    const tied = live.filter(b => b.amount === top);
    winner = tied.length > 1 ? pick(tied) : tied[0];
  }
  const roll = room.lot.marketRoll || 1;
  const items = room.lot.items.map(it => ({ ...it, value: Math.round(it.value * roll) }));
  const actualTotal = items.reduce((s, it) => s + it.value, 0);
  const bid = winner ? winner.amount : 0;
  const commission = winner ? Math.round(bid * (room.venue.premium || 0)) : 0;
  const settleFee = winner ? Math.round(bid * (room.venue.feeRate || 0)) : 0;
  let profit = 0, winnerPlayer = null;
  if (winner) {
    winnerPlayer = room.players.find(p => p.id === winner.id);
    if (winnerPlayer) {
      profit = actualTotal - bid - commission - settleFee;
      winnerPlayer.cash += actualTotal - bid - commission - settleFee;
      winnerPlayer.lastProfit = profit;
      winnerPlayer.lotsWon = (winnerPlayer.lotsWon || 0) + 1;
    }
  }
  room.result = {
    winnerId: winner?.id || null, winnerName: winner?.name || '',
    bid, actualTotal, marketRoll: roll, jackpot: room.lot.jackpot,
    items, commission, settleFee, profit, entry: room.venue.entry,
    skipped: room.skipped || [],
  };
  // Bankruptcy: cash below 10,000 at settlement.
  for (const p of room.players) if (p.alive && p.cash < MIN_CASH) p.alive = false;
  if (!room.hostId || !room.players.find(p => p.id === room.hostId && p.alive)) room.hostId = hostIdFor(room, null);
  room.phase = 'reveal'; room.timerEnd = null; room.bids = new Map();
  checkGameOver(room);
  broadcast(room);
}
function checkGameOver(room) {
  const alive = room.players.filter(p => p.alive);
  const targetHit = alive.filter(p => p.cash >= TARGET).sort((a, b) => b.cash - a.cash)[0];
  if (targetHit) {
    room.phase = 'gameover';
    room.gameOver = { winnerId: targetHit.id, winnerName: targetHit.name, reason: `率先达到 ${fmt(TARGET)}` };
    return true;
  }
  if (alive.length <= 1) {
    room.phase = 'gameover';
    room.gameOver = alive.length === 1
      ? { winnerId: alive[0].id, winnerName: alive[0].name, reason: '最后一名没有破产的竞拍者' }
      : { winnerId: null, winnerName: '', reason: '全员破产' };
    return true;
  }
  const aliveHumans = alive.filter(p => !p.isBot);
  if (!aliveHumans.length) {
    const topBot = alive.slice().sort((a, b) => b.cash - a.cash)[0];
    room.phase = 'gameover';
    room.gameOver = { winnerId: topBot.id, winnerName: topBot.name, reason: '所有真人已出局，AI 赢下牌桌' };
    return true;
  }
  if (!room.hostId || !room.players.find(p => p.id === room.hostId && p.alive)) room.hostId = hostIdFor(room, null);
  return false;
}
function fmt(n) {
  return '¥' + Math.round(Number(n) || 0).toLocaleString('zh-CN');
}

function restartRoom(room) {
  for (const p of room.players) {
    p.cash = START_CASH; p.alive = true; p.lastProfit = 0; p.lotsWon = 0;
    p.hasBid = false; p.folded = false;
  }
  clearPhaseTimer(room); clearBotTimers(room);
  room.started = false; room.phase = 'lobby'; room.lotNo = 0; room.round = 0;
  room.venue = null; room.lot = null; room.lastRound = null; room.result = null;
  room.gameOver = null; room.message = null; room.skipped = []; room.timerEnd = null;
  // Keep bots for the next run, but fill only if needed on start.
  broadcast(room);
}

// ---------- websocket protocol ----------
wss.on('connection', ws => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw.toString()); } catch (e) { return fail(ws, '消息格式错误'); }
    try { handleMessage(ws, m); } catch (e) {
      console.error('message error', e);
      fail(ws, '服务器内部错误，请重试');
    }
  });
  ws.on('close', () => {
    const { room, player } = ctxOf(ws);
    if (!room || !player) return;
    player.connected = false; player.ws = null;
    if (room.hostId === player.id) {
      room.hostId = hostIdFor(room, player.id);
      if (room.hostId) {
        const h = room.players.find(p => p.id === room.hostId);
        if (h) room.message = `${player.name} 已离线，房主转给 ${h.name}`;
      }
    } else {
      room.message = `${player.name} 已离线`;
    }
    broadcast(room);
  });
});
function handleMessage(ws, m) {
  const type = m.type;
  if (type === 'create') return createHuman(ws, m.name);
  if (type === 'join') return joinHuman(ws, m.code, m.name);
  if (type === 'resume') return resumeHuman(ws, m.code, m.token);
  const { room, player } = ctxOf(ws);
  if (!room || !player) return fail(ws, '请先创建或加入房间');
  if (type === 'leave') {
    const old = room; leaveHuman(room, player);
    send(ws, { type: 'left' }); ws._roomCode = null; ws._playerId = null;
    if (rooms.has(old.code)) broadcast(old);
    return;
  }
  if (type === 'heartbeat') { ws.isAlive = true; return; }
  if (!player.alive && type !== 'chat') return fail(ws, '你已经出局了');
  if (type === 'start' || type === 'next') {
    if (room.hostId !== player.id) return fail(ws, '只有房主可以开场');
    if (room.phase !== 'lobby' && room.phase !== 'reveal') return fail(ws, '现在不能开下一场');
    if (room.phase === 'lobby' && room.started) return fail(ws, '这局已经开始');
    return startAuction(room, m.venueId);
  }
  if (type === 'begin') {
    if (room.hostId !== player.id) return fail(ws, '只有房主可以开始出价');
    if (room.phase !== 'briefing') return fail(ws, '当前不能开始出价');
    return beginBidding(room);
  }
  if (type === 'bid') {
    if (room.phase !== 'bidding') return fail(ws, '现在不是出价时间');
    return placeBid(room, player, m.amount);
  }
  if (type === 'fold') {
    if (room.phase !== 'bidding') return;
    return fold(room, player);
  }
  if (type === 'restart') {
    if (room.phase !== 'gameover') return fail(ws, '只有结束时才能重开');
    if (room.hostId !== player.id) return fail(ws, '只有房主可以重开');
    return restartRoom(room);
  }
  if (type === 'chat') {
    const text = String(m.text || '').replace(/[<>]/g, '').trim().slice(0, 80);
    if (!text) return;
    room.message = `${player.name}: ${text}`;
    broadcast(room);
    return;
  }
}

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { try { ws.terminate(); } catch (e) {} continue; }
    ws.isAlive = false; try { ws.ping(); } catch (e) {}
  }
}, 30000);
const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyConnected = room.players.some(p => !p.isBot && p.connected);
    if (!anyConnected && now - room.createdAt > 10 * 60 * 1000) {
      clearRoomTimers(room); rooms.delete(code);
    }
  }
}, 60000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Blackbox Auction online server listening on http://0.0.0.0:${PORT}`);
});
process.on('SIGTERM', () => {
  clearInterval(heartbeat); clearInterval(cleanup);
  for (const room of rooms.values()) clearRoomTimers(room);
  wss.close(); server.close(() => process.exit(0));
});
