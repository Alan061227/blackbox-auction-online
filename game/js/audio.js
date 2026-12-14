// === 音频系统：Web Audio 程序化合成（无外部文件，无版权风险）===
const AudioSys = (() => {
  let ctx = null, master = null, musicGain = null, sfxGain = null;
  let started = false, timer = null, beat = 0;
  let droneNodes = [];
  // 静音状态持久化：刷新后不该突然响起
  let enabled = true;
  try { enabled = localStorage.getItem('bb_audio_off') !== '1'; } catch (e) {}

  function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    musicGain = ctx.createGain(); musicGain.gain.value = 0.0; musicGain.connect(master);
    sfxGain = ctx.createGain(); sfxGain.gain.value = 1.0; sfxGain.connect(master);
  }
  // 确保音频上下文处于运行状态（浏览器自动播放策略）
  function ensure() {
    init();
    if (ctx && ctx.state === 'suspended') ctx.resume();
  }

  function noiseBuffer(sec) {
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // 一个低沉脉冲（心跳/锤击感）
  function thump(freq, dur, vol, type) {
    if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(freq * 0.55, ctx.currentTime + dur);
    g.gain.setValueAtTime(0, ctx.currentTime);
    g.gain.linearRampToValueAtTime(vol, ctx.currentTime + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g); g.connect(sfxGain);
    o.start(); o.stop(ctx.currentTime + dur + 0.03);
  }

  function startDrone() {
    if (droneNodes.length) return;
    const freqs = [55, 82.5, 110];
    freqs.forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
      o.type = i === 2 ? 'triangle' : 'sine';
      o.frequency.value = f;
      fl.type = 'lowpass'; fl.frequency.value = 260;
      g.gain.value = i === 0 ? 0.34 : i === 1 ? 0.18 : 0.10;
      // 缓慢起伏
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = 0.05 + i * 0.02;
      lg.gain.value = g.gain.value * 0.5;
      lfo.connect(lg); lg.connect(g.gain);
      lfo.start();
      o.connect(fl); fl.connect(g); g.connect(musicGain);
      o.start();
      droneNodes.push(o, lfo);
    });
    // 持续风噪
    const src = ctx.createBufferSource(); src.buffer = noiseBuffer(4); src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = 520;
    const ng = ctx.createGain(); ng.gain.value = 0.03;
    src.connect(bp); bp.connect(ng); ng.connect(musicGain);
    src.start();
    droneNodes.push(src);
  }

  // 节拍循环：每拍一个低沉击打 + 偶发金属音
  function scheduleBeat() {
    if (!ctx || !enabled) return;
    beat++;
    const t = 1.7; // 秒
    if (beat % 2 === 1) thump(92, 0.5, 0.30, 'sine');       // 主拍
    if (beat % 4 === 3) thump(138, 0.25, 0.16, 'triangle'); // 弱拍
    // 每 8 拍一次"远处金属回响"
    if (beat % 8 === 5) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = 880;
      g.gain.setValueAtTime(0, ctx.currentTime);
      g.gain.linearRampToValueAtTime(0.11, ctx.currentTime + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.8);
      o.connect(g); g.connect(musicGain);
      o.start(); o.stop(ctx.currentTime + 1.9);
    }
    timer = setTimeout(scheduleBeat, t * 1000);
  }

  function startMusic() {
    init();
    if (!ctx || started || !enabled) return;
    if (ctx.state === 'suspended') ctx.resume();
    started = true;
    startDrone();
    musicGain.gain.setTargetAtTime(0.5, ctx.currentTime, 1.5);
    beat = 0;
    scheduleBeat();
  }

  function stopMusic() {
    if (!ctx) return;
    started = false;
    clearTimeout(timer);
    musicGain.gain.setTargetAtTime(0, ctx.currentTime, 0.6);
    // 停止并清理 drone，使再次开启能重建
    const nodes = droneNodes.slice();
    droneNodes = [];
    setTimeout(() => {
      nodes.forEach(n => { try { n.stop(); } catch (e) {} try { n.disconnect(); } catch (e) {} });
    }, 900);
  }

  function setEnabled(on) {
    enabled = !!on;
    try { localStorage.setItem('bb_audio_off', enabled ? '0' : '1'); } catch (e) {}
    if (!ctx) { if (enabled) init(); }
    if (!enabled) stopMusic();
    else if (ctx) startMusic();
    return enabled;
  }

  // 通用音效
  function blip(freq, dur, vol, type) {
    ensure(); if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, ctx.currentTime);
    g.gain.setValueAtTime(0, ctx.currentTime);
    g.gain.linearRampToValueAtTime(vol || 0.12, ctx.currentTime + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g); g.connect(sfxGain);
    o.start(); o.stop(ctx.currentTime + dur + 0.02);
  }

  return {
    init, startMusic, stopMusic, setEnabled,
    isEnabled: () => enabled,
    // 落槌：低频 + 噪声爆
    gavel() {
      ensure(); if (!ctx) return;
      thump(150, 0.35, 0.45, 'sine');
      const src = ctx.createBufferSource(); src.buffer = noiseBuffer(0.12);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 1.2;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.35, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.12);
      src.connect(bp); bp.connect(g); g.connect(sfxGain); src.start();
    },
    // 出价确认
    bid() { blip(660, 0.07, 0.10, 'square'); setTimeout(() => blip(990, 0.06, 0.07, 'square'), 55); },
    // 点击/翻页
    tick() { blip(1200, 0.03, 0.05, 'square'); },
    // 揭晓名次：越靠前音越高
    rank(i, total) {
      ensure(); if (!ctx) return;
      const base = 520 - i * 38;
      blip(base, 0.09, 0.10, 'square');
      setTimeout(() => blip(base * 1.5, 0.13, 0.06, 'sine'), 40);
      if (i === 0) setTimeout(() => { blip(base*2, 0.3, 0.09, 'triangle'); blip(base*3, 0.36, 0.05, 'sine'); }, 90);
    },
    // 落槌倒计时滴答
    beep(urgent) {
      ensure(); if (!ctx) return;
      blip(urgent ? 880 : 660, 0.05, urgent ? 0.10 : 0.05, 'square');
    },
    // 货柜开启（气压/金属摩擦）
    openCrate() {
      ensure(); if (!ctx) return;
      const src = ctx.createBufferSource(); src.buffer = noiseBuffer(0.7);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.setValueAtTime(300, ctx.currentTime);
      bp.frequency.exponentialRampToValueAtTime(1600, ctx.currentTime + 0.6);
      bp.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0, ctx.currentTime);
      g.gain.linearRampToValueAtTime(0.22, ctx.currentTime + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.7);
      src.connect(bp); bp.connect(g); g.connect(sfxGain); src.start();
      thump(70, 0.5, 0.30, 'sine');
    },
    // 逐格揭开：轻脆的"咔"，越往后音高越高
    cellflip(progress) {
      ensure(); if (!ctx) return;
      const base = 520 + Math.floor((progress || 0) * 420);
      blip(base, 0.05, 0.06, 'square');
    },
    // 空位：沉闷的"咚"
    emptyCell() {
      ensure(); if (!ctx) return;
      thump(120, 0.16, 0.10, 'sine');
    },
    // 一件货品揭晓：稀有度越高越亮，传说是小号角
    reveal(rarity) {
      ensure(); if (!ctx) return;
      const base = { common: 392, uncommon: 494, rare: 587, epic: 740, legendary: 988 }[rarity] || 440;
      blip(base, 0.16, 0.14, 'sine');
      setTimeout(() => blip(base * 1.5, 0.24, 0.11, 'sine'), 70);
      if (rarity === 'rare') setTimeout(() => blip(base * 2, 0.2, 0.08, 'triangle'), 130);
      if (rarity === 'epic') {
        setTimeout(() => blip(base * 2, 0.3, 0.09, 'triangle'), 150);
        setTimeout(() => blip(base * 2.5, 0.35, 0.07, 'sine'), 260);
      }
      if (rarity === 'legendary') {
        // 三连号角 + 低频轰鸣
        setTimeout(() => blip(base * 1.25, 0.28, 0.12, 'sawtooth'), 140);
        setTimeout(() => blip(base * 1.5, 0.28, 0.12, 'sawtooth'), 300);
        setTimeout(() => blip(base * 2, 0.55, 0.13, 'sawtooth'), 460);
        setTimeout(() => thump(70, 0.7, 0.28, 'sine'), 460);
      }
    },
    // 压轴揭晓：上行音阶 + 低频轰鸣
    finalBoom(rarity) {
      ensure(); if (!ctx) return;
      const base = { common: 392, uncommon: 494, rare: 587, epic: 740, legendary: 988 }[rarity] || 440;
      const notes = rarity === 'legendary' ? [1, 1.25, 1.5, 2, 2.5]
                  : rarity === 'epic' ? [1, 1.25, 1.5, 2]
                  : [1, 1.25, 1.5];
      notes.forEach((m, i) => setTimeout(() => blip(base * m, 0.4, 0.12, 'sine'), i * 105));
      setTimeout(() => thump(70, 0.9, 0.36, 'sine'), 50);
      if (rarity === 'legendary') setTimeout(() => thump(50, 1.3, 0.28, 'sine'), 190);
      if (rarity === 'legendary') setTimeout(() => blip(base * 3, 0.9, 0.05, 'triangle'), 420);
    },
    // 结算：盈利/亏损
    settle(win) {
      ensure(); if (!ctx) return;
      if (win) { blip(523, 0.2, 0.14, 'sine'); setTimeout(()=>blip(659,0.2,0.12,'sine'),110); setTimeout(()=>blip(784,0.45,0.12,'sine'),220); setTimeout(()=>thump(98,0.5,0.2,'sine'),220); }
      else { blip(220, 0.3, 0.14, 'sine'); setTimeout(()=>blip(165,0.6,0.12,'sine'),150); thump(60, 0.6, 0.2, 'sine'); }
    },
  };
})();
