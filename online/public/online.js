(() => {
  'use strict';
  const app = document.getElementById('app');
  const SESSION_KEY = 'blackbox_online_session_v1';
  const NAME_KEY = 'blackbox_online_name_v1';
  const VENUES = [
    { id: 'port', name: '港口仓库', tag: '新手场', entry: 6000, premium: .15, feeRate: .05, rounds: 3 },
    { id: 'dock', name: '货运码头', tag: '常规场', entry: 16000, premium: .16, feeRate: .06, rounds: 4 },
    { id: 'bonded', name: '保税区', tag: '进阶场', entry: 35000, premium: .18, feeRate: .07, rounds: 4 },
    { id: 'military', name: '军需仓库', tag: '专项场', entry: 27000, premium: .17, feeRate: .06, rounds: 4 },
    { id: 'antique', name: '古董行', tag: '收藏场', entry: 55000, premium: .20, feeRate: .08, rounds: 5 },
    { id: 'secret', name: '隐秘拍卖会', tag: '终极场', entry: 125000, premium: .22, feeRate: .10, rounds: 5 },
  ];
  let ws = null, room = null, myId = null, myToken = null, flash = '', connected = false;
  let clockOffset = 0, reconnectTimer = null;

  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => '¥' + Math.round(Number(n) || 0).toLocaleString('zh-CN');
  const me = () => room && room.players.find(p => p.id === myId);
  const isHost = () => room && room.hostId === myId;
  const getCode = () => (new URLSearchParams(location.search).get('room') || '').toUpperCase();
  const savedName = () => localStorage.getItem(NAME_KEY) || '';

  function send(obj) {
    if (!ws || ws.readyState !== 1) { flash = '尚未连接服务器'; render(); return; }
    ws.send(JSON.stringify(obj));
  }
  function saveSession() {
    if (myId && myToken && room) sessionStorage.setItem(SESSION_KEY, JSON.stringify({ code: room.code, id: myId, token: myToken }));
  }
  function clearSession() { sessionStorage.removeItem(SESSION_KEY); myId = null; myToken = null; }
  function connect() {
    clearTimeout(reconnectTimer);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(proto + '//' + location.host + '/ws');
    ws.onopen = () => {
      connected = true;
      let sess = null;
      try { sess = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch (e) {}
      if (sess && sess.code && sess.token) send({ type: 'resume', code: sess.code, token: sess.token });
      else render();
    };
    ws.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.type === 'joined') {
        myId = m.id; myToken = m.token;
        if (room) saveSession();
        render();
      } else if (m.type === 'room') {
        room = m; clockOffset = (m.now || Date.now()) - Date.now();
        if (myId && myToken) saveSession();
        if (flash === '等待服务器…') flash = '';
        render();
      } else if (m.type === 'error') {
        flash = m.message || '操作失败';
        if (/无法恢复|房间已解散|房间不存在/.test(flash)) { clearSession(); room = null; }
        render();
      } else if (m.type === 'left') {
        room = null; clearSession(); flash = ''; render();
      }
    };
    ws.onclose = () => {
      connected = false;
      flash = '与服务器的连接断开，正在重连…';
      render();
      reconnectTimer = setTimeout(connect, 2200);
    };
    ws.onerror = () => {};
  }

  function lobbyView() {
    const code = getCode();
    return `<div class="lobby-wrap"><div class="lobby">
      <div class="lobby-head">
        <div class="kicker">BLACKBOX AUCTION · LIVE ROOM</div>
        <h1>黑箱<em>竞拍</em></h1>
        <p>同一场暗标 · 2–4 名玩家 · 不足 4 人 AI 补位</p>
      </div>
      <div class="lobby-panel">
        <label class="ol-label" for="ol-name">你的名字</label>
        <input id="ol-name" maxlength="12" placeholder="最多 12 个字" value="${esc(savedName())}">
        <div class="lobby-row" style="margin-top:14px">
          <button class="btn gold" id="ol-create">创建房间</button>
        </div>
        <div class="lobby-row">
          <input class="lobby-code" id="ol-code" maxlength="4" placeholder="房间码" value="${esc(code)}">
          <button class="btn" id="ol-join">输入房间码加入</button>
        </div>
        <div class="notice" id="ol-notice">${esc(flash || (connected ? '' : '正在连接服务器…'))}</div>
        <div class="lobby-rules">
          <b>规则</b>：每场先付入场费（未中标不退）；成交另付 15%–22% 佣金和 5%–10% 交割费。<br>
          2–5 轮暗标，价高者得；开箱时行情可能暴涨或崩盘，也可能出现「大漏」。<br>
          率先到达 <b>¥3,000,000</b> 或成为最后一个没破产的人获胜。
        </div>
        <div class="lobby-foot">在线房间是内存房间：服务器重启后房间会消失 · 需要 HTTPS 时自动使用 wss</div>
      </div>
    </div></div>`;
  }

  function playersHtml() {
    if (!room) return '';
    return `<div class="ol-card ol-players">
      <h3>牌桌 <small>${room.players.length} 人 · 余额公开</small></h3>
      <div class="ol-player-list">${room.players.map(p => {
        const status = [];
        if (p.isBot) status.push('AI');
        if (!p.connected && !p.isBot) status.push('离线');
        if (!p.alive) status.push('出局');
        if (p.isHost) status.push('房主');
        if (room.phase === 'bidding' && p.participant) status.push(p.folded ? '弃标' : p.hasBid ? '已出价' : '思考中');
        return `<div class="ol-player ${p.id === myId ? 'me' : ''} ${p.isHost ? 'host' : ''} ${p.alive ? '' : 'dead'}">
          <div class="pn"><b>${esc(p.name)}</b><small>${status.join(' · ')}</small></div>
          <div class="pc">${fmt(p.cash)}</div>
          <div class="ps">${p.alive ? (p.lotsWon ? '已拿 ' + p.lotsWon + ' 柜' : '尚未得手') : '已破产出局'}</div>
        </div>`;
      }).join('')}</div>
    </div>`;
  }
  function venueOptions(selected) {
    return VENUES.map(v => `<option value="${v.id}" ${v.id === selected ? 'selected' : ''}>${v.name} · 入场 ${fmt(v.entry)} · 佣 ${Math.round(v.premium * 100)}% + 交割 ${Math.round(v.feeRate * 100)}%</option>`).join('');
  }
  function lobbyPanel() {
    return `<div class="ol-card">
      <h2>${room.started ? '下一位出价者？' : '把朋友叫上牌桌'}</h2>
      <p>房间码 <b class="mono" style="color:var(--amber);font-size:20px;letter-spacing:3px">${esc(room.code)}</b>，或者直接复制本页链接。最多 4 名真人；不足 4 人时由 AI 补位。</p>
      ${isHost() ? `<label class="ol-label" for="venue-select">第一场拍卖场</label>
        <div class="ol-row"><select id="venue-select">${venueOptions('port')}</select></div>
        <div class="ol-actions"><button class="btn gold" id="btn-start">付入场费 · 开第一场</button></div>`
        : `<div class="ol-wait">等待房主选择拍卖场并开场。</div>`}
    </div>
    <div class="ol-card">
      <h3>怎么玩</h3>
      <p>同一柜、同一估值、同时暗标；每轮最低价 = 上一轮最高价 + ¥100。</p>
      <p>入场费先付不退；中标后佣金按落槌价加收 15%–22%，交割费再加 5%–10%。</p>
      <p>开箱时行情倍率可能 ×0.25–×3.5；每柜也可能出现一件 ×2.5–×6 的大漏。</p>
    </div>`;
  }
  function briefingPanel() {
    const v = room.venue, lot = room.lot;
    const skip = room.skipped || [];
    const myP = me();
    return `<div class="ol-card">
      <div class="ol-row" style="justify-content:space-between"><span class="tag">LOT #${String(room.lotNo).padStart(3, '0')}</span><span class="k">${esc(v.tag)}</span></div>
      <h2>${esc(v.name)}</h2>
      <p>${esc(v.desc || '')}</p>
      <div class="ol-split">
        <div class="ol-stat"><span class="k">当前估值</span><b class="gold">${fmt(lot.estimate)}</b></div>
        <div class="ol-stat"><span class="k">货柜</span><b>${lot.itemCount} 件</b></div>
        <div class="ol-stat"><span class="k">入场费（已付）</span><b>${fmt(v.entry)}</b></div>
        <div class="ol-stat"><span class="k">成交后费用</span><b>佣 ${Math.round(v.premium * 100)}% + 交 ${Math.round(v.feeRate * 100)}%</b></div>
        <div class="ol-stat"><span class="k">暗标轮数</span><b>${v.rounds} 轮</b></div>
        <div class="ol-stat"><span class="k">本场热门</span><b>${esc(lot.hotName || '—')} ${lot.hotBonus ? '+' + Math.round(lot.hotBonus * 100) + '%' : ''}</b></div>
      </div>
      ${skip.length ? `<div class="ol-warn">资金不足、本场旁观：${esc(skip.join('、'))}</div>` : ''}
      ${room.message ? `<p class="ol-note">${esc(room.message)}</p>` : ''}
      ${isHost() ? `<div class="ol-actions"><button class="btn gold" id="btn-begin">开始暗标 · 第 1 轮</button></div>`
        : `<div class="ol-wait">等待房主开始第 1 轮暗标。</div>`}
      ${myP && !myP.participant ? `<p class="ol-warn" style="margin-top:12px">你的资金不足本场入场费，本场旁观。</p>` : ''}
    </div>`;
  }
  function bidsList(last) {
    if (!last) return '';
    const sorted = [...last.bids].sort((a, b) => (b.folded ? -1 : b.amount) - (a.folded ? -1 : a.amount));
    return `<div class="ol-history"><h4>第 ${last.round} 轮 · 亮标</h4><ul class="ol-bids">
      ${sorted.map(b => `<li class="${b.folded ? 'fold' : b.id === last.topId ? 'top' : ''}">
        <span>${esc(b.name)}</span><b>${b.folded ? '弃标' : fmt(b.amount)}</b></li>`).join('')}
    </ul></div>`;
  }
  function biddingPanel() {
    const v = room.venue, lot = room.lot, myP = me();
    const max = myP ? Math.floor(myP.cash / (1 + v.premium + v.feeRate)) : 0;
    const quick = [.6, .72, .85].map(r => Math.min(max, Math.max(room.roundMin, Math.round(lot.estimate * r / 100) * 100)));
    const def = Math.min(max, quick[1]);
    const skipped = room.skipped || [];
    const participated = myP && myP.participant;
    const waiting = participated && !myP.hasBid && !myP.folded;
    const prev = room.lastRound && room.lastRound.round < room.round ? bidListPublic(room.lastRound) : '';
    return `<div class="ol-card">
      <div class="ol-row" style="justify-content:space-between"><span class="tag">LOT #${String(room.lotNo).padStart(3, '0')}</span><span class="k">${esc(v.name)}</span></div>
      <h2 style="margin-top:9px">第 ${room.round} / ${room.maxRounds} 轮暗标</h2>
      <p>最低出价 <b class="mono" style="color:var(--amber)">${fmt(room.roundMin)}</b> · 落槌价另加 佣 ${Math.round(v.premium * 100)}% + 交 ${Math.round(v.feeRate * 100)}%</p>
      ${prev}
      ${!participated ? `<div class="ol-wait">本场旁观：你的资金不足支付 ${fmt(v.entry)} 入场费。</div>` : myP.hasBid ? `
        <div class="ol-wait">你已提交本轮出价，等待其他玩家。</div>` : myP.folded ? `
        <div class="ol-wait">你已弃标本轮。</div>` : `
        <div class="ol-bid">
          <div class="ol-bid-row"><input id="bid-input" type="number" step="100" min="${room.roundMin}" max="${max}" value="${max >= room.roundMin ? def : ''}" placeholder="输入落槌价">
            <button class="btn gold" id="btn-bid">确认出价</button></div>
          <div class="ol-quick">
            ${quick.map((q, i) => `<button class="btn" data-q="${q}" ${q < room.roundMin || max < room.roundMin ? 'disabled' : ''}>${['保守 60%', '稳健 72%', '激进 85%'][i]} · ${fmt(q)}</button>`).join('')}
          </div>
          <div class="ol-actions"><button class="btn ghost" id="btn-fold">弃标本轮</button>
            <span class="ol-item-note">你的现金 ${fmt(myP.cash)} · 可承受落槌上限 ${fmt(max)}</span></div>
        </div>`}
      ${skipped.length ? `<p class="ol-item-note">旁观：${esc(skipped.join('、'))}</p>` : ''}
      ${room.message ? `<p class="ol-note">${esc(room.message)}</p>` : ''}
    </div>`;
  }
  function bidListPublic(last) { return `<div class="ol-history"><h4>上一轮 · 第 ${last.round} 轮亮标</h4><ul class="ol-bids">
    ${[...last.bids].sort((a,b)=>(b.folded?-1:b.amount)-(a.folded?-1:a.amount)).map(b=>`<li class="${b.folded?'fold':b.id===last.topId?'top':''}"><span>${esc(b.name)}</span><b>${b.folded?'弃标':fmt(b.amount)}</b></li>`).join('')}
  </ul></div>`; }
  function roundRevealPanel() {
    const last = room.lastRound;
    return `<div class="ol-card">
      <span class="tag">第 ${room.round} 轮 / 共 ${room.maxRounds} 轮</span>
      <h2>亮标</h2>
      <p>所有出价同时公开；下一轮最低价 = 当前最高 + ¥100。</p>
      ${last ? bidsList(last) : ''}
      <div class="ol-wait">下一轮自动开始，计时 ${Math.max(0, Math.ceil((room.timerEnd - Date.now() - clockOffset) / 1000))} 秒。</div>
    </div>`;
  }
  function revealPanel() {
    const r = room.result, v = room.venue;
    if (!r) return '';
    const won = r.winnerId === myId;
    return `<div class="ol-card">
      <span class="tag ${r.winnerId ? 'green' : 'red'}">${r.winnerId ? '成交' : '流拍'}</span>
      <h2>${r.winnerId ? '开箱结算' : '无人出价，流拍'}</h2>
      ${r.winnerId ? `<div class="ol-big-winner"><div class="name">${esc(r.winnerName)}${won ? ' · 你' : ''}</div>
        <div class="amount">${fmt(r.bid)} 落槌</div>
        <div class="sub">${won ? '这一柜是你的了。' : '货柜和真实价值归赢家。'}</div></div>` : `<p>这场的入场费不会退回。</p>`}
      ${r.marketRoll !== 1 ? `<p class="ol-note">行情倍率 <b style="color:${r.marketRoll > 1.2 ? 'var(--green)' : 'var(--rust)'}">×${r.marketRoll.toFixed(2)}</b>${r.jackpot ? ` · 大漏 ${esc(r.jackpot.name)} ×${r.jackpot.mult}` : ''}</p>` : ''}
      ${room.message ? `<p class="ol-note">${esc(room.message)}</p>` : ''}
      <div class="ol-item-grid">${r.items.map(it => `<div class="ol-item ${it.jackpot ? 'jack' : ''}" title="${esc(it.rarityName)}"><span class="vl">${fmt(it.value)}</span><img src="${esc(it.image)}" alt=""><span class="nm">${esc(it.name)}</span></div>`).join('')}</div>
      <div class="ol-receipt">
        <div class="ol-receipt-row"><span>开箱总价值</span><b>${fmt(r.actualTotal)}</b></div>
        <div class="ol-receipt-row"><span>落槌价</span><b>${r.bid ? fmt(r.bid) : '—'}</b></div>
        <div class="ol-receipt-row"><span>买家佣金</span><b>${fmt(r.commission)}</b></div>
        <div class="ol-receipt-row"><span>交割费</span><b>${fmt(r.settleFee)}</b></div>
        <div class="ol-receipt-row"><span>入场费（已付）</span><b>${fmt(r.entry)}</b></div>
        <div class="ol-receipt-row total"><span>赢家净收益</span><b class="${r.profit >= 0 ? 'good' : 'bad'}">${r.winnerId ? (r.profit >= 0 ? '+' : '') + fmt(r.profit) : '—'}</b></div>
      </div>
      ${isHost() ? `<label class="ol-label" for="next-venue">下一场拍卖场（你必须是房主）</label>
        <div class="ol-row"><select id="next-venue">${venueOptions(room.venue.id)}</select></div>
        <div class="ol-actions"><button class="btn gold" id="btn-next">付入场费 · 下一场</button></div>`
        : `<div class="ol-wait">等待房主选择下一场。</div>`}
    </div>`;
  }
  function gameOverPanel() {
    const g = room.gameOver || {}, r = room.result;
    return `<div class="ol-card">
      <span class="tag gold">终局</span>
      <h2>${g.winnerId ? (g.winnerId === myId ? '你赢了' : '本局结束') : '全员破产'}</h2>
      ${g.winnerId ? `<div class="ol-big-winner"><div class="name">${esc(g.winnerName)}</div><div class="sub">${esc(g.reason || '')}</div></div>` : `<p>${esc(g.reason || '没有人活下来')}</p>`}
      ${r ? `<div class="ol-receipt">
        <div class="ol-receipt-row"><span>上一柜成交</span><b>${r.winnerId ? fmt(r.bid) : '流拍'}</b></div>
        <div class="ol-receipt-row"><span>开箱总价值</span><b>${fmt(r.actualTotal)}</b></div>
        ${r.marketRoll !== 1 ? `<div class="ol-receipt-row"><span>行情倍率</span><b>×${r.marketRoll.toFixed(2)}</b></div>` : ''}
      </div>` : ''}
      <div class="ol-actions">${isHost() ? `<button class="btn gold" id="btn-restart">重开房间</button>` : ''}<button class="btn" id="btn-leave2">离开房间</button></div>
      <p class="ol-item-note">${isHost() ? '重开后所有人回到 ¥400,000。' : '等待房主重开，或离开去加入别的房间。'}</p>
    </div>`;
  }
  function roomView() {
    if (!room) return lobbyView();
    const myP = me();
    const phaseLabel = { lobby: '等待入座', briefing: '看货', bidding: '暗标出价', roundReveal: '亮标', reveal: '开箱结算', gameover: '终局' }[room.phase] || room.phase;
    let main = '';
    if (room.phase === 'lobby') main = lobbyPanel();
    else if (room.phase === 'briefing') main = briefingPanel();
    else if (room.phase === 'bidding') main = biddingPanel();
    else if (room.phase === 'roundReveal') main = roundRevealPanel();
    else if (room.phase === 'reveal') main = revealPanel();
    else main = gameOverPanel();
    return `<div class="ol-wrap">
      <div class="ol-top">
        <div class="ol-brand">黑箱<em>竞拍</em> <span style="font-family:var(--mono);font-size:9px;letter-spacing:2px;color:var(--faint)">LIVE</span></div>
        <div class="ol-room">
          <span class="k">ROOM</span><span class="code">${esc(room.code)}</span>
          <button class="btn sm" id="btn-copy">复制链接</button>
          <button class="btn sm" id="btn-leave">离开</button>
        </div>
      </div>
      <div class="ol-status">
        <span class="phase">${phaseLabel.toUpperCase()}</span>
        <span class="faint">目标 ${fmt(room.target)} · 破产线 ${fmt(room.minCash)}</span>
        ${room.timerEnd ? `<span class="timer mono" id="ol-timer">—</span>` : ''}
      </div>
      ${room.timerEnd ? `<div class="ol-timerbar"><i id="ol-timerbar"></i></div>` : ''}
      ${flash ? `<div class="notice">${esc(flash)}</div>` : ''}
      <div class="ol-grid"><div class="ol-main">${main}</div><div>${playersHtml()}</div></div>
    </div>
    ${connected ? '' : `<div class="ol-disconnected"><div class="box"><h2>连接已断开</h2><p>正在尝试重新连接服务器…</p></div></div>`}`;
  }

  function render() {
    const input = document.getElementById('bid-input');
    const oldVal = input ? input.value : '';
    const hadFocus = input && document.activeElement === input;
    if (!room) { app.innerHTML = lobbyView(); bindLobby(); return; }
    app.innerHTML = roomView();
    bindRoom();
    if (oldVal) { const ni = document.getElementById('bid-input'); if (ni) { ni.value = oldVal; if (hadFocus) ni.focus(); } }
    updateTimer();
  }
  function bindLobby() {
    const create = document.getElementById('ol-create'), join = document.getElementById('ol-join');
    if (create) create.onclick = () => {
      const name = document.getElementById('ol-name').value.trim();
      if (!name) { flash = '请先输入名字'; render(); return; }
      localStorage.setItem(NAME_KEY, name); send({ type: 'create', name });
    };
    if (join) join.onclick = () => {
      const name = document.getElementById('ol-name').value.trim();
      const code = document.getElementById('ol-code').value.trim().toUpperCase();
      if (!name) { flash = '请先输入名字'; render(); return; }
      if (code.length !== 4) { flash = '请输入 4 位房间码'; render(); return; }
      localStorage.setItem(NAME_KEY, name); send({ type: 'join', code, name });
    };
    const code = document.getElementById('ol-code');
    if (code) code.addEventListener('keydown', e => { if (e.key === 'Enter') join.click(); });
  }
  function bindRoom() {
    const copy = document.getElementById('btn-copy');
    if (copy) copy.onclick = async () => {
      const url = location.origin + '/?room=' + room.code;
      try { await navigator.clipboard.writeText(url); flash = '已复制邀请链接'; } catch (e) { flash = '链接：' + url; }
      render();
    };
    const leave = document.getElementById('btn-leave'), leave2 = document.getElementById('btn-leave2');
    [leave, leave2].forEach(b => { if (b) b.onclick = () => {
      send({ type: 'leave' }); clearSession(); room = null; flash = ''; render();
    }; });
    const start = document.getElementById('btn-start');
    if (start) start.onclick = () => send({ type: 'start', venueId: document.getElementById('venue-select')?.value || 'port' });
    const begin = document.getElementById('btn-begin');
    if (begin) begin.onclick = () => send({ type: 'begin' });
    const next = document.getElementById('btn-next');
    if (next) next.onclick = () => send({ type: 'next', venueId: document.getElementById('next-venue')?.value || 'port' });
    const restart = document.getElementById('btn-restart');
    if (restart) restart.onclick = () => send({ type: 'restart' });
    const fold = document.getElementById('btn-fold');
    if (fold) fold.onclick = () => send({ type: 'fold' });
    const bid = document.getElementById('btn-bid');
    if (bid) bid.onclick = () => {
      const input = document.getElementById('bid-input');
      const amount = Math.round(Number(input.value));
      if (!Number.isFinite(amount) || amount <= 0) { flash = '请输入有效的落槌价'; render(); return; }
      flash = '';
      send({ type: 'bid', amount });
    };
    document.querySelectorAll('[data-q]').forEach(q => q.onclick = () => {
      const input = document.getElementById('bid-input'); if (!input) return;
      input.value = q.dataset.q; input.focus();
    });
    const inp = document.getElementById('bid-input');
    if (inp) inp.addEventListener('keydown', e => { if (e.key === 'Enter' && bid) bid.click(); });
  }
  function updateTimer() {
    const el = document.getElementById('ol-timer');
    const bar = document.getElementById('ol-timerbar');
    if (!el && !bar) return;
    if (!room || !room.timerEnd) return;
    const left = Math.max(0, room.timerEnd - (Date.now() + clockOffset));
    const sec = Math.ceil(left / 1000);
    if (el) el.textContent = sec > 0 ? `${sec}s` : '结算中…';
    if (bar) {
      const full = room.phase === 'roundReveal' ? 3500 : 18000;
      bar.style.width = Math.max(0, Math.min(100, left / full * 100)) + '%';
    }
  }
  setInterval(updateTimer, 200);

  // Init: a shared link pre-fills the room code; an existing tab resumes automatically.
  const paramsCode = getCode();
  connect();
  if (paramsCode) {
    setTimeout(() => {
      if (!room && !sessionStorage.getItem(SESSION_KEY)) {
        const code = document.getElementById('ol-code');
        if (code) code.value = paramsCode;
      }
    }, 100);
  }
})();
