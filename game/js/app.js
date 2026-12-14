// === 黑箱竞拍 · 主程序 ===

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const fmt = (n) => (n < 0 ? '-¥' : '¥') + Math.abs(Math.round(n)).toLocaleString('zh-CN');
const fmtShort = (n) => n >= 10000 ? (n/10000).toFixed(1) + '万' : Math.round(n).toLocaleString('zh-CN');
const rand = (a,b) => a + Math.random() * (b-a);
const randInt = (a,b) => Math.floor(rand(a,b+1));
const pick = (arr) => arr[Math.floor(Math.random()*arr.length)];
function weightedPick(weights) {
  const entries = Object.entries(weights).filter(([k,v]) => v > 0);
  const total = entries.reduce((s,[,v]) => s+v, 0);
  let r = Math.random()*total;
  for (const [k,v] of entries) { r -= v; if (r <= 0) return k; }
  return entries[entries.length-1][0];
}

// === 全局状态 ===
let state = null;
const SAVE_KEY = 'blackbox_auction_save_v1';
const SLOT_KEY = 'blackbox_auction_slots_v1';
const SLOT_COUNT = 3;
const TARGET_CASH = 3000000;   // 先到 300 万者赢
const MIN_ACCESS = 10000;      // 低于最低场次门槛且无藏品 = 破产
const NPC_START = {
  rookie: [120000, 200000],
  veteran: [260000, 420000],
  elite: [450000, 700000],
  legend: [700000, 1000000],
};

// 开箱动画定时器（需在 render 之前声明）
let revealTimers = [];
function clearRevealTimers() {
  revealTimers.forEach(t => clearTimeout(t));
  revealTimers = [];
  window.__skipReveal = null;
}

function loadMeta() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultMeta();
    return mergeMeta(JSON.parse(raw));
  } catch (e) { return defaultMeta(); }
}
function mergeMeta(d) {
  const def = defaultMeta();
  d = d || {};
  return Object.assign(def, d, {
    discovered: d.discovered || [],
    achievements: d.achievements || [],
    upgrades: d.upgrades || {},
    daily: Object.assign(def.daily, d.daily || {}),
  });
}
function defaultMeta() {
  return {
    discovered: [], achievements: [],
    rep: 0, repLevel: 1, credits: 0,
    upgrades: {},
    bestCash: 0, totalAuctions: 0, totalWins: 0, lifetimeProfit: 0,
    gifted: false,
    daily: { date: '', tasks: [], progress: {}, claimed: [], streak: 0, lastDate: '' },
  };
}
function saveMeta() {
  if (!state || !state.meta) return;
  try {
    const m = state.meta;
    const payload = {
      discovered: [...(state.discovered || [])],
      achievements: [...(state.achievements || [])],
      rep: m.rep, repLevel: m.repLevel, credits: m.credits,
      upgrades: m.upgrades,
      bestCash: m.bestCash, totalAuctions: m.totalAuctions,
      totalWins: m.totalWins, lifetimeProfit: m.lifetimeProfit,
      gifted: m.gifted,
      daily: m.daily,
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
    // 存档内的元进度也同步一份，读档时以存档为准，避免两个存档互相串进度
    if (state._slot != null) {
      const slots = loadSlots();
      if (slots[state._slot]) {
        slots[state._slot].meta = payload;
        slots[state._slot].updatedAt = Date.now();
        writeSlots(slots);
      }
    }
  } catch (e) { /* 隐私模式下静默失败 */ }
}

// ---------- 元进度工具 ----------
function repTier(rep) {
  let tier = REP_LEVELS[0];
  for (const t of REP_LEVELS) if (rep >= t.need) tier = t;
  return tier;
}
function nextRepTier(rep) {
  for (const t of REP_LEVELS) if (rep < t.need) return t;
  return null;
}
function grantRep(amount, why) {
  const m = state.meta;
  m.rep += amount;
  const tier = repTier(m.rep);
  while (m.repLevel < tier.lv) {
    m.repLevel++;
    const cfg = REP_LEVELS[m.repLevel - 1];
    if (cfg && cfg.credit) {
      m.credits += cfg.credit;
      toast(`声望提升 · Lv${m.repLevel} · 信誉币 +${cfg.credit}`);
    }
  }
  if (why) addLog(`声望 +${amount}（${why}）`);
  saveMeta();
}
function upLv(id) { return (state.meta && state.meta.upgrades[id]) || 0; }
function upgradeCost(up, cur) { return up.cost + cur * 6; }
function buyUpgrade(charId, upId) {
  const up = (UPGRADES[charId] || []).find(u => u.id === upId);
  if (!up) return;
  const cur = upLv(upId);
  if (cur >= up.max) { toast('该项已满级'); return; }
  const cost = upgradeCost(up, cur);
  if (state.meta.credits < cost) { toast('信誉币不足'); return; }
  state.meta.credits -= cost;
  state.meta.upgrades[upId] = cur + 1;
  saveMeta();
  AudioSys.reveal('epic');
  toast(`强化完成：${up.name} Lv${cur + 1}`);
  if (state.phase === 'charSelect') {
    const right = $('.char-right');
    if (right) { right.innerHTML = charRightHtml(); bindCharRight(); }
    updateTopbar();
  } else render();
}

// ---------- 每日任务 ----------
function todayKey() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function ensureDaily() {
  const m = state.meta;
  const today = todayKey();
  if (m.daily.date === today) return;
  ensureDailyWith(m);
  const sr = STREAK_REWARDS[Math.min(m.daily.streak, STREAK_REWARDS.length) - 1];
  if (sr) setTimeout(() => toast(`连续签到 ${m.daily.streak} 天 · 声望 +${sr.rep} · 信誉币 +${sr.credit}`), 700);
  saveMeta();
}
function dailyProgress(taskId, n) {
  ensureDaily();
  const d = state.meta.daily;
  if (!d.tasks.includes(taskId)) return;
  const t = DAILY_TASKS.find(x => x.id === taskId);
  if (!t) return;
  const before = d.progress[taskId] || 0;
  const after = before + n;
  d.progress[taskId] = after;
  if (after >= t.target && !d.claimed.includes(taskId)) {
    d.claimed.push(taskId);
    state.meta.rep += t.rep;
    state.meta.credits += t.credit;
    const tier = repTier(state.meta.rep);
    while (state.meta.repLevel < tier.lv) { state.meta.repLevel++; const c = REP_LEVELS[state.meta.repLevel - 1]; if (c && c.credit) state.meta.credits += c.credit; }
    toast(`每日任务达成：${t.name} · 声望 +${t.rep} · 信誉币 +${t.credit}`);
  }
  saveMeta();
}
function dailyList() {
  ensureDaily();
  const d = state.meta.daily;
  return d.tasks.map(id => {
    const t = DAILY_TASKS.find(x => x.id === id);
    if (!t) return null;
    const p = Math.min(d.progress[id] || 0, t.target);
    return { ...t, cur: p, done: d.claimed.includes(id) };
  }).filter(Boolean);
}

// ---------- 存档 / 世界 ----------
function loadSlots() {
  try {
    const raw = localStorage.getItem(SLOT_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    const out = [];
    for (let i = 0; i < SLOT_COUNT; i++) out.push(arr[i] || null);
    return out;
  } catch (e) { return [null, null, null]; }
}
function writeSlots(arr) {
  try { localStorage.setItem(SLOT_KEY, JSON.stringify(arr)); } catch (e) {}
}
function aiTierDiff(t) { return t === 'legend' ? 1.3 : t === 'elite' ? 1.15 : t === 'rookie' ? 0.75 : 1; }

function buildWorldNPCs(saved) {
  const map = {};
  for (const cfg of OPPONENTS) {
    const ai = new AIBidder(cfg, aiTierDiff(cfg.tier));
    const s = saved && saved[cfg.id];
    if (s) {
      ai.cash = Math.max(0, Math.round(s.cash || 0));
      ai.eliminated = !!s.eliminated;
      ai.worldWins = s.wins || 0;
      ai.worldLosses = s.losses || 0;
      if (Array.isArray(s.history)) ai.history = s.history.slice(-12);
    } else {
      const [lo, hi] = NPC_START[cfg.tier] || NPC_START.veteran;
      ai.cash = Math.round(rand(lo, hi));
      ai.eliminated = false;
      ai.worldWins = 0;
      ai.worldLosses = 0;
    }
    map[cfg.id] = ai;
  }
  return map;
}

function worldLeaderCash() {
  let max = state.cash || 0;
  Object.values(state.aiPool || {}).forEach(a => { if (!a.eliminated) max = Math.max(max, a.cash); });
  return max;
}

function serializeWorld() {
  if (!state || !state.char || state._slot == null) return null;
  const npc = {};
  Object.values(state.aiPool || {}).forEach(a => {
    npc[a.id] = {
      cash: Math.round(a.cash), eliminated: !!a.eliminated,
      wins: a.worldWins || 0, losses: a.worldLosses || 0,
      history: (a.history || []).slice(-12),
    };
  });
  return {
    v: 1, slot: state._slot, charId: state.char.id,
    cash: Math.round(state.cash), startCash: Math.round(state.startCash),
    target: state.target || TARGET_CASH,
    auctionsPlayed: state.auctionsPlayed || 0,
    totalProfit: Math.round(state.totalProfit || 0),
    streakWin: state.streakWin || 0, bestStreak: state.bestStreak || 0,
    inventory: (state.inventory || []).map(it => ({ id: it.id, value: Math.round(it.value) })),
    npc,
    meta: JSON.parse(JSON.stringify(state.meta)),
    result: state.result || null, reason: state.endReason || '',
    over: !!(state.result || state.phase === 'gameOver'),
    updatedAt: Date.now(),
  };
}

function saveWorld() {
  const data = serializeWorld();
  if (!data) return;
  const slots = loadSlots();
  slots[data.slot] = data;
  writeSlots(slots);
}

function loadWorld(slotIndex) {
  const slot = loadSlots()[slotIndex];
  if (!slot) return;
  const char = CHARACTERS.find(c => c.id === slot.charId) || CHARACTERS[0];
  const meta = mergeMeta(slot.meta || {});
  ensureDailyWith(meta);
  const inventory = (slot.inventory || []).map(x => {
    const base = ITEM_MAP[x.id];
    return base ? { ...base, value: Math.round(x.value) } : null;
  }).filter(Boolean);
  state = {
    phase: slot.over ? 'gameOver' : 'venueSelect',
    char, _slot: slotIndex,
    skillUsesMax: char.id === 'engineer' ? 3 : 2,
    skillUses: char.id === 'engineer' ? 3 : 2,
    cash: Math.round(slot.cash || 0), startCash: Math.round(slot.startCash || 0),
    target: slot.target || TARGET_CASH,
    inventory,
    discovered: new Set(meta.discovered),
    achievements: new Set(meta.achievements),
    meta,
    venue: null, container: null, hints: {}, estimate: 0,
    biddingRound: 0, maxRounds: 5, accessReq: 0, premiumRate: 0, feeRate: 0,
    winnerCommission: 0, winnerFee: 0, lastPremium: 0,
    folded: new Set(), bidHistory: [], currentBids: [], winner: null, playerMaxBid: 0,
    totalProfit: Math.round(slot.totalProfit || 0),
    _settledProfit: Math.round(slot.totalProfit || 0),
    auctionsPlayed: slot.auctionsPlayed || 0,
    bigWins: 0, log: [],
    playerModel: new PlayerModel(),
    ais: [], aiPool: buildWorldNPCs(slot.npc || {}),
    event: null,
    streakWin: slot.streakWin || 0, bestStreak: slot.bestStreak || 0,
    autoBid: { on: false, cap: 0, step: 0.06 },
    inspect: { used: 0, max: 2, results: [], spent: 0 },
    result: slot.result || null, endReason: slot.reason || '',
  };
  if (char.id === 'appraiser') {
    const extra = meta.upgrades['ap_grip'] || 0;
    state.skillUsesMax += extra;
    state.skillUses += extra;
  }
  render();
}

function evaluateWorld() {
  if (!state || state.result) return;
  const npcs = Object.values(state.aiPool || {});
  if (state.cash >= state.target) {
    state.result = 'win';
    state.endReason = `你率先达到 ${fmt(state.target)}`;
    return;
  }
  const npcWinner = npcs.filter(a => !a.eliminated && a.cash >= state.target)
    .sort((a, b) => b.cash - a.cash)[0];
  if (npcWinner) {
    state.result = 'lose';
    state.endReason = `${npcWinner.name} 率先达到 ${fmt(state.target)}`;
    return;
  }
  const out = [];
  npcs.forEach(a => {
    if (!a.eliminated && a.cash < MIN_ACCESS) {
      a.eliminated = true;
      out.push(a.name);
    }
  });
  if (out.length) toast(`${out.join('、')} 资金耗尽，退出竞拍`);
  const alive = npcs.filter(a => !a.eliminated);
  if (state.cash < MIN_ACCESS && (!state.inventory || !state.inventory.length)) {
    state.result = 'lose';
    state.endReason = '资金耗尽，且没有可抵押的藏品';
    return;
  }
  if (!alive.length) {
    state.result = 'win';
    state.endReason = '所有对手都已破产，你是最后的竞拍者';
    return;
  }
}

function worldBalances() {
  const rows = [{ id: 'player', name: '你', cash: state.cash, me: true, eliminated: false, char: state.char.name }];
  Object.values(state.aiPool || {}).forEach(a => {
    rows.push({ id: a.id, name: a.name, cash: a.cash, me: false, eliminated: !!a.eliminated,
      tier: a.tier, color: a.color });
  });
  rows.sort((a, b) => (a.eliminated === b.eliminated ? b.cash - a.cash : a.eliminated ? 1 : -1));
  return rows;
}

function standingsHtml(cls = '') {
  return `<div class="standings ${cls}">
    <div class="standings-head">目标 ${fmt(state.target || TARGET_CASH)} · 资金榜 <span>公开余额</span></div>
    <div class="standings-list">
      ${worldBalances().map((r, i) => `
        <div class="standing ${r.me ? 'me' : ''} ${r.eliminated ? 'out' : ''}">
          <b>${String(i + 1).padStart(2, '0')}</b>
          <span>${r.name}</span>
          <i>${r.eliminated ? 'OUT' : fmt(r.cash)}</i>
        </div>`).join('')}
    </div>
  </div>`;
}


function newGame(characterId, slot) {
  const char = CHARACTERS.find(c => c.id === characterId);
  const meta = loadMeta();
  ensureDailyWith(meta);
  // 新人礼包：首次进入给 10 信誉币，立刻能体验强化树
  if (!meta.gifted && !meta.totalAuctions) { meta.gifted = true; meta.credits += 10; }
  let skillUses = char.id === 'engineer' ? 3 : 2;
  // 「第三把尺」是鉴定师的专属强化，不能给其他角色白送次数
  if (char.id === 'appraiser') skillUses += (meta.upgrades['ap_grip'] || 0);
  const startCash = 400000 + Math.min(200000, meta.rep * 30);
  state = {
    phase: 'venueSelect',
    char,
    _slot: (slot == null ? null : slot),
    skillUsesMax: skillUses,
    skillUses: skillUses,
    cash: startCash,
    startCash,
    target: TARGET_CASH,
    inventory: [],
    discovered: new Set(meta.discovered),
    achievements: new Set(meta.achievements),
    meta,
    venue: null,
    container: null,
    hints: {},
    estimate: 0,
    biddingRound: 0,
    maxRounds: 5,
    folded: new Set(),
    bidHistory: [],
    currentBids: [],
    winner: null,
    playerMaxBid: 0,
    accessReq: 0, winnerCommission: 0, winnerFee: 0,
    premiumRate: 0, feeRate: 0,
    lastPremium: 0,
    totalProfit: 0,
    _settledProfit: 0,
    auctionsPlayed: 0,
    bigWins: 0,
    log: [],
    playerModel: new PlayerModel(),
    ais: [],
    aiPool: buildWorldNPCs(),   // 整个存档共享的对手余额/战绩
    event: null,
    streakWin: 0,
    bestStreak: 0,
    autoBid: { on: false, cap: 0, step: 0.06 },
    inspect: { used: 0, max: 2, results: [], spent: 0 },
    result: null, endReason: '',
  };
  saveWorld();
  render();
}

// 每日任务初始化（不依赖 state 的版本，用于 newGame 之前）
function ensureDailyWith(meta) {
  const today = todayKey();
  if (meta.daily.date === today) return;
  const y = new Date(Date.now() - 86400000);
  const yKey = y.getFullYear() + '-' + String(y.getMonth() + 1).padStart(2, '0') + '-' + String(y.getDate()).padStart(2, '0');
  meta.daily.streak = (meta.daily.lastDate === yKey) ? (meta.daily.streak || 0) + 1 : 1;
  meta.daily.lastDate = today;
  const seed = today.split('-').reduce((a, b) => a * 31 + parseInt(b, 10), 7);
  const pool = DAILY_TASKS.slice();
  const picked = [];
  for (let i = 0; i < 3 && pool.length; i++) {
    const idx = (seed + i * 13) % pool.length;
    picked.push(pool.splice(idx, 1)[0]);
  }
  meta.daily.date = today;
  meta.daily.tasks = picked.map(t => t.id);
  meta.daily.progress = {};
  meta.daily.claimed = [];
  const sr = STREAK_REWARDS[Math.min(meta.daily.streak, STREAK_REWARDS.length) - 1];
  if (sr) { meta.rep += sr.rep; meta.credits += sr.credit; }
  const tier = repTier(meta.rep);
  while (meta.repLevel < tier.lv) { meta.repLevel++; const c = REP_LEVELS[meta.repLevel - 1]; if (c && c.credit) meta.credits += c.credit; }
}


function selectVenue(venueId) {
  const v = VENUES.find(x => x.id === venueId);
  const access = effectiveEntry(v);
  if (state.cash < access) {
    toast(`资金不足：该场入场费 ${fmt(access)}`);
    return;
  }
  state.venue = v;
  state.accessReq = access;
  state.entryPaid = access;
  state.cash -= access;
  state.totalProfit -= access;
  state.premiumRate = effectivePremium(v);
  state.feeRate = effectiveFeeRate(v);
  state.maxRounds = v.rounds || 5;

  // 先抽事件再抽对手：事件里的「神秘大买家」需要在组局时生效
  rollEvent();
  rollRivals(v);
  state.phase = 'briefing';
  generateContainer();
  const world = { target: state.target, playerCash: state.cash, leaderCash: worldLeaderCash() };
  const buyerRate = state.premiumRate + state.feeRate;
  state.ais.forEach(ai => ai.prepareAuction(state.container, state.venue, state.char.id, state.event, buyerRate, world));
  if (state.event && state.event.extraClue) grantBonusClue();
  if (state.char.id === 'broker' && upLv('br_ins') > 0) {
    state.hints.count = state.container.count;
    state.estimate = estimateContainer(state.container, state.venue, state.hints, state.char.id);
    addLog('渠道消息：已探明货柜件数。');
  }
  saveWorld();
  render();
}

// 按场次段位随机抽 NPC
// 对手实例跨场次复用（aiPool）：历史战绩、连胜/连败情绪、对玩家的建模都会累积，
// 玩家在情报板里看到的「史」才有意义，也避免每场重新洗牌导致的性格失真。
function rollRivals(v) {
  const roster = VENUE_ROSTER[v.id] || { tiers: ['veteran'], count: [4, 4] };
  if (!state.aiPool) state.aiPool = buildWorldNPCs();
  // 只从「本场段位 + 还没破产」的对手里抽人；余额是所有存档共享的公开信息
  const pool = OPPONENTS.filter(o => {
    const ai = state.aiPool[o.id];
    return roster.tiers.includes(o.tier) && ai && !ai.eliminated && ai.cash >= v.entry;
  });
  const n = randInt(roster.count[0], roster.count[1]);
  const picked = [...pool].sort(() => Math.random() - 0.5).slice(0, n);

  const seeded = (cfg) => {
    let ai = state.aiPool[cfg.id];
    if (!ai) {
      const [lo, hi] = NPC_START[cfg.tier] || NPC_START.veteran;
      ai = new AIBidder(cfg, aiTierDiff(cfg.tier));
      ai.cash = Math.round(rand(lo, hi));
      state.aiPool[cfg.id] = ai;
    }
    ai.heat = 1;               // 只有拍场事件会改变热度，连胜不惩罚玩家
    // 情绪/连胜只在本场内生效：跨场累积会让所有对手越打越凶，等于隐性难度惩罚
    ai.tilt = 0;
    ai.streak = 0;
    return ai;
  };

  state.ais = picked.map(seeded);
  // 对手也要交同样的入场费，余额变化对所有玩家公开
  state.ais.forEach(ai => { ai.cash = Math.max(0, ai.cash - v.entry); });

  // 事件：临时多一个神秘买家（避免与已抽到的对手撞 id / 撞名）
  if (state.event && state.event.extraRival) {
    const used = new Set(state.ais.map(a => a.id));
    const spare = OPPONENTS.filter(o => {
      const ai = state.aiPool[o.id];
      return !used.has(o.id) && ai && !ai.eliminated && ai.cash >= v.entry;
    }).sort((a, b) => (b.tier === 'legend') - (a.tier === 'legend'))[0];
    if (spare) {
      const ai = seeded(spare);
      ai.isMystery = true;
      ai.cash = Math.max(0, ai.cash - v.entry);
      state.ais.push(ai);
    }
  }
}

// 抽拍场事件（纯随机，不再根据玩家连胜做动态难度）
function rollEvent() {
  const entries = AUCTION_EVENTS.map(e => ({ e, w: e.w }));
  const total = entries.reduce((s, x) => s + x.w, 0);
  let r = Math.random() * total;
  let picked = AUCTION_EVENTS[0];
  for (const { e, w } of entries) {
    r -= w;
    if (r <= 0) { picked = e; break; }
  }
  state.event = picked.id === 'none' ? null : picked;
}

// 事件「小道消息」：给玩家补一条情报
function grantBonusClue() {
  if (state.hints.extraGranted) return;
  state.hints.extraGranted = true;
  const cont = state.container;
  state.hints.rareCount = cont.items.filter(i => ['rare','epic','legendary'].includes(i.rarity)).length;
  state.estimate = estimateContainer(cont, state.venue, state.hints, state.char.id);
  addLog('小道消息：已掌握本柜稀有及以上的件数。');
}

const GRID_COLS = 6; // 仓库网格列数

// 货品外形：占格数 -> [宽, 高]，做成不同大小的长方形（避免过高导致行数爆炸）
function shapeFor(slots) {
  if (slots <= 1) return [1, 1];
  if (slots === 2) return Math.random() < 0.62 ? [2, 1] : [1, 2];
  if (slots === 3) return Math.random() < 0.55 ? [3, 1] : [2, 2];
  return Math.random() < 0.72 ? [4, 1] : [2, 2];
}

// 抽一件：优先保证不与本仓重复
function pickItemFor(v, used) {
  const rarity = weightedPick(v.weights);
  const sameRarity = Object.values(ITEM_MAP).filter(it => it.rarity === rarity);
  const preferred = sameRarity.filter(it => v.cats.includes(it.category));
  let pool = preferred.filter(it => !used.has(it.id));
  if (!pool.length) pool = sameRarity.filter(it => !used.has(it.id));
  if (!pool.length) pool = preferred.length ? preferred : sameRarity;
  return pool.length ? pick(pool) : null;
}

// 二维打包：把不同形状的箱子塞进网格，返回占位与总行数
function packGrid(items, C) {
  const occ = new Set();
  const placements = [];
  const key = (r, c) => r * 1000 + c;
  const fits = (r, c, w, h) => {
    if (c + w > C) return false;
    for (let i = 0; i < h; i++)
      for (let j = 0; j < w; j++)
        if (occ.has(key(r + i, c + j))) return false;
    return true;
  };
  items.forEach((it, idx) => {
    const [w, h] = it.shape;
    let done = false;
    for (let r = 0; !done && r < 60; r++) {
      for (let c = 0; c + w <= C; c++) {
        if (fits(r, c, w, h)) {
          for (let i = 0; i < h; i++)
            for (let j = 0; j < w; j++) occ.add(key(r + i, c + j));
          placements.push({ idx, r, c, w, h });
          done = true; break;
        }
      }
    }
  });
  let rows = 0;
  placements.forEach(p => rows = Math.max(rows, p.r + p.h));
  return { placements, occ, rows: Math.max(rows, 1), key };
}

function generateContainer() {
  const v = state.venue;
  const capacity = v.capacity;
  const items = [];
  const used = new Set();
  let slotsUsed = 0;

  let guard = 0;
  while (slotsUsed < capacity && items.length < v.items[1] && guard++ < 500) {
    const base = pickItemFor(v, used);
    if (!base) break;
    if (slotsUsed + base.slots > capacity) {
      if (items.length >= v.items[0]) break;
      continue;
    }
    used.add(base.id);
    slotsUsed += base.slots;
    // 本场热门品类有市场溢价：让每个场次的价值构成不同
    const hotMul = (v.hot && base.category === v.hot) ? (1 + (v.hotBonus || 0)) : 1;
    const value = Math.round(base.baseValue * v.mult * rand(0.82, 1.18) * hotMul);
    items.push({ ...base, value, shape: shapeFor(base.slots) });
  }

  // 成色
  const conditionRoll = Math.random();
  const condition = conditionRoll < 0.15 ? 'excellent' : conditionRoll > 0.82 ? 'damaged' : 'normal';
  const cm = condition === 'excellent' ? 1.1 : condition === 'damaged' ? 0.78 : 1;
  items.forEach(it => it.value = Math.round(it.value * cm));

  // 大漏：小概率出现一件被低估的「睡货」，让单场有暴富可能
  const jackpotChance = { port: 0.04, dock: 0.06, bonded: 0.09, military: 0.07, antique: 0.12, secret: 0.18 }[v.id] || 0.05;
  let jackpot = null;
  if (items.length && Math.random() < jackpotChance) {
    const pool = items.filter(i => i.rarity !== 'legendary');
    const it = pick(pool.length ? pool : items);
    const mult = rand(2.5, 6);
    it.value = Math.round(it.value * mult);
    it.jackpot = mult;
    jackpot = { name: it.name, mult, value: it.value };
  }

  const total = items.reduce((s, it) => s + it.value, 0);
  const packed = packGrid(items, GRID_COLS);
  // 行情不是稳定的：开箱后才知道这一柜到底是被追捧还是砸在手里
  const rollR = Math.random();
  const marketRoll =
    rollR < 0.08 ? rand(2.2, 3.5) :
    rollR < 0.20 ? rand(1.25, 1.9) :
    rollR < 0.35 ? rand(0.55, 0.90) :
    rollR < 0.42 ? rand(0.25, 0.50) : 1;

  // 线索关联箱内真实品类
  let hint;
  if (Math.random() < 0.85) {
    const cats = [...new Set(items.map(i => i.category))];
    hint = pick(CATEGORY_HINTS[pick(cats)] || HINTS);
  } else {
    hint = pick(HINTS);
  }

  // 仓库网格按「容量」补足行数：占格数少于容量的部分是真实空位，
  // 不能只画到最后一个货箱所在行，否则仓储容量会看起来比标称的小。
  const gridRows = Math.max(packed.rows, Math.ceil(capacity / GRID_COLS));

  // 拍场事件「现场验货」：本场抽检次数 +1，估值也更准
  const accuracy = (state.event && state.event.accuracy) || 0;
  const inspectMax = Math.min(5,
    2 + (accuracy ? 1 : 0)
      + (state.char.id === 'veteran' ? 1 + upLv('vt_deal') : 0)
      + (state.char.id === 'psychologist' ? upLv('ps_calm') : 0));

  state.container = {
    items, total, condition, count: items.length,
    capacity, slotsUsed, emptySlots: capacity - slotsUsed,
    gridCols: GRID_COLS, gridRows,
    hot: v.hot || null, hotBonus: v.hotBonus || 0,
    placements: packed.placements, occ: packed.occ,
    origin: pick(ORIGINS),
    hint,
    jackpot,
    marketRoll,
    class: slotsUsed / capacity > 0.9 ? '满载仓库' : slotsUsed / capacity > 0.65 ? '标准仓库' : '半空仓库',
  };
  state.hints = accuracy ? { accuracy } : {};
  state.estimate = estimateContainer(state.container, v, state.hints, state.char.id);
  state.skillUses = state.skillUsesMax;
  state.folded = new Set();
  state.bidHistory = [];
  state.winner = null;
  state.playerMaxBid = 0;
  state.inspect = { used: 0, max: inspectMax, results: [], spent: 0 };
  state._foldCounted = false;
  state._revealFinished = false;
  // 自动跟价：跨场保留开关与步长，但上限必须按本场估值重设
  if (state.autoBid) state.autoBid.cap = 0;
}

// 极粗略的价值档位：只知道"大概这个量级"，±90%（强化后可收窄）
function roughBand(v, widen) {
  const w = 0.9 * (widen || 1);
  const lo = Math.max(0, Math.round(v * (1 - w) / 100) * 100);
  const hi = Math.round(v * (1 + w) / 100) * 100;
  return { lo, hi, label: `${fmtShort(lo)}~${fmtShort(hi)}` };
}

function useSkill() {
  if (state.skillUses <= 0) return;
  const used = state.skillUsesMax - state.skillUses; // 已用次数
  state.skillUses--;
  const c = state.char;
  const cont = state.container;
  let msg = '';
  switch (c.id) {
    case 'appraiser': {
      // 暗拍里没人能透视箱内具体货品。鉴定师只能随机抽样、给出极粗略的价值档位。
      // 事件「现场验货」会让档位收窄；强化「锐利之眼」每级再收窄 32%。
      const widen = Math.pow(0.68, upLv('ap_eye')) * (state.hints.accuracy ? 0.7 : 1);
      const done = new Set(state.hints.roughIds || []);
      let pool = cont.items.filter(i => !done.has(i.id));
      if (!pool.length) pool = cont.items.slice();
      const picked = [];
      for (let k = 0; k < 2 && pool.length; k++) {
        picked.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      }
      if (!picked.length) { state.skillUses++; render(); return; }
      const bands = picked.map(it => roughBand(it.value, widen));
      state.hints.roughItems = (state.hints.roughItems || []).concat(bands);
      state.hints.roughIds = [...done, ...picked.map(i => i.id)];
      msg = `随机粗鉴 2 件：${bands.map(b => b.label).join(' / ')}`;
      break;
    }
    case 'informant': {
      if (used === 0) {
        // 「顺风耳」每级多公开 1 名对手；默认只公开最强的 2 名，不是全场
        const ranked = [...state.ais].sort((a, b) => b.maxBid - a.maxBid);
        const nShow = Math.min(ranked.length, 2 + upLv('in_ear'));
        const showCash = state.char.id === 'informant' && upLv('in_net') > 0;
        state.hints.rivalBids = ranked.slice(0, nShow).map(ai => ({
          name: ai.name,
          range: [Math.round(ai.maxBid * 0.82), Math.round(ai.maxBid * 1.18)],
          cash: showCash ? ai.cash : 0,
        }));
        msg = `掌握 ${nShow} 名对手的出价区间`;
      } else {
        const strongest = [...state.ais].sort((a,b)=>b.maxBid-a.maxBid)[0];
        state.hints.lockedRival = { name: strongest.name, max: strongest.maxBid };
        msg = `锁定 ${strongest.name} 的心理上限 ${fmt(strongest.maxBid)}`;
      }
      break;
    }
    case 'veteran': {
      if (used === 0) {
        state.hints.origin = cont.origin;
        state.hints.count = cont.count;
        msg = '识别来源与物品总数';
      } else {
        const counts = {};
        cont.items.forEach(i => counts[i.category] = (counts[i.category]||0)+1);
        const top = Object.entries(counts).sort((a,b)=>b[1]-a[1])[0];
        state.hints.mainCategory = top[0];
        msg = `判定箱内主品类为 ${CATEGORIES[top[0]].name}`;
      }
      break;
    }
    case 'engineer': {
      if (used === 0) {
        state.hints.rareCount = cont.items.filter(i => ['rare','epic','legendary'].includes(i.rarity)).length;
        msg = '扫描稀有+件数';
      } else if (used === 1) {
        state.hints.epicPlusCount = cont.items.filter(i => ['epic','legendary'].includes(i.rarity)).length;
        msg = '扫描史诗+件数';
      } else {
        state.hints.commonCount = cont.items.filter(i => ['common','uncommon'].includes(i.rarity)).length;
        msg = '扫描普通/杂物件数';
        if (upLv('en_scan') > 0) {
          const top = [...cont.items].sort((a, b) => b.value - a.value)[0];
          state.hints.topRarity = top ? top.rarity : 'common';
          msg += ' · 锁定最高品质档位';
        }
      }
      break;
    }
    case 'psychologist': {
      state.hints.showConfidence = true; // 被动常驻
      if (used === 0) {
        state.hints.bluffers = state.ais.filter(ai => ai.willBluff).map(ai => ai.name);
        msg = '标记诈唬对手';
      } else {
        state.hints.tilted = state.ais.filter(ai => ai.tilt > 0.35).map(ai => ai.name);
        msg = '揭示对手上头状态';
      }
      break;
    }
    case 'broker': {
      if (used === 0) {
        const legend = cont.items.find(i => i.rarity === 'legendary');
        state.hints.legendary = !!legend;
        state.hints.legendaryCat = legend ? CATEGORIES[legend.category].name : null;
        msg = legend ? `! 含传说级藏品（${state.hints.legendaryCat}类）` : '未发现传说级藏品';
      } else {
        const cats = [...new Set(cont.items.filter(i => ['epic','legendary'].includes(i.rarity)).map(i => i.category))];
        state.hints.epicPlusCats = cats.map(c => CATEGORIES[c].name);
        msg = `史诗及以上品类：${state.hints.epicPlusCats.join('、') || '无'}`;
      }
      break;
    }
  }
  state.estimate = estimateContainer(cont, state.venue, state.hints, c.id);
  addLog(`使用技能【${c.skill}】：${msg}。`);
  AudioSys.bid();
  if (state.phase === 'briefing') refreshBriefing(); else render();
}

function startBidding() {
  state.phase = 'bidding';
  state.biddingRound = 1;
  state.currentBids = [];
  // 自动跟价的上限按本场估值兜底，避免沿用上一场的目标价
  if (state.autoBid && state.autoBid.on && !state.autoBid.cap) {
    state.autoBid.cap = Math.round(state.estimate * 1.5);
  }
  render();
}

function submitBid(rawBid) {
  // rawBid: number 或 'fold'
  const round = state.biddingRound;
  const prevRound = state.bidHistory[state.bidHistory.length-1];
  const currentLead = prevRound ?
    Math.max(...prevRound.bids.map(b => b.bid || 0)) : 0;

  const bids = [];
  if (rawBid === 'fold' || state.folded.has('player')) {
    // 同一场只记一次「主动止损」，否则每日任务会被多轮放弃刷满
    if (!state.folded.has('player')) {
      state.folded.add('player');
      state.playerModel.recordFold();
      if (state.autoBid) state.autoBid.on = false;   // 主动放弃后自动跟价必须停
      if (!state._foldCounted) { state._foldCounted = true; dailyProgress('fold', 1); }
    }
    bids.push({ id:'player', name:'你', bid:null, folded:true });
  } else {
    const bid = Math.round(Number(rawBid));
    // 校验放在清计时器之前：输错金额不应把倒计时弄没
    if (!isFinite(bid) || bid < 100) { toast('出价至少为 ¥100'); return; }
    if (bid * (1 + buyerCostRate()) > state.cash) {
      toast(`落槌价 + 佣金/交割费超过当前资金 ${fmt(state.cash)}`);
      return;
    }
    if (round > 1 && bid < currentLead) { toast(`加价轮不能低于当前最高价 ${fmt(currentLead)}`); return; }
    state.playerMaxBid = Math.max(state.playerMaxBid, bid);
    bids.push({ id:'player', name:'你', bid, folded:false });
  }

  clearRoundTimer();
  for (const ai of state.ais) {
    const bid = ai.getBid(round, currentLead, state.ais.length + 1, state.playerModel, state.maxRounds);
    bids.push({ id: ai.id, name: ai.name, bid, folded: bid === null });
  }

  state.currentBids = bids;
  // 对手互相观察本轮出价（建模）
  state.ais.forEach(ai => ai.observeRound(bids, ai.id));
  state.bidHistory.push({ round, bids: bids.map(b => ({...b})) });
  state.phase = 'bidReveal';
  AudioSys.gavel();
  render();
}

function advanceBidding() {
  const bids = state.bidHistory[state.bidHistory.length-1].bids;
  const valid = bids.filter(b => b.bid !== null && b.bid > 0).sort((a,b) => b.bid - a.bid);

  if (valid.length === 0) {
    resolveAuction(null);
    return;
  }

  // 至少打满两轮再允许「差距过大直接落槌」，避免第一轮就结束、每场都像走过场
  const clearWinner = valid.length === 1 ||
    (state.biddingRound >= 2 && (valid[0].bid - valid[1].bid) / valid[0].bid > 0.18);

  if (state.biddingRound >= state.maxRounds || clearWinner) {
    resolveAuction(valid[0]);
  } else {
    state.biddingRound++;
    state.phase = 'bidding';
    render();
    // 自动跟价：开启后每轮自动出价，无需反复点击
    if (state.autoBid && state.autoBid.on && !state.folded.has('player')) {
      const lead = valid[0].bid;
      const mine = bids.find(b => b.id === 'player');
      const myBid = mine ? mine.bid : 0;
      // 自己已经领先时不要自抬价：只按原价续一轮
      const ab = (myBid > 0 && myBid >= lead) ? myBid : autoBidFor(lead);
      if (ab !== null) {
        const inp = $('#bid-input');
        if (inp) inp.value = ab;
        const roundNow = state.biddingRound;
        setTimeout(() => {
          if (state.phase !== 'bidding' || state.biddingRound !== roundNow) return;
          submitBid(ab);
        }, 420);
      } else {
        state.autoBid.on = false;
        const cb = $('#ab-check'); if (cb) cb.checked = false;
        toast('自动跟价已超出上限，停止跟价');
      }
    }
  }
}

// 自动跟价：返回本轮自动出价，或 null（超上限/未开启）
function autoBidFor(lead) {
  const ab = state.autoBid;
  if (!ab || !ab.on) return null;
  if (!lead) return null;
  const maxHammer = maxHammerAffordable();
  const target = Math.min(maxHammer, Math.round(lead * (1 + ab.step)));
  if (target > ab.cap) return null;
  if (target <= lead) return null;
  return Math.max(target, Math.round(lead * 1.01));
}

function resolveAuction(winner) {
  const cont = state.container;
  state.winner = winner;
  const roll = cont.marketRoll || 1;
  if (roll !== 1) {
    cont.items.forEach(it => { it.value = Math.round(it.value * roll); });
    cont.total = cont.items.reduce((s, it) => s + it.value, 0);
    if (cont.jackpot) cont.jackpot.value = Math.round(cont.jackpot.value * roll);
  }
  let profit = 0;
  const commission = winner ? Math.round(winner.bid * (state.premiumRate || 0)) : 0;
  const settleFee = winner ? Math.round(winner.bid * (state.feeRate || 0)) : 0;
  state.winnerCommission = commission;
  state.winnerFee = settleFee;

  if (winner) {
    if (winner.id === 'player') {
      profit = cont.total - winner.bid - commission - settleFee;
      state.cash += cont.total - winner.bid - commission - settleFee;
      state.totalProfit += profit;
      if (profit > 20000) state.bigWins++;
      let newN = 0;
      cont.items.forEach(it => {
        state.inventory.push(it);
        if (!state.discovered.has(it.id)) newN++;
        state.discovered.add(it.id);
      });
      if (newN) dailyProgress('collect5', newN);
      state.lastNew = newN;
      // 仅用玩家自己的有效出价进行建模
      if (state.playerMaxBid > 0) state.playerModel.record(state.playerMaxBid, cont.total);
      addLog(`你以 ${fmt(winner.bid)} 拍下货柜（佣金 ${fmt(commission)} + 交割 ${fmt(settleFee)}），开出 ${fmt(cont.total)}，净赚 ${fmt(profit)}。`);
      hitFeedback(true);
      checkAchievements(profit, cont);
    } else {
      const ai = state.ais.find(a => a.id === winner.id);
      const aiProfit = cont.total - winner.bid - commission - settleFee;
      ai.onResult(true, aiProfit, winner.bid);
      ai.cash += cont.total - winner.bid - commission - settleFee;
      // 玩家实际出过价也计入建模（用玩家自己的价，不用 AI 的成交价）
      if (state.playerMaxBid > 0) state.playerModel.record(state.playerMaxBid, cont.total);
      addLog(`${ai.name} 以 ${fmt(winner.bid)} 拿下货柜（含费用 ${fmt(commission + settleFee)}），开出 ${fmt(cont.total)}。`);
    }
  } else {
    addLog('无人出价，货柜流拍。');
  }

  // 未中标的 AI 更新连败/情绪
  state.ais.forEach(ai => {
    if (!winner || winner.id !== ai.id) ai.onResult(false, 0, 0);
  });

  state.auctionsPlayed++;
  settleMeta(winner, profit, cont);
  state.phase = 'reveal';
  render();
}

// 元进度结算：声望、信誉币、每日任务、终身统计
function settleMeta(winner, profit, cont) {
  const m = state.meta;
  const repBefore = m.rep, credBefore = m.credits;
  m.totalAuctions++;
  // 生涯净利按「本场结算前后的累计盈亏差」记账：抵押、成交价差都算进去
  m.lifetimeProfit += state.totalProfit - (state._settledProfit || 0);
  state._settledProfit = state.totalProfit;
  if (winner && winner.id === 'player') {
    m.totalWins++;
    // 连胜只给元进度奖励，不再提高对手出价（不做动态惩罚）
    state.streakWin++;
    state.bestStreak = Math.max(state.bestStreak, state.streakWin);
    if (state.streakWin >= 2) {
      m.credits += Math.min(3, state.streakWin - 1);
      toast(`连胜 ${state.streakWin} 场 · 信誉币 +${Math.min(3, state.streakWin - 1)}`);
    }
    grantRep(Math.round(25 + Math.max(0, profit) / 3000), '竞拍得手');
    m.credits += 1 + (profit > 200000 ? 1 : 0);
  } else {
    state.streakWin = 0;
    grantRep(12, '参与竞拍');
  }
  if (state.cash > m.bestCash) m.bestCash = state.cash;
  dailyProgress('auction3', 1);
  if (winner && winner.id === 'player') {
    dailyProgress('win1', 1);
    if (profit > 300000) dailyProgress('profit', 1);
  }
  if (cont.items.some(i => i.rarity === 'legendary')) dailyProgress('legend', 1);
  if (cont.items.filter(i => ['rare','epic','legendary'].includes(i.rarity)).length >= 3) dailyProgress('rare3', 1);
  if (!winner) dailyProgress('nobid', 1);
  state.lastRep = m.rep - repBefore;
  state.lastCredit = m.credits - credBefore;
  saveMeta();
  evaluateWorld();
  saveWorld();
}

function effectiveEntry(v) {
  // 不退的入场费：每场都要先付，未中标也不退。
  return Math.max(1, Math.round(v.entry));
}

function buyerDiscount() {
  let d = 0;
  if (state.char.id === 'broker') d += 0.20 + 0.08 * upLv('br_fee');
  if (state.char.id === 'engineer') d += 0.06 * upLv('en_disc');
  return Math.min(0.70, d);
}

function effectivePremium(v) {
  const rate = (v.premium || 0) * (1 - buyerDiscount());
  return Math.max(0, Math.round(rate * 1000) / 1000);
}

function effectiveFeeRate(v) {
  const rate = (v.feeRate || 0) * (1 - buyerDiscount());
  return Math.max(0, Math.round(rate * 1000) / 1000);
}

function buyerCostRate() { return (state.premiumRate || 0) + (state.feeRate || 0); }
function maxHammerAffordable() { return Math.floor(state.cash / (1 + buyerCostRate())); }

function checkAchievements(profit, cont) {
  if (profit > 200000) unlock('jackpot');
  if (cont.items.some(i => i.rarity === 'legendary')) unlock('legend');
  if (state.discovered.size >= 30) unlock('collector');
  // resolveAuction 里 auctionsPlayed 在本函数之后自增，这里补上本场
  if (state.auctionsPlayed + 1 >= 10) unlock('veteranBidder');
  if (state.cash >= 800000) unlock('rich');
}
function unlock(id) {
  if (state.achievements.has(id)) return;
  state.achievements.add(id);
  const a = ACHIEVEMENTS[id];
  toast('成就解锁：' + (a ? `${a.name} · ${a.desc}` : id));
  saveMeta();
}

function addLog(text) {
  state.log.unshift({ time: new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}), text });
  if (state.log.length > 30) state.log.pop();
}

function nextAuction() {
  const access = effectiveEntry(state.venue);
  if (state.cash < access) {
    // 本场资金不足以续场：若有更便宜的场次可进入则引导选场，否则结算
    const affordable = VENUES.some(v => state.cash >= effectiveEntry(v));
    if (affordable) {
      toast('当前资金不足以进入本场次，请选择其他拍卖场');
      state.phase = 'venueSelect';
      render();
    } else {
      endGame();
    }
    return;
  }
  state.accessReq = access;
  state.entryPaid = access;
  state.cash -= access;
  state.totalProfit -= access;
  state.premiumRate = effectivePremium(state.venue);
  state.feeRate = effectiveFeeRate(state.venue);
  state.maxRounds = state.venue.rounds || 5;
  rollEvent();
  rollRivals(state.venue);
  generateContainer();
  const world = { target: state.target, playerCash: state.cash, leaderCash: worldLeaderCash() };
  const buyerRate = state.premiumRate + state.feeRate;
  state.ais.forEach(ai => ai.prepareAuction(state.container, state.venue, state.char.id, state.event, buyerRate, world));
  if (state.event && state.event.extraClue) grantBonusClue();
  state.phase = 'briefing';
  saveWorld();
  render();
}

// fold 后快进：自动完成剩余轮次并结算，避免界面死锁
function fastForwardAuction() {
  let guard = 0;
  while (state.phase !== 'reveal' && guard++ < 20) {
    if (state.phase === 'bidding') {
      submitBid('fold');
    } else if (state.phase === 'bidReveal') {
      advanceBidding();
    } else break;
  }
}

function endGame() {
  if (!state.result) {
    state.result = 'lose';
    state.endReason = '你主动结束了本局';
  }
  state.phase = 'gameOver';
  saveWorld();
  render();
}

// === 渲染 ===
function render() {
  const app = $('#app');
  clearRevealTimers();
  // 离开出价页必须停掉落槌倒计时，否则看个图鉴回来已经被自动出价/弃标
  if (!state || state.phase !== 'bidding') clearRoundTimer();
  // 全屏特效（压轴光效/命中闪光）不跨页面残留
  document.body.classList.remove('final-open', 'hit-flash', 'hit-shake');
  const fx = $('#final-fx');
  if (fx) fx.classList.remove('on');
  const cap = $('#final-caption');
  if (cap) cap.classList.remove('on');
  // 转场动画只在"换页面"时播放；同页重绘（点技能/买东西）不闪
  const phaseKey = state ? state.phase : 'menu';
  const changed = app._phaseKey !== phaseKey;
  app._phaseKey = phaseKey;
  if (!state) { app.innerHTML = renderMenu(); bindMenu(); animIn(app, changed); updateTopbar(); return; }
  // 兜底：任何路径构造的 state 都必须带齐这些字段
  if (!state.autoBid) state.autoBid = { on: false, cap: 0, step: 0.06 };
  if (!state.meta) state.meta = loadMeta();
  if (state.streakWin === undefined) state.streakWin = 0;
  if (!state.hints) state.hints = {};
  if (!state.inspect) state.inspect = { used: 0, max: 2, results: [] };
  if (!state.discovered) state.discovered = new Set();
  switch (state.phase) {
    case 'saveSelect':  app.innerHTML = renderSaveSelect(); bindSaveSelect(); break;
    case 'charSelect':  app.innerHTML = renderCharSelect(); bindCharSelect(); break;
    case 'venueSelect': app.innerHTML = renderVenueSelect(); bindVenueSelect(); break;
    case 'briefing':    app.innerHTML = renderBriefing(); bindBriefing(); break;
    case 'bidding':     app.innerHTML = renderBidding(); bindBidding();
                        if (state._timerRound !== state.biddingRound) startRoundTimer(); break;
    case 'bidReveal':   app.innerHTML = renderBidReveal(); bindBidReveal(); break;
    case 'reveal':      app.innerHTML = renderReveal(); bindReveal(); break;
    case 'gameOver':    app.innerHTML = renderGameOver(); bindGameOver(); break;
    case 'collection':  app.innerHTML = renderCollection(); bindCollection(); break;
    case 'howto':       app.innerHTML = renderHowto(); bindHowto(); break;
  }
  animIn(app, changed);
  updateTopbar();
}

// 页面切换时的进入动画（同页重绘不触发，避免"点一下闪一下"）
function animIn(app, changed) {
  if (!changed) return;
  const root = app.firstElementChild;
  if (!root) return;
  root.classList.add('scr-anim');
  setTimeout(() => root.classList.remove('scr-anim'), 320);
}

function updateTopbar() {
  const bar = $('#topbar');
  if (!bar) return;
  const inGame = !!(state && state.char);
  bar.classList.toggle('in-game', inGame);
  // 顶栏整块重绘会闪：用内容缓存，内容没变就不动 DOM
  const paint = (html) => {
    if (bar._html === html) return false;
    bar._html = html;
    bar.innerHTML = html;
    return true;
  };
  const audioBtn = `<button class="audio-toggle ${AudioSys.isEnabled()?'':'off'}" id="btn-audio" title="背景音乐"><span class="bars"><i></i><i></i><i></i></span></button>`;
  const m = state && state.meta;
  const repStat = m ? `<div class="stat"><span>声望</span><b>Lv${m.repLevel}</b></div><div class="stat"><span>信誉币</span><b class="cred">${m.credits}</b></div>` : '';
  if (!state || !state.char) {
    // 主菜单也显示存档里的图鉴进度（之前一直显示 0/149）
    let coll = 0;
    if (state && state.discovered) coll = state.discovered.size;
    else { try { coll = (loadMeta().discovered || []).length; } catch (e) {} }
    paint(`<div class="brand">黑箱竞拍 <span>BLACKBOX AUCTION</span></div>
      <div class="top-stats">${repStat}<div class="stat"><span>藏品图鉴</span><b>${coll}/${ITEMS.length}</b></div></div>
      <div class="top-actions">${audioBtn}</div>`);
    bindTopbarAudio(bar);
    return;
  }
  const lotNo = state.phase === 'gameOver' ? state.auctionsPlayed : state.auctionsPlayed + 1;
  const changed = paint(`
    <div class="brand">黑箱竞拍 <span>BLACKBOX AUCTION</span></div>
    <div class="top-stats">
      <div class="stat"><span>资金</span><b class="${state.cash < 10000 ? 'danger' : ''}">${fmt(state.cash)}</b></div>
      <div class="stat"><span>场次</span><b>${lotNo}</b></div>
      <div class="stat"><span>累计盈亏</span><b class="${state.totalProfit >= 0 ? 'profit' : 'danger'}">${state.totalProfit >= 0 ? '+' : ''}${fmt(state.totalProfit)}</b></div>
      ${repStat}
    </div>
    <div class="top-actions">
      ${audioBtn}
      <button class="ghost sm" data-act="collection">图鉴</button>
      <button class="ghost sm" data-act="howto">玩法</button>
      <button class="ghost sm" data-act="menu">菜单</button>
    </div>`);
  if (!changed) return;
  bindTopbarAudio(bar);
  bar.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
    const a = b.dataset.act;
    if (a === 'menu') { saveWorld(); state = null; render(); }
    else if (a === 'collection' || a === 'howto') {
      // 从图鉴/玩法再点一次不应该把“返回目标”覆盖成自己
      if (state.phase !== 'collection' && state.phase !== 'howto') state._returnPhase = state.phase;
      state.phase = a;
      render();
    }
  });
}

function bindTopbarAudio(bar) {
  const btn = bar.querySelector('#btn-audio');
  if (!btn) return;
  btn.onclick = () => {
    const on = !AudioSys.isEnabled();
    AudioSys.setEnabled(on);
    btn.classList.toggle('off', !on);
  };
}

// ==================== 新手教学 ====================
const TUT_KEY = 'blackbox_tutorial_v1';
let tutIdx = 0;
function tutorialDone() {
  try { return localStorage.getItem(TUT_KEY) === '1'; } catch (e) { return false; }
}
function markTutorialDone() {
  try { localStorage.setItem(TUT_KEY, '1'); } catch (e) {}
}
function tutorialSteps() {
  return [
    {
      k: '01 · THE GOAL',
      title: '先定目标，再上牌桌',
      body: `<p>你不是来收藏的，是来把现金推到目标，或者熬到最后一个没破产的人。</p>
        <ul>
          <li><b>胜利：</b>率先达到 ${fmt(TARGET_CASH)}，或所有对手都破产。</li>
          <li><b>失败：</b>现金低于 ${fmt(MIN_ACCESS)} 且仓库里没有可抵押的藏品。</li>
          <li><b>14 名对手</b>的余额跨场次保留，全部公开；他们也会输到出局。</li>
          <li>3 个存档各自记录世界，换档不会重置对手的余额。</li>
        </ul>`,
      art: `<div class="tut-goal">
        <div><span>你的目标</span><b>${fmt(TARGET_CASH)}</b><small>或者留到最后</small></div>
        <div><span>开局资金</span><b>¥400,000</b><small>不是每场都有</small></div>
        <div><span>公开对手</span><b>14</b><small>余额透明 · 会破产</small></div>
      </div>
      <div class="tut-note">每场都先付入场费，未中标不退；所以这不是“慢慢磨”的游戏。</div>`
    },
    {
      k: '02 · THE LOOP',
      title: '一场拍卖，五步见生死',
      body: `<p>你会在同一场里经历：</p>
        <ol class="tut-loop">
          <li><b>选场</b>：付入场费，选新手场还是高风险场。</li>
          <li><b>看货</b>：读线索，决定要不要花钱抽检。</li>
          <li><b>暗标</b>：2–5 轮同时出价，价高者得。</li>
          <li><b>开箱</b>：真实价值、行情倍率、大漏都在这一刻揭晓。</li>
          <li><b>结算</b>：扣佣金和交割费，算净收益。</li>
        </ol>`,
      art: `<div class="tut-flow">
        <span>选场</span><i>→</i><span>付入场费</span><i>→</i><span>看货</span><i>→</i><span>暗标</span><i>→</i><span>开箱</span>
      </div>
      <div class="tut-note">流拍、没拍中、拍下后行情崩盘，都会亏钱；但大漏和行情暴涨也能一把回本。</div>`
    },
    {
      k: '03 · FEES FIRST',
      title: '先学会算费用，再谈赚钱',
      body: `<p>这个游戏的所有成本都是真的：</p>
        <div class="tut-fee-row"><span>入场费</span><b>¥6,000–¥125,000</b><small>未中标也不退</small></div>
        <div class="tut-fee-row"><span>买家佣金</span><b>15%–22%</b><small>按落槌价算</small></div>
        <div class="tut-fee-row"><span>交割费</span><b>5%–10%</b><small>仓储、保险、鉴定</small></div>
        <div class="tut-fee-row"><span>抽检费</span><b>约估值的 1.5%/次</b><small>每场有限次数</small></div>
        <p class="tut-warn">示例：4.8 万拍下，佣金 15% + 交割 5%，成交后还要再付 9,600。</p>`,
      art: `<div class="tut-receipt">
        <div class="tut-receipt-top">港口仓库 · 一笔账</div>
        <div><span>落槌价</span><b>¥48,000</b></div>
        <div><span>买家佣金 15%</span><b>+ ¥7,200</b></div>
        <div><span>交割费 5%</span><b>+ ¥2,400</b></div>
        <div><span>入场费（已付）</span><b>¥6,000</b></div>
        <div><span>抽检 1 次</span><b>¥767</b></div>
        <div class="tut-total"><span>这一场的真实成本</span><b>¥64,367</b></div>
      </div>`
    },
    {
      k: '04 · RISK',
      title: '估值不是真值，真值是开箱后才知道',
      body: `<p>「当前估值」只是参考，它可能和最终价值接近，也可能完全翻车。</p>
        <ul>
          <li><b>行情倍率</b>：开箱时可能 ×0.25 崩盘，也可能 ×3.5 暴涨。</li>
          <li><b>大漏</b>：小概率出现一件被低估的睡货，价值 ×2.5–×6。</li>
          <li><b>胜者诅咒</b>：如果你按估值甚至高于估值出价，加上费用，赢了也会亏。</li>
          <li>你要找的不是“估得准”，而是<b>买得比真实价值低</b>。</li>
        </ul>`,
      art: `<div class="tut-swing">
        <div class="tut-swing-title">同一条估值线，开箱后三种命</div>
        <div class="tut-bar"><i style="width:32%"></i><span>崩盘 ×0.35</span></div>
        <div class="tut-bar mid"><i style="width:62%"></i><span>正常 ×1.0</span></div>
        <div class="tut-bar high"><i style="width:100%"></i><span>暴涨 / 大漏 ×2.5+</span></div>
      </div>
      <div class="tut-note">这就是过山车的来源：一笔可能暴赚，也可能白交学费。</div>`
    },
    {
      k: '05 · BIDDING',
      title: '暗标：出价不是越高越安全',
      body: `<p>2–5 轮盲拍，最高价拿走货柜；前两轮不会提前结束。</p>
        <ul>
          <li>输入的是<b>落槌价</b>；你的出价上限要扣掉佣金和交割费。</li>
          <li>快捷按钮 60% / 72% / 85% 是相对当前估值的参考，不是保证。</li>
          <li><b>自动出价</b>是上限，不是无限跟：到顶就停。</li>
          <li>倒计时结束没出价 = 弃标；弃标也不能退回入场费。</li>
          <li>前两轮先观察对手，第三轮后差距才会决定是否提前落槌。</li>
        </ul>`,
      art: `<div class="tut-bidmock">
        <div class="tut-bidmock-top"><span>第 1 / 3 轮</span><b>当前最高 —</b></div>
        <div class="tut-bidmock-input"><span>¥</span><b>34,900</b><small>确认出价</small></div>
        <div class="tut-bidmock-quick"><span>保守 60%</span><span>稳健 72%</span><span>激进 85%</span></div>
        <div class="tut-bidmock-note">落槌 34,900 + 佣金 5,235 + 交割 1,745 = 41,880</div>
      </div>`
    },
    {
      k: '06 · REVEAL',
      title: '开箱之后，才是真正的结算',
      body: `<p>开箱会逐件揭示真实价值；最后一件是压轴。</p>
        <ul>
          <li>落槌价、佣金、交割费、抽检费、入场费都会进账单。</li>
          <li>横幅上的<b>行情倍率</b>会乘到整柜货物上；暴跌时，拍到也会亏。</li>
          <li>带「大漏」标记的物品，是这柜的暴富点。</li>
          <li>开箱结束才计算净收益，并推进目标或淘汰。</li>
        </ul>`,
      art: `<div class="tut-reveal">
        <div class="tut-reveal-head"><span>验货完毕</span><b>¥61,938</b><small>行情 ×1.73</small></div>
        <div class="tut-reveal-grid"><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <div class="tut-reveal-sum"><span>成交 48,400</span><span>佣金 7,260</span><span>交割 2,420</span><b>净 +3,858</b></div>
      </div>`
    },
    {
      k: '07 · FIRST RUN',
      title: '第一场，先从港口仓库开始',
      body: `<p>先活下来，再谈暴富。</p>
        <div class="tut-checklist">
          <div><b>1</b><span>先看对手余额：比你富的人可能更敢压价。</span></div>
          <div><b>2</b><span>只在你觉得有差价时抽检；抽检本身也要钱。</span></div>
          <div><b>3</b><span>先用保守 / 稳健出价，别把入场费当沉没成本乱追。</span></div>
          <div><b>4</b><span>只有看到明显低估或想赌大漏时，才用激进价。</span></div>
          <div><b>5</b><span>每场结束看资金和总盈亏；连续亏损就降档。</span></div>
        </div>`,
      art: `<div class="tut-first">
        <div class="tut-first-tag">建议第一场</div>
        <h4>港口仓库</h4>
        <div><span>入场费</span><b>¥6,000</b></div>
        <div><span>佣金 + 交割</span><b>15% + 5%</b></div>
        <div><span>风险</span><b>新手场</b></div>
        <small>先打 3 场，感受行情和费用，再往上走。</small>
      </div>`
    }
  ];
}
function tutorialLabel(k) {
  return ({ '01': '目标', '02': '流程', '03': '费用', '04': '风险', '05': '暗标', '06': '开箱', '07': '第一场' })[k.slice(0, 2)] || '';
}
function tutorialModalHtml() {
  const steps = tutorialSteps();
  const s = steps[tutIdx];
  return `<div class="tut-overlay" id="tutorial-overlay" role="dialog" aria-modal="true" aria-label="新手教学">
    <div class="tut-modal">
      <div class="tut-head"><span>BLACKBOX AUCTION · 新手教学</span><button id="tut-close">跳过</button></div>
      <div class="tut-progress">
        <div class="tut-dots">${steps.map((x, i) => `<button class="tut-dot ${i === tutIdx ? 'on' : ''}" data-i="${i}" aria-label="第 ${i + 1} 步"></button>`).join('')}</div>
        <span>${String(tutIdx + 1).padStart(2, '0')} / ${String(steps.length).padStart(2, '0')} · ${tutorialLabel(s.k)}</span>
      </div>
      <div class="tut-scroll">
        <div class="tut-kicker">${s.k}</div>
        <h2>${s.title}</h2>
        <div class="tut-cols">
          <div class="tut-text">${s.body}</div>
          <div class="tut-art">${s.art}</div>
        </div>
      </div>
      <div class="tut-footer">
        <button class="ghost" id="tut-prev" ${tutIdx === 0 ? 'disabled' : ''}>上一步</button>
        <span class="tut-step-name">${tutorialLabel(s.k)}</span>
        <button class="primary" id="tut-next">${tutIdx === steps.length - 1 ? '去开始竞拍' : '下一步'}</button>
      </div>
    </div>
  </div>`;
}
function closeTutorial(mark = false) {
  if (mark) markTutorialDone();
  const el = $('#tutorial-overlay');
  if (el) el.remove();
  if (window._tutEsc) { document.removeEventListener('keydown', window._tutEsc); window._tutEsc = null; }
  document.body.classList.remove('tut-open');
  const link = $('#btn-tutorial');
  if (link) link.textContent = tutorialDone() ? '新手教学 · 重看' : '第一次来？60 秒新手教学';
}
function showTutorial() {
  const old = $('#tutorial-overlay');
  if (old) old.remove();
  document.body.insertAdjacentHTML('beforeend', tutorialModalHtml());
  document.body.classList.add('tut-open');
  const ov = $('#tutorial-overlay');
  ov.addEventListener('click', e => { if (e.target === ov) closeTutorial(false); });
  $('#tut-close').onclick = () => closeTutorial(true);
  $('#tut-prev').onclick = () => { if (tutIdx > 0) { tutIdx--; showTutorial(); } };
  $('#tut-next').onclick = () => {
    const last = tutIdx >= tutorialSteps().length - 1;
    if (!last) { tutIdx++; showTutorial(); return; }
    markTutorialDone();
    closeTutorial(false);
    AudioSys.startMusic();
    state = { phase: 'saveSelect' };
    render();
  };
  document.querySelectorAll('.tut-dot').forEach(d => d.onclick = () => {
    tutIdx = parseInt(d.dataset.i, 10) || 0;
    showTutorial();
  });
  if (window._tutEsc) document.removeEventListener('keydown', window._tutEsc);
  window._tutEsc = e => { if (e.key === 'Escape') closeTutorial(false); };
  document.addEventListener('keydown', window._tutEsc);
  const next = $('#tut-next');
  if (next) next.focus({ preventScroll: true });
}
function openTutorial() {
  tutIdx = 0;
  showTutorial();
}

function renderMenu() {
  return `
  <div class="menu-screen">
    <div class="menu-bg"></div>
    <div class="menu-content">
      <div class="menu-meta"><span class="dot"></span> 保税港区 · 第 07 号拍卖行 · 暗标专场</div>
      <h1>黑箱<em>竞拍</em></h1>
      <div class="subtitle">SEALED BID — BLACKBOX AUCTION</div>
      <p class="menu-desc">货柜未开封，价值无人知。<br>用线索、技能与心理博弈，在暗标中锁定真金。<br>价高者得，开箱才见生死。</p>
      <div class="menu-buttons">
        <button class="primary lg" id="btn-start">开始竞拍</button>
        <button class="ghost lg" id="btn-howto">玩法说明</button>
      </div>
      <button class="menu-tut" id="btn-tutorial">${tutorialDone() ? '新手教学 · 重看' : '第一次来？60 秒新手教学'}</button>
      <div class="menu-features">
        <span><b>6</b> 竞拍角色</span>
        <span><b>${VENUES.length}</b> 拍卖场</span>
        <span><b>${ITEMS.length}</b> 藏品</span>
        <span><b>${OPPONENTS.length}</b> 位对手</span>
        <span><b>${fmt(TARGET_CASH)}</b> 目标</span>
      </div>
    </div>
  </div>`;
}
function bindMenu() {
  $('#btn-start').onclick = () => { AudioSys.startMusic(); state = { phase:'saveSelect' }; render(); };
  $('#btn-howto').onclick = () => { state = { phase:'howto', _returnPhase:'menu' }; render(); };
  $('#btn-tutorial').onclick = () => { openTutorial(); };
}

function renderSaveSelect() {
  const slots = loadSlots();
  return `
  <div class="screen save-screen">
    <div class="screen-header">
      <h2>选择存档</h2>
      <p>目标：率先达到 ${fmt(TARGET_CASH)}，或成为最后一个没破产的竞拍者 · 每个存档独立记录资金与对手余额</p>
    </div>
    <div class="save-grid">
      ${slots.map((s, i) => {
        if (!s) return `
          <div class="save-card empty" data-new="${i}">
            <div class="save-index">SLOT 0${i+1}</div>
            <div class="save-empty-mark">+</div>
            <div class="save-empty-text">新建竞拍</div>
            <div class="save-sub">从角色选择开始</div>
            <div class="save-includes">资金 · 对手余额 · 强化 · 每日</div>
          </div>`;
        const pct = Math.max(0, Math.min(100, s.cash / (s.target || TARGET_CASH) * 100));
        const char = CHARACTERS.find(c => c.id === s.charId);
        const over = !!s.over;
        return `
          <div class="save-card ${over ? 'over' : 'used'}">
            <div class="save-index">SLOT 0${i+1}<span class="save-auto">AUTO</span></div>
            <div class="save-char">${char ? char.name : '未知身份'}<small>${over ? (s.result === 'win' ? '已通关' : '已结束') : '进行中'}</small></div>
            <div class="save-cash">${fmt(s.cash)}</div>
            <div class="save-bar"><i style="width:${pct}%"></i></div>
            <div class="save-sub">目标 ${fmt(s.target || TARGET_CASH)} · ${Math.round(pct)}%</div>
            <div class="save-meta">${s.auctionsPlayed || 0} 场 · ${new Date(s.updatedAt || Date.now()).toLocaleString('zh-CN', { month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' })}</div>
            ${s.reason ? `<div class="save-reason">${s.reason}</div>` : ''}
            <div class="save-actions">
              <button class="primary sm" data-load="${i}">${over ? '查看结算' : '继续'}</button>
              <button class="ghost sm" data-del="${i}">删除</button>
            </div>
          </div>`;
      }).join('')}
    </div>
    <button class="ghost" id="save-back">返回主菜单</button>
  </div>`;
}
function bindSaveSelect() {
  $$('.save-card').forEach(el => {
    if (el.dataset.new !== undefined) el.onclick = () => {
      state = { phase: 'charSelect', _slot: Number(el.dataset.new) };
      render();
    };
  });
  $$('[data-load]').forEach(b => b.onclick = (e) => {
    e.stopPropagation();
    loadWorld(Number(b.dataset.load));
  });
  $$('[data-del]').forEach(b => b.onclick = (e) => {
    e.stopPropagation();
    const i = Number(b.dataset.del);
    if (!confirm(`删除 SLOT 0${i+1} 的存档？`)) return;
    const slots = loadSlots();
    slots[i] = null;
    writeSlots(slots);
    render();
  });
  const back = $('#save-back'); if (back) back.onclick = () => { state = null; render(); };
}

function renderCharSelect() {
  if (!state.meta) state.meta = loadMeta();
  if (!state.meta.gifted && !state.meta.totalAuctions) { state.meta.gifted = true; state.meta.credits += 10; saveMeta(); }
  if (!state.selChar) state.selChar = CHARACTERS[0].id;
  const sel = CHARACTERS.find(c => c.id === state.selChar) || CHARACTERS[0];

  return `
  <div class="screen char-layout">
    <div class="char-left">
      <div class="screen-header"><h2>选择你的身份</h2><p>点击查看该身份的专属强化</p></div>
      <div class="char-grid">
        ${CHARACTERS.map((c, i) => `
          <div class="char-card ${c.id === sel.id ? 'sel' : ''}" data-id="${c.id}" style="--accent:${c.color}">
            <div class="char-index">${String(i+1).padStart(2,'0')}</div>
            <div class="char-avatar">${c.name[0]}</div>
            <div class="char-name">${c.name}</div>
            <div class="char-title">${c.title}</div>
            <div class="char-desc">${c.desc}</div>
            <div class="char-skill"><b>【${c.skill}】</b>${c.skillDesc}</div>
            <div class="char-passive">${c.passive}</div>
          </div>`).join('')}
      </div>
    </div>
    ${charRightHtml()}
  </div>`;
}

function charRightHtml() {
  const m = state.meta;
  const sel = CHARACTERS.find(c => c.id === state.selChar) || CHARACTERS[0];
  const tier = repTier(m.rep);
  const next = nextRepTier(m.rep);
  const repPct = next ? Math.min(100, (m.rep - tier.need) / (next.need - tier.need) * 100) : 100;
  const ups = UPGRADES[sel.id] || [];
  const tasks = dailyList();
  return `
    <div class="char-right">
      <div class="rep-card">
        <div class="rep-top">
          <span>声望等级</span>
          <b>Lv${tier.lv}</b>
          <i>${m.credits} 信誉币</i>
        </div>
        <div class="rep-track"><i style="width:${repPct}%"></i></div>
        <div class="rep-sub">${next ? `${fmt(m.rep)} / ${fmt(next.need)} 声望 → Lv${next.lv}（奖 ${next.credit} 币）` : '已达最高等级'}</div>
      </div>

      <div class="up-panel">
        <div class="panel-title">专属强化 <span>${sel.name}</span></div>
        ${ups.map(u => {
          const cur = Math.min(upLv(u.id), u.max);
          const maxed = cur >= u.max;
          const cost = upgradeCost(u, cur);
          return `<div class="up-row ${maxed?'maxed':''}">
            <div class="up-main">
              <div class="up-name">${u.name} <small>Lv${cur}/${u.max}</small></div>
              <div class="up-desc">${u.desc}</div>
            </div>
            <button class="up-buy" data-up="${u.id}" ${maxed?'disabled':''}>${maxed?'已满':`${cost} 币`}</button>
          </div>`;
        }).join('')}
      </div>

      <div class="daily-panel">
        <div class="panel-title">每日任务 <span>连续 ${m.daily.streak} 天</span></div>
        ${tasks.map(t => `<div class="dl-row ${t.done?'done':''}">
          <span class="dl-name">${t.name}</span>
          <span class="dl-p">${t.cur}/${t.target}</span>
          <span class="dl-r">+${t.rep}声 +${t.credit}币</span>
        </div>`).join('')}
      </div>

      <div class="enter-row">
        <button class="ghost" id="btn-back">返回</button>
        <button class="primary lg wide" id="btn-enter">以「${sel.name}」入场 →</button>
      </div>
    </div>`;
}
function bindCharRight() {
  $$('.up-buy').forEach(b => b.onclick = (e) => { e.stopPropagation(); buyUpgrade(state.selChar, b.dataset.up); });
  const en = $('#btn-enter'); if (en) en.onclick = () => newGame(state.selChar, state._slot);
  const back = $('#btn-back');
  if (back) back.onclick = () => {
    state = state._slot != null ? { phase: 'saveSelect' } : null;
    render();
  };
}
function bindCharSelect() {
  $$('.char-card').forEach(el => el.onclick = () => {
    if (state.selChar === el.dataset.id) return;
    state.selChar = el.dataset.id;
    AudioSys.tick();
    // 局部更新：不重建整页（避免闪烁）
    $$('.char-card').forEach(c => c.classList.toggle('sel', c.dataset.id === state.selChar));
    const right = $('.char-right');
    if (right) { right.innerHTML = charRightHtml(); bindCharRight(); }
  });
  bindCharRight();
}

function renderVenueSelect() {
  const rows = VENUES.map(v => ({ v, entry: effectiveEntry(v) }));
  const broke = !rows.some(r => state.cash >= r.entry);
  return `
  <div class="screen">
    <div class="screen-header"><h2>选择拍卖场</h2><p>当前资金 ${fmt(state.cash)} · 入场费不退 · 成交后另付佣金与交割费${broke ? ' · 资金不足' : ''}</p></div>
    <div class="venue-grid">
      ${rows.map(({ v, entry }, i) => {
        const locked = state.cash < entry;
        const hot = v.hot ? CATEGORIES[v.hot] : null;
        return `
        <div class="venue-card ${locked ? 'locked' : ''}" data-id="${v.id}" data-entry="${entry}" style="--risk:${v.risk}">
          <div class="venue-img" style="background-image:url('assets/bg/${v.id === 'antique' ? 'bg_auction' : v.id === 'secret' ? 'bg_container' : v.id === 'military' ? 'bg_crates' : 'bg_warehouse'}.jpg')"></div>
          <div class="venue-body">
            <div class="venue-top">
              <div class="venue-tag">${v.tag}</div>
              <div class="venue-num">${String(i+1).padStart(2,'0')}</div>
            </div>
            <h3>${v.name}</h3>
            <p>${v.desc}</p>
            ${hot ? `<div class="venue-hot">本场热门 · ${hot.name} +${Math.round((v.hotBonus || 0) * 100)}%</div>` : ''}
            <div class="venue-meta">
              <span class="fee" title="入场费，未中标不退">${Math.round(entry).toLocaleString('zh-CN')}</span>
              <span class="fee-prem">佣 ${Math.round(effectivePremium(v) * 100)}% · 费 ${Math.round(effectiveFeeRate(v) * 100)}%</span>
              <span class="risk">${Array.from({length:5},(_,k)=>`<i class="${k<v.risk?'on':''}"></i>`).join('')}</span>
              <span class="count">${v.items[0]}–${v.items[1]} ITEMS</span>
            </div>
          </div>
        </div>`;
      }).join('')}
    </div>
    ${standingsHtml()}
    ${state.inventory.length ? `<div class="pawn-bar">
      <div class="pawn-info">仓库藏品 <b>${state.inventory.length}</b> 件 · 合计估值 <b>${fmt(state.inventory.reduce((s,it)=>s+it.value,0))}</b>${broke ? ' · 抵押后可继续' : ''}</div>
      <button class="ghost sm" id="btn-pawn">抵押最贵的一件变现（7 折）</button>
    </div>` : broke ? `<div class="pawn-bar">
      <div class="pawn-info">资金已不足以进入任何拍卖场，本局结束。</div>
      <button class="primary sm" id="btn-broke-end">结算本局</button>
    </div>` : ''}
  </div>`;
}
function bindVenueSelect() {
  $$('.venue-card').forEach(el => {
    if (el.classList.contains('locked')) {
      el.onclick = () => toast(`资金不足：进入该场需要 ${fmt(Number(el.dataset.entry))}`);
      return;
    }
    el.onclick = () => { AudioSys.tick(); selectVenue(el.dataset.id); };
  });
  const pawn = $('#btn-pawn'); if (pawn) pawn.onclick = pawnOne;
  const end = $('#btn-broke-end'); if (end) end.onclick = () => { AudioSys.gavel(); endGame(); };
}

// 抽检掀角：花小钱随机验看一件货（信息要付出代价，这是竞拍的核心张力）
function inspectFee() {
  return Math.max(200, Math.round(venueExpectedValue(state.venue) * 0.015));
}
function doInspect() {
  if (!state.inspect || state.inspect.used >= state.inspect.max) { toast('本场抽检次数已用完'); return; }
  const fee = inspectFee();
  if (state.cash < fee) { toast('资金不足以抽检'); return; }
  const cont = state.container;
  if (!cont.items.length) return;
  state.cash -= fee;
  state.totalProfit -= fee;
  const it = pick(cont.items);
  // 现场验货 / 老兵「退伍证」会让抽检区间更窄
  let spread = (state.event && state.event.accuracy) ? 0.15 : 0.25;
  if (state.char.id === 'veteran' && upLv('vt_ref') > 0) spread = Math.min(spread, 0.15);
  const lo = Math.round(it.value * (1 - spread)), hi = Math.round(it.value * (1 + spread));
  state.inspect.used++;
  state.inspect.spent = (state.inspect.spent || 0) + fee;
  state.inspect.results.push({ name: it.name, lo, hi });
  state.hints.inspected = (state.hints.inspected || []).concat([{ lo, hi }]);
  state.estimate = estimateContainer(cont, state.venue, state.hints, state.char.id);
  addLog(`抽检掀角：验看「${it.name}」，约值 ${fmt(lo)}~${fmt(hi)}（花 ${fmt(fee)}）。`);
  toast(`抽检：${it.name} · ${fmt(lo)}~${fmt(hi)}`);
  AudioSys.openCrate();
  if (state.phase === 'briefing') refreshBriefing(); else render();
}

// 抵押变现：把仓库里最值钱的一件按 7 折换现金，避免资金死局
function pawnOne() {
  if (!state.inventory.length) { toast('仓库里没有可抵押的藏品'); return; }
  let idx = 0;
  state.inventory.forEach((it, i) => { if (it.value > state.inventory[idx].value) idx = i; });
  const it = state.inventory[idx];
  const cash = Math.round(it.value * 0.7);
  state.inventory.splice(idx, 1);
  state.cash += cash;
  state.totalProfit += cash;
  addLog(`抵押「${it.name}」，7 折换得 ${fmt(cash)}。`);
  toast(`已抵押 ${it.name} → ${fmt(cash)}`);
  if (state.meta && state.cash > state.meta.bestCash) state.meta.bestCash = state.cash;
  AudioSys.gavel();
  saveMeta();
  saveWorld();
  evaluateWorld();
  if (state.result) { endGame(); return; }
  // 局部刷新：只更新抵押条，不重建整页
  const bar = $('.pawn-bar');
  if (!state.inventory.length) {
    // 最后一件卖完：若仍然进不了任何场次，必须重绘出「结算本局」按钮，避免死局
    const affordable = VENUES.some(v => state.cash >= effectiveEntry(v));
    if (!affordable) { updateTopbar(); render(); return; }
  }
  if (bar) {
    if (state.inventory.length) {
      const total = state.inventory.reduce((s, x) => s + x.value, 0);
      const info = bar.querySelector('.pawn-info');
      if (info) info.innerHTML = `仓库藏品 <b>${state.inventory.length}</b> 件 · 合计估值 <b>${fmt(total)}</b>`;
    } else {
      bar.remove();
    }
  }
  updateTopbar();
}

function renderBriefing() {
  const c = state.container;
  const hints = state.hints;
  const canSkill = state.skillUses > 0;
  return `
  <div class="auction-room">
    <div class="room-stage">
      <div class="stage-bg" style="background-image:url('assets/bg/bg_container.jpg')"></div>
      <div class="stage-reticle"></div>
      <div class="stage-scan"></div>
      <div class="stage-hud">
        <div><span class="lbl">LOT</span> <b>#${String(state.auctionsPlayed+1).padStart(3,'0')}</b> &nbsp; <span class="lbl">VENUE</span> <b>${state.venue.name}</b></div>
        <div><span class="lbl">STATUS</span> <b>SEALED / 未开封</b></div>
      </div>
      <div class="crate">
        <div class="crate-label">BLACK BOX</div>
        <div class="crate-mark">?</div>
        <div class="crate-sub">SEALED CARGO</div>
      </div>
      <div class="stage-foot">
        <span>等级 <b>${c.class}</b></span>
        <span>件数 <b id="sf-count">${hints.count || '???'}</b></span>
        <span>占格 <b id="sf-slots">${hints.count ? c.slotsUsed + '/' + c.capacity : '???'}</b></span>
        <span>成色 <b class="cond-${c.condition}">${{excellent:'完好',normal:'一般',damaged:'受损'}[c.condition]}</b></span>
      </div>
      ${state.event ? `<div class="event-chip"><b>${state.event.name}</b>${state.event.desc}</div>` : ''}
    </div>

    <div class="room-cols">
      <div class="room-left">
        <div class="container-info">
          <div class="info-row"><span>物品数量</span><b id="info-count">${hints.count ? hints.count+' 件' : '未探明'}</b></div>
          <div class="info-row"><span>仓库容量</span><b>${c.slotsUsed} / ${c.capacity} 格</b></div>
          <div class="info-row"><span>成色</span><b class="cond-${c.condition}">${{excellent:'完好',normal:'一般',damaged:'受损'}[c.condition]}</b></div>
          <div class="info-row"><span>来源</span><b>${hints.origin || '不明来源'}</b></div>
          <div class="info-row"><span>主品类</span><b>${hints.mainCategory ? CATEGORIES[hints.mainCategory].name : '未探明'}</b></div>
          <div class="info-row"><span>入场费（已付）</span><b>${fmt(state.entryPaid)} · 成交费 ${Math.round(((state.premiumRate||0)+(state.feeRate||0))*100)}%</b></div>
          <div class="info-row"><span>本场热门</span><b class="hot-cat">${c.hot ? `${CATEGORIES[c.hot].name} +${Math.round((c.hotBonus || 0) * 100)}%` : '无'}</b></div>
          <div class="info-row ev-row"><span>拍场事件</span><b class="ev" title="${state.event ? state.event.desc : ''}">${state.event ? `${state.event.name} · ${state.event.desc}` : '风平浪静'}</b></div>
          <div class="info-row"><span>观察线索</span><b>${c.hint}</b></div>
        </div>
        <div class="intel-panel panel-mark">
          <div class="panel-title">情报板 <span>${state.skillUses}/${state.skillUsesMax} 次技能</span></div>
          <div class="intel-list">${renderIntel()}</div>
          ${canSkill ? `<button class="skill-btn" id="btn-skill"><span class="skill-icon">◈</span>使用技能 · ${state.char.skill}<small>剩余 ${state.skillUses}</small></button>` : `<div class="no-skill">技能已耗尽</div>`}
        </div>
        <div class="inspect-box">
          <div class="panel-title">抽检掀角 <span>${state.inspect.max - state.inspect.used} / ${state.inspect.max} 次</span></div>
          <div class="insp-list" id="insp-list">
            ${state.inspect.results.length ? state.inspect.results.map(r=>`<div class="insp-row"><b>${r.name}</b><span>${fmt(r.lo)} ~ ${fmt(r.hi)}</span></div>`).join('') : '<div class="insp-empty">掀开箱角，随机验看一件货的成色与量级</div>'}
          </div>
          <button class="insp-btn" id="btn-inspect" ${state.inspect.used >= state.inspect.max ? 'disabled' : ''}>掀开一角 · ${fmt(inspectFee())}</button>
        </div>
      </div>
      <div class="room-right">
        <div class="estimate-box">
          <div>当前估值 · ESTIMATE</div>
          <div class="estimate-value">${fmt(state.estimate)}</div>
          <div class="estimate-note">仅供参考，实际价值可能相差甚远</div>
        </div>
        <div class="rivals-panel panel-mark">
          <div class="panel-title">竞拍对手 <span>${state.ais.length} 名 · ${state.maxRounds} 轮暗标</span></div>
          ${state.ais.map(ai => {
            const info = ai.publicInfo();
            const bluffTag = hints.bluffers && hints.bluffers.includes(ai.name) ? '<span class="bluff-tag">诈唬？</span>' : '';
            const tiltTag = hints.tilted && hints.tilted.includes(ai.name) ? '<span class="bluff-tag" style="color:#d0912a;border-color:#d0912a">上头</span>' : '';
            const showConf = hints.showConfidence || state.char.id === 'psychologist';
            const hist = ai.history.slice(-5).map(h => h.won ? Math.round(h.bid).toLocaleString('zh-CN') : '—').join(' ');
            const tend = !info.active ? '已退场' : info.eagerness >= 78 ? '激进' : info.eagerness <= 45 ? '谨慎' : '观望';
            return `<div class="rival-row">
              <div class="rival-avatar" style="--c:${ai.color}">${ai.name[0]}</div>
              <div class="rival-main">
                <div class="rival-name">${ai.name}<small class="tier-${ai.tier}">${TIER_LABELS[ai.tier]}·${STYLE_LABELS[ai.style]}</small>${bluffTag}${tiltTag}${(showConf && state.char.id === 'psychologist' && upLv('ps_read') > 0) ? `<span class="tend-tag">${tend}</span>` : ''}</div>
                <div class="rival-desc">${ai.desc}</div>
                ${hints.rivalBids ? (() => { const rb = hints.rivalBids.find(r=>r.name===ai.name); return rb ? `<div class="rival-bid-hint">预估 ${fmt(rb.range[0])} ~ ${fmt(rb.range[1])}${rb.cash ? ` · 资金 ${fmt(rb.cash)}` : ''}</div>` : ''; })() : ''}
                ${hints.lockedRival && hints.lockedRival.name === ai.name ? `<div class="rival-bid-hint">上限 ${fmt(hints.lockedRival.max)}</div>` : ''}
                ${state.char.id === 'informant' && ai.history.length ? `<div class="rival-bid-hint">史 ${hist}</div>` : ''}
                ${showConf ? `<div class="confidence-bar"><i style="width:${info.confidence}%"></i></div>` : ''}
              </div>
              <div class="rival-cash">${(state.char.id === 'informant' && upLv('in_net') > 0) ? fmt(info.cash) : fmtShort(info.cash)}</div>
            </div>`;
          }).join('')}
        </div>
        ${standingsHtml('brief-standings')}
        <button class="primary lg" id="btn-bid-start" style="width:100%">进入竞拍 →</button>
      </div>
    </div>
  </div>`;

}
function renderIntel() {
  const h = state.hints;
  const items = [];
  if (h.roughItems && h.roughItems.length) items.push(`<div class="intel-item"><b>粗鉴样本</b>：${h.roughItems.map(b=>b.label).join(' / ')}</div>`);
  if (h.valueBand) items.push(`<div class="intel-item"><b>整柜货值</b>：${fmt(h.valueBand.lo)} ~ ${fmt(h.valueBand.hi)}</div>`);
  if (h.bigCount !== undefined) items.push(`<div class="intel-item"><b>档次情报</b>：柜内史诗及以上 <b>${h.bigCount}</b> 件</div>`);
  if (h.topRarity && RARITY[h.topRarity]) items.push(`<div class="intel-item"><b>最高档位</b>：<span style="color:${RARITY[h.topRarity].color}">${RARITY[h.topRarity].name}</span></div>`);
  if (h.count) items.push(`<div class="intel-item"><b>数量情报</b>：货柜内含 <b>${h.count}</b> 件物品</div>`);
  if (h.origin) items.push(`<div class="intel-item"><b>来源情报</b>：${h.origin}</div>`);
  if (h.mainCategory) items.push(`<div class="intel-item"><b>主品类</b>：箱内以 ${CATEGORIES[h.mainCategory].name} 为主</div>`);
  if (h.rareCount !== undefined) items.push(`<div class="intel-item"><b>结构扫描·稀有+</b>：共 <b>${h.rareCount}</b> 件</div>`);
  if (h.epicPlusCount !== undefined) items.push(`<div class="intel-item"><b>结构扫描·史诗+</b>：共 <b>${h.epicPlusCount}</b> 件</div>`);
  if (h.commonCount !== undefined) items.push(`<div class="intel-item"><b>结构扫描·普通/杂物</b>：共 <b>${h.commonCount}</b> 件</div>`);
  if (h.legendary !== undefined) items.push(`<div class="intel-item"><b>内幕消息</b>：${h.legendary ? `! 含传说级藏品${h.legendaryCat?'（'+h.legendaryCat+'）':''}` : '未发现传说级藏品'}</div>`);
  if (h.epicPlusCats) items.push(`<div class="intel-item"><b>史诗+品类</b>：${h.epicPlusCats.join('、') || '无'}</div>`);
  if (h.bluffers) items.push(`<div class="intel-item"><b>读心结果</b>：${h.bluffers.length ? h.bluffers.join('、') + ' 可能正在诈唬' : '暂未发现诈唬迹象'}</div>`);
  if (h.tilted) items.push(`<div class="intel-item"><b>上头状态</b>：${h.tilted.length ? h.tilted.join('、') + ' 已上头，出价更冲动' : '对手情绪稳定'}</div>`);
  if (h.rivalBids) items.push(`<div class="intel-item"><b>行情预判</b>：已掌握对手出价区间 ${h.rivalBids.map(r=>r.name+' '+fmt(r.range[0])+'~'+fmt(r.range[1])+(r.cash?`（资金 ${fmt(r.cash)}）`:'')).join(' / ')}</div>`);
  if (h.lockedRival) items.push(`<div class="intel-item"><b>锁定上限</b>：${h.lockedRival.name} 的心理上限约 ${fmt(h.lockedRival.max)}</div>`);
  if (!items.length) items.push(`<div class="intel-empty">尚未获取任何情报。使用技能或凭直觉出价——但请记住，信息就是金钱。</div>`);
  return items.join('');
}

function bindBriefing() {
  const sk = $('#btn-skill'); if (sk) sk.onclick = useSkill;
  const insp = $('#btn-inspect'); if (insp) insp.onclick = doInspect;
  $('#btn-bid-start').onclick = () => { AudioSys.gavel(); startBidding(); };
}

// 出价界面顶部：本柜线索与全部已解锁情报摘要
function intelSummary() {
  const cont = state.container, h = state.hints;
  const seg = [];
  seg.push(`<b>成色</b>${{excellent:'完好',normal:'一般',damaged:'受损'}[cont.condition]}`);
  seg.push(`<b>线索</b>${cont.hint}`);
  if (h.count) seg.push(`<b>件数</b>${h.count}`);
  if (h.origin) seg.push(`<b>来源</b>${h.origin}`);
  if (h.mainCategory) seg.push(`<b>主品类</b>${CATEGORIES[h.mainCategory].name}`);
  if (h.roughItems && h.roughItems.length) seg.push(`<b>粗鉴</b>${h.roughItems.map(b=>b.label).join('/')}`);
  if (h.valueBand) seg.push(`<b>货值</b>${fmt(h.valueBand.lo)}~${fmt(h.valueBand.hi)}`);
  if (h.bigCount !== undefined) seg.push(`<b>史诗+</b>${h.bigCount} 件`);
  if (h.rareCount !== undefined) seg.push(`<b>稀有+</b>${h.rareCount} 件`);
  if (h.epicPlusCount !== undefined) seg.push(`<b>史诗+</b>${h.epicPlusCount} 件`);
  if (h.commonCount !== undefined) seg.push(`<b>普通/杂物</b>${h.commonCount} 件`);
  if (h.legendary !== undefined) seg.push(`<b>传说</b>${h.legendary ? ('有'+(h.legendaryCat?'·'+h.legendaryCat:'')) : '无'}`);
  if (h.epicPlusCats) seg.push(`<b>史诗+品类</b>${h.epicPlusCats.join('、')||'无'}`);
  if (h.bluffers) seg.push(`<b>诈唬</b>${h.bluffers.join('、')||'无'}`);
  if (h.tilted) seg.push(`<b>上头</b>${h.tilted.join('、')||'无'}`);
  if (h.rivalBids) seg.push(`<b>对手区间</b>${h.rivalBids.map(r=>r.name+' '+fmt(r.range[0])+'~'+fmt(r.range[1])).join(' / ')}`);
  if (h.lockedRival) seg.push(`<b>锁定上限</b>${h.lockedRival.name} ${fmt(h.lockedRival.max)}`);
  return seg.map(s => `<span class="ibi">${s}</span>`).join('');
}

function renderBidding() {
  const round = state.biddingRound;
  const prev = state.bidHistory[state.bidHistory.length-1];
  const lead = prev ? Math.max(...prev.bids.map(b=>b.bid||0)) : 0;
  const mineNow = prev ? (prev.bids.find(b => b.id === 'player') || {}).bid || 0 : 0;
  const statusText = !lead ? '等待首轮' : (mineNow && mineNow >= lead ? '你领先' : `落后 ${fmt(Math.max(0, lead - mineNow))}`);
  const foldedPlayer = state.folded.has('player');
  // 加价轮：快捷按钮改为基于当前最高价的加价幅度
  const isRaise = round > 1 && lead > 0;
  // 快捷价必须落在 [100, 当前资金] 内，否则点一下就是一次无效出价
  const maxHammer = maxHammerAffordable();
  const clampBid = (n) => Math.min(maxHammer, Math.max(100, Math.round(n / 100) * 100));
  const quick = (isRaise ? [
    { label:'微加 +5%',  v: Math.round(lead*1.05/100)*100 },
    { label:'稳加 +10%', v: Math.round(lead*1.10/100)*100 },
    { label:'压制 +20%', v: Math.round(lead*1.20/100)*100 },
  ] : [
    { label:'保守 60%', v: Math.round(state.estimate*0.6/100)*100 },
    { label:'稳健 72%', v: Math.round(state.estimate*0.72/100)*100 },
    { label:'激进 85%', v: Math.round(state.estimate*0.85/100)*100 },
  ]).map(q => ({ ...q, v: clampBid(q.v) }));
  return `
  <div class="bidding-screen">
    <div class="bid-intel-bar">${intelSummary()}</div>
    <div class="bid-header">
      <div><div class="bid-round">第 ${round} / ${state.maxRounds} 轮</div><div class="bid-sub">${round > 1 ? '加价对决 — 出价不得低于当前最高价' : '暗拍第一轮 — 同时出价'} · 佣金 ${Math.round((state.premiumRate||0)*100)}% + 交割 ${Math.round((state.feeRate||0)*100)}%</div></div>
      <div class="bid-current">当前最高 <b>${lead ? fmt(lead) : '—'}</b><small>${statusText}</small></div>
    </div>
    <div class="round-timer" id="round-timer">
      <span>落槌倒计时 · 超时弃标</span>
      <div class="rt-bar"><i id="rt-bar"></i></div>
      <span class="rt-num" id="rt-num">20</span>
    </div>
    <div class="bid-history">
      ${state.bidHistory.map(h => `
        <div class="bid-round-row">
          <div class="round-label">R${h.round}</div>
          <div class="round-bids">${h.bids.map(b => `<span class="bid-chip ${b.folded?'folded':''} ${b.id==='player'?'mine':''}">${b.name}: ${b.folded?'放弃':fmt(b.bid)}</span>`).join('')}</div>
        </div>`).join('') || `<div class="bid-empty">
          <div class="be-title">首轮出价即将开始</div>
          <div class="be-note">暗标 · 同时出价 · 价高者得 · 最多 ${state.maxRounds} 轮</div>
          <div class="be-scale">
            <span>保守 60% <b>${fmt(Math.round(state.estimate*0.6/100)*100)}</b></span>
            <span>稳健 72% <b>${fmt(Math.round(state.estimate*0.72/100)*100)}</b></span>
            <span>激进 85% <b>${fmt(Math.round(state.estimate*0.85/100)*100)}</b></span>
          </div>
          <div class="be-note dim">参考估值 ${fmt(state.estimate)} · 入场费不退 · 成交另付 ${Math.round(((state.premiumRate||0)+(state.feeRate||0))*100)}% 费用</div>
        </div>`}
    </div>
    <div class="bid-control">
      ${foldedPlayer ? `<div class="folded-notice">你已放弃本场竞拍，可选择观战或快进<br><button class="ghost sm" id="btn-watch" style="margin-top:10px">观战下一轮</button> <button class="primary sm" id="btn-fast" style="margin-top:10px">快进至开箱结果</button></div>` : `
      <div class="bid-input-wrap">
        <span>¥</span>
        <input type="number" id="bid-input" min="100" max="${maxHammer}" step="100" placeholder="输入出价金额" value="${quick[1].v}">
        <button class="ghost sm" id="btn-fold">放弃</button>
        <button class="primary" id="btn-submit">确认出价</button>
      </div>
      <div class="quick-bids">${quick.map(q => `<button class="quick-btn" data-v="${q.v}">${q.label} ${fmt(q.v)}</button>`).join('')}</div>
      <div class="auto-bid">
        <label class="ab-on"><input type="checkbox" id="ab-check" ${state.autoBid.on?'checked':''}><span>自动跟价</span></label>
        <input class="ab-cap" id="ab-cap" type="number" value="${state.autoBid.cap||''}" placeholder="跟价上限 ¥">
        <div class="ab-steps">
          ${[0.04,0.06,0.10].map(s=>`<button class="ab-step ${Math.abs(state.autoBid.step-s)<0.001?'on':''}" data-step="${s}">+${s*100}%</button>`).join('')}
        </div>
      </div>
      <div class="bid-sim" id="bid-sim">输入出价即可看到预计盈亏与安全边际</div>
      <div class="bid-hint">你的资金：${fmt(state.cash)} · 估值：${fmt(state.estimate)} · 买家费用 ${Math.round(((state.premiumRate||0)+(state.feeRate||0))*100)}%</div>`}
    </div>
    <div class="rivals-mini">
      ${state.ais.map(ai => {
        const last = state.bidHistory.length ? state.bidHistory[state.bidHistory.length-1].bids.find(b=>b.id===ai.id) : null;
        return `<div class="rival-mini ${last && last.folded ? 'is-folded':''}">
          <div class="rm-avatar" style="--c:${ai.color}">${ai.name[0]}</div>
          <div>${ai.name}</div>
          <div class="rm-status">${last ? (last.folded?'已放弃':fmt(last.bid)) : '等待出价'}</div>
          <div class="rm-cash">${fmtShort(ai.cash)}</div>
        </div>`;
      }).join('')}
    </div>
  </div>`;
}
function bindBidding() {
  $$('.quick-btn').forEach(b => b.onclick = () => { AudioSys.tick(); const el = $('#bid-input'); if (el) { el.value = b.dataset.v; updateBidSim(); } });
  const inp = $('#bid-input');
  if (inp) {
    inp.onkeydown = (e) => { if (e.key === 'Enter') $('#btn-submit').click(); };
    inp.oninput = updateBidSim;
    inp.onkeyup = updateBidSim;
    setTimeout(updateBidSim, 0);
  }
  const sub = $('#btn-submit'); if (sub) sub.onclick = () => { AudioSys.bid(); submitBid(parseInt(inp.value)); };
  const fold = $('#btn-fold'); if (fold) fold.onclick = () => { AudioSys.tick(); state.autoBid.on = false; submitBid('fold'); };
  // 自动跟价
  const abCheck = $('#ab-check');
  if (abCheck) abCheck.onchange = () => {
    state.autoBid.on = abCheck.checked;
    if (state.autoBid.on) {
      const lead = state.bidHistory.length ? Math.max(...state.bidHistory[state.bidHistory.length-1].bids.map(b=>b.bid||0)) : 0;
      if (!state.autoBid.cap) state.autoBid.cap = Math.round((lead || state.estimate) * 1.5);
      const cap = $('#ab-cap'); if (cap) cap.value = state.autoBid.cap;
      toast('自动跟价已开启 · 每轮自动加价至上限');
    }
  };
  const abCap = $('#ab-cap');
  if (abCap) abCap.onchange = () => { state.autoBid.cap = parseInt(abCap.value) || 0; };
  $$('.ab-step').forEach(b => b.onclick = () => {
    state.autoBid.step = parseFloat(b.dataset.step);
    $$('.ab-step').forEach(x => x.classList.toggle('on', x === b));
  });
  const watch = $('#btn-watch'); if (watch) watch.onclick = () => submitBid('fold');
  const fast = $('#btn-fast'); if (fast) fast.onclick = fastForwardAuction;
}

function renderBidReveal() {
  const bids = state.currentBids;
  const sorted = [...bids].filter(b=>b.bid!==null).sort((a,b)=>b.bid-a.bid);
  const rankOf = new Map();
  sorted.forEach((b,i)=>rankOf.set(b, i+1));
  return `
  <div class="reveal-bids-screen">
    <div class="screen-header"><h2>第 ${state.biddingRound} 轮 · 出价揭晓</h2><p>所有出价同时公开</p></div>
    <div class="bid-reveal-list flip" id="br-list">
      ${bids.map((b,i) => {
        const rk = b.folded ? 99 : (rankOf.get(b)||99);
        const top = rk === 1 ? 'top' : '';
        return `<div class="br-card ${b.id==='player'?'mine':''} ${b.folded?'folded':''} ${top}"
            data-rank="${rk}" data-idx="${i}" style="visibility:hidden">
          <div class="br-rank">${b.folded ? '—' : rk}</div>
          <div class="br-name">${b.name}${rk===1?' <small style="color:var(--amber);font-family:var(--font-num);font-size:10px">领先</small>':''}</div>
          <div class="br-amount">${b.folded ? '放弃竞拍' : fmt(b.bid)}</div>
        </div>`;
      }).join('')}
    </div>
    <button class="primary lg" id="btn-next-round" style="display:none">${state.biddingRound >= state.maxRounds ? '揭晓结果' : '继续下一轮'}</button>
  </div>`;
}
function bindBidReveal() {
  const list = $('#br-list');
  const btn = $('#btn-next-round');
  if (!list) return;
  const cards = Array.from(list.querySelectorAll('.br-card'));
  // 名次靠前的先亮
  const order = cards.slice().sort((a,b)=>(+a.dataset.rank)-(+b.dataset.rank));
  let k = 0;
  const step = () => {
    // 玩家可能中途去看图鉴：别在别的页面上继续翻牌/放音效
    if (!state || state.phase !== 'bidReveal') return;
    if (k >= order.length) {
      if (btn) { btn.style.display = 'inline-block'; }
      AudioSys.gavel();
      return;
    }
    const c = order[k];
    c.style.visibility = 'visible';
    c.classList.add('shown');
    AudioSys.rank(k, order.length);
    if (c.dataset.rank === '1' && c.classList.contains('mine')) hitFeedback(true);
    k++;
    revealTimers.push(setTimeout(step, 165));
  };
  revealTimers.push(setTimeout(step, 300));
  if (btn) btn.onclick = advanceBidding;
}

// 命中反馈：闪光 + 震动
function hitFeedback(win) {
  if (!win) return;
  document.body.classList.add('hit-flash');
  setTimeout(() => document.body.classList.remove('hit-flash'), 620);
  document.body.classList.add('hit-shake');
  setTimeout(() => document.body.classList.remove('hit-shake'), 460);
  try { if (navigator.vibrate) navigator.vibrate([22, 36, 22]); } catch (e) {}
}

// 拍卖室局部刷新：只用技能/抽检时不重建整页（避免闪烁）
function refreshBriefing() {
  const c = state.container, hints = state.hints;
  const list = $('.intel-list'); if (list) list.innerHTML = renderIntel();
  const est = $('.estimate-value'); if (est) est.textContent = fmt(state.estimate);
  // 技能次数标题也要跟着局部刷新，否则用了技能还显示 2/2
  const skTitle = $('.intel-panel .panel-title span');
  if (skTitle) skTitle.textContent = `${state.skillUses}/${state.skillUsesMax} 次技能`;
  const sk = $('#btn-skill');
  if (sk) {
    if (state.skillUses <= 0) {
      sk.outerHTML = '<div class="no-skill">技能已耗尽</div>';
    } else {
      sk.innerHTML = `<span class="skill-icon">◈</span>使用技能 · ${state.char.skill}<small>剩余 ${state.skillUses}</small>`;
    }
  }
  const insp = $('#insp-list');
  if (insp) insp.innerHTML = state.inspect.results.length
    ? state.inspect.results.map(r => `<div class="insp-row"><b>${r.name}</b><span>${fmt(r.lo)} ~ ${fmt(r.hi)}</span></div>`).join('')
    : '<div class="insp-empty">花钱掀开箱角，随机验看一件货的成色与量级</div>';
  const ib = $('#btn-inspect');
  if (ib) { ib.textContent = `掀开一角 · ${fmt(inspectFee())}`; ib.disabled = state.inspect.used >= state.inspect.max; }
  const ip = $('.inspect-box .panel-title span');
  if (ip) ip.textContent = `${state.inspect.max - state.inspect.used} / ${state.inspect.max} 次`;
  const sc = $('#sf-count'); if (sc) sc.textContent = hints.count || '???';
  const ss = $('#sf-slots'); if (ss) ss.textContent = hints.count ? c.slotsUsed + '/' + c.capacity : '???';
  const ic = $('#info-count'); if (ic) ic.textContent = hints.count ? hints.count + ' 件' : '未探明';
  updateTopbar();
}

// 出价页实时盈亏模拟：把"出多少"变成"我能赚多少"
function updateBidSim() {
  const inp = $('#bid-input');
  const el = $('#bid-sim');
  if (!inp || !el) return;
  const bid = parseInt(inp.value) || 0;
  const est = state.estimate;
  if (!bid) { el.innerHTML = '输入出价即可看到预计盈亏与安全边际'; return; }
  const commission = Math.round(bid * (state.premiumRate || 0));
  const settleFee = Math.round(bid * (state.feeRate || 0));
  const cost = bid + commission + settleFee;
  if (cost > state.cash) { el.innerHTML = `<b style="color:var(--rust)">含费用需 ${fmt(cost)}，超出资金 ${fmt(state.cash)}</b>`; return; }
  const diff = est - cost;
  const cls = diff >= 0 ? 'profit' : 'danger';
  const ratio = est > 0 ? Math.round(cost / est * 100) : 0;
  const warn = ratio > 105 ? '<span class="margin" style="color:var(--rust)">出价已超估值</span>'
            : ratio > 90 ? '<span class="margin" style="color:var(--amber)">安全边际很薄</span>'
            : '<span class="margin">安全边际 ' + (100 - ratio) + '%</span>';
  el.innerHTML = `落槌 ${fmt(bid)} + 佣金 ${fmt(commission)} + 交割 ${fmt(settleFee)} → 预计盈亏 <b class="${cls}">${diff>=0?'+':'-'}${fmt(Math.abs(diff))}</b>${warn}`;
}

// 落槌倒计时：制造紧张感，也让节奏更快
let roundTimer = null;
function clearRoundTimer() {
  if (roundTimer) { clearInterval(roundTimer); roundTimer = null; }
  if (state) state._timerRound = -1;
}
function startRoundTimer() {
  clearRoundTimer();
  const total = 20;
  let left = total;
  state._timerRound = state.biddingRound;
  const paint = () => {
    const numEl = $('#rt-num'), barEl = $('#rt-bar'), wrap = $('#round-timer');
    if (!numEl) { clearRoundTimer(); return; }
    numEl.textContent = left;
    if (barEl) barEl.style.width = (left / total * 100) + '%';
    if (wrap) wrap.classList.toggle('urgent', left <= 5);
  };
  paint();
  roundTimer = setInterval(() => {
    left--;
    paint();
    if (left <= 5 && left > 0) AudioSys.beep(left <= 3);
    if (left <= 0) {
      clearRoundTimer();
      if (state.folded.has('player')) { submitBid('fold'); return; }
      const inp = $('#bid-input');
      let v = inp ? parseInt(inp.value) : 0;
      const prev = state.bidHistory[state.bidHistory.length - 1];
      const lead = prev ? Math.max(...prev.bids.map(b => b.bid || 0)) : 0;
      const maxHammer = maxHammerAffordable();
      if (!isFinite(v) || v < 100) v = 0;
      if (v > maxHammer) v = maxHammer;
      if (state.biddingRound > 1 && lead > 0 && v < lead) {
        const bump = Math.min(maxHammer, Math.max(lead + 100, Math.round(lead * 1.03 / 100) * 100));
        v = bump >= lead ? bump : 0;   // 资金跟不上当前最高价就自动弃标
      }
      if (v >= 100) { toast('落槌 · 自动按当前价出价'); submitBid(v); }
      else { toast('落槌 · 自动弃标'); submitBid('fold'); }
    }
  }, 1000);
}

function renderReveal() {
  const cont = state.container;
  const w = state.winner;
  const playerWon = w && w.id === 'player';
  const commission = state.winnerCommission || 0;
  const settleFee = state.winnerFee || 0;
  const spent = (state.inspect && state.inspect.spent) || 0;
  const marketRoll = cont.marketRoll || 1;
  const profit = playerWon ? cont.total - w.bid - commission - settleFee : 0;
  const C = cont.gridCols;

  // 物品箱：全部先渲染成「黑色问号箱」，形状由 placements 决定
  let cellsHtml = '';
  cont.placements.forEach((p, i) => {
    const it = cont.items[p.idx];
    cellsHtml += `<div class="wbox ${it.jackpot ? 'jackpot' : ''}" data-p="${i}"
        style="grid-column:${p.c+1} / span ${p.w};grid-row:${p.r+1} / span ${p.h};--rar:${RARITY[it.rarity].color}">
      <div class="box-lid">
        <span class="box-q">?</span>
        <span class="box-no">${String(i+1).padStart(2,'0')}</span>
        <span class="box-scan"></span>
      </div>
      <div class="box-loot">
        <img src="${it.img}" alt="" decoding="async">
        <span class="loot-val" data-v="${it.value}">¥0</span>
        <span class="loot-name">${it.name}</span>
        ${it.jackpot ? `<span class="box-jackpot">大漏 ×${it.jackpot.toFixed(1)}</span>` : ''}
      </div>
    </div>`;
  });
  // 空位：铺满 rows×cols 中未被占用的位置（显式定位，避免露出黑洞）
  const C2 = cont.gridCols, R2 = cont.gridRows;
  const occ = cont.occ || new Set();
  for (let r = 0; r < R2; r++) {
    for (let c = 0; c < C2; c++) {
      if (occ.has(r * 1000 + c)) continue;
      cellsHtml += `<div class="wbox empty" data-p="-1"
        style="grid-column:${c+1};grid-row:${r+1}">
        <div class="box-lid"><span class="box-no">—</span></div>
        <div class="box-loot"><span class="loot-empty">空位</span></div>
      </div>`;
    }
  }

  return `
  <div class="reveal-screen">
    <div class="reveal-banner ${playerWon ? 'win' : 'lose'}" id="rv-banner">
      <div class="rb-icon" id="rv-icon">${playerWon ? '▣' : '▢'}</div>
      <div class="rb-text">
        <h2 id="rv-title">${playerWon ? '仓库归你 · 逐箱验货' : w ? `${w.name} 拍下仓库` : '流拍'}</h2>
        <p id="rv-sub">${playerWon ? `成交价 ${fmt(w.bid)} · 佣金 ${fmt(commission)} · 交割 ${fmt(settleFee)}` : '未中标'} · 共 ${cont.count} 件${marketRoll !== 1 ? ` · 行情 ×${marketRoll.toFixed(2)}` : ''}</p>
      </div>
      <div class="rb-live">
        <span class="rb-live-lbl">已开出</span>
      <b id="rv-total">¥0</b>
      <span class="rb-live-cnt" id="rv-num">0 / ${cont.count}</span>
      </div>
      ${marketRoll !== 1 ? `<div class="rb-market ${marketRoll > 1.2 ? 'boom' : marketRoll < 0.8 ? 'crash' : ''}">行情 <b>×${marketRoll.toFixed(2)}</b></div>` : ''}
      </div>

    <div class="open-stage" id="open-stage">
      <div class="stage-bg" style="background-image:url('assets/bg/bg_container.jpg')"></div>
      <div class="open-hint" id="open-hint">
        <div class="chk">WAREHOUSE SEALED · ${cont.count} 件藏品 · ${cont.capacity} 格</div>
        <div class="big">开封验货</div>
        <button class="primary" id="btn-open">割开封条 →</button>
      </div>
    </div>

    <div class="reveal-progress" id="reveal-progress" style="display:none">
      <span>开封进度</span>
      <div class="track"><i id="rv-track"></i></div>
      <button class="ghost sm" id="btn-skip">跳过动画</button>
    </div>

    <div class="wh-grid" id="wh-grid" style="
      --cols:${C}; grid-template-columns:repeat(${C}, 1fr);
      grid-template-rows:repeat(${cont.gridRows}, minmax(0,1fr));
      display:none">
      ${cellsHtml}
    </div>

    <div class="reveal-summary" id="reveal-summary" style="display:none">
      <div><span>开箱总价值</span><b id="sum-total">¥0</b></div>
      <div><span>成交价</span><b>${w ? fmt(w.bid) : '—'}</b></div>
      <div><span>佣金</span><b>${w ? fmt(commission) : '—'}</b></div>
      <div><span>交割费</span><b>${w ? fmt(settleFee) : '—'}</b></div>
      <div><span>净收益</span><b class="${profit>=0?'profit':'danger'}">${playerWon ? (profit>=0?'+':'')+fmt(profit) : '—'}</b></div>
      </div>
      <div class="reveal-costs">另付：入场费 ${fmt(state.entryPaid || 0)} · 抽检 ${fmt(spent)}</div>
      <div class="gain-bar" id="gain-bar" style="display:none">
      <span class="gb-label">本场成长</span>
      <span class="gb-item">声望 <b>+${state.lastRep||0}</b></span>
      <span class="gb-item">信誉币 <b>+${state.lastCredit||0}</b></span>
      ${state.streakWin ? `<span class="gb-item hot">连胜 <b>${state.streakWin}</b></span>` : ''}
      ${state.lastNew ? `<span class="gb-item">新藏品 <b>+${state.lastNew}</b></span>` : ''}
    </div>
      <div class="reveal-actions" id="reveal-actions" style="display:none">
        ${state.result
          ? '<button class="primary lg" id="btn-next">查看最终结算</button>'
          : `<button class="ghost" id="btn-end">结束游戏</button>
             <button class="ghost" id="btn-change">更换拍卖场</button>
             <button class="primary lg" id="btn-next">${state.cash >= effectiveEntry(state.venue) ? '下一场竞拍 →' : '资金不足，选择场地'}</button>`}
      </div>
  </div>`;
}

// 逐箱开封：黑箱 -> 放大镜转两圈 -> 开盖见货
const SPIN_MS = 460;   // 放大镜旋转时长
const OPEN_MS = 200;   // 开盖动画

function openReveal() {
  const cont = state.container;
  const gridEl = $('#wh-grid');
  const progEl = $('#reveal-progress');
  const trackEl = $('#rv-track');
  const hintEl = $('#open-hint');
  const numEl = $('#rv-num');
  if (!gridEl) return;

  AudioSys.openCrate();
  if (hintEl) hintEl.style.display = 'none';
  if (progEl) progEl.style.display = 'flex';
  gridEl.style.display = 'grid';

  const boxes = $$('#wh-grid .wbox');
  const itemBoxes = boxes.filter(b => b.dataset.p !== '-1');
  const emptyBoxes = boxes.filter(b => b.dataset.p === '-1');
  // 按网格位置排序（从左到右、从上到下），像真的在扫仓库
  const seq = [...itemBoxes].sort((a, b) => {
    const ga = parseInt(getComputedStyle(a).gridRowStart) || 0;
    const gb = parseInt(getComputedStyle(b).gridRowStart) || 0;
    if (ga !== gb) return ga - gb;
    return (parseInt(getComputedStyle(a).gridColumnStart) || 0) - (parseInt(getComputedStyle(b).gridColumnStart) || 0);
  });
  // 压轴：把最贵的那件留到最后开，收尾才有爆点
  let maxBox = null, maxVal = -1;
  itemBoxes.forEach(b => {
    const v = cont.items[parseInt(b.dataset.p, 10)].value;
    if (v > maxVal) { maxVal = v; maxBox = b; }
  });
  if (maxBox) {
    const i = seq.indexOf(maxBox);
    if (i >= 0) { seq.splice(i, 1); seq.push(maxBox); }
  }

  let idx = 0;
  let finished = false;
  let runningTotal = 0;      // 实时累计开箱价值
  let shownTotal = 0;        // 当前显示值（用于滚动动画）

  // 总额滚动到目标
  function animateTotalTo(target) {
    const el = $('#rv-total');
    if (!el) return;
    const wrap = el.parentElement;
    if (wrap) {
      wrap.classList.remove('bump');
      void wrap.offsetWidth;   // 强制重绘以重启动画
      wrap.classList.add('bump');
    }
    const from = shownTotal, t0 = performance.now(), dur = 320;
    (function tick(now) {
      const p = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = Math.round(from + (target - from) * eased);
      el.textContent = '¥' + v.toLocaleString('zh-CN');
      if (p < 1) requestAnimationFrame(tick);
      else shownTotal = target;
    })(performance.now());
    shownTotal = target;
  }

  function revealNextBox() {
    if (finished) return;
    if (idx >= seq.length) { revealEmptiesThenFinish(); return; }

    const box = seq[idx];
    const pIdx = parseInt(box.dataset.p, 10);
    const it = cont.items[pIdx];
    const isFinal = (idx === seq.length - 1);
    if (isFinal) {
      box.classList.add('final-box');
      const bn = $('.reveal-banner'); if (bn) bn.classList.add('final');
      const t0 = $('#rv-title'); if (t0) t0.textContent = '压轴 · 最后一件';
      const s0 = $('#rv-sub'); if (s0) s0.innerHTML = '全场最贵 · 即将揭晓';
    }

    // 1) 放大镜扫描
    box.classList.add('scanning');
    AudioSys.cellflip(idx / Math.max(1, seq.length));

    revealTimers.push(setTimeout(() => {
      if (finished) return;
      // 2) 开盖
      box.classList.remove('scanning');
      box.classList.add('opened');
      AudioSys.reveal(it.rarity);
      if (it.rarity === 'legendary' || it.rarity === 'epic') box.classList.add('flash');
      if (isFinal) triggerFinalFx(it);

      // 数值滚动
      const valEl = box.querySelector('.loot-val');
      const to = parseInt(valEl.dataset.v, 10);
      const t0 = performance.now(), dur = 380;
      (function tick(now) {
        const p = Math.min(1, (now - t0) / dur);
        const eased = 1 - Math.pow(1 - p, 3);
        valEl.textContent = '¥' + Math.round(to * eased).toLocaleString('zh-CN');
        if (p < 1) requestAnimationFrame(tick);
      })(performance.now());

      // 累计总额实时上跳
      runningTotal += it.value;
      animateTotalTo(runningTotal);

      // 顶部大号播报当前货品（保证看得清）
      const titleEl = $('#rv-title'), subEl = $('#rv-sub');
      if (titleEl) titleEl.textContent = it.name;
      if (subEl) subEl.innerHTML = `${CATEGORIES[it.category].name} · <span style="color:${RARITY[it.rarity].color}">${RARITY[it.rarity].name}</span> · <b style="color:var(--amber)">+${fmt(it.value)}</b>`;

      idx++;
      if (trackEl) trackEl.style.width = (idx / seq.length * 100) + '%';
      if (numEl) numEl.textContent = `${idx} / ${seq.length}`;

      revealTimers.push(setTimeout(revealNextBox, isFinal ? OPEN_MS + 700 : OPEN_MS + 130));
    }, isFinal ? SPIN_MS * 2.6 : SPIN_MS));
  }

  function revealEmptiesThenFinish() {
    emptyBoxes.forEach((b, k) => {
      revealTimers.push(setTimeout(() => {
        if (finished) return;
        b.classList.add('opened');
        AudioSys.emptyCell();
      }, k * 30));
    });
    revealTimers.push(setTimeout(() => { if (!finished) finishReveal(); }, emptyBoxes.length * 30 + 300));
  }

  // 跳过动画：立刻全开
  window.__skipReveal = () => {
    if (finished) return;
    finished = true;
    boxes.forEach(b => {
      b.classList.remove('scanning');
      b.classList.add('opened');
      const v = b.querySelector('.loot-val');
      if (v) { const to = parseInt(v.dataset.v, 10); v.textContent = '¥' + to.toLocaleString('zh-CN'); }
    });
    if (trackEl) trackEl.style.width = '100%';
    if (numEl) numEl.textContent = `${seq.length} / ${seq.length}`;
    runningTotal = cont.total;
    // 跳过动画也保留收尾仪式
    let mx = null, mv = -1;
    cont.items.forEach(it => { if (it.value > mv) { mv = it.value; mx = it; } });
    if (mx) setTimeout(() => triggerFinalFx(mx, 900), 120);
    animateTotalTo(cont.total);
    finishReveal();
  };

  revealNextBox();
}

// 压轴特效：全屏光效 + 镜头推近 + 音阶爬升
function triggerFinalFx(it, holdMs = 2800) {
  // 压轴只用暖金/旧纸色，避免突然跳到霓虹紫或电光蓝
  const color = '#c9a25e';
  let fx = $('#final-fx');
  if (!fx) {
    fx = document.createElement('div');
    fx.id = 'final-fx';
    fx.className = 'final-fx';
    fx.innerHTML = '<div class="fx-core"></div>';
    document.body.appendChild(fx);
  }
  fx.style.setProperty('--fx', color);
  fx.classList.remove('on');
  void fx.offsetWidth;
  fx.classList.add('on');
  document.body.classList.add('final-open');
  setTimeout(() => document.body.classList.remove('final-open'), 1200);
  setTimeout(() => { fx.classList.remove('on'); }, 1300);
  AudioSys.finalBoom(it.rarity);
  const bn = $('.reveal-banner');
  if (bn) { bn.classList.add('final'); bn.style.setProperty('--rar', color); }
  // 压轴才给全屏字幕：普通界面保持克制，最后一件要有仪式感
  let cap = $('#final-caption');
  if (!cap) {
    cap = document.createElement('div');
    cap.id = 'final-caption';
    document.body.appendChild(cap);
  }
  cap.style.setProperty('--rar', color);
  cap.innerHTML = `<div class="cap-card">
    <span>压轴 · FINAL LOT</span>
    <b>${it.name}</b>
    <i>${RARITY[it.rarity].name} · ${fmt(it.value)}</i>
    <em class="cap-stamp">压轴</em>
  </div>`;
  cap.classList.remove('on');
  void cap.offsetWidth;
  cap.classList.add('on');
  clearTimeout(cap._t);
  cap._t = setTimeout(() => cap.classList.remove('on'), holdMs);
}

function finishReveal() {
  // 跳过动画与自然收尾可能同时触发：只结算一次（否则音效和数字动画会重播）
  if (state._revealFinished) {
    const sumEl = $('#reveal-summary'); if (sumEl) sumEl.style.display = 'flex';
    const actEl = $('#reveal-actions'); if (actEl) actEl.style.display = 'flex';
    const gainEl = $('#gain-bar'); if (gainEl) gainEl.style.display = 'flex';
    const totEl = $('#rv-total'); if (totEl) totEl.textContent = fmt(state.container.total);
    const totalEl = $('#sum-total'); if (totalEl) totalEl.textContent = fmt(state.container.total);
    bindRevealActions();
    return;
  }
  state._revealFinished = true;
  const cont = state.container;
  const sumEl = $('#reveal-summary');
  const actEl = $('#reveal-actions');
  const totalEl = $('#sum-total');
  const w = state.winner;
  const playerWon = w && w.id === 'player';

  // 顶部横幅：保留实时累计总额，只更新文案
  const titleEl = $('#rv-title'), subEl = $('#rv-sub');
  if (titleEl) titleEl.textContent = playerWon ? '验货完毕 · 全部到手' : (w ? `${w.name} 拍下仓库` : '流拍');
  const commission = state.winnerCommission || 0, settleFee = state.winnerFee || 0;
  if (subEl) subEl.textContent = `共 ${cont.count} 件藏品 · 成交价 ${w ? fmt(w.bid) : '—'}${w ? ` · 佣金 ${fmt(commission)} · 交割 ${fmt(settleFee)}` : ''}`;
  if (subEl && cont.jackpot) subEl.textContent += ` · 大漏 ${cont.jackpot.name} ×${cont.jackpot.mult.toFixed(1)}`;
  if (subEl && cont.marketRoll && cont.marketRoll !== 1) subEl.textContent += ` · 行情 ×${cont.marketRoll.toFixed(2)}`;
  const totEl = $('#rv-total');
  if (totEl) totEl.textContent = fmt(cont.total);

  if (sumEl) sumEl.style.display = 'flex';
  const gainEl = $('#gain-bar'); if (gainEl) gainEl.style.display = 'flex';
  if (actEl) actEl.style.display = 'flex';
  const to = cont.total, t0 = performance.now(), dur = 600;
  (function tick(now) {
    const p = Math.min(1, (now - t0) / dur);
    const eased = 1 - Math.pow(1 - p, 3);
    if (totalEl) totalEl.textContent = fmt(Math.round(to * eased));
    if (p < 1) requestAnimationFrame(tick);
  })(performance.now());
  AudioSys.settle(playerWon && (cont.total - w.bid) >= 0);
  bindRevealActions();
}

function bindReveal() {
  clearRevealTimers();
  const openBtn = $('#btn-open');
  if (openBtn) openBtn.onclick = () => {
    if (openBtn.disabled) return;
    openBtn.disabled = true;
    openReveal();
  };
  const skipBtn = $('#btn-skip');
  if (skipBtn) skipBtn.onclick = () => { if (window.__skipReveal) window.__skipReveal(); };
  bindRevealActions();
}
function bindRevealActions() {
  const next = $('#btn-next');
  if (next) next.onclick = () => { AudioSys.tick(); if (state.result) endGame(); else nextAuction(); };
  const end = $('#btn-end'); if (end) end.onclick = () => { AudioSys.gavel(); endGame(); };
  const change = $('#btn-change'); if (change) change.onclick = () => { state.phase = 'venueSelect'; render(); };
}

function renderGameOver() {
  const net = state.cash - state.startCash;
  const win = state.result === 'win';
  const manual = /主动/.test(state.endReason || '');
  const pct = Math.max(0, Math.min(100, state.cash / (state.target || TARGET_CASH) * 100));
  const balances = state.aiPool ? worldBalances() : [];
  return `
  <div class="gameover-screen">
    <div class="screen-header"><h2>${win ? '竞拍胜利' : (manual ? '主动收手' : (state.result === 'lose' ? '竞拍失败' : '竞拍结束'))}</h2><p>${state.endReason || '本局游戏结束'}</p></div>
    <div class="result-card">
      <div class="result-main">
        <div class="result-label">${win ? '目标达成' : '最终资金'}</div>
        <div class="result-cash ${net>=0?'profit':'danger'}">${fmt(state.cash)}</div>
        <div class="result-net">目标 ${fmt(state.target || TARGET_CASH)} · ${Math.round(pct)}% · 本局净变动 ${net>=0?'+':''}${fmt(net)}</div>
        <div class="result-track"><i style="width:${pct}%"></i></div>
      </div>
      <div class="result-stats">
        <div><span>参与场次</span><b>${state.auctionsPlayed}</b></div>
        <div><span>发现藏品</span><b>${state.discovered.size} / ${ITEMS.length}</b></div>
        <div><span>最高连胜</span><b>${state.bestStreak||0}</b></div>
        <div><span>解锁成就</span><b>${state.achievements.size}</b></div>
      </div>
    </div>
    ${balances.length ? `<div class="standings">
      <div class="standings-head">最终资金榜 <span>目标 ${fmt(state.target || TARGET_CASH)}</span></div>
      <div class="standings-list">${balances.map((r, i) => `
        <div class="standing ${r.me ? 'me' : ''} ${r.eliminated ? 'out' : ''}">
          <b>${String(i + 1).padStart(2, '0')}</b><span>${r.name}</span><i>${r.eliminated ? 'OUT' : fmt(r.cash)}</i>
        </div>`).join('')}</div>
    </div>` : ''}
    <div class="meta-summary">
      <div><span>声望等级</span><b>Lv${state.meta.repLevel}</b><small>${fmt(state.meta.rep)} 声望</small></div>
      <div><span>信誉币</span><b class="cred">${state.meta.credits}</b><small>可在强化树消费</small></div>
      <div><span>生涯胜率</span><b>${state.meta.totalAuctions ? Math.round(state.meta.totalWins/state.meta.totalAuctions*100) : 0}%</b><small>${state.meta.totalWins}/${state.meta.totalAuctions} 场</small></div>
      <div><span>历史最高资金</span><b>${fmt(state.meta.bestCash)}</b><small>生涯净利 <b class="${state.meta.lifetimeProfit >= 0 ? 'profit' : 'danger'}">${state.meta.lifetimeProfit >= 0 ? '+' : '−'}${fmt(Math.abs(state.meta.lifetimeProfit))}</b></small></div>
    </div>
    ${state.achievements.size ? `<div class="ach-list">${[...state.achievements].map(a=>`<span class="ach-badge">◆ ${ACHIEVEMENTS[a] ? ACHIEVEMENTS[a].name : a}</span>`).join('')}</div>` : ''}
    <div class="reveal-actions">
      <button class="ghost" data-act="collection">查看图鉴</button>
      <button class="ghost" id="btn-saves">返回存档</button>
      <button class="primary lg" id="btn-restart">再来一局</button>
    </div>
  </div>`;
}
function bindGameOver() {
  const restart = $('#btn-restart');
  if (restart) restart.onclick = () => {
    if (state._slot == null) { state = { phase: 'charSelect' }; render(); }
    else newGame(state.char.id, state._slot);
  };
  const saves = $('#btn-saves');
  if (saves) saves.onclick = () => { state = { phase: 'saveSelect' }; render(); };
  // 结算页的「查看图鉴」与顶栏的「图鉴」都要能点（之前只绑到第一个匹配元素，结算页按钮是死的）
  $$('[data-act="collection"]').forEach(b => b.onclick = () => {
    state._returnPhase = 'gameOver';
    state.phase = 'collection';
    render();
  });
}

function renderCollection() {
  const groups = {};
  Object.values(ITEM_MAP).forEach(it => {
    (groups[it.category] = groups[it.category] || []).push(it);
  });
  return `
  <div class="collection-screen">
    <div class="screen-header"><h2>藏品图鉴</h2><p>已发现 ${state.discovered.size} / ${ITEMS.length} 种藏品</p></div>
    <div class="collection-grid">
      ${Object.entries(groups).map(([cat, items]) => `
        <div class="collection-group">
          <h3>${CATEGORIES[cat].name} <span style="color:var(--ink-faint);font-family:var(--font-num);font-size:10px">${CATEGORIES[cat].code}</span> <small>${items.filter(i=>state.discovered.has(i.id)).length}/${items.length}</small></h3>
          <div class="collection-items">
            ${items.map(it => {
              const found = state.discovered.has(it.id);
              return `<div class="collection-item ${found?'':'unknown'}" style="--rar:${RARITY[it.rarity].color}">
                ${found ? `<img src="${it.img}" alt="${it.name}" loading="lazy" decoding="async">` : '<div class="unknown-mark">?</div>'}
                <div class="ci-name">${found ? it.name : '未发现'}</div>
                <div class="ci-rarity">${found ? RARITY[it.rarity].name : '???'}</div>
              </div>`;
            }).join('')}
          </div>
        </div>`).join('')}
    </div>
    <button class="ghost" id="btn-colback">返回</button>
  </div>`;
}
function bindCollection() {
  $('#btn-colback').onclick = () => { state.phase = state._returnPhase || 'venueSelect'; render(); };
}

function renderHowto() {
  return `
  <div class="howto-screen">
    <div class="screen-header"><h2>玩法说明</h2><p>信息就是金钱，胆识决定成败</p></div>
    <div class="howto-cols">
      <div class="howto-col">
        <h3>基本流程</h3>
        <ol>
          <li><b>选角色</b>：6位竞拍者，各有专属技能与被动。</li>
          <li><b>选场次</b>：6大拍卖场，入场费、买家费用与热门品类各异。</li>
          <li><b>看线索</b>：观察货柜信息，使用技能获取情报。</li>
          <li><b>暗拍出价</b>：2-5轮同时出价，价高者得；成交后另付佣金与交割费。</li>
          <li><b>开箱结算</b>：拍下后揭晓藏品真实价值，计算盈亏。</li>
          <li><b>胜利条件</b>：率先达到 ${fmt(TARGET_CASH)}，或成为最后一个没破产的人。</li>
        </ol>
      </div>
      <div class="howto-col">
        <h3>核心技巧</h3>
        <ul>
          <li>对手信息各不相同，有人知道品类，有人知道数量。</li>
          <li>小心诈唬型对手故意抬价，引你高位接盘。</li>
          <li>前两轮不会提前结束，出价接近时会一直打到最终轮。</li>
          <li>连败会让对手情绪化(tilt)，出价更冲动。</li>
          <li>入场费不退；成交还要付佣金和交割费，抽检也按次收费。</li>
          <li>小概率开出「大漏」：一件被低估的睡货，可能一把回本，也可能全场白交学费。</li>
          <li>对手会学习你的出价习惯，跨场次记住你的战绩。</li>
          <li>开启「自动跟价」并设上限，可以在多轮对决里不手忙脚乱。</li>
          <li>资金见底时可在选场页抵押藏品（7 折变现），别让资金链断掉。</li>
        </ul>
      </div>
      <div class="howto-col">
        <h3>元进度</h3>
        <ul>
          <li><b>声望</b>：每场竞拍与开箱都会累积，升级奖励信誉币。</li>
          <li><b>信誉币</b>：在角色页购买专属强化，永久生效。</li>
          <li><b>每日任务</b>：每天 3 个，连续签到有额外奖励。</li>
          <li><b>图鉴 / 成就</b>：开出的藏品与里程碑会永久记录。</li>
        </ul>
        <h3 style="margin-top:16px">藏品品质</h3>
        <div class="rarity-list">
          ${Object.entries(RARITY).map(([k,r]) => `<div><span style="color:${r.color}">●</span> ${r.name} <small>价值倍率 ×${r.mult}</small></div>`).join('')}
        </div>
      </div>
    </div>
    <p class="img-credit">藏品图片素材来自 Wikimedia Commons（CC 授权），仅用于演示。</p>
    <button class="ghost" id="btn-howback">返回</button>
  </div>`;
}
function bindHowto() {
  $('#btn-howback').onclick = () => {
    if (state && state._returnPhase === 'menu') { state = null; }
    else if (state) { state.phase = state._returnPhase || 'venueSelect'; }
    render();
  };
}

function toast(msg) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2600);
}

// 初始化
render();

// 调试/预览入口：?demo=reveal 直接展示格子开箱（不影响正常游戏）
(function demoMode() {
  if (typeof location === 'undefined') return;
  const m = /demo=(\w+)/.exec(location.search || '');
  if (!m) return;
  const mode = m[1];
  setTimeout(() => {
    state = {
      phase: 'venueSelect', char: CHARACTERS[0], skillUsesMax: 2, skillUses: 2,
      cash: 400000, startCash: 400000, inventory: [],
      discovered: new Set(), achievements: new Set(),
      venue: VENUES[mode === 'secret' ? 5 : 1],
      container: null, hints: {}, estimate: 0, biddingRound: 1, maxRounds: 5,
      folded: new Set(), bidHistory: [], currentBids: [],
      winner: { id: 'player', name: '你', bid: 122000 },
      playerMaxBid: 122000, accessReq: 45000, premiumRate: 0, feeRate: 0,
      winnerPremium: 0, winnerCommission: 0, winnerFee: 0,
      totalProfit: 0, auctionsPlayed: 1, bigWins: 0, log: [],
      playerModel: new PlayerModel(),
      ais: [],
      event: null,
    };
    generateContainer();
    if (mode === 'bid' || mode === 'bidding') {
      state.phase = 'briefing';
      rollRivals(state.venue);
      state.ais.forEach(ai => ai.prepareAuction(state.container, state.venue, state.char.id));
      if (mode === 'bidding') {
        state.phase = 'bidding';
        state.estimate = estimateContainer(state.container, state.venue, {}, state.char.id);
        state.biddingRound = 2;
        state.bidHistory = [{ round: 1, bids: state.ais.map((ai,i) => ({ id: ai.id, name: ai.name, bid: Math.round(state.estimate * (0.72 + i*0.05)), folded: false })).concat([{ id:'player', name:'你', bid: Math.round(state.estimate*0.8), folded:false }]) }];
      }
      render();
    } else {
      state.phase = 'reveal';
      render();
      setTimeout(() => { try { openReveal(); } catch (e) {} }, 420);
    }
  }, 60);
})();

// 首次任意交互确保音频上下文解锁（浏览器 autoplay 策略）
let audioUnlocked = false;
document.addEventListener('pointerdown', () => {
  if (audioUnlocked) return;
  audioUnlocked = true;
  AudioSys.init();
  if (AudioSys.isEnabled()) AudioSys.startMusic();
}, { once: false });
