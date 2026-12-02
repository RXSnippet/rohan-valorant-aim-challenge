(() => {
  'use strict';

  // =========================================================
  // 1. CONFIGURATION & RANK TIERS
  // =========================================================
  // Unlocks at 12:00 AM (Midnight) on 2026-12-03 IST (+05:30)
  const UNLOCK_TIMESTAMP = new Date('2026-12-03T00:00:00+05:30').getTime();
  const MATCH_DURATION_MS = 30000;
  const TARGET_LIFETIME_MS = 1350;
  const FIREBASE_DB_URL = 'https://rohan-aim-challenge-default-rtdb.firebaseio.com';
  const STORAGE_ACCOUNTS_KEY = 'rohan_val_aim_accounts_v2';
  const STORAGE_SESSION_KEY = 'rohan_val_aim_active_email_v2';

  const RANK_TIERS = [
    { id: 'radiant', name: 'RADIANT', minKills: 72, color: '#FFF5B8', glow: 'rgba(255, 245, 184, 0.55)' },
    { id: 'immortal', name: 'IMMORTAL', minKills: 60, color: '#FF4655', glow: 'rgba(255, 70, 85, 0.5)' },
    { id: 'ascendant', name: 'ASCENDANT', minKills: 45, color: '#2CE69B', glow: 'rgba(44, 230, 155, 0.45)' },
    { id: 'diamond', name: 'DIAMOND', minKills: 35, color: '#B873FF', glow: 'rgba(184, 115, 255, 0.45)' },
    { id: 'gold', name: 'GOLD', minKills: 25, color: '#F5C542', glow: 'rgba(245, 197, 66, 0.45)' },
    { id: 'bronze', name: 'BRONZE', minKills: 15, color: '#CD7F32', glow: 'rgba(205, 127, 50, 0.4)' },
    { id: 'iron', name: 'IRON', minKills: 0, color: '#8A949E', glow: 'rgba(138, 148, 158, 0.35)' }
  ];

  function getRankForKills(kills) {
    for (const tier of RANK_TIERS) {
      if (kills >= tier.minKills) return tier;
    }
    return RANK_TIERS[RANK_TIERS.length - 1];
  }

  function createRankBadgeSvg(tier, size = 76) {
    return `
      <svg viewBox="0 0 64 64" width="${size}" height="${size}" style="filter: drop-shadow(0 0 12px ${tier.glow});">
        <polygon points="32,4 58,20 50,54 32,60 14,54 6,20" fill="#0F1923" stroke="${tier.color}" stroke-width="3"/>
        <polygon points="32,12 48,23 42,47 32,52 22,47 16,23" fill="${tier.color}" fill-opacity="0.2" stroke="${tier.color}" stroke-width="1.5"/>
        <polygon points="32,20 40,32 32,44 24,32" fill="${tier.color}"/>
      </svg>
    `;
  }

  // =========================================================
  // 2. STORAGE SERVICE (LocalStorage — Swappable to Backend)
  // =========================================================
  const StorageService = {
    getAllAccounts() {
      try {
        const raw = localStorage.getItem(STORAGE_ACCOUNTS_KEY);
        return raw ? JSON.parse(raw) : {};
      } catch {
        return {};
      }
    },

    saveAllAccounts(accountsMap) {
      localStorage.setItem(STORAGE_ACCOUNTS_KEY, JSON.stringify(accountsMap));
    },

    getActiveEmail() {
      return localStorage.getItem(STORAGE_SESSION_KEY) || '';
    },

    setActiveEmail(email) {
      if (email) {
        localStorage.setItem(STORAGE_SESSION_KEY, email.toLowerCase());
      } else {
        localStorage.removeItem(STORAGE_SESSION_KEY);
      }
    },

    emailToDbKey(email) {
      return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
    },

    async syncFromCloud() {
      if (!FIREBASE_DB_URL) return this.getAllAccounts();
      try {
        const res = await fetch(`${FIREBASE_DB_URL}/accounts.json`);
        if (!res.ok) return this.getAllAccounts();
        const data = await res.json();
        const cloudAccounts = {};
        if (data && typeof data === 'object') {
          for (const entry of Object.values(data)) {
            if (!entry || !entry.email) continue;
            const k = entry.email.trim().toLowerCase();
            cloudAccounts[k] = entry;
          }
        }
        this.saveAllAccounts(cloudAccounts);
        return cloudAccounts;
      } catch {
        return this.getAllAccounts();
      }
    },

    async pushAccountToCloud(account) {
      if (!FIREBASE_DB_URL || !account || !account.email) return;
      try {
        const dbKey = this.emailToDbKey(account.email);
        await fetch(`${FIREBASE_DB_URL}/accounts/${dbKey}.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(account)
        });
      } catch {
        // Offline / transient network error; localStorage still preserves the score
      }
    },

    upsertAccount(email, playerName) {
      const key = email.trim().toLowerCase();
      const accounts = this.getAllAccounts();
      if (!accounts[key]) {
        accounts[key] = {
          email: key,
          playerName: playerName.trim(),
          bestKills: 0,
          bestRank: 'IRON',
          bestAccuracy: 0,
          bestAvgReactionMs: 0,
          gamesPlayed: 0,
          lastPlayed: null
        };
      } else if (playerName.trim()) {
        accounts[key].playerName = playerName.trim();
      }
      this.saveAllAccounts(accounts);
      this.setActiveEmail(key);
      this.pushAccountToCloud(accounts[key]);
      return accounts[key];
    },

    getAccount(email) {
      if (!email) return null;
      const accounts = this.getAllAccounts();
      return accounts[email.trim().toLowerCase()] || null;
    },

    recordMatch(email, kills, accuracy, avgReactionMs, rankName) {
      const key = email.trim().toLowerCase();
      const accounts = this.getAllAccounts();
      const acc = accounts[key];
      if (!acc) return { isNewBest: false, account: null };

      let isNewBest = false;
      if (
        acc.gamesPlayed === 0 ||
        kills > acc.bestKills ||
        (kills === acc.bestKills && accuracy > acc.bestAccuracy)
      ) {
        acc.bestKills = kills;
        acc.bestRank = rankName;
        acc.bestAccuracy = accuracy;
        acc.bestAvgReactionMs = avgReactionMs;
        isNewBest = true;
      }

      acc.gamesPlayed += 1;
      acc.lastPlayed = new Date().toISOString();
      accounts[key] = acc;
      this.saveAllAccounts(accounts);
      this.pushAccountToCloud(acc);
      return { isNewBest, account: acc };
    },

    getLeaderboard() {
      const accounts = Object.values(this.getAllAccounts());
      return accounts
        .filter((a) => a.gamesPlayed > 0)
        .sort((a, b) => {
          if (b.bestKills !== a.bestKills) return b.bestKills - a.bestKills;
          return b.bestAccuracy - a.bestAccuracy;
        });
    }
  };

  function maskEmail(email) {
    const parts = email.split('@');
    if (parts.length !== 2) return email;
    const [local, domain] = parts;
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}***@${domain}`;
  }

  // =========================================================
  // 3. WEB AUDIO SYNTHESIZER (Zero External Assets)
  // =========================================================
  const SoundFX = {
    ctx: null,
    enabled: true,

    ensureContext() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    },

    playKill(comboCount = 1) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const baseFreq = 520 + Math.min(comboCount, 20) * 18;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.65, now + 0.08);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    },

    playMiss() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(170, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.07);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.09);
    }
  };

  // =========================================================
  // 4. DOM REFERENCES
  // =========================================================
  const els = {
    lockScreen: document.getElementById('lock-screen'),
    cdHours: document.getElementById('cd-hours'),
    cdMins: document.getElementById('cd-mins'),
    cdSecs: document.getElementById('cd-secs'),
    appShell: document.getElementById('app-shell'),

    userPill: document.getElementById('user-pill'),
    headerPlayerName: document.getElementById('header-player-name'),
    headerPlayerBest: document.getElementById('header-player-best'),
    btnSoundToggle: document.getElementById('btn-sound-toggle'),
    btnSwitchAccount: document.getElementById('btn-switch-account'),

    authView: document.getElementById('auth-view'),
    authForm: document.getElementById('auth-form'),
    inputEmail: document.getElementById('input-email'),
    inputName: document.getElementById('input-name'),
    authError: document.getElementById('auth-error'),

    hubView: document.getElementById('hub-view'),
    tabPlay: document.getElementById('tab-play'),
    tabLeaderboard: document.getElementById('tab-leaderboard'),
    panelPlay: document.getElementById('panel-play'),
    panelLeaderboard: document.getElementById('panel-leaderboard'),

    hudTime: document.getElementById('hud-time'),
    hudKills: document.getElementById('hud-kills'),
    hudAccuracy: document.getElementById('hud-accuracy'),
    hudRank: document.getElementById('hud-rank'),

    arena: document.getElementById('arena'),
    arenaStartOverlay: document.getElementById('arena-start-overlay'),
    startAgentName: document.getElementById('start-agent-name'),
    btnStartMatch: document.getElementById('btn-start-match'),
    arenaCountdownOverlay: document.getElementById('arena-countdown-overlay'),
    roundCountdownNum: document.getElementById('round-countdown-num'),
    enemyTarget: document.getElementById('enemy-target'),

    leaderboardBody: document.getElementById('leaderboard-body'),
    leaderboardEmpty: document.getElementById('leaderboard-empty'),
    btnRefreshLb: document.getElementById('btn-refresh-lb'),
    btnPlayFromLb: document.getElementById('btn-play-from-lb'),

    resultModal: document.getElementById('result-modal'),
    pbBadge: document.getElementById('pb-badge'),
    resultRankBadge: document.getElementById('result-rank-badge'),
    resultRankTitle: document.getElementById('result-rank-title'),
    resKills: document.getElementById('res-kills'),
    resAcc: document.getElementById('res-acc'),
    resReaction: document.getElementById('res-reaction'),
    btnPlayAgain: document.getElementById('btn-play-again'),
    btnViewLb: document.getElementById('btn-view-lb'),

    birthdayModal: document.getElementById('birthday-modal'),
    confettiCanvas: document.getElementById('confetti-canvas'),
    btnClaimBday: document.getElementById('btn-claim-bday')
  };

  // =========================================================
  // 5. MIDNIGHT GATE & BIRTHDAY SURPRISE LOGIC
  // =========================================================
  let lockInterval = null;
  let confettiRaf = null;

  function launchConfetti() {
    const canvas = els.confettiCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors = ['#FF4655', '#00F5D4', '#F5C542', '#ECE8E1', '#B873FF'];
    const pieces = Array.from({ length: 110 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * -canvas.height,
      w: 6 + Math.random() * 6,
      h: 10 + Math.random() * 8,
      vy: 2.2 + Math.random() * 3.4,
      vx: (Math.random() - 0.5) * 2.2,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.14,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));

    function draw() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vRot;
        if (p.y > canvas.height + 20) {
          p.y = -20;
          p.x = Math.random() * canvas.width;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      confettiRaf = requestAnimationFrame(draw);
    }
    draw();
  }

  function showBirthdaySurprise() {
    els.birthdayModal.classList.remove('hidden');
    launchConfetti();
  }

  function dismissBirthdaySurprise() {
    els.birthdayModal.classList.add('hidden');
    if (confettiRaf) {
      cancelAnimationFrame(confettiRaf);
      confettiRaf = null;
    }
    localStorage.setItem('rohan_bday_seen_v1', '1');
  }

  function isPreviewBypass() {
    const params = new URLSearchParams(window.location.search);
    return params.get('preview') === 'true';
  }

  function unlockSite() {
    if (lockInterval) {
      clearInterval(lockInterval);
      lockInterval = null;
    }
    els.lockScreen.classList.add('hidden');
    els.lockScreen.classList.remove('active');
    els.appShell.classList.remove('hidden');
    initAppAfterUnlock();

    if (!localStorage.getItem('rohan_bday_seen_v1') || isPreviewBypass()) {
      showBirthdaySurprise();
    }
  }

  function updateLockCountdown() {
    const remaining = UNLOCK_TIMESTAMP - Date.now();
    if (remaining <= 0) {
      unlockSite();
      return;
    }
    const totalSeconds = Math.floor(remaining / 1000);
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;

    els.cdHours.textContent = String(hrs).padStart(2, '0');
    els.cdMins.textContent = String(mins).padStart(2, '0');
    els.cdSecs.textContent = String(secs).padStart(2, '0');
  }

  function initMidnightGate() {
    if (isPreviewBypass() || Date.now() >= UNLOCK_TIMESTAMP) {
      unlockSite();
      return;
    }
    updateLockCountdown();
    lockInterval = setInterval(updateLockCountdown, 250);
  }

  // =========================================================
  // 6. ACCOUNT & NAVIGATION FLOW
  // =========================================================
  let currentAccount = null;

  function initAppAfterUnlock() {
    const savedEmail = StorageService.getActiveEmail();
    const existing = StorageService.getAccount(savedEmail);
    if (existing) {
      setSignedInUser(existing);
    } else {
      showAuthView();
    }
    StorageService.syncFromCloud().then(() => {
      if (currentAccount) {
        const refreshed = StorageService.getAccount(currentAccount.email);
        if (refreshed) {
          currentAccount = refreshed;
          els.headerPlayerBest.textContent = `BEST: ${refreshed.bestKills} KILLS (${refreshed.bestRank})`;
        }
      }
      renderLeaderboard();
    });
  }

  function showAuthView() {
    currentAccount = null;
    els.userPill.classList.add('hidden');
    els.hubView.classList.add('hidden');
    els.authView.classList.remove('hidden');
    els.authError.classList.add('hidden');
  }

  function setSignedInUser(account) {
    currentAccount = account;
    els.headerPlayerName.textContent = account.playerName;
    els.headerPlayerBest.textContent = `BEST: ${account.bestKills} KILLS (${account.bestRank})`;
    els.startAgentName.textContent = account.playerName.toUpperCase();
    els.userPill.classList.remove('hidden');
    els.authView.classList.add('hidden');
    els.hubView.classList.remove('hidden');
    switchTab('play');
    renderLeaderboard();
  }

  function switchTab(tab) {
    const isPlay = tab === 'play';
    els.tabPlay.classList.toggle('active', isPlay);
    els.tabPlay.setAttribute('aria-selected', String(isPlay));
    els.tabLeaderboard.classList.toggle('active', !isPlay);
    els.tabLeaderboard.setAttribute('aria-selected', String(!isPlay));

    els.panelPlay.classList.toggle('hidden', !isPlay);
    els.panelLeaderboard.classList.toggle('hidden', isPlay);

    if (!isPlay) {
      renderLeaderboard();
      StorageService.syncFromCloud().then(() => renderLeaderboard());
    }
  }

  function renderLeaderboard() {
    const entries = StorageService.getLeaderboard();
    els.leaderboardBody.innerHTML = '';

    if (entries.length === 0) {
      els.leaderboardEmpty.classList.remove('hidden');
      return;
    }

    els.leaderboardEmpty.classList.add('hidden');

    entries.forEach((entry, index) => {
      const rankTier = getRankForKills(entry.bestKills);
      const isMe = currentAccount && entry.email === currentAccount.email;
      const tr = document.createElement('tr');
      if (isMe) tr.classList.add('is-me');

      tr.innerHTML = `
        <td><strong>#${index + 1}</strong></td>
        <td>${escapeHtml(entry.playerName)}</td>
        <td>${escapeHtml(maskEmail(entry.email))}</td>
        <td><strong>${entry.bestKills}</strong></td>
        <td>${entry.bestAccuracy}%</td>
        <td>
          <span class="rank-chip" style="color: ${rankTier.color};">
            ${rankTier.name}
          </span>
        </td>
      `;
      els.leaderboardBody.appendChild(tr);
    });
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // =========================================================
  // 7. 30-SECOND AIM CHALLENGE GAME ENGINE
  // =========================================================
  const game = {
    state: 'idle', // 'idle' | 'countdown' | 'playing'
    kills: 0,
    hits: 0,
    shots: 0,
    matchStartTime: 0,
    lastSpawnTime: 0,
    reactionTimes: [],
    rafId: null,
    lastTargetPos: null
  };

  function startMatchSequence() {
    if (game.state !== 'idle') return;
    SoundFX.ensureContext();
    game.state = 'countdown';
    game.kills = 0;
    game.hits = 0;
    game.shots = 0;
    game.reactionTimes = [];
    game.lastTargetPos = null;

    updateHud(MATCH_DURATION_MS);
    els.resultModal.classList.add('hidden');
    els.arenaStartOverlay.classList.add('hidden');
    els.arenaCountdownOverlay.classList.remove('hidden');
    document.body.classList.add('in-match');

    let count = 3;
    els.roundCountdownNum.textContent = String(count);

    const timer = setInterval(() => {
      count -= 1;
      if (count > 0) {
        els.roundCountdownNum.textContent = String(count);
      } else {
        clearInterval(timer);
        els.arenaCountdownOverlay.classList.add('hidden');
        beginActiveMatch();
      }
    }, 750);
  }

  function beginActiveMatch() {
    game.state = 'playing';
    game.matchStartTime = performance.now();
    spawnNextTarget();
    game.rafId = requestAnimationFrame(gameLoop);
  }

  function gameLoop(now) {
    if (game.state !== 'playing') return;
    const elapsed = now - game.matchStartTime;
    const remaining = Math.max(0, MATCH_DURATION_MS - elapsed);

    if (now - game.lastSpawnTime >= TARGET_LIFETIME_MS) {
      spawnNextTarget();
    }

    updateHud(remaining);

    if (remaining <= 0) {
      finishMatch();
      return;
    }

    game.rafId = requestAnimationFrame(gameLoop);
  }

  function updateHud(remainingMs) {
    els.hudTime.textContent = `${(remainingMs / 1000).toFixed(1)}s`;
    els.hudKills.textContent = String(game.kills);
    const acc = game.shots === 0 ? 100 : Math.round((game.hits / game.shots) * 100);
    els.hudAccuracy.textContent = `${acc}%`;

    const paceRank = getRankForKills(game.kills);
    els.hudRank.textContent = paceRank.name;
    els.hudRank.style.color = paceRank.color;
  }

  function spawnNextTarget() {
    const rect = els.arena.getBoundingClientRect();
    const targetSize = window.innerWidth <= 640 ? 46 : 48;
    const pad = Math.ceil(targetSize / 2) + 12;

    const minX = pad;
    const maxX = Math.max(pad + 10, rect.width - pad);
    const minY = pad;
    const maxY = Math.max(pad + 10, rect.height - pad);

    let x, y;
    let attempts = 0;
    do {
      x = minX + Math.random() * (maxX - minX);
      y = minY + Math.random() * (maxY - minY);
      attempts += 1;
    } while (
      game.lastTargetPos &&
      attempts < 10 &&
      Math.hypot(x - game.lastTargetPos.x, y - game.lastTargetPos.y) < targetSize * 2.2
    );

    game.lastTargetPos = { x, y };
    game.lastSpawnTime = performance.now();

    els.enemyTarget.style.left = `${x}px`;
    els.enemyTarget.style.top = `${y}px`;
    els.enemyTarget.classList.remove('hidden');

    // Re-trigger pop animation cleanly
    els.enemyTarget.style.animation = 'none';
    void els.enemyTarget.offsetWidth;
    els.enemyTarget.style.animation = '';
  }

  function spawnHitEffect(x, y) {
    const el = document.createElement('div');
    el.className = 'hit-fx';
    el.textContent = '+1';
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    els.arena.appendChild(el);
    setTimeout(() => el.remove(), 430);
  }

  function spawnMissEffect(x, y) {
    const el = document.createElement('div');
    el.className = 'miss-fx';
    el.textContent = '-1';
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    els.arena.appendChild(el);
    setTimeout(() => el.remove(), 430);
  }

  function handleTargetHit(e) {
    e.stopPropagation();
    e.preventDefault();
    if (game.state !== 'playing') return;

    const now = performance.now();
    game.shots += 1;
    game.hits += 1;
    game.kills += 1;
    game.reactionTimes.push(now - game.lastSpawnTime);

    SoundFX.playKill(game.kills);

    if (game.lastTargetPos) {
      spawnHitEffect(game.lastTargetPos.x, game.lastTargetPos.y);
    }

    spawnNextTarget();
  }

  function handleArenaMiss(e) {
    if (game.state !== 'playing') return;
    if (e.target === els.enemyTarget || els.enemyTarget.contains(e.target)) return;

    game.shots += 1;
    game.kills = Math.max(0, game.kills - 1);
    SoundFX.playMiss();

    const rect = els.arena.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    spawnMissEffect(x, y);
  }

  function finishMatch() {
    game.state = 'idle';
    if (game.rafId) {
      cancelAnimationFrame(game.rafId);
      game.rafId = null;
    }
    document.body.classList.remove('in-match');
    els.enemyTarget.classList.add('hidden');
    els.arenaStartOverlay.classList.remove('hidden');

    const accuracy = game.shots === 0 ? 0 : Math.round((game.hits / game.shots) * 100);
    const avgReaction =
      game.reactionTimes.length === 0
        ? 0
        : Math.round(game.reactionTimes.reduce((sum, v) => sum + v, 0) / game.reactionTimes.length);

    const earnedRank = getRankForKills(game.kills);

    let isNewBest = false;
    if (currentAccount) {
      const res = StorageService.recordMatch(
        currentAccount.email,
        game.kills,
        accuracy,
        avgReaction,
        earnedRank.name
      );
      isNewBest = res.isNewBest;
      if (res.account) {
        currentAccount = res.account;
        els.headerPlayerBest.textContent = `BEST: ${currentAccount.bestKills} KILLS (${currentAccount.bestRank})`;
      }
    }

    // Populate Result Modal
    els.pbBadge.classList.toggle('hidden', !isNewBest);
    els.resultRankBadge.innerHTML = createRankBadgeSvg(earnedRank, 82);
    els.resultRankTitle.textContent = earnedRank.name;
    els.resultRankTitle.style.color = earnedRank.color;
    els.resKills.textContent = String(game.kills);
    els.resAcc.textContent = `${accuracy}%`;
    els.resReaction.textContent = `${avgReaction}ms`;

    els.resultModal.classList.remove('hidden');
    renderLeaderboard();
  }

  // =========================================================
  // 8. EVENT LISTENERS
  // =========================================================
  els.authForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = els.inputEmail.value.trim();
    const name = els.inputName.value.trim();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      els.authError.textContent = 'Please enter a valid email address.';
      els.authError.classList.remove('hidden');
      return;
    }
    if (!name) {
      els.authError.textContent = 'Please enter your In-Game Name / Riot ID.';
      els.authError.classList.remove('hidden');
      return;
    }

    els.authError.classList.add('hidden');
    const account = StorageService.upsertAccount(email, name);
    setSignedInUser(account);
  });

  els.btnSwitchAccount.addEventListener('click', () => {
    if (game.state !== 'idle') return;
    StorageService.setActiveEmail('');
    showAuthView();
  });

  els.btnSoundToggle.addEventListener('click', () => {
    SoundFX.enabled = !SoundFX.enabled;
    els.btnSoundToggle.textContent = SoundFX.enabled ? '🔊' : '🔇';
  });

  els.tabPlay.addEventListener('click', () => switchTab('play'));
  els.tabLeaderboard.addEventListener('click', () => {
    if (game.state === 'idle') switchTab('leaderboard');
  });

  if (els.btnRefreshLb) {
    els.btnRefreshLb.addEventListener('click', async () => {
      els.btnRefreshLb.disabled = true;
      els.btnRefreshLb.textContent = 'SYNCING...';
      await StorageService.syncFromCloud();
      renderLeaderboard();
      els.btnRefreshLb.textContent = 'REFRESH';
      els.btnRefreshLb.disabled = false;
    });
  }

  els.btnPlayFromLb.addEventListener('click', () => switchTab('play'));

  els.btnStartMatch.addEventListener('click', startMatchSequence);
  els.enemyTarget.addEventListener('pointerdown', handleTargetHit);
  els.arena.addEventListener('pointerdown', handleArenaMiss);

  els.btnPlayAgain.addEventListener('click', () => {
    els.resultModal.classList.add('hidden');
    startMatchSequence();
  });

  els.btnViewLb.addEventListener('click', () => {
    els.resultModal.classList.add('hidden');
    switchTab('leaderboard');
  });

  if (els.btnClaimBday) {
    els.btnClaimBday.addEventListener('click', dismissBirthdaySurprise);
  }

  // Boot
  initMidnightGate();
})();
