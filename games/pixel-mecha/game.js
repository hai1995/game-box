/* =====================================================================
 * 像素机甲 · 钢铁对决  Pixel Mecha Clash
 * 纯前端 Canvas 像素格斗：程序化像素场景 / 关节机甲动画 / 三局两胜
 * 结构：配置与存档 → 音效 → 输入 → 机器人渲染 → 场景 → 战斗规则 → AI → 流程 / UI
 * ===================================================================== */
(function () {
  "use strict";

  /* ============================================================
   * 1. DOM、常量、存档
   * ============================================================ */
  var $ = function (id) { return document.getElementById(id); };
  var cv = $("cv"), ctx = cv.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  var VW = 320, VH = 180, FLOOR = 148, WALL_L = 24, WALL_R = 296;
  var ROUND_TIME = 60;
  var SAVE_KEY = "pixel-mecha";

  var overlay = $("overlay"), menuCard = $("menuCard"), resultCard = $("resultCard");
  var overlayEl = overlay;
  var touchEl = $("touch"), stageEl = $("stage"), keyHint = $("keyHint");
  var soundBtn = $("soundBtn"), pauseBtn = $("pauseBtn"), specialBtn = $("specialBtn");
  var pauseLayer = $("pauseLayer"), diffField = $("diffField"), pickNote = $("pickNote");
  var tipsEl = $("tips"), recordsEl = $("records");

  function safeInt(v, d) {
    v = Number(v);
    return isFinite(v) && v > 0 ? Math.floor(v) : (d || 0);
  }
  var saved = (window.GameSave ? GameSave.load(SAVE_KEY, null) : null) || {};
  var profile = {
    bestStreak: safeInt(saved.bestStreak, 0),
    streak: safeInt(saved.streak, 0),
    wins: safeInt(saved.wins, 0),
    mech: saved.mech === "volt" ? "volt" : "blaze",
    mode: saved.mode === "2p" ? "2p" : "cpu",
    difficulty: saved.difficulty === "hard" ? "hard" : "normal",
    sound: saved.sound !== false
  };
  function persist() {
    if (window.GameSave) GameSave.save(SAVE_KEY, profile);
  }

  /* ============================================================
   * 2. 复古音效：Web Audio 实时合成（无外部音频素材）
   * ============================================================ */
  var Sound = (function () {
    var ac = null, master = null, sfxBus = null, musicBus = null;
    var noiseBuf = null, muted = !profile.sound;
    var bgmTimer = null, bgmStep = 0, bgmNext = 0, bgmOn = false;

    function ensure() {
      if (ac) {
        if (ac.state === "suspended") { try { ac.resume(); } catch (e) {} }
        return ac;
      }
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ac = new AC();
        master = ac.createGain(); master.gain.value = muted ? 0 : 0.82; master.connect(ac.destination);
        sfxBus = ac.createGain(); sfxBus.gain.value = 0.78; sfxBus.connect(master);
        musicBus = ac.createGain(); musicBus.gain.value = 0.26; musicBus.connect(master);
        noiseBuf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.7), ac.sampleRate);
        var data = noiseBuf.getChannelData(0);
        for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      } catch (e) { ac = null; }
      return ac;
    }
    function setMuted(m) {
      muted = !!m;
      profile.sound = !muted; persist();
      if (master && ac) {
        try { master.gain.setTargetAtTime(muted ? 0 : 0.82, ac.currentTime, 0.02); } catch (e) {}
      }
      soundBtn.classList.toggle("muted", muted);
    }
    function toneAt(freq, dur, type, vol, at, dest, slideTo) {
      if (!ac) return;
      var t = Math.max(at, ac.currentTime), o = ac.createOscillator(), g = ac.createGain();
      o.type = type || "square";
      o.frequency.setValueAtTime(Math.max(20, freq), t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(dest || sfxBus);
      o.start(t); o.stop(t + dur + 0.04);
    }
    function noiseAt(dur, vol, f0, f1, at, dest) {
      if (!ac || !noiseBuf) return;
      var t = Math.max(at, ac.currentTime);
      var src = ac.createBufferSource(); src.buffer = noiseBuf;
      var flt = ac.createBiquadFilter(); flt.type = "bandpass";
      flt.frequency.setValueAtTime(Math.max(40, f0), t);
      flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1 || f0), t + dur);
      flt.Q.value = 0.8;
      var g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(flt); flt.connect(g); g.connect(dest || sfxBus);
      src.start(t); src.stop(t + dur + 0.04);
    }
    function sfx(name) {
      if (muted || !ensure()) return;
      var now = ac.currentTime;
      switch (name) {
        case "ui": toneAt(660, .06, "square", .09, now, null, 880); break;
        case "select": toneAt(520, .07, "square", .1, now, null, 780);
          toneAt(1040, .1, "triangle", .08, now + .06); break;
        case "jump": toneAt(250, .13, "square", .11, now, null, 540); noiseAt(.05, .04, 1200, 500, now); break;
        case "land": noiseAt(.08, .08, 380, 140, now); break;
        case "swing": noiseAt(.09, .09, 2100, 700, now); break;
        case "hit": noiseAt(.12, .18, 1000, 220, now); toneAt(150, .11, "square", .14, now, null, 70); break;
        case "heavy": noiseAt(.2, .25, 760, 120, now); toneAt(95, .22, "sawtooth", .17, now, null, 42); break;
        case "block": toneAt(980, .07, "square", .1, now, null, 700);
          toneAt(1480, .06, "triangle", .08, now + .01, null, 1150); noiseAt(.04, .06, 3200, 1800, now); break;
        case "guardbreak": noiseAt(.22, .18, 1700, 260, now); toneAt(190, .28, "sawtooth", .15, now, null, 55); break;
        case "special": toneAt(155, .5, "sawtooth", .13, now, null, 640);
          toneAt(310, .5, "square", .07, now + .04, null, 1280); break;
        case "blast": noiseAt(.55, .28, 760, 70, now); toneAt(74, .55, "sawtooth", .2, now, null, 34); break;
        case "slash": noiseAt(.2, .15, 3600, 480, now); toneAt(1350, .15, "sawtooth", .08, now, null, 280); break;
        case "ko": noiseAt(.75, .3, 560, 44, now); toneAt(110, .6, "square", .17, now, null, 32); break;
        case "round": toneAt(523, .12, "square", .11, now); toneAt(523, .12, "square", .11, now + .16);
          toneAt(784, .24, "square", .12, now + .32); break;
        case "fight": toneAt(880, .16, "square", .12, now);
          toneAt(1174, .26, "square", .13, now + .1); noiseAt(.2, .08, 1500, 500, now); break;
        case "win": [523, 659, 784, 1046, 1318].forEach(function (f, i) { toneAt(f, .22, "square", .11, now + i * .1); toneAt(f / 2, .2, "triangle", .09, now + i * .1); }); break;
        case "lose": [392, 349, 294, 196].forEach(function (f, i) { toneAt(f, .3, "sawtooth", .1, now + i * .17, null, f * .92); }); break;
        case "deny": toneAt(180, .08, "square", .08, now, null, 130); break;
      }
    }

    /* 8-bit 合成器 BGM：Am - F - C - G 四小节循环 */
    var BASS = [33, 29, 24, 31];
    var CHORDS = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 67]];
    var ARP = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 1, 3, 2];
    var BPM = 118, STEP = 60 / BPM / 4;
    function midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }
    function scheduleStep(step, t) {
      var s = step % 16, bar = Math.floor(step / 16) % 4;
      if (s % 2 === 0) {
        var bn = BASS[bar] + (s === 6 || s === 14 ? 12 : 0);
        toneAt(midi(bn), 0.22, "square", 0.11, t, musicBus);
        toneAt(midi(bn + 12), 0.18, "triangle", 0.06, t, musicBus);
      }
      var arpNote = CHORDS[bar][ARP[s] % 4] + 12 + (s % 8 === 7 ? 12 : 0);
      toneAt(midi(arpNote), 0.11, "triangle", 0.075, t, musicBus);
      if (s === 0 || s === 8 || s === 10) toneAt(122, 0.16, "sine", 0.34, t, musicBus, 43);
      if (s === 4 || s === 12) noiseAt(0.09, 0.085, 1900, 900, t, musicBus);
      if (s % 2 === 1) noiseAt(0.03, 0.03, 6800, 6000, t, musicBus);
    }
    function pump() {
      if (!ac || !bgmOn) return;
      if (bgmNext < ac.currentTime - 0.2) bgmNext = ac.currentTime + 0.05;
      while (bgmNext < ac.currentTime + 0.18) {
        scheduleStep(bgmStep, bgmNext);
        bgmStep = (bgmStep + 1) % 64;
        bgmNext += STEP;
      }
    }
    function startBgm() {
      if (!ensure() || muted || bgmOn) return;
      bgmOn = true; bgmStep = 0; bgmNext = ac.currentTime + 0.08;
      if (!bgmTimer) bgmTimer = setInterval(pump, 60);
      pump();
    }
    function stopBgm() {
      bgmOn = false;
      if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
    }
    return { ensure: ensure, sfx: sfx, setMuted: setMuted, startBgm: startBgm, stopBgm: stopBgm,
      isMuted: function () { return muted; }, toggle: function () { setMuted(!muted); } };
  })();

  /* ============================================================
   * 3. 输入：键盘 + 触屏（按住 / 缓冲统一成动作）
   * ============================================================ */
  var KEYMAP = {};
  var keysDown = {};
  var touchDown = { left: false, right: false, jump: false, attack: false, guard: false, special: false };
  var touchPointers = {};

  function rebuildKeyMap() {
    KEYMAP = {};
    function add(code, p, act) {
      if (!KEYMAP[code]) KEYMAP[code] = [];
      KEYMAP[code].push({ p: p, act: act });
    }
    if (game.mode === "2p") {
      add("KeyA", 0, "left"); add("KeyD", 0, "right"); add("KeyW", 0, "jump");
      add("KeyF", 0, "attack"); add("KeyG", 0, "guard"); add("KeyH", 0, "special");
      add("ArrowLeft", 1, "left"); add("ArrowRight", 1, "right"); add("ArrowUp", 1, "jump");
      add("KeyJ", 1, "attack"); add("KeyK", 1, "guard"); add("KeyL", 1, "special");
    } else {
      ["ArrowLeft", "KeyA"].forEach(function (c) { add(c, 0, "left"); });
      ["ArrowRight", "KeyD"].forEach(function (c) { add(c, 0, "right"); });
      ["ArrowUp", "KeyW", "Space"].forEach(function (c) { add(c, 0, "jump"); });
      ["KeyJ", "KeyF"].forEach(function (c) { add(c, 0, "attack"); });
      ["KeyK", "KeyG"].forEach(function (c) { add(c, 0, "guard"); });
      ["KeyL", "KeyH"].forEach(function (c) { add(c, 0, "special"); });
    }
  }
  function clearInputs() {
    keysDown = {};
    for (var k in touchDown) touchDown[k] = false;
    touchPointers = {};
    Array.prototype.forEach.call(document.querySelectorAll(".tbtn.on"), function (b) { b.classList.remove("on"); });
  }
  function isDown(p, act) {
    if (p === 0 && touchDown[act]) return true;
    for (var code in keysDown) {
      if (!keysDown[code]) continue;
      var arr = KEYMAP[code];
      if (!arr) continue;
      for (var i = 0; i < arr.length; i++) if (arr[i].p === p && arr[i].act === act) return true;
    }
    return false;
  }
  function handlePress(p, act) {
    if (game.state !== "fighting" || game.paused || game.quizPaused) return;
    var f = fighters[p];
    if (!f || !f.active || f.state === "ko") return;
    if (act === "jump") f.buffer.jump = 0.14;
    else if (act === "attack") f.buffer.attack = 0.42;
    else if (act === "special") {
      if (f.sp >= 100) f.buffer.special = 0.24;
      else { f.buffer.special = 0; Sound.sfx("deny"); addFloat(f.x, FLOOR - 58 - f.z, "NO SP!", "#aab0dd", 0.7, 1); }
    }
    /* 主动作首次交互时启动音频（浏览器自动播放策略） */
    Sound.ensure();
    if (game.state === "fighting") Sound.startBgm();
  }
  window.addEventListener("keydown", function (e) {
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.code === "Escape" || e.code === "KeyP") {
      if (!e.repeat) togglePause();
      e.preventDefault(); return;
    }
    var arr = KEYMAP[e.code];
    if (!arr) return;
    if (e.code.indexOf("Arrow") === 0 || e.code === "Space") e.preventDefault();
    if (e.repeat) return;
    keysDown[e.code] = true;
    for (var i = 0; i < arr.length; i++) handlePress(arr[i].p, arr[i].act);
  });
  window.addEventListener("keyup", function (e) { delete keysDown[e.code]; });
  window.addEventListener("blur", clearInputs);
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      clearInputs();
      if (game.state === "fighting" && !game.paused) setPaused(true);
    }
  });

  /* 触屏按钮：Pointer Events 支持多点按住 */
  Array.prototype.forEach.call(document.querySelectorAll(".tbtn"), function (btn) {
    var act = btn.getAttribute("data-act");
    btn.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch (err) {}
      touchPointers[e.pointerId] = act;
      if (!touchDown[act]) {
        touchDown[act] = true;
        if (act !== "guard") handlePress(0, act);
      }
      btn.classList.add("on");
      Sound.ensure();
    });
    function release(e) {
      var a = touchPointers[e.pointerId] || act;
      delete touchPointers[e.pointerId];
      var still = false;
      for (var id in touchPointers) if (touchPointers[id] === a) still = true;
      if (!still) { touchDown[a] = false; btn.classList.remove("on"); }
    }
    btn.addEventListener("pointerup", release);
    btn.addEventListener("pointercancel", release);
    btn.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  });

  /* ============================================================
   * 4. 机体数据与招式表（所有数值集中在此，便于调整平衡）
   * ============================================================ */
  var MECHA = {
    blaze: {
      id: "blaze", name: "赤焰", en: "BLAZE", title: "重装铁拳",
      hp: 120, speed: 93, accel: 830, jump: 268, grav: 770, airJumps: 1, weight: 1.12,
      guardRegen: 15, guardCost: 3.0, guardBreakStun: 0.8,
      body: { hipY: -21, hipW: 4, torsoH: 17, torsoW: 18, chestW: 14, shoulderY: -35, shoulderW: 9,
        armL: 8, legL: 10.8, legT: 7, armT: 5, pauldronW: 11, pauldronH: 8, handSize: 9,
        headW: 12, headH: 10, headOff: 1, blade: false },
      pal: { ol: "#2a0b15", dk: "#7c1c24", md: "#d93a2c", lt: "#ff6a3c", hi: "#ffb45c",
        mt: "#b9c2d8", mdark: "#565e7a", glow: "#ffd447", acc: "#ffe7b0", eye: "#9df5ff", shield: "#ffb23e" },
      attacks: [
        { name: "重拳", startup: 0.10, active: 0.07, recovery: 0.20, dmg: 8, reach: 33, y0: -40, y1: -13, kb: 78, lift: 0, stun: 0.24, hitstop: 0.055, lunge: 72, gain: 14, sfx: "hit" },
        { name: "摆拳", startup: 0.11, active: 0.07, recovery: 0.22, dmg: 9, reach: 36, y0: -41, y1: -10, kb: 92, lift: 0, stun: 0.26, hitstop: 0.06, lunge: 84, gain: 15, sfx: "hit" },
        { name: "升龙重击", startup: 0.16, active: 0.10, recovery: 0.33, dmg: 15, reach: 40, y0: -50, y1: -6, kb: 185, lift: 178, stun: 0.40, hitstop: 0.09, lunge: 58, gain: 20, sfx: "heavy" }
      ],
      special: { name: "熔核爆裂", startup: 0.36, active: 0.22, recovery: 0.44, dmg: 30, reach: 98, y0: -52, y1: 5, kb: 300, lift: 120, stun: 0.55, hitstop: 0.12, lunge: 0, gain: 0, cost: 100, sfx: "blast" }
    },
    volt: {
      id: "volt", name: "苍蓝", en: "VOLT", title: "疾风雷刃",
      hp: 100, speed: 108, accel: 960, jump: 282, grav: 800, airJumps: 1, weight: 0.92,
      guardRegen: 20, guardCost: 2.8, guardBreakStun: 0.72,
      body: { hipY: -20, hipW: 3.5, torsoH: 15, torsoW: 14, chestW: 11, shoulderY: -33, shoulderW: 7.5,
        armL: 7.6, legL: 10.2, legT: 6, armT: 4, pauldronW: 8, pauldronH: 6, handSize: 6,
        headW: 10, headH: 9, headOff: 1, blade: true },
      pal: { ol: "#0b1730", dk: "#123b78", md: "#1e89dd", lt: "#52d4ff", hi: "#c4f5ff",
        mt: "#c8d4e8", mdark: "#5b6e8e", glow: "#a6ff5e", acc: "#ffe071", eye: "#d8ff70", shield: "#5be2ff" },
      attacks: [
        { name: "雷刃", startup: 0.075, active: 0.06, recovery: 0.14, dmg: 6, reach: 39, y0: -43, y1: -8, kb: 48, lift: 0, stun: 0.19, hitstop: 0.045, lunge: 100, gain: 11, sfx: "slash" },
        { name: "回斩", startup: 0.075, active: 0.06, recovery: 0.16, dmg: 6, reach: 41, y0: -43, y1: -6, kb: 56, lift: 0, stun: 0.21, hitstop: 0.045, lunge: 112, gain: 11, sfx: "slash" },
        { name: "雷霆上挑", startup: 0.11, active: 0.09, recovery: 0.27, dmg: 11, reach: 48, y0: -52, y1: -4, kb: 170, lift: 150, stun: 0.34, hitstop: 0.08, lunge: 74, gain: 16, sfx: "slash" }
      ],
      special: { name: "瞬雷闪", startup: 0.18, active: 0.16, recovery: 0.38, dmg: 24, reach: 46, y0: -50, y1: -2, kb: 285, lift: 96, stun: 0.48, hitstop: 0.11, lunge: 0, gain: 0, cost: 100, sfx: "slash",
        dashFrom: 0.16, dashTo: 0.34, dashSpeed: 590 }
    }
  };
  var MECH_IDS = ["blaze", "volt"];
  function otherMech(id) { return id === "blaze" ? "volt" : "blaze"; }

  /* ============================================================
   * 5. 5x7 像素字体（HUD / 回合横幅 / 伤害数字）
   * ============================================================ */
  var FONT = {
    A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    C: ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
    D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    G: ["01111", "10000", "10000", "10011", "10001", "10001", "01111"],
    H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
    K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
    "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["10010", "10010", "10010", "11111", "00010", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
    ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
    ".": ["00000", "00000", "00000", "00000", "00000", "00100", "00100"],
    "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
    "-": ["00000", "00000", "00000", "01110", "00000", "00000", "00000"],
    "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
    "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
    "%": ["11001", "11010", "00010", "00100", "01000", "01011", "10011"],
    "?": ["01110", "10001", "00001", "00110", "00100", "00000", "00100"]
  };
  function textWidth(str, scale) {
    scale = scale || 1;
    return Math.max(0, String(str).length * 6 * scale - scale);
  }
  function drawText(str, x, y, color, scale, align, outline, shadow) {
    scale = scale || 1;
    str = String(str).toUpperCase();
    var w = textWidth(str, scale);
    if (align === "center") x -= w / 2;
    else if (align === "right") x -= w;
    x = Math.round(x); y = Math.round(y);
    function paint(ox, oy, col) {
      ctx.fillStyle = col;
      for (var i = 0; i < str.length; i++) {
        var g = FONT[str.charAt(i)];
        if (!g) continue;
        for (var r = 0; r < 7; r++) {
          for (var c = 0; c < 5; c++) {
            if (g[r].charAt(c) === "1") {
              ctx.fillRect(x + ox + i * 6 * scale + c * scale, y + oy + r * scale, scale, scale);
            }
          }
        }
      }
    }
    if (outline) {
      for (var ox = -1; ox <= 1; ox++) for (var oy = -1; oy <= 1; oy++) if (ox || oy) paint(ox * scale, oy * scale, outline);
    } else if (shadow) {
      paint(scale, scale, shadow);
    }
    paint(0, 0, color);
  }

  /* ============================================================
   * 6. 预渲染像素背景（霓虹都市 + 停机坪擂台）
   * ============================================================ */
  var bgCanvas = document.createElement("canvas");
  bgCanvas.width = VW; bgCanvas.height = VH;
  var bgx = bgCanvas.getContext("2d");
  bgx.imageSmoothingEnabled = false;
  var sceneStars = [], sceneClouds = [], blinkLights = [], ambient = [];
  var bgReady = false;

  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function px(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }

  function buildBackground() {
    var g = bgx, rng = mulberry32(20261230), x, y, i, w;
    g.clearRect(0, 0, VW, VH);

    /* 天空：分层色带 + 棋盘抖动过渡 */
    var bands = [
      [0, "#080820"], [18, "#0d0c2a"], [34, "#171238"], [50, "#281848"], [65, "#43205a"],
      [79, "#6a2b66"], [92, "#993a68"], [103, "#c84a61"], [113, "#e96a52"], [123, "#f6904d"],
      [133, "#ffb45a"], [142, "#ffd07a"], [148, "#ffd98a"]
    ];
    for (i = 0; i < bands.length; i++) {
      var y0 = bands[i][0], y1 = i + 1 < bands.length ? bands[i + 1][0] : 181;
      px(g, 0, y0, VW, y1 - y0, bands[i][1]);
      if (i + 1 < bands.length) {
        g.fillStyle = bands[i + 1][1];
        for (y = y1; y < Math.min(y1 + 5, 149); y++) {
          for (x = (y % 2); x < VW; x += 2) if (rng() < 0.5) g.fillRect(x, y, 1, 1);
        }
      }
    }

    /* 星空（静态底 + 动态闪烁） */
    for (i = 0; i < 46; i++) {
      x = Math.floor(rng() * VW); y = 22 + Math.floor(rng() * 72);
      if (Math.abs(x - 238) < 32 && Math.abs(y - 90) < 32) continue;
      var sc = ["#ffffff", "#ffe8ff", "#9fe8ff", "#ffd9a8"][Math.floor(rng() * 4)];
      sceneStars.push({ x: x, y: y, c: sc, ph: rng() * 6.28, sp: 0.8 + rng() * 2.2, big: rng() < 0.18 });
      px(g, x, y, rng() < 0.15 ? 2 : 1, 1, sc);
    }

    /* 落日：复古横条分割 */
    var sunX = 238, sunY = 91, R = 27;
    for (y = -R; y <= R; y++) {
      for (x = -R; x <= R; x++) {
        if (x * x + y * y > R * R) continue;
        var sy = sunY + y;
        if (y > 3) {
          var gap = ((y + 30) % 8) < (y > 14 ? 4 : 2);
          if (gap) continue;
        }
        var col = y < -10 ? "#fff0a6" : y < 2 ? "#ffe27a" : y < 12 ? "#ffbd5c" : y < 20 ? "#ff9558" : "#ff6f64";
        px(g, sunX + x, sy, 1, 1, col);
      }
    }
    /* 太阳外圈光晕 */
    g.globalAlpha = 0.12; px(g, sunX - 34, sunY - 8, 68, 18, "#ffcf7a");
    px(g, sunX - 30, sunY - 16, 60, 34, "#ffc06a"); g.globalAlpha = 1;

    /* 云层：水平像素块 */
    sceneClouds = [
      { x: 12, y: 52, w: 54, c: "#3c2562", sp: 1.6 }, { x: 150, y: 43, w: 68, c: "#4a2a68", sp: 1.1 },
      { x: 264, y: 60, w: 44, c: "#5a2d6a", sp: 2.0 }, { x: 86, y: 68, w: 40, c: "#74356f", sp: 2.4 },
      { x: 206, y: 30, w: 32, c: "#2f2258", sp: 1.4 }
    ];

    /* 远景楼群（暗紫剪影） */
    x = -6;
    while (x < VW + 10) {
      w = 12 + Math.floor(rng() * 18);
      var h = 22 + Math.floor(rng() * 32);
      px(g, x, 148 - h, w, h, "#2a1a4e");
      px(g, x, 148 - h, w, 1, "#3b2a66");
      if (rng() < 0.45) { var ax = x + 3 + Math.floor(rng() * (w - 6)); px(g, ax, 148 - h - 6 - Math.floor(rng() * 8), 1, 12, "#2a1a4e"); }
      x += w + 1;
    }
    /* 中景楼群（深蓝紫 + 亮窗） */
    x = -8;
    var winCols = ["#ffd36a", "#ff9d6b", "#65d8ff", "#ff86bd", "#b3a4ff"];
    var idx = 0;
    while (x < VW + 12) {
      w = 16 + Math.floor(rng() * 20);
      var mh = 32 + Math.floor(rng() * 40);
      /* 给太阳和中心对战区留一点透气的空隙 */
      if (x + w > 218 && x < 258) mh = Math.min(mh, 30);
      var top = 148 - mh;
      px(g, x, top, w, mh, "#151334");
      px(g, x, top, w, 2, "#28265a");
      px(g, x + 2, top, 2, 2, "#3d3b7a");
      if (rng() < 0.5) px(g, x + Math.floor(w / 2), top - 8, 1, 8, "#151334");
      if (rng() < 0.3) px(g, x + w - 5, top - 4, 2, 4, "#1d1b44");
      for (var wy = top + 5; wy < 142; wy += 5) {
        for (var wx = x + 3; wx < x + w - 3; wx += 4) {
          if (rng() < 0.42) {
            var wc = winCols[Math.floor(rng() * winCols.length)];
            g.globalAlpha = 0.35 + rng() * 0.45;
            px(g, wx, wy, rng() < 0.35 ? 2 : 1, 2, wc);
            g.globalAlpha = 1;
          }
        }
      }
      /* 楼顶警示灯（动态闪烁） */
      if (rng() < 0.4) blinkLights.push({ x: x + Math.floor(w / 2), y: top - 9, c: "#ff5c6e", ph: rng() * 6.28, sp: 2 + rng() * 2 });
      idx++;
      x += w + 2 + Math.floor(rng() * 5);
    }

    /* 左侧霓虹广告牌：MECHA */
    px(g, 14, 94, 4, 46, "#0d0c22"); px(g, 60, 94, 4, 46, "#0d0c22");
    px(g, 18, 96, 42, 2, "#0d0c22"); px(g, 18, 112, 42, 2, "#0d0c22");
    px(g, 10, 78, 52, 18, "#ff4fa3"); px(g, 12, 80, 48, 14, "#1c1238");
    drawTextSmall(g, "MECHA", 13, 84, "#ffd1e8", 1, "#ff4fa3");
    for (i = 0; i < 5; i++) px(g, 15 + i * 8, 93, 5, 1, ["#ffd1e8", "#ff8fc9", "#ffd1e8", "#ff8fc9", "#ffd1e8"][i]);

    /* 右侧竖向霓虹灯牌 + 闪电符号 */
    px(g, 277, 82, 18, 38, "#3fe0ff"); px(g, 279, 84, 14, 34, "#0d1730");
    var bolt = ["0001100", "0011000", "0110000", "1111110", "0001100", "0011000", "0110000", "1100000"];
    for (i = 0; i < bolt.length; i++) for (var c2 = 0; c2 < bolt[i].length; c2++) {
      if (bolt[i].charAt(c2) === "1") px(g, 282 + c2, 88 + i * 2, 2, 2, i < 4 ? "#b8ff7a" : "#5be8ff");
    }
    px(g, 282, 107, 8, 2, "#ff86bd"); px(g, 283, 111, 6, 1, "#5be8ff"); px(g, 284, 114, 4, 1, "#ffd36a");
    blinkLights.push({ x: 286, y: 82, c: "#5be8ff", ph: 1.2, sp: 3.4, sign: true });

    /* 高架轨道 */
    px(g, 0, 131, VW, 3, "#0c0b21"); px(g, 0, 130, VW, 1, "#55487f");
    for (x = 24; x < VW; x += 72) {
      px(g, x, 134, 4, 15, "#0d0c22"); px(g, x, 134, 1, 15, "#2a2850");
      px(g, x + 4, 136, 14, 1, "#0c0b21"); px(g, x + 14, 137, 2, 12, "#0b0a1d");
    }

    /* 擂台后方护栏（霓虹隔离网） */
    px(g, 0, 137, VW, 2, "#090918");
    px(g, 0, 139, VW, 1, "#3c4a8c");
    for (x = 8; x < VW; x += 26) {
      px(g, x, 135, 2, 13, "#090918"); px(g, x, 135, 1, 13, "#4a559c");
      px(g, x - 1, 134, 4, 2, "#8f9eff");
      blinkLights.push({ x: x, y: 133, c: "#8fe4ff", ph: x * 0.13, sp: 1.5 });
    }
    for (x = 4; x < VW; x += 8) { px(g, x, 141, 3, 1, "#1a2454"); px(g, x + 3, 144, 3, 1, "#1a2454"); }

    /* 擂台地面 */
    px(g, 0, 148, VW, 32, "#191830");
    px(g, 0, 148, VW, 1, "#d7deff"); px(g, 0, 149, VW, 1, "#737bc4"); px(g, 0, 150, VW, 2, "#2e3068");
    /* 中央擂台面板 */
    px(g, 0, 152, VW, 28, "#1c1b37");
    for (i = 0; i < 3; i++) {
      var py = 154 + i * 8;
      px(g, 0, py + 7, VW, 1, "#111026");
      px(g, 0, py, VW, 1, "#28274e");
      var off = i % 2 === 0 ? 0 : 24;
      for (x = off; x < VW; x += 48) { px(g, x, py, 1, 8, "#111026"); px(g, x + 2, py + 2, 1, 1, "#4a508c"); }
    }
    /* 边缘警示条 */
    for (x = 0; x < 26; x += 6) { px(g, x, 152, 3, 3, "#e8b53c"); px(g, x + 3, 152, 3, 3, "#1a1520"); }
    for (x = VW - 26; x < VW; x += 6) { px(g, x, 152, 3, 3, "#e8b53c"); px(g, x + 3, 152, 3, 3, "#1a1520"); }
    /* 擂台中央徽记 */
    px(g, 128, 166, 64, 1, "#33356b"); px(g, 134, 170, 52, 1, "#2c2e60");
    px(g, 150, 161, 20, 9, "#13122a"); px(g, 153, 163, 14, 5, "#e8563c"); px(g, 160, 163, 1, 5, "#ffd36a");
    px(g, 166, 163, 1, 5, "#ffd36a");
    /* 台沿前沿与底部结构 */
    px(g, 0, 176, VW, 1, "#3a3c74"); px(g, 0, 177, VW, 3, "#0d0c20");
    for (x = 20; x < VW; x += 56) {
      px(g, x, 179, 16, 1, "#23234a"); px(g, x + 4, 177, 2, 2, "#ffb23e");
    }
    blinkLights.push({ x: 158, y: 178, c: "#40e0ff", ph: 0, sp: 2.6, bar: true });

    /* 环境余烬粒子 */
    ambient = [];
    for (i = 0; i < 18; i++) {
      ambient.push({ x: rng() * VW, y: 40 + rng() * 130, vy: -4 - rng() * 8, vx: -3 + rng() * 6, ph: rng() * 6.28, c: rng() < 0.5 ? "#ffcf7a" : "#ff8f6b", s: rng() < 0.3 ? 2 : 1 });
    }
    bgReady = true;
  }
  /* 小号 3x5 像素字（仅用于背景霓虹招牌） */
  function drawTextSmall(g, str, x, y, color, gap, glowCol) {
    var mini = {
      M: ["101", "111", "111", "101", "101"], E: ["111", "100", "110", "100", "111"],
      C: ["111", "100", "100", "100", "111"], H: ["101", "101", "111", "101", "101"], A: ["010", "101", "111", "101", "101"]
    };
    for (var i = 0; i < str.length; i++) {
      var ch = mini[str.charAt(i)]; if (!ch) continue;
      for (var r = 0; r < 5; r++) for (var c = 0; c < 3; c++) if (ch[r].charAt(c) === "1") {
        px(g, x + i * (3 + gap) + c, y + r, 1, 1, glowCol || color);
      }
      for (var r2 = 0; r2 < 5; r2++) for (var c3 = 0; c3 < 3; c3++) if (ch[r2].charAt(c3) === "1") {
        px(g, x + i * (3 + gap) + c3, y + r2, 1, 1, color);
      }
    }
  }

  /* ============================================================
   * 7. 动态背景层：星星、云、磁悬浮列车、警示灯、余烬
   * ============================================================ */
  var particles = [], rings = [], floaters = [], ghosts = [];

  function drawBackground(t) {
    if (!bgReady) buildBackground();
    ctx.drawImage(bgCanvas, 0, 0);
    var i, s, x, y, a;

    /* 闪烁星星 */
    for (i = 0; i < sceneStars.length; i++) {
      s = sceneStars[i];
      a = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(t * s.sp + s.ph));
      ctx.globalAlpha = a;
      px(ctx, s.x, s.y, s.big ? 2 : 1, s.big ? 2 : 1, s.c);
      if (s.big && Math.sin(t * s.sp + s.ph) > 0.8) { px(ctx, s.x - 2, s.y, 1, 1, s.c); px(ctx, s.x + 3, s.y, 1, 1, s.c); }
    }
    ctx.globalAlpha = 1;

    /* 像素云缓缓漂移 */
    for (i = 0; i < sceneClouds.length; i++) {
      var c = sceneClouds[i];
      x = ((c.x + t * c.sp) % (VW + 100)) - 70; y = c.y;
      ctx.globalAlpha = 0.72;
      px(ctx, x + c.w * .18, y, c.w * .64, 2, c.c);
      px(ctx, x, y + 2, c.w, 3, c.c);
      px(ctx, x + 5, y + 5, c.w - 12, 2, c.c);
      px(ctx, x + c.w * .28, y - 1, c.w * .3, 1, c.c);
      ctx.globalAlpha = 1;
    }

    /* 高架磁悬浮列车（循环驶过） */
    var tx = ((t * 22 + 300) % 920) - 100;
    drawTrain(tx);

    /* 楼顶与护栏警示灯 */
    for (i = 0; i < blinkLights.length; i++) {
      var b = blinkLights[i];
      var bl = 0.5 + 0.5 * Math.sin(t * b.sp + b.ph);
      if (b.sign) { px(ctx, b.x, b.y, 18, 2, bl > .4 ? "#7defff" : "#2a5b7a"); continue; }
      if (b.bar) {
        px(ctx, 150, 177, 20, 2, "#0d0c20");
        px(ctx, 152 + Math.floor((t * 12) % 14), 177, 2, 2, "#ffe071");
        continue;
      }
      ctx.globalAlpha = bl > 0.35 ? 1 : 0.25;
      px(ctx, b.x - 1, b.y, 3, 2, b.c); px(ctx, b.x, b.y - (bl > .8 ? 1 : 0), 1, 2, "#ffffff");
      ctx.globalAlpha = 1;
    }

    /* 两侧探照灯（低透明度像素光柱） */
    ctx.globalAlpha = 0.055;
    for (i = 0; i < 11; i++) {
      var yy = 122 - i * 10;
      px(ctx, 30 + Math.sin(t * 0.35) * 20 + i * 3.4, yy, 12 + i, 6, "#bcd8ff");
      px(ctx, 290 - Math.sin(t * 0.28 + 1.2) * 22 - i * 3.2, yy, 12 + i, 6, "#ffd0e8");
    }
    ctx.globalAlpha = 1;

    /* 向上飘动的余烬 */
    for (i = 0; i < ambient.length; i++) {
      var e = ambient[i];
      var ex = ((e.x + t * e.vx) % (VW + 20) + VW + 20) % (VW + 20) - 10;
      var ey = ((e.y + t * e.vy) % 150 + 150) % 150 + 4;
      ctx.globalAlpha = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(t * 2.6 + e.ph));
      px(ctx, ex, ey, e.s, e.s, e.c);
    }
    ctx.globalAlpha = 1;
  }

  function drawTrain(tx) {
    if (tx > VW + 10 || tx < -90) return;
    var y = 125;
    px(ctx, tx, y, 72, 6, "#131230");
    px(ctx, tx, y, 72, 1, "#45437e");
    px(ctx, tx + 4, y - 2, 62, 2, "#22214c");
    px(ctx, tx + 68, y + 1, 5, 4, "#25244f");
    px(ctx, tx + 72, y + 2, 2, 2, "#fff3b0");
    px(ctx, tx, y + 3, 72, 1, "#e8574a");
    for (var i = 0; i < 8; i++) {
      var lit = (i + Math.floor(clock)) % 5 !== 0;
      px(ctx, tx + 5 + i * 8, y + 2, 5, 2, lit ? (i % 3 === 0 ? "#ffd36a" : "#7fe4ff") : "#0d0c22");
    }
    ctx.globalAlpha = 0.12; px(ctx, tx + 4, y + 6, 68, 5, "#8fdcff"); ctx.globalAlpha = 1;
  }

  /* ============================================================
   * 8. 机甲姿态与像素关节渲染
   * ============================================================ */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }

  var WHITE_PAL = { ol: "#ffffff", dk: "#ffffff", md: "#ffffff", lt: "#ffffff", hi: "#ffffff", mt: "#ffffff",
    mdark: "#ffffff", glow: "#ffffff", acc: "#ffffff", eye: "#ffffff", shield: "#ffffff" };

  function basePose() {
    return {
      bob: 0, lean: 0, crouch: 0,
      footF: { x: 5, y: 0 }, footB: { x: -6, y: 0 },
      handF: { x: 9, y: -23 }, handB: { x: -8, y: -23 },
      bendAF: 1, bendAB: 1, bladeAng: 1.1, bladeLen: 9,
      thrust: 0, shield: 0, guardHit: 0, core: 0, headX: 0, headY: 0
    };
  }

  function atkPhases(t, a) {
    var wEnd = a.startup * 0.55;
    var wind = clamp(t / Math.max(0.001, wEnd), 0, 1);
    var ext = smooth(clamp((t - wEnd) / Math.max(0.001, a.startup - wEnd), 0, 1));
    if (t > a.startup + a.active) {
      ext = 1 - smooth(clamp((t - a.startup - a.active) / Math.max(0.001, a.recovery * 0.82), 0, 1));
    }
    return { pull: wind * (1 - ext), ext: ext };
  }

  function computePose(f) {
    var d = f.mech, B = d.body, t = f.animT, p = basePose();
    var B3 = Math.round(Math.sin(t * 3.6) * 0.9);
    p.bob = B3;
    p.handF = { x: 9, y: -23 + B3 };
    p.handB = { x: -8, y: -23 - Math.round(Math.sin(t * 3.6 + 0.9) * 0.7) };

    if (f.state === "run") {
      var md = f.vx * f.facing;
      var dirn = md >= 0 ? 1 : -1;
      var ph = t * 12.5 * dirn;
      var s = Math.sin(ph), c = Math.cos(ph);
      var amp = clamp(Math.abs(md) / d.speed, 0.45, 1);
      p.footF = { x: 5 + s * 7 * amp, y: -Math.max(0, c) * 5 * amp };
      p.footB = { x: -5 - s * 7 * amp, y: -Math.max(0, -c) * 5 * amp };
      p.bob = -Math.round(Math.abs(c) * 1.2 * amp);
      p.lean = dirn > 0 ? 1 : -1;
      p.handF = { x: 9 - s * 6 * amp, y: -23 + p.bob + Math.abs(s) };
      p.handB = { x: -8 + s * 6 * amp, y: -23 + p.bob };
    } else if (f.state === "air") {
      p.footF = { x: 6, y: -6 }; p.footB = { x: -6, y: -4 };
      p.handF = { x: 10, y: -28 }; p.handB = { x: -9, y: -27 };
      p.bob = 0; p.lean = f.vz > 0 ? 1 : 0;
      p.thrust = f.vz > 0 ? 1 : 0.45;
      p.bladeAng = 0.9; p.bladeLen = 10;
    } else if (f.state === "guard") {
      p.crouch = 2; p.lean = -1;
      p.footF = { x: 4, y: 0 }; p.footB = { x: -7, y: 0 };
      p.handF = { x: 11, y: -27 }; p.handB = { x: 9, y: -23 };
      p.bendAF = 1; p.bendAB = 1;
      p.shield = 1; p.guardHit = clamp(1 - f.stateT / 0.16, 0, 1);
      p.bladeAng = 1.25; p.bladeLen = 8;
    } else if (f.state === "attack") {
      var a = f.atkDef, phs = atkPhases(f.attackT, a), pull = phs.pull, ext = phs.ext;
      p.bendAF = 1;
      if (!B.blade) {
        if (f.attackIndex < 2) {
          var rear = f.attackIndex === 1;
          p.lean = 1 + Math.round(ext * 3) - Math.round(pull);
          p.crouch = Math.round(pull);
          p.handF = { x: 11 + ext * 34 - pull * 4, y: -25 - ext * (rear ? 3 : 6) + pull * 2 };
          p.handB = { x: -9 - pull * 3, y: -24 + pull };
          p.footF = { x: 5 + ext * 4, y: 0 }; p.footB = { x: -7 - ext * 2, y: 0 };
        } else {
          p.bendAF = -1;
          p.crouch = 1 + Math.round(pull * 2);
          p.lean = 1 - Math.round(ext * 2);
          p.handF = { x: 12 - pull * 6 + ext * 30, y: -15 + pull * 3 - ext * 29 };
          p.handB = { x: -9 - ext * 3, y: -24 };
          p.footF = { x: 5 + ext * 3, y: 0 }; p.footB = { x: -7, y: 0 };
          p.bob = -Math.round(ext * 2);
        }
      } else {
        var sl = [
          { wa: -2.3, ha: 0.55, hl: 28, wh: { x: 2, y: -32 }, hh: { x: 19, y: -26 } },
          { wa: 0.85, ha: -1.05, hl: 29, wh: { x: 11, y: -17 }, hh: { x: 19, y: -31 } },
          { wa: -2.6, ha: 0.65, hl: 32, wh: { x: 0, y: -39 }, hh: { x: 20, y: -23 } }
        ][f.attackIndex];
        p.bladeAng = lerp(sl.wa, sl.ha, ext) + pull * (f.attackIndex === 1 ? 0.25 : -0.15);
        p.bladeLen = Math.round(10 + (sl.hl - 10) * ext);
        p.handF = { x: lerp(sl.wh.x, sl.hh.x, ext) - pull * 2, y: lerp(sl.wh.y, sl.hh.y, ext) + pull * 2 };
        p.handB = { x: -9 - ext * 2, y: -24 - ext * 2 };
        p.lean = 1 + Math.round(ext * (f.attackIndex === 2 ? 2 : 1.5)) - Math.round(pull);
        p.footF = { x: 5 + ext * 5, y: 0 }; p.footB = { x: -7 - ext * 3, y: 0 };
        p.crouch = Math.round(pull * 1.5);
      }
    } else if (f.state === "special") {
      var sa = f.atkDef, st = f.specialT;
      if (!B.blade) {
        var wEnd = sa.startup * 0.68;
        var wind = smooth(clamp(st / wEnd, 0, 1));
        var ext2 = smooth(clamp((st - wEnd) / Math.max(0.001, sa.startup - wEnd), 0, 1));
        if (st > sa.startup + sa.active) ext2 = 1 - smooth(clamp((st - sa.startup - sa.active) / Math.max(0.001, sa.recovery * 0.8), 0, 1));
        p.crouch = 2 + Math.round(wind * 2 * (1 - ext2));
        p.lean = -1 + Math.round(ext2 * 4);
        p.handF = { x: 9 + ext2 * 30 - wind * (1 - ext2) * 2, y: -25 - ext2 * 5 + wind * (1 - ext2) * 5 };
        p.handB = { x: -5 + ext2 * 28 - wind * (1 - ext2) * 3, y: -24 - ext2 * 4 + wind * (1 - ext2) * 4 };
        p.footF = { x: 5 + ext2 * 5, y: 0 }; p.footB = { x: -8 - ext2 * 2, y: 0 };
        p.core = 0.55 + wind * (1 - ext2) * 0.45 + ext2 * 0.45;
        p.bendAF = 1; p.bendAB = 1;
      } else {
        var df = sa.dashFrom || 0.16, dt2 = sa.dashTo || 0.34;
        var dashing = st >= df && st <= dt2;
        var w2 = smooth(clamp(st / df, 0, 1));
        var e2 = st >= df ? 1 : 0;
        if (st > dt2) e2 = 1 - smooth(clamp((st - dt2) / Math.max(0.001, sa.recovery * 0.7), 0, 1));
        p.crouch = e2 > 0 ? 1 + Math.round(w2) : 1;
        p.lean = 1 + Math.round(e2 * 4);
        p.footF = { x: 5 + e2 * 7, y: dashing ? -1 : 0 };
        p.footB = { x: -8 - e2 * 5, y: dashing ? -2 : 0 };
        p.handF = { x: 9 + e2 * 12, y: -27 - e2 * 2 };
        p.handB = { x: -9 - e2 * 2, y: -24 + e2 * 2 };
        p.bladeAng = lerp(2.3, 0.06, e2);
        p.bladeLen = Math.round(10 + e2 * 24);
        p.bendAF = 1; p.bendAB = 1;
        p.thrust = dashing ? 0.75 : 0;
      }
    } else if (f.state === "hit") {
      var rec = clamp(1 - f.stateT / 0.28, 0, 1);
      p.lean = -Math.round(2 + rec * 2);
      p.crouch = 1;
      p.handF = { x: 10 + rec * 4, y: -29 - rec * 2 };
      p.handB = { x: -11 - rec * 3, y: -29 - rec * 2 };
      p.footF = { x: 6, y: 0 }; p.footB = { x: -8, y: 0 };
      p.bladeAng = 1.8; p.bladeLen = 8;
      if (f.z > 0) { p.footF = { x: 7, y: -5 }; p.footB = { x: -7, y: -2 }; p.lean = -3; }
    } else if (f.state === "victory") {
      var sv = Math.sin(t * 5);
      p.bob = Math.round(sv);
      p.lean = -1;
      p.footF = { x: 5, y: 0 }; p.footB = { x: -7, y: 0 };
      if (!B.blade) {
        p.handF = { x: 10, y: -43 + Math.round(sv * 1.5) };
        p.handB = { x: -10, y: -42 - Math.round(sv * 1.5) };
        p.bendAF = -1; p.bendAB = -1;
      } else {
        p.handF = { x: 11, y: -40 + Math.round(sv * 1.2) };
        p.handB = { x: -9, y: -27 };
        p.bladeAng = -1.42; p.bladeLen = 19;
        p.bendAF = -1;
      }
    }
    return p;
  }
  function solveLimb(sx, sy, tx, ty, l1, l2, bend) {
    var dx = tx - sx, dy = ty - sy, dist = Math.sqrt(dx * dx + dy * dy);
    dist = clamp(dist, Math.abs(l1 - l2) + 0.6, l1 + l2 - 0.3);
    var ang = Math.atan2(dy, dx);
    var cosA = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
    var off = Math.acos(cosA) * bend;
    var ex = sx + Math.cos(ang + off) * l1, ey = sy + Math.sin(ang + off) * l1;
    return { x: Math.round(sx + Math.cos(ang) * dist), y: Math.round(sy + Math.sin(ang) * dist), ex: Math.round(ex), ey: Math.round(ey) };
  }
  function pixelLine(x1, y1, x2, y2, color, thick) {
    var steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1);
    var off = Math.floor((thick - 1) / 2);
    for (var i = 0; i <= steps; i++) {
      var t = i / steps;
      px(ctx, Math.round(x1 + (x2 - x1) * t) - off, Math.round(y1 + (y2 - y1) * t) - off, thick, thick, color);
    }
  }

  function drawThruster(pose, pal, t) {
    if (pose.thrust <= 0) return;
    var fl = Math.floor(t * 26) % 2;
    for (var i = 0; i < 3; i++) {
      var tx = -5 + i * 4;
      var flen = 4 + ((Math.floor(t * 28) + i * 3) % 4) * 2 + (pose.thrust > 0.8 ? 2 : 0);
      px(ctx, tx - 1, 0, 4, 3, pal.ol);
      px(ctx, tx, 1, 2, 3, pal.lt);
      px(ctx, tx, 3, 2, flen, i === 1 ? "#fff0a8" : pal.glow);
      if (fl && i === 1) px(ctx, tx, 3 + flen - 1, 2, 3, "#ff7a3c");
      if (fl && i === 0) px(ctx, tx - 2, 5, 2, 2, "#ffe071");
    }
  }

  function drawLeg(hip, foot, B, pal, front) {
    var th = B.legT;
    var ik = solveLimb(hip.x, hip.y, foot.x, foot.y - 2, B.legL, B.legL, -1);
    pixelLine(hip.x, hip.y, ik.ex, ik.ey, pal.ol, th + 2);
    pixelLine(ik.ex, ik.ey, ik.x, ik.y, pal.ol, th + 2);
    pixelLine(hip.x, hip.y, ik.ex, ik.ey, front ? pal.mt : pal.mdark, th - 1);
    pixelLine(ik.ex, ik.ey, ik.x, ik.y, front ? pal.lt : pal.md, th - 1);
    px(ctx, hip.x - 2, hip.y - 2, 5, 4, pal.ol);
    px(ctx, hip.x - 1, hip.y - 1, 3, 2, front ? pal.md : pal.dk);
    px(ctx, ik.ex - 2, ik.ey - 2, 5, 5, pal.ol);
    px(ctx, ik.ex - 1, ik.ey - 1, 3, 3, front ? pal.hi : pal.md);
    var fx = foot.x, fy = foot.y;
    px(ctx, fx - 4, fy - 3, 9, 3, pal.ol);
    px(ctx, fx - 3, fy - 2, 8, 2, pal.dk);
    px(ctx, fx - 2, fy - 2, 6, 1, pal.mt);
    px(ctx, fx + 2, fy - 1, 2, 1, pal.ol);
    px(ctx, fx - 4, fy, 9, 1, pal.ol);
  }

  function drawPauldron(sx, sy, B, pal, front) {
    var w = B.pauldronW, h = B.pauldronH;
    var x0 = Math.round(sx - w / 2), y0 = Math.round(sy - h / 2 - 1);
    if (B.blade) {
      pixelLine(x0 + w - 2, y0 + 1, x0 + w + 4, y0 - 5, pal.ol, 3);
      pixelLine(x0 + w - 2, y0 + 1, x0 + w + 3, y0 - 4, front ? pal.acc : pal.md, 1);
    }
    px(ctx, x0 - 1, y0 - 1, w + 2, h + 2, pal.ol);
    px(ctx, x0, y0, w, h, front ? pal.lt : pal.dk);
    px(ctx, x0 + 1, y0 + 1, w - 3, 2, front ? pal.hi : pal.md);
    px(ctx, x0 + 1, y0 + h - 2, w - 2, 1, front ? pal.md : pal.dk);
    if (!B.blade) {
      px(ctx, x0 + 2, y0 + h - 3, 4, 2, pal.acc);
      px(ctx, x0 + w - 4, y0 + 3, 2, 2, pal.glow);
    } else {
      px(ctx, x0 + w - 4, y0 + 2, 3, 3, pal.acc);
      px(ctx, x0 + 2, y0 + 2, 2, 2, pal.glow);
    }
  }

  function drawBlade(hand, pose, pal) {
    if (!pose || pose.bladeLen <= 0) return;
    var ang = pose.bladeAng, len = pose.bladeLen;
    var ex = hand.x + Math.cos(ang) * len, ey = hand.y + Math.sin(ang) * len;
    pixelLine(hand.x, hand.y, ex, ey, pal.ol, 4);
    pixelLine(hand.x, hand.y, ex, ey, pal.glow, 2);
    var sx = hand.x + (ex - hand.x) * 0.22, sy = hand.y + (ey - hand.y) * 0.22;
    var mx = hand.x + (ex - hand.x) * 0.9, my = hand.y + (ey - hand.y) * 0.9;
    pixelLine(sx, sy, mx, my, "#ffffff", 1);
    px(ctx, hand.x - 2, hand.y - 2, 5, 5, pal.acc);
    px(ctx, hand.x - 1, hand.y - 1, 3, 3, pal.ol);
  }

  function drawTorso(B, pal, pose, hipY) {
    var bx = pose.lean;
    var bottom = hipY + 2, top = bottom - B.torsoH;
    var w = B.torsoW, cw = B.chestW;
    px(ctx, bx - w / 2 - 1, top - 1, w + 2, B.torsoH + 2, pal.ol);
    px(ctx, bx - (w - 4) / 2, bottom - 5, w - 4, 6, pal.dk);
    px(ctx, bx - w / 2, top + 1, w, B.torsoH - 3, pal.md);
    px(ctx, bx - w / 2 + 1, top + 1, w - 3, 2, pal.lt);
    px(ctx, bx - w / 2 + 1, top + 3, 3, B.torsoH - 7, pal.lt);
    px(ctx, bx + w / 2 - 3, top + 2, 2, B.torsoH - 5, pal.dk);
    px(ctx, bx - cw / 2, top + 4, cw, 6, pal.lt);
    px(ctx, bx - cw / 2 + 1, top + 4, cw - 2, 1, pal.hi);
    px(ctx, bx - cw / 2 + 1, top + 8, cw - 4, 1, pal.dk);
    for (var i = 0; i < 3; i++) px(ctx, bx - 3 + i * 3, top + B.torsoH - 6, 2, 3, pal.dk);
    px(ctx, bx - w / 2 + 1, bottom - 3, w - 2, 2, pal.dk);
    px(ctx, bx - 2, bottom - 3, 4, 2, pal.acc);
    /* 胸口能量核心 */
    var big = pose.core > 0.3;
    if (big) {
      var cr = 3 + Math.round(pose.core * 2);
      px(ctx, bx - cr - 1, top + 5, cr * 2 + 2, 7, pal.ol);
      px(ctx, bx - cr, top + 6, cr * 2, 5, pal.glow);
      px(ctx, bx - cr + 1, top + 7, Math.max(2, cr * 2 - 2), 3, "#fff8d6");
      px(ctx, bx - cr + 2, top + 7, 2, 1, "#ffffff");
    } else {
      px(ctx, bx - 3, top + 5, 6, 5, pal.ol);
      px(ctx, bx - 2, top + 6, 4, 3, pal.glow);
      px(ctx, bx - 1, top + 6, 2, 1, "#fff8d6");
    }
  }

  function drawHead(B, pal, pose, torsoTop) {
    var hw = B.headW, hh = B.headH;
    var hx = pose.lean + B.headOff + (pose.headX || 0);
    var ty = torsoTop - hh + 1 + (pose.headY || 0);
    px(ctx, hx - 3, torsoTop - 2, 6, 3, pal.ol);
    px(ctx, hx - 2, torsoTop - 2, 4, 2, pal.mdark);
    /* 头顶装饰（先画，被头盔盖住根部） */
    if (B.blade) {
      pixelLine(hx - 1, ty + 2, hx - 7, ty - 4, pal.ol, 3);
      pixelLine(hx - 1, ty + 2, hx - 6, ty - 3, pal.acc, 1);
      pixelLine(hx + 1, ty + 2, hx + 6, ty - 4, pal.ol, 3);
      pixelLine(hx + 1, ty + 2, hx + 5, ty - 3, pal.acc, 1);
    } else {
      px(ctx, hx - 3, ty - 3, 6, 4, pal.ol);
      px(ctx, hx - 2, ty - 2, 4, 3, pal.acc);
      px(ctx, hx - 1, ty - 3, 2, 2, pal.glow);
      px(ctx, hx - hw / 2 - 3, ty + 3, 3, 4, pal.ol);
      px(ctx, hx - hw / 2 - 2, ty + 3, 2, 2, pal.glow);
    }
    px(ctx, hx - hw / 2 - 1, ty - 1, hw + 2, hh + 2, pal.ol);
    px(ctx, hx - hw / 2, ty, hw, hh - 2, pal.lt);
    px(ctx, hx - hw / 2 + 1, ty, hw - 4, 2, pal.hi);
    px(ctx, hx - hw / 2 + 1, ty + hh - 4, hw - 2, 2, pal.md);
    px(ctx, hx - hw / 2 + 2, ty + 4, hw - 2, 3, pal.ol);
    px(ctx, hx + 1, ty + 5, Math.floor(hw / 2) - 1, 2, pal.eye);
    px(ctx, hx + 2, ty + 5, 2, 1, "#ffffff");
    px(ctx, hx - hw / 2 + 1, ty + 6, 2, 2, pal.dk);
    if (B.blade) { px(ctx, hx - 1, ty + 1, 2, 2, pal.glow); }
  }

  function drawShield(pose, pal, t) {
    if (pose.shield <= 0) return;
    var col = pal.shield, hit = pose.guardHit || 0;
    var jitter = hit > 0.2 ? ((Math.floor(t * 60) % 3) - 1) : 0;
    var a = clamp(0.55 + 0.3 * Math.sin(t * 11) + hit * 0.35, 0.35, 1);
    ctx.globalAlpha = a;
    for (var y = -40; y <= -8; y += 2) {
      if ((y + 40 + Math.floor(t * 12)) % 6 === 0) continue;
      px(ctx, 18 + jitter, y, 2, 2, col);
    }
    px(ctx, 13 + jitter, -44, 7, 2, col); px(ctx, 13 + jitter, -6, 7, 2, col);
    px(ctx, 19 + jitter, -41, 3, 4, col); px(ctx, 21 + jitter, -35, 2, 8, col);
    px(ctx, 21 + jitter, -25, 2, 10, col); px(ctx, 19 + jitter, -17, 3, 4, col);
    px(ctx, 15 + jitter, -38, 2, 4, "#ffffff"); px(ctx, 18 + jitter, -28, 2, 4, "#ffffff");
    if (hit > 0.15) { px(ctx, 11, -30, 13, 2, "#ffffff"); px(ctx, 17, -37, 2, 16, "#ffffff"); }
    ctx.globalAlpha = 1;
  }

  /* 招式残影 / 斩击弧光（局部坐标，跟随机体翻转） */
  function drawAttackFXLocal(f, pal, frontHand, t) {
    if (f.state !== "attack" || !f.atkDef) return;
    var a = f.atkDef, at = f.attackT, B = f.mech.body;
    var wEnd = a.startup * 0.55;
    if (at < wEnd) return;
    if (at > a.startup + a.active + 0.06) return;
    if (!B.blade) {
      var k = at < a.startup + a.active ? 1 : clamp(1 - (at - a.startup - a.active) / 0.06, 0, 1);
      if (f.attackIndex === 2) {
        for (var i = 0; i < 4; i++) {
          ctx.globalAlpha = 0.75 * k * (1 - i * 0.18);
          px(ctx, frontHand.x - 6 + i * 3, frontHand.y + 6 + i * 5, 2, 6, i === 0 ? "#ffffff" : pal.glow);
        }
        ctx.globalAlpha = 1;
      } else {
        for (var j = 0; j < 3; j++) {
          ctx.globalAlpha = 0.8 * k * (1 - j * 0.22);
          px(ctx, frontHand.x - 14 - j * 5, frontHand.y - 5 + j * 4, 9, 1, j === 0 ? "#ffffff" : pal.lt);
          px(ctx, frontHand.x - 10 - j * 5, frontHand.y - 2 + j * 4, 5, 1, pal.glow);
        }
        ctx.globalAlpha = 1;
      }
    } else {
      var sl = [
        { wa: -2.3, ha: 0.55 }, { wa: 0.85, ha: -1.05 }, { wa: -2.6, ha: 0.65 }
      ][f.attackIndex];
      var prog = clamp((at - wEnd) / Math.max(0.001, a.startup - wEnd + a.active + 0.05), 0, 1);
      var ca = lerp(sl.wa, sl.ha, smooth(prog));
      var cx0 = 13, cy0 = -27, rad = 25 + (f.attackIndex === 2 ? 4 : 0);
      for (var k2 = -0.72; k2 <= 0.72; k2 += 0.12) {
        var an = ca + k2, edge = Math.abs(k2) > 0.42;
        px(ctx, cx0 + Math.cos(an) * rad, cy0 + Math.sin(an) * rad * 0.92, 2, 2, edge ? pal.lt : "#ffffff");
        px(ctx, cx0 + Math.cos(an) * (rad - 3), cy0 + Math.sin(an) * (rad - 3) * 0.92, 2, 2, edge ? pal.glow : pal.hi);
      }
    }
  }

  function drawMechFigure(f, t) {
    var d = f.mech, B = d.body, pose = f.pose;
    var pal = (f.flash > 0 && Math.floor(f.flash * 80) % 2 === 0) ? WHITE_PAL : d.pal;
    if (pose.thrust > 0) drawThruster(pose, pal, t);
    var hx = Math.round(pose.lean * 0.35);
    var hipY = B.hipY + pose.bob + pose.crouch + 1;
    var shY = B.shoulderY + pose.bob + pose.crouch;
    var shF = { x: B.shoulderW + pose.lean, y: shY };
    var shB = { x: -B.shoulderW + pose.lean, y: shY };
    var hipF = { x: B.hipW + hx, y: hipY }, hipB = { x: -B.hipW + hx, y: hipY };

    /* 远侧手臂 → 远侧腿 → 躯干 → 头 → 近侧腿 → 近侧手臂 */
    shB.tx = pose.handB.x + pose.lean * 0.5; shB.ty = pose.handB.y;
    shF.tx = pose.handF.x + pose.lean * 0.5; shF.ty = pose.handF.y;

    var ikB = solveLimb(shB.x, shB.y, shB.tx, shB.ty, B.armL, B.armL, pose.bendAB);
    pixelLine(shB.x, shB.y, ikB.ex, ikB.ey, pal.ol, B.armT + 2);
    pixelLine(ikB.ex, ikB.ey, ikB.x, ikB.y, pal.ol, B.armT + 2);
    pixelLine(shB.x, shB.y, ikB.ex, ikB.ey, pal.mdark, B.armT - 1);
    pixelLine(ikB.ex, ikB.ey, ikB.x, ikB.y, pal.dk, B.armT - 1);
    if (B.blade) {
      px(ctx, ikB.x - 2, ikB.y - 2, 5, 5, pal.ol); px(ctx, ikB.x - 1, ikB.y - 1, 3, 3, pal.mdark);
    } else {
      px(ctx, ikB.x - 3, ikB.y - 3, 7, 7, pal.ol); px(ctx, ikB.x - 2, ikB.y - 2, 5, 5, pal.dk);
    }
    drawPauldron(shB.x, shB.y, B, pal, false);
    drawLeg(hipB, pose.footB, B, pal, false);

    var torsoTop = hipY + 2 - B.torsoH;
    drawTorso(B, pal, pose, hipY);
    drawHead(B, pal, pose, torsoTop);

    drawLeg(hipF, pose.footF, B, pal, true);

    /* 近侧手臂（单独算一次，保留拳头坐标给残影特效） */
    var ikF = solveLimb(shF.x, shF.y, shF.tx, shF.ty, B.armL, B.armL, pose.bendAF);
    pixelLine(shF.x, shF.y, ikF.ex, ikF.ey, pal.ol, B.armT + 2);
    pixelLine(ikF.ex, ikF.ey, ikF.x, ikF.y, pal.ol, B.armT + 2);
    pixelLine(shF.x, shF.y, ikF.ex, ikF.ey, pal.mt, B.armT - 1);
    pixelLine(ikF.ex, ikF.ey, ikF.x, ikF.y, pal.md, B.armT - 1);
    px(ctx, ikF.ex - 1, ikF.ey - 1, 3, 3, pal.ol);
    px(ctx, ikF.ex, ikF.ey, 1, 1, pal.hi);
    var handPt = { x: ikF.x, y: ikF.y };
    if (B.blade) {
      px(ctx, ikF.x - 2, ikF.y - 2, 5, 5, pal.ol);
      px(ctx, ikF.x - 1, ikF.y - 1, 3, 3, pal.mt);
      drawBlade(handPt, pose, pal);
    } else {
      var hs = B.handSize, gx = ikF.x - Math.floor(hs / 2), gy = ikF.y - Math.floor(hs / 2);
      px(ctx, gx - 1, gy - 1, hs + 2, hs + 2, pal.ol);
      px(ctx, gx, gy, hs, hs, pal.lt);
      px(ctx, gx + 1, gy + 1, hs - 2, hs - 2, pal.md);
      px(ctx, gx + 1, gy + 1, hs - 3, 1, pal.hi);
      px(ctx, gx + hs - 2, gy + 2, 2, 2, pal.glow);
      px(ctx, gx + hs - 2, gy + hs - 4, 2, 2, pal.glow);
      px(ctx, gx + 1, gy + hs - 3, 3, 2, pal.hi);
    }
    drawPauldron(shF.x, shF.y, B, pal, true);
    drawAttackFXLocal(f, pal, handPt, t);
    drawShield(pose, pal, t);
  }

  /* 被击倒后的残骸 */
  function drawWreck(f, t) {
    var pal = f.mech.pal, x = Math.round(f.x), y = FLOOR;
    px(ctx, x - 20, y - 8, 38, 8, pal.ol);
    px(ctx, x - 17, y - 11, 24, 8, pal.ol);
    px(ctx, x - 15, y - 10, 20, 6, pal.md);
    px(ctx, x - 12, y - 10, 10, 2, pal.lt);
    px(ctx, x + 5, y - 9, 8, 4, pal.dk);
    px(ctx, x + 2, y - 12, 4, 3, pal.gold || pal.glow);
    /* 掉落的头部 */
    px(ctx, x + 11, y - 18, 13, 11, pal.ol);
    px(ctx, x + 12, y - 17, 11, 9, pal.lt);
    px(ctx, x + 14, y - 13, 7, 2, pal.ol);
    px(ctx, x + 16, y - 13, 3, 2, pal.eye);
    px(ctx, x + 13, y - 17, 6, 1, pal.hi);
    /* 散落的手臂零件 */
    px(ctx, x - 27, y - 5, 10, 5, pal.ol);
    px(ctx, x - 25, y - 4, 6, 3, pal.dk);
    px(ctx, x + 23, y - 4, 9, 4, pal.ol);
    px(ctx, x + 24, y - 3, 7, 2, pal.md);
    /* 电火花与烟 */
    var k = Math.floor(t * 15) % 4;
    px(ctx, x - 9 + k * 4, y - 15 - ((Math.floor(t * 9) + k) % 4) * 2, 2, 2, k % 2 ? "#fff3b0" : pal.glow);
    px(ctx, x + 7 - k * 2, y - 9, 2, 1, pal.eye);
    ctx.globalAlpha = 0.32 + 0.08 * Math.sin(t * 4);
    px(ctx, x - 10 + Math.sin(t * 1.8) * 3, y - 24, 9, 5, "#9ea2ca");
    px(ctx, x + 3 + Math.cos(t * 1.5) * 2, y - 31, 12, 6, "#656997");
    px(ctx, x + 10 + Math.sin(t * 1.2) * 3, y - 40, 8, 6, "#4c4f7a");
    ctx.globalAlpha = 1;
  }

  function drawFighter(f, t) {
    /* 影子：随腾空高度收缩 */
    var z = clamp(f.z, 0, 70);
    var sw = Math.round(18 - z * 0.12);
    ctx.globalAlpha = 0.32;
    px(ctx, f.x - sw / 2 - 2, FLOOR + 2, sw + 4, 1, "#05050f");
    px(ctx, f.x - sw / 2, FLOOR + 1, sw, 1, "#05050f");
    px(ctx, f.x - sw / 2 - 1, FLOOR + 3, sw + 2, 1, "#05050f");
    ctx.globalAlpha = 1;

    if (f.invuln > 0 && Math.floor(f.invuln * 30) % 2 === 0) return;

    if (f.state === "ko" && f.z <= 0.5) { drawWreck(f, t); return; }

    ctx.save();
    ctx.translate(Math.round(f.x), Math.round(FLOOR - f.z));
    ctx.scale(f.facing, 1);
    drawMechFigure(f, t);
    ctx.restore();

    if (f.state === "special" && f.atkDef) drawSpecialWorldFX(f, t);
  }

  /* 必杀技的世界坐标特效：熔核爆裂火焰 / 瞬雷闪残影 */
  function drawSpecialWorldFX(f, t) {
    var a = f.atkDef, st = f.specialT;
    if (!f.mech.body.blade) {
      var start0 = a.startup * 0.6;
      if (st < start0) return;
      var grow = smooth(clamp((st - start0) / Math.max(0.001, a.startup - start0 + 0.03), 0, 1));
      var fade = st > a.startup + a.active ? 1 - clamp((st - a.startup - a.active) / (a.recovery * 0.85), 0, 1) : 1;
      if (fade <= 0) return;
      var range = (24 + (a.reach - 28) * grow) * (0.55 + 0.45 * fade);
      var sx = f.x + f.facing * 15, baseY = FLOOR - f.z - 26, dir = f.facing;
      var layers = [
        { c: "#c9342a", h: 1.0, w: 1.0 }, { c: "#ff5f2e", h: 0.86, w: 0.93 }, { c: "#ff9a3a", h: 0.7, w: 0.82 },
        { c: "#ffd95e", h: 0.54, w: 0.68 }, { c: "#fff6c8", h: 0.36, w: 0.5 }, { c: "#ffffff", h: 0.2, w: 0.3 }
      ];
      for (var li = 0; li < layers.length; li++) {
        var L = layers[li], lim = range * L.w;
        for (var dx = 0; dx < lim; dx += 2) {
          var u = dx / lim;
          var env = Math.pow(Math.sin(Math.min(1, u * 1.06) * Math.PI), 0.72);
          var h = (4 + 46 * env) * L.h * (0.9 + 0.12 * Math.sin(dx * 0.44 + t * 26 + li * 1.7));
          var cy = baseY + Math.sin(u * 4.2 + t * 11 + li * 1.3) * 4.5 * grow;
          if (u > 0.02 && u < 0.96 && ((dx / 2 + li * 3 + Math.floor(t * 22)) % 9 === 0)) continue;
          px(ctx, sx + dir * dx, Math.round(cy - h / 2), 2, Math.max(2, Math.round(h)), L.c);
        }
      }
      /* 飞溅火星与焦边 */
      var fr = Math.floor(t * 20);
      for (var k = 0; k < 10; k++) {
        var fu = ((k * 37 + fr * 13) % 100) / 100;
        var fx = sx + dir * (fu * range);
        var fy = baseY + Math.sin(k * 2.1 + t * 14) * (10 + fu * 16) - 16 * fu;
        px(ctx, fx, fy, 2, 2, k % 3 === 0 ? "#ffffff" : k % 2 ? "#ffd95e" : "#ff5f2e");
      }
      /* 地面热浪 */
      ctx.globalAlpha = 0.5 * fade;
      for (var gx = 0; gx < range; gx += 9) px(ctx, sx + dir * gx, FLOOR - 1, 5 + ((gx / 9 + fr) % 3) * 2, 1, "#ff9a3a");
      ctx.globalAlpha = 1;
    } else {
      var df = a.dashFrom || 0.16, dte = a.dashTo || 0.34;
      if (st < df || st > dte + 0.14) return;
      var k2 = st > dte ? clamp(1 - (st - dte) / 0.14, 0, 1) : 1;
      /* 速度残影：身后闪电与条形拖尾 */
      for (var i = 0; i < 7; i++) {
        var gx2 = f.x - f.facing * (10 + i * 10 + Math.floor(t * 80) % 4);
        var gy2 = FLOOR - f.z - 18 - (i % 3) * 7;
        ctx.globalAlpha = 0.7 * k2 * (1 - i / 9);
        px(ctx, gx2, gy2, 3, 11 - i, i % 2 ? "#c8f7ff" : "#48d8ff");
        px(ctx, gx2 + (i % 2 ? 4 : -4), gy2 + 4, 2, 6, "#9dff7a");
      }
      ctx.globalAlpha = 1;
      for (var j = 0; j < 5; j++) {
        var rx = f.x - f.facing * (16 + j * 13 + (Math.floor(t * 60) % 5));
        var ry = FLOOR - f.z - 14 - (j * 5) % 24;
        px(ctx, rx, ry, 10, 1, "#d9fbff");
        px(ctx, rx + f.facing * 5, ry + (j % 2 ? 3 : -3), 7, 1, "#48d8ff");
      }
    }
  }

  /* 立绘小画布：复用同一套像素机甲渲染器 */
  function renderPortrait(canvas, id, facing) {
    var g = canvas.getContext("2d");
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, canvas.width, canvas.height);
    var oldCtx = ctx;
    ctx = g;
    var t = 0.7;
    /* 背景光晕与停机坪 */
    for (var i = 0; i < 5; i++) {
      var col = id === "blaze" ? ["rgba(255,95,60,.10)", "rgba(255,95,60,.07)"][i % 2] : ["rgba(58,190,255,.10)", "rgba(58,190,255,.07)"][i % 2];
      px(ctx, 12 + i * 5, 8 + i * 9, 88 - i * 10, 70 - i * 8, col);
    }
    px(ctx, 16, 97, 80, 4, "#0a0a20");
    px(ctx, 24, 95, 64, 2, "#2e3168");
    px(ctx, 34, 95, 44, 1, id === "blaze" ? "#ffb23e" : "#48d8ff");
    ctx.save();
    ctx.translate(56, 94);
    ctx.scale(2 * (facing || 1), 2);
    var fake = {
      mech: MECHA[id], state: "idle", animT: t, facing: facing || 1, x: 0, z: 0, flash: 0,
      pose: basePose()
    };
    if (id === "volt") { fake.pose = computePose(fake); fake.pose.handF = { x: 11, y: -25 }; fake.pose.bladeAng = -0.85; fake.pose.bladeLen = 14; }
    else { fake.pose = computePose(fake); fake.pose.handF = { x: 10, y: -24 }; }
    /* 直接把画面镜像到统一坐标：这里已经在局部空间内，不需要再次翻转 */
    var oldFacing = fake.facing;
    fake.facing = 1;
    drawMechFigure(fake, t);
    fake.facing = oldFacing;
    ctx.restore();
    ctx = oldCtx;
  }

  /* ============================================================
   * 9. 对局状态与战斗核心
   * ============================================================ */
  var clock = 0;
  var fighters = [];
  var game = {
    state: "menu", mode: profile.mode, difficulty: profile.difficulty, mechId: profile.mech,
    round: 1, wins: [0, 0], timer: ROUND_TIME, paused: false, quizPaused: false,
    introT: 0, overT: 0, roundWinner: -1, matchWinner: -1, kind: "ko",
    banner: null, resultShown: false, fightStarted: false,
    stats: { time: 0, maxCombo: 0, specials: 0 }
  };
  var hitstop = 0, shake = 0, flashScreen = 0, slowmo = 0, lastT = 0;

  function makeAI() {
    return { think: 0, moveDir: 0, guardT: 0, guardStart: 0, guardReact: 0, wantGuard: false, wasThreat: false,
      comboLeft: 0, comboDelay: 0, atkCool: 1, jumpCool: 1.5, delay: 0.6, retreat: 0 };
  }
  function makeFighter(p, mechId, x, facing) {
    var d = MECHA[mechId];
    return {
      player: p, mech: d, x: x, z: 0, vx: 0, vz: 0, facing: facing, onGround: true, airJumps: d.airJumps,
      hp: d.hp, maxHp: d.hp, hpGhost: d.hp, sp: 0, guard: 100, guardDelay: 0, guardLock: 0,
      state: "idle", stateT: 0, animT: p * 1.1, atkDef: null, attackIndex: 0, attackT: 0, hasHit: false,
      airAttack: false, specialT: 0, sfxDone: false, dashStopped: false, hitstun: 0, invuln: 0, flash: 0,
      combo: 0, comboT: 0, buffer: { jump: 0, attack: 0, special: 0 }, pose: basePose(),
      active: false, isAI: false, koLanded: false, ai: makeAI()
    };
  }
  function resetFighter(f, x, facing, mechId) {
    if (mechId && f.mech.id !== mechId) { f.mech = MECHA[mechId]; f.maxHp = f.mech.hp; }
    f.x = x; f.z = 0; f.vx = 0; f.vz = 0; f.facing = facing; f.onGround = true; f.airJumps = f.mech.airJumps;
    f.hp = f.maxHp; f.hpGhost = f.maxHp; f.sp = 0; f.guard = 100; f.guardDelay = 0; f.guardLock = 0;
    f.state = "idle"; f.stateT = 0; f.animT = f.player * 1.1; f.atkDef = null; f.attackIndex = 0;
    f.attackT = 0; f.hasHit = false; f.airAttack = false; f.specialT = 0; f.sfxDone = false;
    f.dashStopped = false; f.hitstun = 0; f.invuln = 0; f.flash = 0; f.combo = 0; f.comboT = 0;
    f.buffer = { jump: 0, attack: 0, special: 0 }; f.active = false; f.koLanded = false;
    f.ai = makeAI(); f.pose = computePose(f);
  }

  function announce(text, color, scale, dur, sub) {
    game.banner = { text: text, color: color || "#ffffff", scale: scale || 3, t: 0, dur: dur || 1, sub: sub || "" };
  }
  function approach(v, target, amount) {
    return v < target ? Math.min(target, v + amount) : Math.max(target, v - amount);
  }
  function addFloat(x, y, text, color, life, scale) {
    floaters.push({ x: x, y: y, text: text, color: color || "#ffffff", life: life || 0.7, max: life || 0.7, scale: scale || 1, vy: -26 });
  }
  function spawnSparks(x, y, dir, color, count, power) {
    for (var i = 0; i < count; i++) {
      var a = (-0.9 + Math.random() * 1.8) + (dir < 0 ? Math.PI : 0);
      var sp = (40 + Math.random() * 110) * (power || 1);
      particles.push({ x: x, y: y, vx: Math.cos(a) * sp + dir * 40, vy: Math.sin(a) * sp - 20, grav: 300,
        life: 0.25 + Math.random() * 0.35, max: 0.6, size: Math.random() < 0.35 ? 2 : 1, color: color, kind: "spark" });
    }
  }
  function spawnDust(x, y, dir, count, color) {
    for (var i = 0; i < (count || 5); i++) {
      particles.push({ x: x + (Math.random() - 0.5) * 12, y: y - Math.random() * 3, vx: (Math.random() - 0.5) * 44 + (dir || 0) * 28,
        vy: -8 - Math.random() * 22, grav: -10, life: 0.25 + Math.random() * 0.3, max: 0.55, size: 2 + (Math.random() < 0.4 ? 1 : 0),
        color: color || "#8d90c4", kind: "dust" });
    }
  }
  function spawnRing(x, y, maxR, color, life, thick) {
    rings.push({ x: x, y: y, r: 4, maxR: maxR, color: color, life: life, max: life, thick: thick || 2 });
  }
  function spawnHitFx(x, y, dir, dmg, kind, pal) {
    spawnSparks(x, y, dir, "#fff6c8", kind === "special" ? 26 : 12, kind === "special" ? 1.7 : 1.15);
    spawnSparks(x, y, dir, pal.glow, kind === "special" ? 16 : 7, 0.9);
    spawnSparks(x, y, dir, pal.lt, 6, 0.75);
    spawnRing(x, y, kind === "special" ? 44 : 22 + dmg, kind === "special" ? pal.glow : "#ffffff", 0.24, 2);
    if (kind === "special") { spawnRing(x, y, 62, pal.lt, 0.36, 3); flashScreen = Math.max(flashScreen, 0.55); }
  }
  function spawnBlockFx(x, y, pal) {
    spawnSparks(x, y, 0, pal.shield, 8, 0.8);
    spawnSparks(x, y, 0, "#ffffff", 4, 0.6);
    spawnRing(x, y, 22, pal.shield, 0.2, 2);
  }
  function spawnGuardBreak(x, y, pal) {
    spawnSparks(x, y, 0, pal.shield, 22, 1.5);
    spawnSparks(x, y, 0, "#ffe071", 12, 1.2);
    spawnRing(x, y, 38, "#ffe071", 0.3, 3);
    spawnRing(x, y, 54, pal.shield, 0.38, 2);
  }
  function spawnKO(x, y, dir, pal) {
    spawnRing(x, y, 52, "#ffffff", 0.3, 3);
    spawnRing(x, y, 78, pal.glow, 0.45, 3);
    spawnSparks(x, y, dir, pal.lt, 26, 1.9);
    spawnSparks(x, y, dir, pal.glow, 20, 1.5);
    spawnSparks(x, y, dir, "#ffffff", 14, 1.3);
    for (var i = 0; i < 14; i++) {
      var a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * 140;
      particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 50, grav: 360,
        life: 0.5 + Math.random() * 0.5, max: 1, size: 2 + Math.floor(Math.random() * 3), color: [pal.md, pal.lt, pal.dk, pal.mt][i % 4], kind: "debris" });
    }
  }
  function updateFx(dt) {
    var i;
    for (i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.grav * dt; p.vx *= (1 - 1.6 * dt); p.life -= dt;
      if (p.kind === "spark" && p.y > FLOOR - 1 && p.vy > 0) { p.y = FLOOR - 1; p.vy *= -0.35; p.vx *= 0.5; }
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (i = rings.length - 1; i >= 0; i--) {
      var r = rings[i]; r.life -= dt; r.r = lerp(4, r.maxR, 1 - Math.pow(Math.max(0, r.life / r.max), 1.8));
      if (r.life <= 0) rings.splice(i, 1);
    }
    for (i = floaters.length - 1; i >= 0; i--) {
      var f = floaters[i]; f.life -= dt; f.y += f.vy * dt; f.vy *= (1 - 1.8 * dt);
      if (f.life <= 0) floaters.splice(i, 1);
    }
  }

  function guardHeld(f) {
    if (f.isAI) return f.ai.guardT > 0 && f.ai.guardStart <= 0;
    return isDown(f.player, "guard");
  }
  function interrupt(f) {
    if (f.state === "attack" || f.state === "special") { f.atkDef = null; f.hasHit = false; }
    f.attackIndex = 0; f.attackT = 0; f.specialT = 0; f.airAttack = false;
    f.buffer.attack = 0; f.buffer.special = 0; f.buffer.jump = 0;
    if (f.ai) { f.ai.comboLeft = 0; f.ai.guardT = 0; f.ai.guardStart = 0; f.ai.wantGuard = false; f.ai.moveDir = 0; }
  }
  function landFighter(f) {
    f.z = 0; f.vz = 0; f.onGround = true; f.airJumps = f.mech.airJumps;
    spawnDust(f.x, FLOOR, 0, 4, "#8d90c4");
    if (f.state === "air") { f.state = "idle"; f.stateT = 0; Sound.sfx("land"); }
    else if (f.state === "attack" && f.airAttack) { Sound.sfx("land"); }
  }
  function moveAir(f, dt) {
    f.x = clamp(f.x + f.vx * dt, WALL_L, WALL_R);
    if (!f.onGround || f.z > 0) {
      f.z += f.vz * dt; f.vz -= f.mech.grav * dt;
      if (f.z <= 0) { f.z = 0; f.vz = 0; return true; }
    }
    return false;
  }

  function startAttack(f, idx, air) {
    f.state = "attack"; f.attackIndex = idx; f.atkDef = f.mech.attacks[idx];
    f.attackT = 0; f.hasHit = false; f.airAttack = !!air; f.stateT = 0;
    f.vx = f.facing * f.atkDef.lunge * (air ? 0.35 : 1);
    f.buffer.attack = 0;
    Sound.sfx("swing");
    if (air) spawnDust(f.x, FLOOR - f.z + 2, -f.facing, 3, "#8d90c4");
  }
  function startSpecial(f) {
    f.state = "special"; f.atkDef = f.mech.special; f.specialT = 0; f.hasHit = false; f.sfxDone = false;
    f.dashStopped = false; f.sp = 0; f.buffer.special = 0; f.buffer.attack = 0; f.buffer.jump = 0;
    f.vx = 0; f.stateT = 0;
    game.stats.specials++;
    Sound.sfx("special");
    spawnRing(f.x, FLOOR - f.z - 26, 36, f.mech.pal.shield, 0.32, 2);
    flashScreen = Math.max(flashScreen, 0.22); shake = Math.max(shake, 2.4);
    addFloat(f.x, FLOOR - f.z - 79, "OVERDRIVE!", f.mech.pal.glow, 0.75, 1);
  }

  /* 单帧状态机（不含姿态计算，由 updateFighter 包装） */
  function updateFighterCore(f, opp, dt) {
    var d = f.mech, B = d.body, canControl = f.active && game.state === "fighting";
    f.animT += dt * (f.state === "run" ? 1.1 : 1);
    f.stateT += dt;
    if (f.flash > 0) f.flash -= dt;
    if (f.invuln > 0) f.invuln -= dt;
    if (f.guardLock > 0) f.guardLock -= dt;
    if (f.guardDelay > 0) f.guardDelay -= dt;
    if (f.comboT > 0) { f.comboT -= dt; if (f.comboT <= 0) f.combo = 0; }
    if (f.buffer.jump > 0) f.buffer.jump -= dt;
    if (f.buffer.attack > 0) f.buffer.attack -= dt;
    if (f.buffer.special > 0) f.buffer.special -= dt;
    if (f.hpGhost < f.hp) f.hpGhost = f.hp;
    else if (f.hpGhost > f.hp) f.hpGhost = Math.max(f.hp, f.hpGhost - Math.max(14, (f.hpGhost - f.hp) * 4.2) * dt);

    /* 倒地 / 被击飞：纯物理 */
    if (f.state === "ko") {
      f.vx = approach(f.vx, 0, (f.z > 0 ? 36 : 460) * dt);
      f.x = clamp(f.x + f.vx * dt, WALL_L, WALL_R);
      if (!f.onGround || f.z > 0) {
        f.z += f.vz * dt; f.vz -= d.grav * dt;
        if (f.z <= 0) {
          f.z = 0; f.vz = 0; f.onGround = true;
          if (!f.koLanded) {
            f.koLanded = true; f.vx *= 0.35;
            spawnDust(f.x, FLOOR, 0, 10, "#8d90c4"); spawnSparks(f.x, FLOOR - 6, 0, d.pal.glow, 8, 0.9);
            shake = Math.max(shake, 4); Sound.sfx("land");
          }
        }
      }
      if (f.z <= 0) f.vx = approach(f.vx, 0, 320 * dt);
      return;
    }

    /* 受击硬直 */
    if (f.state === "hit") {
      f.hitstun -= dt;
      f.vx = approach(f.vx, 0, (f.onGround ? 620 : 50) * dt);
      moveAir(f, dt);
      if (f.z <= 0) f.vx = approach(f.vx, 0, 520 * dt);
      if (f.hitstun <= 0 && f.z <= 0) { f.state = "idle"; f.stateT = 0; f.vx *= 0.35; }
      else if (f.hitstun <= 0) { f.state = "air"; f.stateT = 0; }
      return;
    }

    /* 胜利 / 入场待机：不接受操作 */
    if (f.state === "victory" || !canControl && f.state !== "attack" && f.state !== "special" && f.state !== "guard") {
      if (f.state === "victory") return;
      f.vx = approach(f.vx, 0, 900 * dt);
      f.x = clamp(f.x + f.vx * dt, WALL_L, WALL_R);
      if (f.onGround || f.z <= 0) { f.state = "idle"; f.z = 0; }
      return;
    }

    /* 面向对手（出招 / 受击时锁定朝向） */
    if (opp && Math.abs(opp.x - f.x) > 3 && (f.state === "idle" || f.state === "run" || f.state === "air" || f.state === "guard")) {
      f.facing = opp.x > f.x ? 1 : -1;
    }

    if (f.state === "guard") {
      if (f.guardLock > 0 || f.guard <= 0 || !guardHeld(f)) { f.state = "idle"; f.stateT = 0; return; }
      f.guardDelay = Math.max(f.guardDelay, 0.16);
      f.vx = approach(f.vx, 0, 2000 * dt);
      f.x = clamp(f.x + f.vx * dt, WALL_L, WALL_R);
      f.z = 0;
      return;
    }

    if (f.state === "attack") {
      var a = f.atkDef;
      f.attackT += dt;
      f.vx = approach(f.vx, 0, 880 * dt);
      if (moveAir(f, dt)) f.onGround = true;
      if (!f.airAttack && f.attackIndex < 2 && f.attackT > a.startup + a.active && f.buffer.attack > 0) {
        startAttack(f, f.attackIndex + 1, false);
        return;
      }
      if (f.attackT > a.startup + a.active + a.recovery) {
        f.atkDef = null; f.attackIndex = 0; f.attackT = 0; f.stateT = 0;
        if (f.z > 0) { f.state = "air"; } else { f.state = "idle"; f.vx *= 0.35; }
      }
      return;
    }

    if (f.state === "special") {
      var sa = f.atkDef;
      f.specialT += dt;
      if (!f.sfxDone && f.specialT >= sa.startup) {
        f.sfxDone = true;
        Sound.sfx(B.blade ? "slash" : "blast");
        shake = Math.max(shake, B.blade ? 3.2 : 5.5);
        flashScreen = Math.max(flashScreen, B.blade ? 0.2 : 0.42);
        spawnRing(f.x + f.facing * 18, FLOOR - f.z - 26, B.blade ? 42 : 56, d.pal.glow, 0.32, 3);
      }
      if (B.blade) {
        var df = sa.dashFrom || 0.16, dte = sa.dashTo || 0.34;
        if (f.specialT >= df && f.specialT <= dte && !f.dashStopped) {
          var nx = clamp(f.x + f.facing * sa.dashSpeed * dt, WALL_L, WALL_R);
          if (nx === f.x && f.facing * (WALL_R - f.x) * f.facing <= 0) f.dashStopped = true;
          if ((f.facing > 0 && nx >= WALL_R) || (f.facing < 0 && nx <= WALL_L)) f.dashStopped = true;
          f.x = nx; f.vx = 0;
          if (Math.random() < 0.7) particles.push({ x: f.x - f.facing * 8, y: FLOOR - f.z - 16 - Math.random() * 24, vx: -f.facing * (30 + Math.random() * 50), vy: (Math.random() - .5) * 24, grav: 0, life: .22, max: .22, size: 2, color: Math.random() < .5 ? "#48d8ff" : "#c8f7ff", kind: "spark" });
        } else {
          f.vx = approach(f.vx, 0, 1600 * dt);
          f.x = clamp(f.x + f.vx * dt, WALL_L, WALL_R);
        }
      } else {
        f.vx = approach(f.vx, 0, 2200 * dt);
        f.x = clamp(f.x + f.vx * dt, WALL_L, WALL_R);
      }
      if (f.specialT > sa.startup + sa.active + sa.recovery) {
        f.atkDef = null; f.specialT = 0; f.state = "idle"; f.stateT = 0;
      }
      return;
    }

    /* 空中状态：二段跳、空中攻击、落地 */
    if (f.state === "air") {
      var mx = f.isAI ? f.ai.moveDir : ((isDown(f.player, "right") ? 1 : 0) - (isDown(f.player, "left") ? 1 : 0));
      var airTarget = mx * d.speed * 0.92;
      f.vx = approach(f.vx, airTarget, d.accel * 0.6 * dt);
      if (f.buffer.jump > 0 && f.airJumps > 0) {
        f.vz = d.jump * 0.9; f.airJumps--; f.buffer.jump = 0; f.onGround = false;
        Sound.sfx("jump"); spawnDust(f.x, FLOOR - f.z + 3, -f.facing, 3, "#a9b6ff");
        spawnRing(f.x, FLOOR - f.z, 14, d.pal.glow, 0.2, 2);
      }
      if (f.buffer.attack > 0) { startAttack(f, 0, true); return; }
      if (moveAir(f, dt)) { landFighter(f); }
      return;
    }

    /* 地面：防御优先，其次跳跃 / 必杀 / 攻击 / 移动 */
    var moveX = f.isAI ? f.ai.moveDir : ((isDown(f.player, "right") ? 1 : 0) - (isDown(f.player, "left") ? 1 : 0));
    if (guardHeld(f) && f.guardLock <= 0 && f.guard > 0 && f.onGround) {
      f.state = "guard"; f.stateT = 0; f.vx *= 0.25;
      return;
    }
    if (f.buffer.jump > 0 && f.onGround) {
      f.vz = d.jump; f.z = 0.1; f.onGround = false; f.airJumps = d.airJumps; f.buffer.jump = 0;
      f.state = "air"; f.stateT = 0; Sound.sfx("jump");
      spawnDust(f.x, FLOOR, 0, 5, "#8d90c4");
      f.x = clamp(f.x + f.vx * dt, WALL_L, WALL_R);
      return;
    }
    if (f.buffer.special > 0 && f.sp >= 100) { startSpecial(f); return; }
    if (f.buffer.attack > 0) { startAttack(f, 0, false); return; }

    var target = moveX * d.speed;
    f.vx = approach(f.vx, target, d.accel * dt);
    if (moveX === 0) f.vx = approach(f.vx, 0, 1500 * dt);
    f.x = clamp(f.x + f.vx * dt, WALL_L, WALL_R);
    f.z = 0; f.onGround = true;
    if (moveX !== 0 && Math.abs(f.vx) > 8) { f.state = "run"; }
    else { if (f.state !== "idle") { f.state = "idle"; f.stateT = 0; } }
  }
  function updateFighter(f, opp, dt) {
    updateFighterCore(f, opp, dt);
    f.pose = computePose(f);
  }

  function hurtboxFor(f) {
    return { x0: f.x - 10, x1: f.x + 10, y0: FLOOR - f.z - 43, y1: FLOOR - f.z };
  }
  function hitboxFor(f, a, kind) {
    var xmin, xmax;
    if (kind === "special") {
      xmin = f.facing > 0 ? f.x - 8 : f.x - a.reach;
      xmax = f.facing > 0 ? f.x + a.reach : f.x + 8;
    } else {
      xmin = f.facing > 0 ? f.x + 5 : f.x - a.reach;
      xmax = f.facing > 0 ? f.x + a.reach : f.x - 5;
    }
    return { x0: xmin, x1: xmax, y0: FLOOR - f.z + a.y0, y1: FLOOR - f.z + a.y1 };
  }
  function activeKind(f) {
    if (f.state === "attack" && f.atkDef && f.attackT >= f.atkDef.startup && f.attackT <= f.atkDef.startup + f.atkDef.active) return "attack";
    if (f.state === "special" && f.atkDef && f.specialT >= f.atkDef.startup && f.specialT <= f.atkDef.startup + f.atkDef.active) return "special";
    return "";
  }
  function boxesOverlap(a, b) { return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0; }

  function resolveHits() {
    if (game.state !== "fighting") return;
    var pending = [], p;
    for (p = 0; p < 2; p++) {
      var f = fighters[p], o = fighters[1 - p];
      if (o.state === "ko" || o.invuln > 0) continue;
      var kind = activeKind(f);
      if (!kind || f.hasHit) continue;
      var hb = hitboxFor(f, f.atkDef, kind), tb = hurtboxFor(o);
      if (boxesOverlap(hb, tb)) pending.push({ atk: f, def: o, kind: kind });
    }
    if (!pending.length) return;
    for (p = 0; p < pending.length; p++) pending[p].atk.hasHit = true;
    for (p = 0; p < pending.length; p++) {
      if (game.state !== "fighting") break;
      var it = pending[p];
      handleHit(it.atk, it.def, it.atk.atkDef, it.kind);
    }
    if (fighters[0]) fighters[0].pose = computePose(fighters[0]);
    if (fighters[1]) fighters[1].pose = computePose(fighters[1]);
  }

  function handleHit(atk, def, a, kind) {
    var dir = atk.facing || (def.x >= atk.x ? 1 : -1);
    var contact = { x: clamp(def.x - dir * 7, WALL_L, WALL_R), y: FLOOR - def.z - 27 };
    var pal = atk.mech.pal;

    /* 1) 防御判定：正面格挡只受少量削血，消耗防御值 */
    if (def.state === "guard" && def.onGround && def.guardLock <= 0) {
      var guardDmg = a.dmg * def.mech.guardCost * (kind === "special" ? 1.3 : 1);
      def.guard -= guardDmg; def.guardDelay = Math.max(def.guardDelay, 0.9);
      if (def.guard <= 0) {
        /* 破防：短时间无法防御并承受重击硬直 */
        def.guard = 0; def.guardLock = def.mech.guardBreakStun + 0.18;
        interrupt(def);
        var gdmg = Math.max(2, Math.round(a.dmg * 0.35));
        def.hp = Math.max(0, def.hp - gdmg);
        def.state = "hit"; def.stateT = 0; def.hitstun = def.mech.guardBreakStun;
        def.vx = dir * Math.min(190, a.kb * 0.6) / def.mech.weight;
        def.vz = 72; def.z = Math.max(def.z, 0.6); def.onGround = false; def.flash = 0.1;
        atk.sp = Math.min(100, atk.sp + Math.round(a.gain * 0.5));
        hitstop = Math.max(hitstop, 0.1); shake = Math.max(shake, 7); flashScreen = Math.max(flashScreen, 0.3);
        spawnGuardBreak(contact.x, contact.y, def.mech.pal);
        addFloat(def.x, FLOOR - def.z - 62, "BREAK!", "#ffe071", 0.95, 2);
        Sound.sfx("guardbreak");
        if (def.hp <= 0) knockOut(def, atk, dir, a, kind);
        return;
      }
      /* 普通格挡成功 */
      var chip = Math.max(1, Math.round(a.dmg * 0.12));
      def.hp = Math.max(0, def.hp - chip);
      def.stateT = 0;
      def.vx += dir * a.kb * 0.3 / def.mech.weight;
      def.sp = Math.min(100, def.sp + Math.round(a.dmg * 0.9));
      atk.sp = Math.min(100, atk.sp + Math.round(a.gain * 0.3));
      hitstop = Math.max(hitstop, Math.min(0.055, a.hitstop * 0.65));
      shake = Math.max(shake, kind === "special" ? 4.5 : 1.8);
      spawnBlockFx(contact.x, contact.y, def.mech.pal);
      addFloat(contact.x, contact.y - 6, "BLOCK", "#9fe6ff", 0.5, 1);
      Sound.sfx("block");
      if (def.hp <= 0) knockOut(def, atk, dir, a, kind);
      return;
    }

    /* 2) 必杀技霸体：非必杀攻击只能造成 55% 伤害，不打断动作 */
    if (def.state === "special" && def.atkDef && def.specialT < def.atkDef.startup + def.atkDef.active && kind !== "special") {
      var ad = Math.max(1, Math.round(a.dmg * 0.55));
      def.hp = Math.max(0, def.hp - ad);
      def.sp = Math.min(100, def.sp + Math.round(ad * 0.8));
      atk.sp = Math.min(100, atk.sp + Math.round(a.gain * 0.45));
      hitstop = Math.max(hitstop, 0.035); shake = Math.max(shake, 2);
      spawnSparks(contact.x, contact.y, dir, def.mech.pal.glow, 8, 0.9);
      spawnRing(contact.x, contact.y, 20, def.mech.pal.glow, 0.2, 2);
      addFloat(contact.x, contact.y - 6, String(ad), "#ffe071", 0.65, 2);
      Sound.sfx("block");
      if (def.hp <= 0) knockOut(def, atk, dir, a, kind);
      return;
    }

    /* 3) 命中：伤害、硬直、击退、能量与打击反馈 */
    var dmg = a.dmg;
    def.hp = Math.max(0, def.hp - dmg);
    def.sp = Math.min(100, def.sp + Math.round(dmg * 1.0));
    atk.sp = Math.min(100, atk.sp + a.gain);
    interrupt(def);
    def.state = "hit"; def.stateT = 0; def.hitstun = a.stun; def.flash = 0.09;
    def.facing = -dir;
    def.guardDelay = Math.max(def.guardDelay, 0.6);
    def.vx = dir * a.kb / def.mech.weight;
    if (a.lift > 0) {
      def.vz = a.lift / Math.max(0.85, def.mech.weight * 0.92);
      def.onGround = false; if (def.z <= 0) def.z = 0.6;
    }
    atk.combo = atk.comboT > 0 ? atk.combo + 1 : 1;
    atk.comboT = 1.15;
    if (game.mode === "2p" || atk.player === 0) game.stats.maxCombo = Math.max(game.stats.maxCombo, atk.combo);
    if (atk.combo >= 2) addFloat(atk.x, FLOOR - atk.z - 64, atk.combo + " HIT", "#ffe071", 0.75, 1);
    hitstop = Math.max(hitstop, a.hitstop);
    shake = Math.max(shake, Math.min(6.5, 1.5 + dmg * 0.22));
    flashScreen = Math.max(flashScreen, kind === "special" ? 0.5 : 0.1);
    spawnHitFx(contact.x, contact.y, dir, dmg, kind, pal);
    addFloat(contact.x + (Math.random() * 10 - 5), contact.y - 5, String(dmg), kind === "special" ? "#ffe071" : "#ffffff", 0.8, 2);
    Sound.sfx(kind === "special" ? (atk.mech.id === "blaze" ? "heavy" : "slash") : a.sfx);
    if (def.hp <= 0) knockOut(def, atk, dir, a, kind);
  }

  function knockOut(def, atk, dir, a, kind) {
    def.hp = 0; def.state = "ko"; def.stateT = 0; def.hitstun = 0; def.flash = 0.13; def.koLanded = false;
    def.atkDef = null; def.attackT = 0; def.specialT = 0; def.attackIndex = 0; def.onGround = false;
    def.z = Math.max(def.z, 1); def.vz = 195 + Math.min(70, a.lift * 0.15);
    def.vx = dir * (205 + Math.min(80, a.kb * 0.14)) / def.mech.weight;
    hitstop = Math.max(hitstop, kind === "special" ? 0.16 : 0.11);
    slowmo = 0.85; shake = 10; flashScreen = 0.82;
    spawnKO(def.x, FLOOR - def.z - 26, dir, def.mech.pal);
    Sound.stopBgm(); Sound.sfx("ko");
    if (game.state === "fighting") {
      game.state = "roundover"; game.kind = "ko"; game.roundWinner = atk.player;
      game.overT = 0; game.wins[atk.player]++;
      fighters[0].active = false; fighters[1].active = false;
      announce("K.O.", "#ff6a48", 4, 1.5);
    }
  }

  function onTimeout() {
    if (game.state !== "fighting") return;
    var p1 = fighters[0], p2 = fighters[1];
    var w = p1.hp === p2.hp ? -1 : (p1.hp > p2.hp ? 0 : 1);
    fighters[0].active = false; fighters[1].active = false;
    interrupt(p1); interrupt(p2);
    var wasKo = p1.state === "ko" || p2.state === "ko";
    if (!wasKo) { if (p1.state !== "ko") { p1.state = "idle"; p1.atkDef = null; } if (p2.state !== "ko") { p2.state = "idle"; p2.atkDef = null; } }
    game.state = "roundover"; game.kind = "time"; game.roundWinner = w; game.overT = 0;
    if (w >= 0) game.wins[w]++;
    Sound.stopBgm(); Sound.sfx("round");
    if (w < 0) announce("DRAW", "#e4e6f5", 3, 1.5);
    else announce("TIME UP", "#ffe071", 3, 1.5);
  }

  function separateFighters() {
    var a = fighters[0], b = fighters[1];
    if (!a || !b || a.state === "ko" || b.state === "ko") return;
    var dx = b.x - a.x, minD = 28;
    if (Math.abs(dx) >= minD) return;
    var dir = dx === 0 ? a.facing : (dx > 0 ? 1 : -1);
    var overlap = minD - Math.abs(dx);
    a.x -= dir * overlap * 0.5; b.x += dir * overlap * 0.5;
    if (a.x < WALL_L) { b.x += WALL_L - a.x; a.x = WALL_L; }
    if (b.x > WALL_R) { a.x -= b.x - WALL_R; b.x = WALL_R; }
    if (a.x < WALL_L) a.x = WALL_L;
    if (b.x < WALL_L) b.x = WALL_L;
    if (a.x > WALL_R) a.x = WALL_R;
    if (b.x > WALL_R) b.x = WALL_R;
  }

  /* ============================================================
   * 10. 电脑对手：接近 → 试探/连击 → 见招防御 → 满能量必杀
   * ============================================================ */
  var AI_LEVEL = {
    normal: { block: 0.5, react: 0.17, atkMin: 0.55, atkMax: 1.0, combo: 0.68, special: 0.72, jump: 0.14, defense: 0.6 },
    hard: { block: 0.84, react: 0.085, atkMin: 0.32, atkMax: 0.65, combo: 0.93, special: 1.0, jump: 0.22, defense: 0.85 }
  };
  function aiCfg() { return AI_LEVEL[game.difficulty] || AI_LEVEL.normal; }

  function threatInfo(opp, dist) {
    if (!opp || opp.state === "ko" || !opp.atkDef) return { threat: false, time: 0 };
    if (opp.state === "attack") {
      var end = opp.atkDef.startup + opp.atkDef.active;
      if (opp.attackT < end + 0.04 && dist < opp.atkDef.reach + 28) return { threat: true, time: Math.max(0, end - opp.attackT) };
    } else if (opp.state === "special") {
      var se = opp.atkDef.startup + opp.atkDef.active;
      if (opp.specialT < se && dist < 122) return { threat: true, time: Math.max(0, se - opp.specialT) };
    }
    return { threat: false, time: 0 };
  }

  function aiUpdate(f, opp, dt) {
    if (!f.active || f.state === "ko" || f.state === "hit" || f.state === "victory") return;
    var ai = f.ai, cfg = aiCfg();
    ai.atkCool -= dt; ai.jumpCool -= dt; ai.think -= dt; ai.guardT -= dt; ai.guardStart -= dt; ai.delay -= dt; ai.retreat -= dt;
    var dx = opp.x - f.x, dist = Math.abs(dx), dir = dx >= 0 ? 1 : -1;
    var d = f.mech, B = d.body;
    var specialRange = B.blade ? 88 : 74;

    /* 连击排程：招式中段追加攻击缓冲，形成三连 */
    if (ai.comboLeft > 0) {
      if (f.state === "attack") {
        ai.comboDelay -= dt;
        if (ai.comboDelay <= 0 && f.attackIndex < 2) {
          f.buffer.attack = 0.42; ai.comboLeft--;
          ai.comboDelay = f.attackIndex === 0 ? (f.atkDef.startup + f.atkDef.active + 0.025) : 0.23;
        }
      } else if (f.state !== "idle" && f.state !== "run" && f.state !== "air") {
        ai.comboLeft = 0;
      }
    }

    /* 对手出招 → 按概率与反应时间进入防御 */
    var ti = threatInfo(opp, dist);
    if (ti.threat && !ai.wasThreat) {
      ai.wantGuard = Math.random() < cfg.block;
      if (ai.wantGuard) {
        ai.guardStart = cfg.react * (0.82 + Math.random() * 0.46);
        ai.guardT = Math.max(ai.guardT, Math.min(0.85, ti.time + ai.guardStart + 0.18 + Math.random() * 0.14));
      }
    }
    if (!ti.threat && ai.guardT > 0.06) ai.guardT = 0.06;
    ai.wasThreat = ti.threat;

    if (f.state === "guard" || f.state === "attack" || f.state === "special") {
      if (f.state === "guard") { ai.moveDir = 0; ai.comboLeft = 0; }
      return;
    }
    if (ai.delay > 0) { ai.moveDir = 0; return; }

    /* 移动决策 */
    if (ai.think <= 0) {
      ai.think = 0.13 + Math.random() * 0.16;
      var reach = d.attacks[0].reach + 4;
      if (dist > reach + 4) {
        ai.moveDir = dir;
        if (f.sp >= 100 && dist < specialRange && f.onGround && ai.atkCool <= 0.1) ai.moveDir = 0;
      } else {
        /* 进入出招距离：稳定站位，偶尔后撤骗招 */
        if (ai.retreat <= 0 && Math.random() < (1 - cfg.defense) * 0.45 && ai.atkCool > 0.25) { ai.retreat = 0.28; }
        ai.moveDir = ai.retreat > 0 ? -dir : 0;
      }
      /* 远距离跳入 / 近身偶尔跳攻 */
      if (ai.jumpCool <= 0 && f.onGround && (dist > 40 && dist < 118) && Math.random() < cfg.jump) {
        f.buffer.jump = 0.14; ai.jumpCool = 1.3 + Math.random() * 1.2;
      }
    }

    /* 出招 */
    if (ai.atkCool <= 0 && f.state !== "attack" && f.state !== "special" && f.state !== "guard" && ai.guardStart <= 0) {
      var inReach = dist <= d.attacks[0].reach + 2;
      if (f.sp >= 100 && dist < specialRange && (f.onGround || f.state === "idle" || f.state === "run") && Math.random() < cfg.special) {
        f.buffer.special = 0.24; ai.atkCool = 0.95 + Math.random() * 0.35;
        return;
      }
      if (inReach && Math.random() < 0.82) {
        f.buffer.attack = 0.42;
        ai.comboLeft = Math.random() < cfg.combo ? 2 : (Math.random() < 0.35 ? 1 : 0);
        ai.comboDelay = 0.13;
        ai.atkCool = cfg.atkMin + Math.random() * (cfg.atkMax - cfg.atkMin) + (ai.comboLeft ? 0.3 : 0);
      } else if (f.state === "air" && dist < d.attacks[0].reach + 4 && Math.random() < 0.6) {
        f.buffer.attack = 0.42; ai.atkCool = 0.7;
      }
    }
  }

  /* ============================================================
   * 11. 回合 / 整场流程
   * ============================================================ */
  function startRound() {
    resetFighter(fighters[0], 98, 1);
    resetFighter(fighters[1], 222, -1);
    fighters[1].isAI = game.mode === "cpu";
    if (fighters[1].isAI) fighters[1].ai.delay = game.difficulty === "hard" ? 0.32 : 0.58;
    game.state = "intro"; game.introT = 0; game.fightStarted = false;
    game.timer = ROUND_TIME; game.overT = 0; game.roundWinner = -1; game.kind = "ko";
    hitstop = 0; slowmo = 0; shake = 0; flashScreen = 0;
    particles.length = 0; rings.length = 0; floaters.length = 0;
    announce("ROUND " + game.round, "#ffe071", 3, 0.95);
    Sound.stopBgm(); Sound.sfx("round");
  }

  function startMatch() {
    Sound.ensure();
    game.mode = profile.mode; game.difficulty = profile.difficulty; game.mechId = profile.mech;
    var p1 = profile.mech, p2 = otherMech(p1);
    if (!fighters.length) {
      fighters.push(makeFighter(0, p1, 98, 1));
      fighters.push(makeFighter(1, p2, 222, -1));
    }
    fighters[0].isAI = false;
    fighters[1].isAI = game.mode === "cpu";
    resetFighter(fighters[0], 98, 1, p1); resetFighter(fighters[1], 222, -1, p2);
    game.round = 1; game.wins = [0, 0]; game.stats = { time: 0, maxCombo: 0, specials: 0 };
    game.resultShown = false; game.paused = false; game.quizPaused = false; game.matchWinner = -1;
    overlayEl.classList.add("hidden");
    pauseLayer.classList.add("hidden");
    menuCard.classList.remove("hidden"); resultCard.classList.add("hidden");
    pauseBtn.classList.remove("hidden");
    touchEl.classList.remove("hidden");
    clearInputs();
    updateControlHints();
    buildKeyMapIfNeeded();
    rebuildKeyMap();
    startRound();
  }

  function endMatch(w) {
    game.state = "matchover"; game.matchWinner = w; game.overT = 0; game.resultShown = false;
    interrupt(fighters[w]);
    fighters[w].state = "victory"; fighters[w].stateT = 0; fighters[w].vx = 0; fighters[w].z = 0;
    fighters[w].vz = 0; fighters[w].onGround = true; fighters[w].atkDef = null;
    if (game.mode === "cpu") {
      if (w === 0) {
        profile.wins++; profile.streak++;
        if (profile.streak > profile.bestStreak) profile.bestStreak = profile.streak;
      } else { profile.streak = 0; }
      persist(); updateRecords();
    }
    Sound.stopBgm();
    Sound.sfx(game.mode === "cpu" && w !== 0 ? "lose" : "win");
  }

  function step(rdt) {
    clock += rdt;
    if (game.banner) { game.banner.t += rdt; if (game.banner.t >= game.banner.dur) game.banner = null; }
    if (shake > 0) { shake *= Math.pow(0.0015, rdt); if (shake < 0.25) shake = 0; }
    if (flashScreen > 0) flashScreen = Math.max(0, flashScreen - rdt * 2.8);
    if (hitstop > 0) { hitstop -= rdt; return; }
    var dt = rdt * (slowmo > 0 ? 0.34 : 1);
    if (slowmo > 0) slowmo = Math.max(0, slowmo - rdt);
    var i, f;

    if (game.state === "menu") {
      for (i = 0; i < fighters.length; i++) { f = fighters[i]; f.animT += rdt; f.pose = computePose(f); }
      updateFx(dt); return;
    }
    if (game.state === "intro") {
      game.introT += rdt;
      for (i = 0; i < 2; i++) { f = fighters[i]; f.animT += rdt; f.pose = computePose(f); }
      if (game.introT >= 0.95 && !game.fightStarted) {
        game.fightStarted = true; game.state = "fighting";
        fighters[0].active = true; fighters[1].active = true; game.timer = ROUND_TIME;
        announce("FIGHT!", "#ffffff", 3, 0.85);
        Sound.sfx("fight"); Sound.startBgm();
      }
      updateFx(dt); return;
    }
    if (game.state === "fighting") {
      if (game.mode === "cpu" && fighters[1].active) aiUpdate(fighters[1], fighters[0], dt);
      updateFighter(fighters[0], fighters[1], dt);
      updateFighter(fighters[1], fighters[0], dt);
      separateFighters();
      resolveHits();
      if (game.state === "fighting") {
        game.timer -= dt; game.stats.time += dt;
        if (game.timer <= 0) { game.timer = 0; onTimeout(); }
      }
      updateFx(dt); return;
    }
    if (game.state === "roundover") {
      game.overT += rdt;
      var w = game.roundWinner;
      var vt = game.kind === "ko" ? 0.8 : 0.45;
      if (w >= 0) {
        var wf = fighters[w];
        if (game.overT > vt && wf.state !== "victory" && wf.state !== "hit") {
          interrupt(wf);
          wf.state = "victory"; wf.stateT = 0; wf.atkDef = null; wf.vx = 0; wf.z = 0; wf.vz = 0; wf.onGround = true;
        }
      }
      updateFighter(fighters[0], fighters[1], dt);
      updateFighter(fighters[1], fighters[0], dt);
      updateFx(dt);
      if (game.overT > 2.35) {
        if (w >= 0 && game.wins[w] >= 2) endMatch(w);
        else { if (w >= 0) game.round++; startRound(); }
      }
      return;
    }
    if (game.state === "matchover") {
      game.overT += rdt;
      updateFighter(fighters[0], fighters[1], dt);
      updateFighter(fighters[1], fighters[0], dt);
      updateFx(dt);
      if (!game.resultShown && game.overT > 1.15) showResult();
    }
  }

  /* ============================================================
   * 12. 画面渲染：粒子、HUD、横幅、总装
   * ============================================================ */
  function drawFx() {
    var i, p;
    for (i = 0; i < particles.length; i++) {
      p = particles[i];
      ctx.globalAlpha = clamp(p.life / p.max * 1.7, 0, 1);
      px(ctx, p.x, p.y, p.size, p.size, p.color);
    }
    ctx.globalAlpha = 1;
    for (i = 0; i < rings.length; i++) {
      var r = rings[i];
      ctx.globalAlpha = clamp(r.life / r.max, 0, 1);
      for (var k = 0; k < 18; k++) {
        var ang = k / 18 * Math.PI * 2;
        px(ctx, r.x + Math.cos(ang) * r.r, r.y + Math.sin(ang) * r.r * 0.72, r.thick, r.thick, r.color);
      }
    }
    ctx.globalAlpha = 1;
    for (i = 0; i < floaters.length; i++) {
      var fl = floaters[i];
      ctx.globalAlpha = clamp(fl.life / fl.max * 1.9, 0, 1);
      drawText(fl.text, fl.x, fl.y, fl.color, fl.scale, "center", fl.scale >= 2 ? "#060512" : null, "#060512");
    }
    ctx.globalAlpha = 1;
  }

  function drawPip(x, y, on, color) {
    var c = on ? color : "#242444";
    px(ctx, x + 1, y, 3, 5, c); px(ctx, x, y + 1, 5, 3, c);
    if (on) px(ctx, x + 1, y + 1, 2, 2, "#ffffff");
    else px(ctx, x + 2, y + 2, 1, 1, "#0b0b1d");
  }

  function drawHUD() {
    if (!fighters.length) return;
    var t = clock, p, f, d;
    for (p = 0; p < 2; p++) {
      f = fighters[p]; d = f.mech;
      var right = p === 1, pal = d.pal;
      var x = right ? 184 : 34, y = 10, w = 102, h = 8;
      var pct = clamp(f.hp / f.maxHp, 0, 1), ghost = clamp(f.hpGhost / f.maxHp, 0, 1);
      var nameW = textWidth(d.en, 1);
      drawText(d.en, right ? 286 : 34, 2, right ? "#7fe6ff" : "#ffb05c", 1, right ? "right" : "left");
      var pipX = right ? 286 - nameW - 18 : 34 + nameW + 6;
      for (var i = 0; i < 2; i++) drawPip(pipX + i * 8, 3, i < game.wins[p], right ? "#48d8ff" : "#ffb23e");

      /* 生命条 */
      px(ctx, x - 2, y - 2, w + 4, h + 4, "#05050f");
      px(ctx, x - 1, y - 1, w + 2, h + 2, "#b9bfea");
      px(ctx, x, y, w, h, "#321a33");
      var gw = Math.round(w * ghost), hw = Math.round(w * pct);
      if (gw > hw) {
        if (right) px(ctx, x + w - gw, y, gw - hw, h, "#ffd9a8"); else px(ctx, x + hw, y, gw - hw, h, "#ffd9a8");
      }
      var low = pct <= 0.25;
      if (hw > 0) {
        var fc = low && Math.floor(t * 12) % 2 === 0 ? "#ff4d4d" : pal.md;
        var hc = low ? "#ff9a8a" : pal.lt;
        var fx0 = right ? x + w - hw : x;
        px(ctx, fx0, y, hw, h, fc);
        px(ctx, fx0, y, hw, 2, hc);
        px(ctx, fx0, y + h - 1, hw, 1, pal.dk);
        px(ctx, right ? fx0 : fx0 + hw - 1, y, 1, h, "#ffffff");
      }
      for (i = 1; i < 5; i++) px(ctx, x + Math.round(w * i / 5), y, 1, h, "rgba(5,5,18,.35)");

      /* SP 能量条 */
      var bx = right ? 184 : 50, by = 19, bw = 86;
      var spFull = f.sp >= 100;
      drawText("SP", right ? 286 : 34, 19, spFull && Math.floor(t * 9) % 2 === 0 ? "#ffffff" : "#ffcf5c", 1, right ? "right" : "left", null, "#05050f");
      px(ctx, bx - 1, by - 1, bw + 2, 5, "#05050f");
      px(ctx, bx, by, bw, 3, "#0d0c21");
      var sw = Math.round(bw * clamp(f.sp / 100, 0, 1));
      if (sw > 0) {
        var sc = spFull ? (Math.floor(t * 11) % 2 === 0 ? "#ffffff" : "#ffe071") : (p === 0 ? "#ffb23e" : "#9cff5e");
        var sx0 = right ? bx + bw - sw : bx;
        px(ctx, sx0, by, sw, 3, sc);
        px(ctx, right ? sx0 : sx0 + sw - 1, by, 1, 3, "#fffbe0");
      }
      for (i = 1; i < 4; i++) px(ctx, bx + Math.round(bw * i / 4), by, 1, 3, "rgba(5,5,18,.45)");

      /* 防御条 */
      px(ctx, bx - 1, by + 4, bw + 2, 4, "#05050f");
      px(ctx, bx, by + 5, bw, 2, "#0d0c21");
      var gg = clamp(f.guard / 100, 0, 1), ggw = Math.round(bw * gg);
      if (ggw > 0) {
        var gc = gg <= 0.3 ? "#ff6a5a" : "#8fb4ff";
        px(ctx, right ? bx + bw - ggw : bx, by + 5, ggw, 2, gc);
      }
    }
    /* 中央计时器 */
    px(ctx, 140, 3, 40, 25, "#05050f");
    px(ctx, 141, 4, 38, 23, "#6267b8");
    px(ctx, 142, 5, 36, 21, "#111027");
    var tl = Math.max(0, Math.ceil(game.timer));
    drawText((tl < 10 ? "0" : "") + tl, 160, 6, tl <= 10 ? "#ff7666" : "#ffffff", 2, "center", "#05050f");
    drawText("R" + game.round, 160, 20, "#ffcf5c", 1, "center", null, "#05050f");
  }

  function drawBanner() {
    var b = game.banner;
    if (!b) return;
    var p = b.t / b.dur;
    if (p >= 1) return;
    var a = p < 0.07 ? p / 0.07 : (p > 0.84 ? (1 - p) / 0.16 : 1);
    ctx.globalAlpha = 0.74 * a;
    px(ctx, 0, 57, VW, 46, "#050412");
    ctx.globalAlpha = Math.min(1, a + 0.1);
    px(ctx, 0, 57, VW, 1, b.color); px(ctx, 0, 102, VW, 1, b.color);
    ctx.globalAlpha = 0.78 * a;
    px(ctx, 0, 60, VW, 1, "#2b2950"); px(ctx, 0, 99, VW, 1, "#2b2950");
    ctx.globalAlpha = 1;
    var ty = 80 - Math.round(7 * b.scale / 2);
    drawText(b.text, 160, ty, b.color, b.scale, "center", "#050412");
  }

  function render() {
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, VW, VH);
    ctx.save();
    if (shake > 0.25) ctx.translate(Math.round((Math.random() * 2 - 1) * shake), Math.round((Math.random() * 2 - 1) * shake * 0.7));
    drawBackground(clock);
    if (fighters.length === 2) {
      var order = [0, 1];
      if (fighters[0].state === "special") order = [1, 0];
      for (var i = 0; i < 2; i++) drawFighter(fighters[order[i]], clock);
    }
    drawFx();
    ctx.restore();

    if (game.state !== "menu") drawHUD();
    drawBanner();
    if (flashScreen > 0.01) {
      ctx.globalAlpha = Math.min(0.86, flashScreen);
      ctx.fillStyle = "#fff6df"; ctx.fillRect(0, 0, VW, VH);
      ctx.globalAlpha = 1;
    }
  }

  /* ============================================================
   * 13. 菜单 / 结算 / 暂停 界面逻辑
   * ============================================================ */
  function updateRecords() {
    if (!recordsEl) return;
    recordsEl.innerHTML = "最高连胜 <b>" + profile.bestStreak + "</b> · 累计胜利 <b>" + profile.wins + "</b>";
  }
  function setSegActive(segId, attr, val) {
    var root = $(segId); if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll(".seg-btn"), function (b) {
      b.classList.toggle("active", b.getAttribute(attr) === val);
    });
  }
  function updateMechCards() {
    Array.prototype.forEach.call(document.querySelectorAll(".mech-card"), function (c) {
      var on = c.getAttribute("data-mech") === profile.mech;
      c.classList.toggle("active", on); c.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  function updatePickNote() {
    if (!pickNote) return;
    if (game.mode === "2p") {
      pickNote.textContent = "玩家1：" + MECHA[profile.mech].name + " · 玩家2：" + MECHA[otherMech(profile.mech)].name;
    } else {
      pickNote.textContent = "电脑会自动使用另一台机体：" + MECHA[otherMech(profile.mech)].name;
    }
  }
  function renderTips() {
    if (!tipsEl) return;
    var note = '<div class="tips" style="padding:0;border:0;background:none;margin:6px 0 0;line-height:1.65">' +
      '<span style="color:#ffcf5c;font-weight:800">状态条</span>：血条下方 <span style="color:#ffe071;font-weight:800">SP</span> 是必杀能量（满 100 可放必杀），最下方细条是<span style="color:#9fc2ff;font-weight:800">防御值</span>（格挡会消耗，归零会破防）。</div>';
    if (game.mode === "2p") {
      tipsEl.innerHTML =
        '<div class="goal">双人对战 · 同一键盘 · 三局两胜：先赢下 2 个回合的玩家获胜。</div>' +
        '<div class="row">' +
        '<span class="col"><span><span class="tag">玩家1 · ' + MECHA[profile.mech].en + '</span>　<span class="k">A</span><span class="k">D</span> 移动　<span class="k">W</span> 跳跃　<span class="k">F</span> 攻击　<span class="k">G</span> 防御　<span class="k">H</span> 必杀</span></span>' +
        '<span class="col"><span><span class="tag blue">玩家2 · ' + MECHA[otherMech(profile.mech)].en + '</span>　<span class="k">←</span><span class="k">→</span> 移动　<span class="k">↑</span> 跳跃　<span class="k">J</span> 攻击　<span class="k">K</span> 防御　<span class="k">L</span> 必杀</span></span>' +
        '</div>' + note +
        '<div style="color:#858bb9;font-size:11px;margin-top:3px">双人模式建议使用键盘；手机触屏按钮默认操控玩家1。</div>';
    } else {
      tipsEl.innerHTML =
        '<div class="goal">三局两胜 · 每回合 60 秒：打空对手血量，或时间结束时血量更高者赢下回合。</div>' +
        '<div class="row">' +
        '<span><span class="k">A</span><span class="k">D</span> / <span class="k">←</span><span class="k">→</span> 移动</span>' +
        '<span><span class="k">W</span> / <span class="k">↑</span> 跳跃（可二段跳）</span>' +
        '<span><span class="k">J</span> 攻击（连按三下出重击）</span>' +
        '<span><span class="k">K</span> 按住防御</span>' +
        '<span><span class="k">L</span> 必杀（SP 满）</span>' +
        '</div>' + note;
    }
  }
  function updateKeyHint() {
    if (!keyHint) return;
    if (game.mode === "2p") keyHint.innerHTML = "<b>P1</b> A/D 移动 · W 跳 · F 攻击 · G 防御 · H 必杀　｜　<b>P2</b> ←/→ 移动 · ↑ 跳 · J 攻击 · K 防御 · L 必杀　｜　<b>Esc</b> 暂停";
    else keyHint.innerHTML = "<b>A/D</b> 移动 · <b>W</b> 跳跃 · <b>J</b> 攻击 · <b>K</b> 防御 · <b>L</b> 必杀 · <b>Esc</b> 暂停";
  }
  function updateTouchHints() {
    var map = game.mode === "2p"
      ? { left: "A", right: "D", jump: "W", attack: "F", guard: "G", special: "H" }
      : { left: "A / ←", right: "D / →", jump: "W / ↑", attack: "J", guard: "K", special: "L" };
    Array.prototype.forEach.call(document.querySelectorAll(".tbtn"), function (b) {
      var s = b.querySelector("small"); if (s) s.textContent = map[b.getAttribute("data-act")] || "";
    });
  }
  function updateControlHints() { updateKeyHint(); updateTouchHints(); updateSpecialBtn(); }
  function buildKeyMapIfNeeded() { rebuildKeyMap(); }
  function updateSpecialBtn() {
    if (!specialBtn) return;
    var ready = fighters.length > 0 && fighters[0] && fighters[0].sp >= 100 && game.state === "fighting";
    specialBtn.classList.toggle("ready", !!ready);
  }

  function setMenuFighters() {
    if (!fighters.length) {
      fighters.push(makeFighter(0, profile.mech, 98, 1));
      fighters.push(makeFighter(1, otherMech(profile.mech), 222, -1));
    }
    resetFighter(fighters[0], 98, 1, profile.mech);
    resetFighter(fighters[1], 222, -1, otherMech(profile.mech));
    fighters[0].isAI = false; fighters[1].isAI = false;
    fighters[0].animT = 0.2; fighters[1].animT = 1.4;
    fighters[0].pose = computePose(fighters[0]); fighters[1].pose = computePose(fighters[1]);
    fighters[0].active = false; fighters[1].active = false;
  }

  function showMenu() {
    game.state = "menu"; game.paused = false; game.quizPaused = false; game.resultShown = false;
    game.banner = null; hitstop = 0; slowmo = 0; shake = 0; flashScreen = 0;
    particles.length = 0; rings.length = 0; floaters.length = 0;
    overlayEl.classList.remove("hidden");
    menuCard.classList.remove("hidden"); resultCard.classList.add("hidden");
    pauseLayer.classList.add("hidden");
    pauseBtn.classList.add("hidden"); touchEl.classList.add("hidden");
    clearInputs(); Sound.stopBgm();
    setMenuFighters();
    updateRecords(); renderTips(); updateKeyHint(); updateSpecialBtn();
  }

  function showResult() {
    game.resultShown = true;
    var w = game.matchWinner, p1 = fighters[0], p2 = fighters[1];
    var title, sub, cls = "", emblem = "WIN", eyebrow;
    if (game.mode === "cpu") {
      if (w === 0) {
        cls = ""; title = "胜利！"; emblem = "WIN"; eyebrow = "VICTORY // CPU BATTLE";
        sub = "你操控的「" + p1.mech.name + "」赢下了这场钢铁对决！当前连胜 " + profile.streak + " 场。";
      } else {
        cls = "lose"; title = "败北"; emblem = "KO"; eyebrow = "DEFEAT // CPU BATTLE";
        sub = "电脑的「" + p2.mech.name + "」更胜一筹。连胜已重置，调整战术再来一局！";
      }
    } else {
      cls = ""; title = "玩家" + (w + 1) + " 获胜！"; emblem = "WIN"; eyebrow = "VICTORY // 2P BATTLE";
      sub = "「" + p1.mech.name + "」与「" + p2.mech.name + "」的激烈对决，玩家" + (w + 1) + " 笑到了最后！";
    }
    resultCard.className = "card result-card " + cls;
    var re = $("resEyebrow"); if (re) re.textContent = eyebrow;
    var em = $("resEmblem"); if (em) em.textContent = emblem;
    var rt = $("resTitle"); if (rt) rt.textContent = title;
    var rs = $("resSub"); if (rs) rs.textContent = sub;
    var nl = $("resNameL"); if (nl) nl.textContent = p1.mech.name;
    var nr = $("resNameR"); if (nr) nr.textContent = p2.mech.name;
    var wl = $("resWinsL"); if (wl) wl.textContent = game.wins[0];
    var wr = $("resWinsR"); if (wr) wr.textContent = game.wins[1];
    var statsEl = $("resStats");
    if (statsEl) {
      var rows = [
        ["对战用时", game.stats.time.toFixed(1) + "s"],
        ["最高连击", game.stats.maxCombo + " HIT"],
        ["必杀发动", game.stats.specials + " 次"],
        ["最高连胜", profile.bestStreak + " 场"]
      ];
      statsEl.innerHTML = rows.map(function (r) { return '<div class="res-stat"><i>' + r[0] + '</i><b>' + r[1] + "</b></div>"; }).join("");
    }
    overlayEl.classList.remove("hidden");
    menuCard.classList.add("hidden"); resultCard.classList.remove("hidden");
    pauseBtn.classList.add("hidden"); touchEl.classList.add("hidden");
    clearInputs();
  }

  function setPaused(v) {
    if (game.state === "menu" || game.state === "matchover") v = false;
    if (game.paused === v) return;
    game.paused = v;
    pauseLayer.classList.toggle("hidden", !v);
    clearInputs();
    if (v) Sound.stopBgm();
    else { lastT = performance.now(); if (game.state === "fighting") Sound.startBgm(); }
  }
  function togglePause() {
    if (game.quizPaused) return;
    if (game.state !== "fighting" && game.state !== "intro" && game.state !== "roundover") return;
    setPaused(!game.paused);
  }

  function selectMode(mode) {
    if (mode !== "cpu" && mode !== "2p") return;
    game.mode = mode; profile.mode = mode; persist();
    setSegActive("modeSeg", "data-mode", mode);
    diffField.classList.toggle("hidden", mode !== "cpu");
    rebuildKeyMap(); updateMechCards(); updatePickNote(); renderTips(); updateKeyHint(); updateTouchHints();
    if (game.state === "menu") setMenuFighters();
    Sound.sfx("select");
  }
  function selectDifficulty(diff) {
    if (diff !== "normal" && diff !== "hard") return;
    game.difficulty = diff; profile.difficulty = diff; persist();
    setSegActive("diffSeg", "data-diff", diff);
    Sound.sfx("ui");
  }
  function selectMech(id) {
    if (!MECHA[id]) return;
    profile.mech = id; game.mechId = id; persist();
    updateMechCards(); updatePickNote();
    if (game.mode === "cpu") renderTips(); else renderTips();
    if (game.state === "menu") setMenuFighters();
    Sound.sfx("select");
  }

  function initQuiz() {
    if (!window.GameQuiz) return;
    GameQuiz.init({
      interval: 180, speech: true,
      isPlaying: function () { return game.state === "fighting" && !game.paused; },
      onOpen: function () { game.quizPaused = true; clearInputs(); Sound.stopBgm(); },
      onClose: function () { game.quizPaused = false; lastT = performance.now(); if (game.state === "fighting" && !game.paused) Sound.startBgm(); },
      onReward: function () {
        var f = fighters[0];
        if (f && game.state === "fighting") {
          f.hp = Math.min(f.maxHp, f.hp + 12); f.sp = Math.min(100, f.sp + 20);
          addFloat(f.x, FLOOR - f.z - 60, "+12 HP", "#b8ff7c", 1.1, 1);
          Sound.sfx("select");
        }
      }
    });
  }

  /* ============================================================
   * 14. 事件绑定、初始化与主循环
   * ============================================================ */
  function bindUI() {
    Array.prototype.forEach.call(document.querySelectorAll("#modeSeg .seg-btn"), function (b) {
      b.addEventListener("click", function () { selectMode(b.getAttribute("data-mode")); });
    });
    Array.prototype.forEach.call(document.querySelectorAll("#diffSeg .seg-btn"), function (b) {
      b.addEventListener("click", function () { selectDifficulty(b.getAttribute("data-diff")); });
    });
    Array.prototype.forEach.call(document.querySelectorAll(".mech-card"), function (c) {
      c.addEventListener("click", function () { selectMech(c.getAttribute("data-mech")); });
    });
    soundBtn.addEventListener("click", function () {
      Sound.ensure(); Sound.toggle(); if (!Sound.isMuted()) Sound.sfx("ui");
    });
    pauseBtn.addEventListener("click", togglePause);
    $("startBtn").addEventListener("click", function () { Sound.ensure(); Sound.sfx("select"); startMatch(); });
    $("againBtn").addEventListener("click", function () { Sound.ensure(); Sound.sfx("select"); startMatch(); });
    $("backBtn").addEventListener("click", function () { Sound.sfx("ui"); showMenu(); });
    $("resumeBtn").addEventListener("click", function () { Sound.sfx("ui"); setPaused(false); });
    $("restartBtn").addEventListener("click", function () { Sound.sfx("select"); setPaused(false); startMatch(); });
    $("quitBtn").addEventListener("click", function () { Sound.sfx("ui"); setPaused(false); showMenu(); });
    window.addEventListener("pointerdown", function () { Sound.ensure(); }, { passive: true });
  }

  function loop(now) {
    requestAnimationFrame(loop);
    var rdt = (now - lastT) / 1000;
    lastT = now;
    if (!isFinite(rdt) || rdt < 0) rdt = 0;
    rdt = Math.min(rdt, 0.05);
    if (!game.paused && !game.quizPaused) step(rdt);
    updateSpecialBtn();
    render();
  }

  function init() {
    buildBackground();
    fighters = [makeFighter(0, profile.mech, 98, 1), makeFighter(1, otherMech(profile.mech), 222, -1)];
    game.mode = profile.mode; game.difficulty = profile.difficulty; game.mechId = profile.mech;
    setSegActive("modeSeg", "data-mode", game.mode);
    setSegActive("diffSeg", "data-diff", game.difficulty);
    diffField.classList.toggle("hidden", game.mode !== "cpu");
    updateMechCards();
    soundBtn.classList.toggle("muted", Sound.isMuted());
    renderPortrait($("portrait-blaze"), "blaze", 1);
    renderPortrait($("portrait-volt"), "volt", -1);
    rebuildKeyMap();
    bindUI();
    initQuiz();
    showMenu();
    updatePickNote();
    lastT = performance.now();
    requestAnimationFrame(loop);
  }

  init();
})();
