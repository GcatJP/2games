/* ============================================================
   battle.js  -  shared study + boss-battle engine
   Used by every Adventure Island unit page.
   Each unitN.html only supplies its own data via Battle.start({...}).
   Needs: battle.css, review.js (same folder as the unit pages)
   ============================================================ */
const Battle = (() => {
  /* ---------------- defaults (override any of these in a unit) ---------------- */
  const DEFAULTS = {
    imgPath: "../images/", // where the pictures live
    monsterPrefix: "1mon", // monster files: <prefix>1.png ... <prefix>4.png
    hearts: 5,
    hitsPerRound: 8,
    requireAllTaps: true, // study page: tap every card before Battle unlocks
    optionCount: 4, // answer choices per question
    bossName: "ジャングル モンスター",
    rounds: [
      ["vocab"],
      ["sentence", "sentence", "truefalse"],
      ["vocab", "sentence", "listen", "truefalse"],
    ],
    story: {},
    study: {},
    patterns: [],
  };

  const HERO_A = "kh1"; // Kevin
  const HERO_B = "sh1"; // Sami
  const HIT_WORDS = ["POW!", "BAM!", "WHAM!", "ZAP!", "BOOM!", "SMASH!"];
  const PRAISE = ["Great!", "Awesome!", "Super!", "Nice hit!", "Fantastic!", "Wow!"];
  const MUSIC_BPM = [140, 150, 162];

  const DEFAULT_STORY = [
    "ケビンと サミは ぼうけんじまの ジャングルで まいごに なっちゃった！",
    "おおきな モンスターが みちを ふさいでいるよ…！",
    "ふたりは あなたの たすけが ひつよう です。",
    "あたらしい えいごを おぼえて、モンスターと たたかえるかな？",
  ];
  const MANNER_NOTE =
    "じゅんびは いいかな？ おうちで あそぶ ときは、マナーモードを オフに して、おとを だしてね！ 🔊";

  let cfg = null;
  let app = null;
  let state = {};
  let studied = new Set();

  /* ---------------- helpers ---------------- */
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const sample = (arr, n) => shuffle(arr).slice(0, n);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const esc = (s) =>
    String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const labelOf = (it) => it.label ?? it.word ?? it.en ?? "";
  const idOf = (it) => it.id ?? labelOf(it);

  function renderItem(it) {
    if (it.emoji) return `<span class="cat-emoji">${it.emoji}</span>`;
    if (it.hex) return `<span class="color-swatch" style="background:${it.hex}"></span>`;
    if (it.text) return `<span class="text-tile">${it.text}</span>`;
    if (it.key)
      return `<img src="${cfg.imgPath}${it.key}.png" alt="${esc(it.key)}" onerror="this.style.visibility='hidden'" />`;
    return "";
  }
  const iconOf = (p, it) => (p.icon ? p.icon(it) : renderItem(it));
  const sayOf = (p, it) => (p.say ? p.say(it) : labelOf(it));

  function monSrc(n) {
    return `${cfg.imgPath}${cfg.monsterPrefix}${n}.png`;
  }
  function monImgTag(n, id) {
    return `<img ${id ? `id="${id}"` : ""} src="${monSrc(n)}" alt="monster" onerror="this.outerHTML='<div style=&quot;font-size:7rem&quot;>👾</div>'" />`;
  }
  function heroImg(name) {
    return `<img src="${cfg.imgPath}${name}.png" alt="" onerror="this.style.display='none'" />`;
  }
  function restartAnim(el, cls) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  function speakText(text) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-US";
    utter.rate = 0.85;
    window.speechSynthesis.speak(utter);
  }
  function speakPattern(el) {
    const lines = [...el.querySelectorAll(".line")].map((line) => {
      const clone = line.cloneNode(true);
      clone.querySelector(".jp-sub")?.remove();
      return clone.textContent.trim();
    });
    speakText(lines.join(". "));
  }

  /* ---------------- sound effects ---------------- */
  let audioCtx = null;
  function getCtx() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    return audioCtx;
  }
  function playTone(freq, startTime, duration, gainPeak, type = "triangle") {
    const ctx = getCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    osc.connect(gain);
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(0, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
  function playSweep(from, to, duration, gainPeak, type = "square") {
    const ctx = getCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, now);
    osc.frequency.exponentialRampToValueAtTime(to, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }
  function playGemSound() {
    const now = getCtx().currentTime;
    playTone(880, now, 0.15, 0.18);
    playTone(1318.5, now + 0.07, 0.2, 0.18);
  }
  function playHitSound() {
    const now = getCtx().currentTime;
    playSweep(520, 70, 0.25, 0.25, "square");
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, now + 0.05 + i * 0.07, 0.2, 0.14));
  }
  function playRoarSound() {
    playSweep(170, 45, 0.55, 0.28, "sawtooth");
    const now = getCtx().currentTime;
    playTone(196, now, 0.18, 0.1);
    playTone(155, now + 0.08, 0.2, 0.1);
  }
  function playRoundClearSound() {
    const now = getCtx().currentTime;
    [523.25, 659.25, 783.99, 659.25, 783.99, 1046.5].forEach((f, i) =>
      playTone(f, now + i * 0.11, 0.25, 0.2),
    );
  }
  function playFightSound() {
    const now = getCtx().currentTime;
    playTone(392, now, 0.15, 0.2, "square");
    playTone(392, now + 0.16, 0.15, 0.2, "square");
    playTone(587.33, now + 0.32, 0.35, 0.22, "square");
  }
  function playWinFanfare() {
    const now = getCtx().currentTime;
    const notes = [523.25, 523.25, 659.25, 783.99, 1046.5, 1318.51, 1046.5, 1318.51, 1567.98];
    const times = [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1.0, 1.15, 1.35];
    notes.forEach((f, i) => playTone(f, now + times[i], 0.35, 0.22));
  }
  function playGameOverSound() {
    const now = getCtx().currentTime;
    [392, 349.23, 329.63, 261.63].forEach((f, i) => playTone(f, now + i * 0.2, 0.3, 0.16));
  }

  /* ---------------- background music ---------------- */
  const Music = (() => {
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const STEPS = 32;
    const VOL = 0.6;
    const TRACKS = {
      story: {
        bpm: 108,
        roots: [45, 45, 41, 40],
        chords: [[57, 60, 64], [57, 60, 64], [53, 57, 60], [52, 56, 59]],
        bassType: "sawtooth",
        leadType: "triangle",
        leadEvery: 2,
        drums: "sparse",
      },
      battle: {
        bpm: 140,
        roots: [45, 41, 43, 40],
        chords: [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 56, 59]],
        bassType: "square",
        leadType: "square",
        leadEvery: 1,
        drums: "full",
      },
    };
    let master = null, timer = null, step = 0, nextTime = 0;
    let cur = null, key = null, wanted = null, muted = false, noiseBuf = null;

    function out() {
      const ctx = getCtx();
      if (!master) {
        master = ctx.createGain();
        master.gain.value = muted ? 0 : VOL;
        master.connect(ctx.destination);
      }
      return master;
    }
    function note(freq, t, dur, vol, type) {
      const ctx = getCtx();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      osc.connect(g);
      g.connect(out());
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
    function kick(t, vol) {
      const ctx = getCtx();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(150, t);
      osc.frequency.exponentialRampToValueAtTime(45, t + 0.15);
      osc.connect(g);
      g.connect(out());
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.start(t);
      osc.stop(t + 0.22);
    }
    function noiseHit(t, dur, vol, hp) {
      const ctx = getCtx();
      if (!noiseBuf) {
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      const src = ctx.createBufferSource();
      const f = ctx.createBiquadFilter();
      const g = ctx.createGain();
      src.buffer = noiseBuf;
      f.type = "highpass";
      f.frequency.value = hp;
      src.connect(f);
      f.connect(g);
      g.connect(out());
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.start(t);
      src.stop(t + dur + 0.02);
    }

    const ARP = [0, 1, 2, 1, 0, 1, 2, 2];
    function playStep(s, t) {
      const bar = Math.floor(s / 8);
      const p = s % 8;
      const beat = 60 / cur.bpm / 2;
      const root = cur.roots[bar];
      const chord = cur.chords[bar];
      if (cur.drums === "full") {
        const hi = p === 3 || p === 6 ? 12 : 0;
        note(mtof(root + hi), t, beat * 0.9, 0.16, cur.bassType);
        if (p === 0 || p === 4) kick(t, 0.35);
        if (p === 2 || p === 6) noiseHit(t, 0.1, 0.12, 1500);
        noiseHit(t, 0.04, 0.035, 7000);
      } else {
        if (p % 2 === 0) note(mtof(root), t, beat * 1.8, 0.13, cur.bassType);
        if (p === 0 && bar % 2 === 0) kick(t, 0.3);
      }
      if (p % cur.leadEvery === 0) {
        const oct = cur.drums === "full" && bar >= 2 ? 24 : 12;
        note(mtof(chord[ARP[p]] + oct), t, beat * 0.8, 0.07, cur.leadType);
      }
    }
    function tick() {
      if (!cur) return;
      const ctx = getCtx();
      while (nextTime < ctx.currentTime + 0.2) {
        playStep(step, nextTime);
        nextTime += 60 / cur.bpm / 2;
        step = (step + 1) % STEPS;
      }
    }
    function begin(req) {
      const k = req.name + ":" + (req.bpm || "");
      if (key === k && timer) return;
      clearInterval(timer);
      cur = { ...TRACKS[req.name] };
      if (req.bpm) cur.bpm = req.bpm;
      key = k;
      step = 0;
      nextTime = getCtx().currentTime + 0.5; // lets the fight sting play first
      timer = setInterval(tick, 50);
    }
    function tryStart() {
      if (!wanted) return;
      if (getCtx().state !== "running") return;
      begin(wanted);
    }
    function play(name, bpm) {
      wanted = { name, bpm };
      getCtx().resume().then(tryStart).catch(() => {});
    }
    function stop() {
      clearInterval(timer);
      timer = null;
      cur = null;
      key = null;
      wanted = null;
    }

    /* browsers block sound until the first tap: start the waiting track then */
    ["pointerdown", "touchstart", "keydown"].forEach((ev) =>
      document.addEventListener(ev, () => getCtx().resume().then(tryStart).catch(() => {}), { passive: true }),
    );
    document.addEventListener("visibilitychange", () => {
      if (!audioCtx) return;
      document.hidden ? audioCtx.suspend() : audioCtx.resume();
    });

    /* mute button (music only, sound effects stay on) */
    function addMuteButton() {
      if (document.getElementById("musicToggle")) return;
      const mb = document.createElement("button");
      mb.id = "musicToggle";
      mb.textContent = "🎵";
      mb.setAttribute("aria-label", "Music on/off");
      mb.style.cssText =
        "position:fixed;top:16px;right:16px;z-index:10;font-size:1.1rem;background:#ffd600;border:3px solid #333;border-radius:999px;padding:6px 12px;box-shadow:0 3px 0 #333;cursor:pointer;";
      mb.onclick = () => {
        muted = !muted;
        if (master) master.gain.value = muted ? 0 : VOL;
        mb.textContent = muted ? "🔇" : "🎵";
      };
      document.body.appendChild(mb);
    }

    return { play, stop, addMuteButton };
  })();

  /* ---------------- state ---------------- */
  function resetAll() {
    Review.reset();
    studied = new Set();
    state = {
      screen: "story",
      round: 0,
      hits: 0,
      hearts: cfg.hearts,
      wrongTotal: 0,
      lastId: null,
    };
  }

  function render() {
    if (state.screen === "story") return renderStory();
    if (state.screen === "study") return renderStudy();
    if (state.screen === "victory") return renderVictory();
  }

  /* ---------------- 1. story screen ---------------- */
  function renderStory() {
    Music.play("story");
    const lines = cfg.story.lines || DEFAULT_STORY;
    const ps = lines
      .map((t, i) => {
        const hot = i === lines.length - 1 ? ' class="hot"' : "";
        return `<p${hot} style="animation-delay:${(0.3 + i).toFixed(1)}s">${t}</p>`;
      })
      .join("");
    const noteDelay = (0.3 + lines.length).toFixed(1);
    const btnDelay = (1.3 + lines.length).toFixed(1);

    app.innerHTML = `
      <div class="story">
        <span class="leaf" style="top:8px;left:6px">🌴</span>
        <span class="leaf" style="top:6px;right:8px;animation-delay:.8s">🌿</span>
        <span class="leaf" style="top:150px;left:-4px;animation-delay:1.4s">🍃</span>
        <span class="leaf" style="top:140px;right:-2px;animation-delay:.4s">🌴</span>

        <div class="story-title">Adventure Island 🌴</div>
        ${monImgTag(1).replace("<img ", '<img class="shadow-monster" ')}
        <div class="story-heroes">${heroImg(HERO_A)}${heroImg(HERO_B)}</div>

        <div class="dialogue">
          ${ps}
          <p class="note" style="animation-delay:${noteDelay}s">${MANNER_NOTE}</p>
        </div>

        <div class="btn-row" style="animation-delay:${btnDelay}s">
          <button class="btn btn-primary btn-big" id="acceptBtn">
            Challenge Accepted!
            <small>ちょうせん する！</small>
          </button>
        </div>
      </div>
    `;
    document.getElementById("acceptBtn").onclick = () => {
      Music.stop();
      playFightSound();
      state.screen = "study";
      render();
    };
  }

  /* ---------------- 2. study screen ---------------- */
  function renderStudy() {
    const st = cfg.study;
    const cards = st.cards || [];
    const rows = st.rows || [];

    const gemIds = new Set();
    const cardHtml = cards
      .map((item) => {
        const gid = "c:" + idOf(item);
        gemIds.add(gid);
        const say = st.cardSay ? st.cardSay(item) : item.say ?? labelOf(item);
        return `
          <div class="vocab-card" data-gem="${esc(gid)}" data-say="${esc(say)}">
            <span class="star">⭐</span>
            <div class="icon-box">${renderItem(item)}</div>
            <div class="label"><div class="en-word">${labelOf(item)}</div></div>
          </div>`;
      })
      .join("");

    const rowHtml = rows
      .map((r, i) => {
        const gid = "r:" + i;
        gemIds.add(gid);
        const say = r.say ?? r.en.replace(/→/g, ". ").replace(/\//g, ". ");
        return `
          <div class="review-row" data-gem="${gid}" data-say="${esc(say)}">
            <span class="star">⭐</span>
            <span class="review-unit">${r.unit || ""}</span>
            <span class="review-en">${r.en}</span>
          </div>`;
      })
      .join("");

    const total = gemIds.size;
    const pat = st.pattern;
    const patHtml = pat
      ? `
        <div class="pattern-box" id="patternBox">
          <span class="star">⭐</span>
          <p class="jp" style="margin-bottom:10px;">🔮 ${pat.introHtml || "まほうの ことば！ モンスターの しつもんに こたえよう。"}</p>
          ${pat.lines
            .map((l) => `<div class="line">${l.en}<span class="jp-sub">→ ${l.jp}</span></div>`)
            .join("")}
        </div>`
      : "";

    app.innerHTML = `
      <h2 class="section-title">${st.heading || "まほうの ジェムを あつめよう！"}</h2>

      <div class="help-bubble">
        ${heroImg(HERO_A)}
        <div class="txt"><span class="en">Help us!</span><br>モンスターを たおす ために、${st.topicHtml || "えいご"} を おぼえて！</div>
        ${heroImg(HERO_B)}
      </div>

      ${st.introHtml || ""}
      ${st.beforeHtml || ""}

      <p class="jp">
        ${rows.length && !cards.length ? "ぎょうを" : "カードを"} タップして、おとを きこう。<br>
        ぜんぶ タップすると バトルが はじまるよ！
      </p>

      <div class="gem-counter" id="gemCounter"></div>
      <div class="gem-bar"><div id="gemFill"></div></div>

      ${cards.length ? `<div class="vocab-grid">${cardHtml}</div>` : ""}
      ${rows.length ? `<div class="review-list">${rowHtml}</div>` : ""}
      ${st.afterHtml || ""}
      ${patHtml}

      <div class="btn-row">
        <button class="btn btn-primary btn-big" id="battleBtn">⚔️ Battle!</button>
      </div>
    `;

    const battleBtn = document.getElementById("battleBtn");

    function updateGems() {
      const n = [...studied].filter((id) => gemIds.has(id)).length;
      document.getElementById("gemCounter").textContent = `💎 ${n} / ${total}`;
      document.getElementById("gemFill").style.width = total ? `${(n / total) * 100}%` : "100%";
      const ready = !cfg.requireAllTaps || n >= total;
      battleBtn.disabled = !ready;
      battleBtn.classList.toggle("btn-big", ready);
      battleBtn.innerHTML = ready
        ? `⚔️ Battle Start!<small>たたかいへ！</small>`
        : `Battle<small>ぜんぶ タップしてね</small>`;
    }
    updateGems();

    app.querySelectorAll("[data-gem]").forEach((el) => {
      const gid = el.dataset.gem;
      if (studied.has(gid)) el.classList.add("got");
      el.addEventListener("click", () => {
        speakText(el.dataset.say);
        if (!studied.has(gid)) {
          studied.add(gid);
          el.classList.add("got");
          playGemSound();
          updateGems();
        }
      });
    });

    const patternBox = document.getElementById("patternBox");
    if (patternBox) {
      if (studied.has("__spell")) patternBox.classList.add("got");
      patternBox.addEventListener("click", () => {
        speakPattern(patternBox);
        if (!studied.has("__spell")) {
          studied.add("__spell");
          patternBox.classList.add("got");
          playGemSound();
        }
      });
    }

    if (st.onMount) st.onMount(app);

    battleBtn.onclick = () => {
      if (battleBtn.disabled) return;
      state.wrongTotal = 0;
      startRound(0);
    };
  }

  /* ---------------- 3. battle ---------------- */
  function startRound(r) {
    state.screen = "battle";
    state.round = r;
    state.hits = 0;
    state.hearts = cfg.hearts;
    state.lastId = null;
    Music.play("battle", MUSIC_BPM[r] || 162);
    renderBattle();
    playFightSound();
    nextQuestion();
  }

  function heartsHtml() {
    let h = "";
    for (let i = 0; i < cfg.hearts; i++) {
      h += `<span class="heart ${i < state.hearts ? "" : "lost"}">${i < state.hearts ? "❤️" : "🖤"}</span>`;
    }
    return h;
  }

  function renderBattle() {
    app.innerHTML = `
      <div class="hud">
        <span class="round-tag">ROUND ${state.round + 1} / ${cfg.rounds.length}</span>
        <span class="hearts" id="hearts">${heartsHtml()}</span>
      </div>

      <div class="arena" id="arena">
        <span class="deco" style="top:50px;left:6px">🌴</span>
        <span class="deco" style="top:50px;right:6px">🌴</span>
        <div class="boss-name">👹 ${cfg.bossName}</div>
        <div class="hp-wrap">
          <span class="hp-label">HP</span>
          <div class="hp-bar" style="--seg:${100 / cfg.hitsPerRound}%"><div class="hp-fill" id="hpFill"></div></div>
        </div>
        <div class="hit-count" id="hitCount"></div>

        <div class="mon-stage">
          <div class="mon-bob">
            <div class="mon-act" id="monAct">${monImgTag(state.round + 1, "monImg")}</div>
          </div>
          <div class="burst" id="burst"></div>
        </div>

        <div class="heroes" id="heroes">${heroImg(HERO_A)}${heroImg(HERO_B)}</div>
        <div class="red-flash" id="redFlash"></div>
        <div class="banner" id="banner">ROUND ${state.round + 1}<br>FIGHT!</div>
      </div>

      <div id="qPanel"></div>
    `;
    updateHud();
    setTimeout(() => document.getElementById("banner")?.remove(), 1650);
  }

  function updateHud() {
    const pct = ((cfg.hitsPerRound - state.hits) / cfg.hitsPerRound) * 100;
    const fill = document.getElementById("hpFill");
    if (fill) {
      fill.style.width = pct + "%";
      fill.className = "hp-fill" + (pct <= 25 ? " low" : pct <= 60 ? " mid" : "");
    }
    const hc = document.getElementById("hitCount");
    if (hc) hc.textContent = `⚔️ ${state.hits} / ${cfg.hitsPerRound}`;
    const hearts = document.getElementById("hearts");
    if (hearts) hearts.innerHTML = heartsHtml();
    const img = document.getElementById("monImg");
    if (img) {
      const k = state.hits;
      img.style.filter = `saturate(${1 - k * 0.05}) brightness(${1 - k * 0.025}) drop-shadow(0 6px 4px rgba(0,0,0,.35))`;
    }
  }

  /* ---- question generation ---- */
  function allowedTypes(p) {
    if (p.types) return p.types;
    const t = ["vocab", "word2pic", "listen"];
    if (p.sentence) t.push("sentence", "truefalse");
    return t;
  }

  function makeQuestion() {
    const pattern = pick(cfg.patterns);
    const avail = allowedTypes(pattern);
    let types = cfg.rounds[state.round].filter((t) => avail.includes(t));
    if (!types.length) types = avail;
    const type = pick(types);

    const pool = pattern.items.filter((x) => idOf(x) !== state.lastId);
    const item = pick(pool.length ? pool : pattern.items);
    state.lastId = idOf(item);

    const count = Math.min(pattern.optionCount || cfg.optionCount, pattern.items.length);
    const others = sample(pattern.items.filter((x) => idOf(x) !== idOf(item)), count - 1);
    const options = shuffle([item, ...others]);

    const q = { type, pattern, item, options };
    if (type === "truefalse") {
      const isTrue = Math.random() < 0.5;
      q.answerIsYes = isTrue;
      q.statementItem = isTrue
        ? item
        : pick(pattern.items.filter((x) => idOf(x) !== idOf(item)));
    }
    return q;
  }

  function textOptions(q, textFn) {
    const texts = q.options.map(textFn);
    const cls = Math.max(...texts.map((t) => t.length)) > 16 ? "options single" : "options words";
    const btns = q.options
      .map(
        (o, i) =>
          `<button class="opt-btn" data-correct="${idOf(o) === idOf(q.item)}">${esc(texts[i])}</button>`,
      )
      .join("");
    return `<div class="${cls}">${btns}</div>`;
  }

  function picOptions(q) {
    const btns = q.options
      .map(
        (o) =>
          `<button class="opt-btn pic" data-correct="${idOf(o) === idOf(q.item)}">${iconOf(q.pattern, o)}<span class="sr">${esc(labelOf(o))}</span></button>`,
      )
      .join("");
    return `<div class="options">${btns}</div>`;
  }

  function nextQuestion() {
    const q = makeQuestion();
    const p = q.pattern;
    const panel = document.getElementById("qPanel");
    const prompt = p.prompt
      ? `<p class="question-en">${esc(p.prompt)}
           <button class="speak-btn" data-say="${esc(p.prompt)}" aria-label="Listen">🔊</button></p>`
      : "";
    let html = "";

    if (q.type === "vocab") {
      html = `
        <div class="quiz-icon">${iconOf(p, q.item)}</div>
        <p class="question-jp">ただしい ことばを えらぼう！</p>
        ${prompt}
        ${textOptions(q, (o) => labelOf(o))}`;
    } else if (q.type === "sentence") {
      html = `
        <div class="quiz-icon">${iconOf(p, q.item)}</div>
        <p class="question-jp ${p.prompt ? "" : "spaced"}">ただしい こたえを えらぼう！</p>
        ${prompt}
        ${textOptions(q, (o) => p.sentence(o))}`;
    } else if (q.type === "truefalse") {
      const stmt = p.sentence(q.statementItem);
      html = `
        <div class="quiz-icon">${iconOf(p, q.item)}</div>
        <p class="question-jp">この ぶんは ただしい？</p>
        <p class="question-en phrase-q">${esc(stmt)}
          <button class="speak-btn" data-say="${esc(stmt)}" aria-label="Listen">🔊</button></p>
        <div class="options">
          <button class="opt-btn" data-correct="${q.answerIsYes === true}">Yes</button>
          <button class="opt-btn" data-correct="${q.answerIsYes === false}">No</button>
        </div>`;
    } else if (q.type === "listen") {
      html = `
        <p class="question-jp">きいて、えらぼう！</p>
        <button class="speak-btn big" data-say="${esc(sayOf(p, q.item))}" aria-label="Listen">🔊</button>
        <p class="question-en" style="font-size:1.1rem;margin-bottom:12px;">Listen! Tap the right picture.</p>
        ${picOptions(q)}`;
    } else {
      /* word2pic: read the word, pick the picture */
      html = `
        <p class="question-jp">ことばを よんで、えを えらぼう！</p>
        <p class="word-big">${esc(labelOf(q.item))}
          <button class="speak-btn" style="display:inline-flex;vertical-align:middle;" data-say="${esc(sayOf(p, q.item))}" aria-label="Listen">🔊</button></p>
        ${picOptions(q)}`;
    }

    panel.innerHTML = html + `<div class="feedback" id="feedback"></div>`;

    panel.querySelectorAll(".opt-btn").forEach((b) => {
      b.onclick = () => onAnswer(b);
    });
    panel.querySelectorAll(".speak-btn").forEach((b) => {
      b.onclick = () => speakText(b.dataset.say);
    });
    if (q.type === "listen" || q.type === "word2pic") setTimeout(() => speakText(sayOf(p, q.item)), 250);
  }

  function onAnswer(btn) {
    const panel = document.getElementById("qPanel");
    const btns = [...panel.querySelectorAll(".opt-btn")];
    const correctBtn = btns.find((b) => b.dataset.correct === "true");
    const isCorrect = btn.dataset.correct === "true";
    const feedback = document.getElementById("feedback");

    btns.forEach((b) => {
      b.disabled = true;
      b.onclick = null;
    });
    correctBtn.classList.add("correct");

    if (isCorrect) {
      state.hits++;
      playHitSound();
      feedback.textContent = pick(PRAISE);
      feedback.className = "feedback good";
      hitMonster();
      updateHud();
      setTimeout(() => {
        if (state.hits >= cfg.hitsPerRound) roundWon();
        else nextQuestion();
      }, 1000);
    } else {
      btn.classList.add("wrong");
      try {
        Review.recordWrong(btn, "Round " + (state.round + 1));
      } catch (e) {}
      state.wrongTotal++;
      state.hearts--;
      playRoarSound();
      monsterAttack();
      updateHud();
      if (state.hearts <= 0) {
        feedback.textContent = "Oh no!";
        feedback.className = "feedback bad";
        setTimeout(showGameOver, 1200);
      } else {
        feedback.textContent = "Oh no! みどりの ボタンを タップ！";
        feedback.className = "feedback bad";
        correctBtn.disabled = false;
        correctBtn.classList.add("tap-me");
        correctBtn.onclick = () => nextQuestion();
      }
    }
  }

  /* ---- effects ---- */
  function hitMonster() {
    const burst = document.getElementById("burst");
    restartAnim(document.getElementById("monAct"), "hit");
    if (burst) {
      burst.textContent = pick(HIT_WORDS);
      restartAnim(burst, "go");
    }
    restartAnim(document.getElementById("heroes"), "cheer");
  }

  function monsterAttack() {
    restartAnim(document.getElementById("monAct"), "lunge");
    restartAnim(document.getElementById("arena"), "shake");
    restartAnim(document.getElementById("redFlash"), "go");
    restartAnim(document.getElementById("heroes"), "hurt");
    const hearts = document.getElementById("hearts");
    if (hearts) {
      const el = hearts.children[state.hearts]; // the heart that just broke
      if (el) restartAnim(el, "pop");
    }
  }

  function swapMonster(n) {
    const act = document.getElementById("monAct");
    act.innerHTML = monImgTag(n, "monImg");
    restartAnim(act, "popin");
  }

  /* ---- round / game flow ---- */
  function roundWon() {
    Music.stop();
    const panel = document.getElementById("qPanel");
    const isFinal = state.round >= cfg.rounds.length - 1;

    if (!isFinal) {
      playRoundClearSound();
      swapMonster(state.round + 2);
      panel.innerHTML = `
        <div class="result-panel">
          <div class="big">ROUND ${state.round + 1} CLEAR! ⭐</div>
          <p class="jp center-text" style="margin-bottom:8px;">
            モンスターが よろよろ している…！<br>
            でも まだ たおれて いないよ。つぎも がんばろう！
          </p>
          <div class="btn-row" style="margin-top:6px;">
            <button class="btn btn-primary btn-big" id="nextRoundBtn">
              Round ${state.round + 2}！<small>つぎの ラウンドへ</small>
            </button>
          </div>
        </div>`;
      document.getElementById("nextRoundBtn").onclick = () => startRound(state.round + 1);
    } else {
      playWinFanfare();
      swapMonster(cfg.rounds.length + 1);
      document.getElementById("hitCount").textContent = "💥 K.O.!";
      launchConfetti(30);
      panel.innerHTML = `
        <div class="result-panel">
          <div class="big">YOU WIN! 🎉</div>
          <p class="jp center-text" style="margin-bottom:8px;">モンスターを たおした！やったね！</p>
          <div class="btn-row" style="margin-top:6px;">
            <button class="btn btn-primary btn-big" id="winBtn">Next<small>つぎへ</small></button>
          </div>
        </div>`;
      document.getElementById("winBtn").onclick = () => {
        state.screen = "victory";
        render();
      };
    }
  }

  function showGameOver() {
    Music.stop();
    playGameOverSound();
    const panel = document.getElementById("qPanel");
    panel.innerHTML = `
      <div class="result-panel">
        <div class="big">Oh no! 😵</div>
        <p class="jp center-text" style="margin-bottom:8px;">
          ハートが なくなっちゃった…<br>
          だいじょうぶ！ もういちど ちょうせん しよう！
        </p>
        <div class="btn-row" style="margin-top:6px;">
          <button class="btn btn-primary btn-big" id="retryRoundBtn">Try Again!<small>もういちど</small></button>
        </div>
      </div>`;
    document.getElementById("retryRoundBtn").onclick = () => startRound(state.round);
  }

  /* ---------------- 4. victory ---------------- */
  function launchConfetti(n) {
    document.querySelector(".confetti")?.remove();
    const box = document.createElement("div");
    box.className = "confetti";
    const bits = ["🎉", "⭐", "🌟", "✨", "🎊", "🍀"];
    for (let i = 0; i < n; i++) {
      const s = document.createElement("span");
      s.textContent = pick(bits);
      s.style.left = Math.random() * 100 + "%";
      s.style.animationDuration = 2.5 + Math.random() * 2.5 + "s";
      s.style.animationDelay = Math.random() * 1.5 + "s";
      s.style.fontSize = 1.2 + Math.random() * 1.2 + "rem";
      box.appendChild(s);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 7000);
  }

  function renderVictory() {
    const w = state.wrongTotal;
    const starCount = w <= 2 ? 3 : w <= 5 ? 2 : 1;
    const stars = [0, 1, 2].map((i) => `<span>${i < starCount ? "⭐" : "☆"}</span>`).join("");

    app.innerHTML = `
      <div class="victory-title">VICTORY!</div>
      <img class="victory-mon" src="${monSrc(cfg.rounds.length + 1)}" alt="" onerror="this.style.display='none'" />
      <div class="stars">${stars}</div>
      <div class="result-row">
        <img src="${cfg.imgPath}${HERO_A}.png" class="result-icon" alt="" onerror="this.style.display='none'" />
        <div class="en" style="font-size:1.3rem;text-align:center;">Thank you!</div>
        <img src="${cfg.imgPath}${HERO_B}.png" class="result-icon" alt="" style="animation-delay:.25s" onerror="this.style.display='none'" />
      </div>
      <p class="result-msg">
        ケビンと サミは ジャングルを ぬけられたよ。<br>
        ありがとう！ あなたは ゆうしゃ です！<br>
        <span class="en">まちがい： ${w} かい</span>
      </p>
      ${Review.html()}
      <div class="btn-row">
        <button class="btn btn-primary" id="againBtn">もういちど たたかう</button>
      </div>
    `;
    launchConfetti(40);

    document.getElementById("againBtn").onclick = () => {
      resetAll();
      state.screen = "study";
      render();
    };
  }

  /* ---------------- public: start the unit ---------------- */
  function start(userCfg) {
    cfg = { ...DEFAULTS, ...userCfg };
    cfg.story = { ...DEFAULTS.story, ...(userCfg.story || {}) };
    cfg.study = { ...DEFAULTS.study, ...(userCfg.study || {}) };
    if (typeof Review === "undefined") {
      window.Review = { reset() {}, recordWrong() {}, html: () => "" };
    }
    app = document.getElementById("app");
    Music.addMuteButton();
    resetAll();
    render();
  }

  return { start };
})();