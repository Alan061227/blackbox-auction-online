// === 智能竞拍 AI (v2) ===
// 核心：贝叶斯估值（线索=带噪声的观测，按精度加权融合）＋ 对手建模 ＋ 末轮狙击 ＋ 情绪与资金约束

const CLUE_POOL = ['category', 'count', 'rareCount', 'legendary', 'valueBand', 'condition', 'topItem'];

function gaussian() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

// 场次的期望货柜价值（先验均值）
function venueExpectedValue(v) {
  const w = v.weights;
  const wt = Object.values(w).reduce((s,x) => s+x, 0) || 1;
  let per = 0, slotPer = 0;
  for (const [rar, wtv] of Object.entries(w)) {
    if (wtv <= 0) continue;
    let pool = Object.values(ITEM_MAP).filter(it => v.cats.includes(it.category) && it.rarity === rar);
    if (!pool.length) pool = Object.values(ITEM_MAP).filter(it => it.rarity === rar);
    if (!pool.length) pool = Object.values(ITEM_MAP);
    const avg = pool.reduce((s,i) => s + i.baseValue, 0) / pool.length;
    per += (wtv / wt) * avg;
    slotPer += (wtv / wt) * (SLOTS[rar] || 1);
  }
  // 实际件数由「容量 / 平均占格」决定，并受件数上限约束
  const byCap = v.capacity / Math.max(1, slotPer);
  const cnt = clamp(byCap, v.items[0], v.items[1]);
  // 热门品类溢价只作用于其中一部分货，按约 30% 的占比折算进先验
  return per * cnt * v.mult * (1 + (v.hotBonus || 0) * 0.30);
}
function venuePerItem(v) {
  const cnt = (v.items[0] + v.items[1]) / 2;
  return venueExpectedValue(v) / cnt;
}

// 贝叶斯估计器：对数正态近似，用精度加权融合多个观测
class Belief {
  constructor(mu, sigmaRatio) {
    this.mu = mu;
    this.sigma = mu * sigmaRatio;
    this.prec = 1 / (this.sigma * this.sigma);
    this.wsum = this.mu * this.prec;
  }
  // 观测：value 为观测值，sigmaRatio 为相对误差
  observe(value, sigmaRatio) {
    if (!isFinite(value) || value <= 0) return;
    const s = Math.max(1, value * sigmaRatio);
    const w = 1 / (s * s);
    this.prec += w;
    this.wsum += value * w;
    this.mu = this.wsum / this.prec;
    this.sigma = Math.sqrt(1 / this.prec);
  }
  get confidence() { return clamp(1 - this.sigma / Math.max(1, this.mu), 0.05, 0.97); }
}

const STYLE_MARGIN = {
  aggressive: 0.12, bluffer: 0.18, analytical: 0.22,
  gambler: 0.14, calculator: 0.20, shark: 0.15, rookie: 0.35,
};

class AIBidder {
  constructor(cfg, difficulty = 1) {
    this.id = cfg.id;
    this.name = cfg.name;
    this.style = cfg.style;
    this.color = cfg.color;
    this.desc = cfg.desc;
    this.tier = cfg.tier || 'veteran';
    this.difficulty = difficulty;

    this.cash = 80000;
    this.inventory = [];
    this.history = [];
    this.streak = 0;
    this.tilt = 0;
    this.premium = 0;        // 本场买家佣金：AI 和玩家一样要付
    this.rivalModels = {};   // 对手建模：{id:{n, avgLead, folds}}
    this.resetAuction();
  }

  resetAuction() {
    this.clues = {};
    this.belief = null;
    this.estimate = 0;
    this.confidence = 0.5;
    this.maxBid = 0;
    this.willBluff = false;
    this.plannedBluffRound = 0;
    this.active = true;
    this.lastRoundBid = 0;
    this.eagerness = 0;      // 出价积极度（UI 用）
    this.sniped = false;
  }

  // 生成私有线索：数量取决于风格与难度
  prepareAuction(container, venue, playerChar, eventMod, premium = 0, world = null) {
    this.resetAuction();
    this.premium = premium;
    this.target = (world && world.target) || 2000000;
    this.worldLeaderCash = (world && world.leaderCash) || this.cash;
    this.playerCash = (world && world.playerCash) || 0;
    const nClues = this.style === 'analytical' || this.style === 'calculator' ? 4
                 : this.style === 'rookie' ? 1 : 2;
    const pool = [...CLUE_POOL].sort(() => Math.random() - 0.5).slice(0, nClues);

    for (const c of pool) {
      switch (c) {
        case 'category': {
          const counts = {};
          container.items.forEach(it => counts[it.category] = (counts[it.category] || 0) + 1);
          const top = Object.entries(counts).sort((a,b) => b[1]-a[1])[0];
          this.clues.category = top ? top[0] : 'junk';
          break;
        }
        case 'count': this.clues.count = container.items.length; break;
        case 'rareCount': this.clues.rareCount = container.items.filter(it =>
          ['rare','epic','legendary'].includes(it.rarity)).length; break;
        case 'legendary': this.clues.legendary = container.items.some(it => it.rarity === 'legendary'); break;
        case 'valueBand': {
          const band = Math.round(container.total / 5000) * 5000;
          this.clues.valueBand = [band * 0.82, band * 1.18];
          break;
        }
        case 'condition': this.clues.condition = container.condition; break;
        case 'topItem': {
          const top = [...container.items].sort((a,b) => b.value - a.value)[0];
          this.clues.topItem = top ? top.value : 0;
          break;
        }
      }
    }

    // ---- 贝叶斯融合 ----
    const prior = venueExpectedValue(venue);
    const B = new Belief(prior, 0.42);
    const perItem = venuePerItem(venue);
    // 所有竞拍者都能"看一眼货堆"，得到带噪声的基础观测（段位越高眼力越好）
    const eyeNoise = this.tier === 'legend' ? 0.16 : this.tier === 'elite' ? 0.20
                   : this.tier === 'rookie' ? 0.42 : 0.26;
    B.observe(container.total * (1 + gaussian() * eyeNoise), eyeNoise * 0.9);

    if (this.clues.valueBand) B.observe((this.clues.valueBand[0]+this.clues.valueBand[1])/2, 0.13);
    if (this.clues.count) B.observe(this.clues.count * perItem, 0.26);
    if (this.clues.topItem) {
      const n = this.clues.count || (venue.items[0]+venue.items[1])/2;
      B.observe(this.clues.topItem + (n-1)*perItem*0.6, 0.22);
    }
    if (this.clues.category) {
      const catItems = Object.values(ITEM_MAP).filter(i => i.category === this.clues.category);
      let catAvg = catItems.length ? catItems.reduce((s,i) => s+i.baseValue, 0)/catItems.length : perItem;
      if (venue.hot && this.clues.category === venue.hot) catAvg *= (1 + (venue.hotBonus || 0));
      const n = this.clues.count || (venue.items[0]+venue.items[1])/2;
      B.observe(catAvg * n * venue.mult * 0.85, 0.30);
    }
    if (this.clues.rareCount !== undefined) B.observe(B.mu * (1 + this.clues.rareCount * 0.22), 0.24);
    if (this.clues.legendary !== undefined) B.observe(B.mu * (this.clues.legendary ? 1.55 : 0.78), 0.26);
    if (this.clues.condition === 'damaged') B.observe(B.mu * 0.78, 0.09);
    if (this.clues.condition === 'excellent') B.observe(B.mu * 1.10, 0.09);

    this.belief = B;
    // 性格偏差（对后验均值的私有主观调整）
    let est = B.mu;
    if (this.style === 'aggressive') est *= 1.06;
    if (this.style === 'gambler') est *= (0.86 + Math.random() * 0.34);
    if (this.style === 'rookie') est *= (0.80 + Math.random() * 0.45);
    if (this.style === 'shark') est *= 0.98;
    // 难度：高段位噪声更小
    const skill = this.tier === 'legend' ? 0.92 : this.tier === 'elite' ? 0.85 : this.tier === 'rookie' ? 1.35 : 1;
    est *= (1 + gaussian() * 0.07 * skill);

    this.estimate = Math.max(1000, est);
    this.confidence = clamp(B.confidence * (this.tier === 'rookie' ? 0.7 : 1), 0.1, 0.96);

    // 诈唬：只在对手不多时才有意义
    if (this.style === 'bluffer') {
      this.willBluff = Math.random() < 0.40;
      this.plannedBluffRound = 1;
    } else if (this.style === 'shark') {
      this.willBluff = Math.random() < 0.20;
      this.plannedBluffRound = 1;
    } else if (this.style === 'gambler') {
      this.willBluff = Math.random() < 0.15;
      this.plannedBluffRound = 1;
    }

    if (eventMod && eventMod.aggression) this.tilt = clamp(this.tilt + eventMod.aggression, 0, 1);
    // 拍场事件直接作用于全场出价水位（热潮/冷清/传闻/大买家）
    if (eventMod && eventMod.bidLift) this.heat = (this.heat || 1) * (1 + eventMod.bidLift);

    this.calcMaxBid(venue);
  }

  // 心理上限（walk-away price）
  calcMaxBid(venue, rivalCount) {
    let margin = STYLE_MARGIN[this.style] || 0.24;
    margin -= this.tilt * 0.12;                 // 上头后压低利润要求
    margin += (1 - this.confidence) * 0.14;     // 没信心更保守
    if (this.streak >= 2) margin += 0.05;       // 连胜保护利润
    if (this.streak <= -2) margin -= 0.03;      // 连败更想翻本
    // 世界赛制：接近目标时守住优势；落后领跑者时适当进取；领先时更保守
    const progress = (this.cash || 0) / Math.max(1, this.target || 2000000);
    const leaderProgress = (this.worldLeaderCash || 0) / Math.max(1, this.target || 2000000);
    if (progress >= 0.75) margin += 0.10;
    else if (progress < 0.25) margin += 0.04;
    if (leaderProgress > progress + 0.18) margin -= 0.05;
    // 玩家快赢了：优先拦玩家，而不是无脑顶价
    if (this.playerCash / Math.max(1, this.target || 2000000) > 0.8 && progress < 0.5) margin -= 0.03;
    // 长期战绩影响信心：连年得手的人更敢顶，长期陪跑的人更保守（但每场重置 streak）
    const games = (this.worldWins || 0) + (this.worldLosses || 0);
    if (games >= 4) {
      const wr = (this.worldWins || 0) / games;
      if (wr < 0.30) margin += 0.03;
      else if (wr > 0.60) margin -= 0.015;
    }
    // 资金紧 → 更保守
    const cashRatio = this.cash / Math.max(1, this.estimate);
    if (cashRatio < 1.2) margin += 0.08;
    if (rivalCount !== undefined && rivalCount >= 5) margin -= 0.02; // 人多竞争激烈
    margin = clamp(margin, 0.02, 0.50);

    // 赢家诅咒修正：估值越不确定，越要压低出价
    const curse = (1 - this.confidence) * 0.06;
    let max = this.estimate * (1 - margin - curse);
    max = Math.min(max, this.cash * (this.style === 'gambler' ? 0.88 : 0.72));
    // 成交价还要加买家佣金：心理价要按「落槌价 + 佣金」倒算
    max /= (1 + (this.premium || 0));
    max *= (this.heat || 1);   // 仅拍场事件会改变热度
    this.maxBid = Math.max(0, Math.round(max));
  }

  // 读取对手历史，估计"别人大概会出到哪"
  estimateRivalPressure(totalBidders) {
    const ms = Object.values(this.rivalModels);
    if (!ms.length) return 0.85 + Math.random() * 0.3;
    // 只比较「出价 / 我的估值」的相对水位；绝对金额跨场次不可比，
    // 否则打过几场高价场之后，AI 会把历史高价当成竞争压力，集体无脑顶价。
    const avg = ms.reduce((s,m) => s + (m.avgRatio || 0), 0) / ms.length;
    return clamp(avg || 1, 0.5, 1.6);
  }

  // 本轮出价；null = 放弃
  getBid(round, currentLead, totalBidders, playerModel, maxRound = 5) {
    if (!this.active) return null;
    if (this.cash < 500) { this.active = false; return null; }

    // 心理上限随对手数量重算（人越多越愿意顶价）
    this.calcMaxBid(null, totalBidders);

    const lead = currentLead || 0;
    const rivalsLeft = Math.max(1, totalBidders - 1);
    const isFinal = round >= maxRound;

    // —— 诈唬：高于心理价喊一轮，逼退别人后离场 ——
    if (this.willBluff && round === this.plannedBluffRound && rivalsLeft >= 2) {
      const bid = Math.min(Math.round(this.maxBid * (1.28 + Math.random() * 0.22)), Math.round(this.cash * 0.9));
      this.eagerness = 1;
      this.lastRoundBid = bid;
      return bid;
    }
    if (this.willBluff && round > this.plannedBluffRound) {
      this.active = false;
      return null;
    }

    // —— 心理价被突破：放弃（但末轮允许小幅超价搏一把）——
    const stretch = isFinal ? 1.08 : 1.0;
    if (lead > this.maxBid * stretch) {
      // 赌徒/鲨鱼会多顶一点
      const extra = this.style === 'gambler' ? 1.30 : this.style === 'shark' ? 1.10 : 1.0;
      if (lead > this.maxBid * extra) { this.active = false; return null; }
    }

    // 估计竞争压力 → 决定加价幅度
    const pressure = this.estimateRivalPressure(totalBidders);
    const playerAggr = playerModel ? playerModel.avgRatio : 1;

    let bid;
    if (round <= 1) {
      // 首轮暗标：按竞争强度定档，避免一上来就顶死
      let shade;
      switch (this.style) {
        case 'aggressive': shade = 0.94; break;
        case 'shark': shade = 0.90; break;
        case 'calculator': shade = 0.86; break;
        case 'analytical': shade = 0.82; break;
        case 'bluffer': shade = 0.80; break;
        case 'rookie': shade = 0.62 + Math.random() * 0.2; break;
        default: shade = 0.72 + Math.random() * 0.18;
      }
      // 竞争越激烈越接近上限；玩家越激进越敢顶
      shade *= (0.90 + pressure * 0.18) * (0.95 + clamp(playerAggr, 0.6, 1.5) * 0.08);
      bid = this.maxBid * clamp(shade, 0.35, 1.0);
    } else if (isFinal) {
      // 末轮狙击：直接压到心理上限附近，一次定胜负
      this.sniped = true;
      bid = this.maxBid * (this.style === 'aggressive' ? 1.0 : 0.97);
    } else {
      // 中间轮：在当前领先价上小步加价（增幅随性格）
      const step = { aggressive: 0.09, shark: 0.07, calculator: 0.05, analytical: 0.055,
                     bluffer: 0.06, gambler: 0.12, rookie: 0.03 }[this.style] || 0.06;
      const inc = Math.max(300, this.maxBid * (step + Math.random() * 0.03));
      bid = Math.max(this.maxBid * 0.55, lead + inc);
    }

    // 若已领先，不无脑抬价（避免自抬）
    if (lead > 0 && bid < lead) bid = lead + Math.max(300, this.maxBid * 0.04);

    // 情绪失控：孤注一掷
    if (this.tilt > 0.65 && Math.random() < 0.25) bid = this.maxBid * 1.12;

    bid = Math.min(bid, this.cash * 0.88 / (1 + (this.premium || 0)));
    bid = Math.max(100, Math.round(bid / 100) * 100);

    this.eagerness = clamp(bid / Math.max(1, this.maxBid), 0, 1.3);
    this.lastRoundBid = bid;
    return bid;
  }

  onResult(won, profit, bid) {
    this.history.push({ won, profit, bid, round: this.history.length });
    this.worldWins = (this.worldWins || 0) + (won ? 1 : 0);
    this.worldLosses = (this.worldLosses || 0) + (won ? 0 : 1);
    if (this.history.length > 40) this.history.shift();   // 只保留近期战绩，避免长局无限增长
    if (won) {
      this.streak = this.streak > 0 ? this.streak + 1 : 1;
      this.tilt = Math.max(0, this.tilt - 0.22);
      this.inventory.push({ bid, profit });
      if (this.inventory.length > 20) this.inventory.shift();
    } else {
      this.streak = this.streak < 0 ? this.streak - 1 : -1;
      this.tilt = Math.min(1, this.tilt + (this.style === 'rookie' ? 0.22 : 0.13));
    }
  }

  // 记录本轮其他人在出多少（用于建模）
  observeRound(bids, myId) {
    bids.forEach(b => {
      if (!b || b.id === myId || b.bid == null) return;
      const m = this.rivalModels[b.id] || (this.rivalModels[b.id] = { n: 0, avgRatio: 0, folds: 0 });
      m.n++;
      const ratio = b.bid / Math.max(1, this.estimate || 1);
      m.avgRatio = (m.avgRatio * (m.n - 1) + ratio) / m.n;
    });
  }

  publicInfo() {
    return {
      id: this.id, name: this.name, style: this.style, color: this.color,
      tier: this.tier, desc: this.desc,
      cash: this.cash, streak: this.streak,
      confidence: Math.round(this.confidence * 100),
      eagerness: Math.round(clamp(this.eagerness, 0, 1) * 100),
      active: this.active,
    };
  }
}

// 玩家出价建模
class PlayerModel {
  constructor() { this.ratios = []; this.folds = 0; this.n = 0; }
  record(bid, trueValue) {
    this.n++;
    if (trueValue > 0) this.ratios.push(bid / trueValue);
    if (this.ratios.length > 14) this.ratios.shift();
  }
  recordFold() { this.n++; this.folds++; }
  get avgRatio() {
    if (!this.ratios.length) return 1;
    return this.ratios.reduce((a,b) => a+b, 0) / this.ratios.length;
  }
  // 玩家偏保守（经常放弃）
  get tightness() {
    if (!this.n) return 0.5;
    return clamp(this.folds / this.n, 0, 1);
  }
}

// 玩家估值辅助（技能用）
// 原则：技能不是"把单件价当总额"，而是【收窄误差 + 保证不低于已知最高件】
function estimateContainer(container, venue, skillHints, charId) {
  const B = new Belief(venueExpectedValue(venue), 0.42);
  const hints = skillHints || {};
  const perItem = venuePerItem(venue);
  const acc = clamp(hints.accuracy || 0, 0, 0.8);   // 事件「现场验货」带来的整体精度加成

  // 所有人的基础"肉眼估货"误差；技能越多看得越准，但增益温和
  let skillGain = 0;
  
  if (hints.roughItems) skillGain += hints.roughItems.length * 0.015;
  if (hints.bigCount !== undefined) skillGain += 0.020;
  if (hints.count) skillGain += 0.022;
  if (hints.mainCategory) skillGain += 0.018;
  if (hints.rareCount !== undefined) skillGain += 0.025;
  if (hints.epicPlusCount !== undefined) skillGain += 0.030;
  if (hints.commonCount !== undefined) skillGain += 0.020;
  if (hints.legendary !== undefined) skillGain += 0.022;
  const eyeNoise = Math.max(0.06, 0.20 - skillGain - acc * 0.08);
  let base = container.total * (1 + gaussian() * eyeNoise);
  let sigma = 0.20;

  if (hints.totalValue) {
    base = hints.totalValue;
    sigma = 0.03;
  } else {
    // 整柜货值区间：这是"总额"层面的独立估价，可放心与自己的眼力融合
    if (hints.valueBand) {
      const vb = hints.valueBand;
      const mid = (vb.lo + vb.hi) / 2;
      const halfW = clamp((vb.hi - vb.lo) / (2 * Math.max(1, mid)), 0.03, 0.40);
      base = base * 0.72 + mid * 0.28;
      sigma = Math.min(sigma, Math.max(0.12, halfW * 2.2));
    }
    // 随机粗鉴 + 付费抽检：已知 k 件的大致价值区间 → 其余按均价补 → 收窄总额不确定度
    const roughAll = (hints.roughItems || []).concat(hints.inspected || []);
    if (roughAll.length) {
      const lo = roughAll.reduce((s, b) => s + b.lo, 0);
      const hi = roughAll.reduce((s, b) => s + b.hi, 0);
      const k = roughAll.length;
      const restN = Math.max(0, (hints.count || container.items.length) - k);
      const restMid = restN * perItem;
      const mid = (lo + hi) / 2 + restMid;
      const halfW = (hi - lo) / 2 + restMid * 0.35;
      base = base * 0.68 + mid * 0.32;
      sigma = Math.min(sigma, Math.max(0.09, halfW / Math.max(1, mid)));
    }
    if (hints.topRarity) {
      const w = { common: 0.74, uncommon: 0.86, rare: 1.0, epic: 1.24, legendary: 1.58 }[hints.topRarity] || 1;
      base *= (0.86 + 0.14 * w);
      sigma = Math.min(sigma, 0.13);
    }
    if (hints.bigCount !== undefined) sigma = Math.min(sigma, 0.15);
    if (hints.count) sigma = Math.min(sigma, 0.15);
    if (hints.mainCategory) sigma = Math.min(sigma, 0.16);
    if (hints.rareCount !== undefined) sigma = Math.min(sigma, 0.14);
    if (hints.epicPlusCount !== undefined) sigma = Math.min(sigma, 0.13);
    if (hints.commonCount !== undefined) sigma = Math.min(sigma, 0.15);
    if (hints.legendary !== undefined) sigma = Math.min(sigma, 0.14);
  }

  // 成色修正
  if (container.condition === 'damaged') base *= 0.78;
  if (container.condition === 'excellent') base *= 1.10;

  // 角色自身精度
  const roleNoise = charId === 'appraiser' ? 0.05 : 0.10;
  base *= (1 + gaussian() * roleNoise);

  // 现场验货：整体观测误差收窄
  if (acc) sigma = Math.max(0.05, sigma * (1 - 0.28 * acc));

  B.observe(base, sigma);

  // 区间下沿也是硬下界：真值不会低于专家给出的下限
  let est = B.mu;
  if (hints.totalValue) est = hints.totalValue;

  return Math.max(1000, Math.round(est));
}
