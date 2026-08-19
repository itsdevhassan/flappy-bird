(() => {
  'use strict';

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const scoreEl = document.getElementById('score');
  const highScoreEl = document.getElementById('highScore');
  const levelEl = document.getElementById('level');
  const levelBadge = document.getElementById('levelBadge');
  const overlay = document.getElementById('overlay');
  const startScreen = document.getElementById('startScreen');
  const readyScreen = document.getElementById('readyScreen');
  const gameOverScreen = document.getElementById('gameOverScreen');
  const finalScoreEl = document.getElementById('finalScore');
  const finalLevelEl = document.getElementById('finalLevel');
  const newHighEl = document.getElementById('newHigh');
  const overlayHighEl = document.getElementById('overlayHigh');
  const startBtn = document.getElementById('startBtn');
  const restartBtn = document.getElementById('restartBtn');
  const muteBtn = document.getElementById('muteBtn');

  let W = 400, H = 600;
  const GROUND_RATIO = 0.13;
  const BIRD_R = 13;
  const GRAVITY = 0.32;
  const FLAP_V = -5.4;
  const MAX_FALL = 8.5;
  const PIPE_W = 50;
  const BASE_GAP = 160;
  const BASE_SPEED = 2.15;
  const BASE_SPAWN = 1800;
  const BIRD_X_RATIO = 0.28;
  const LEVEL_EVERY = 8;

  let gameState = 'idle';
  let bird = { x: 0, y: 0, vy: 0, rot: 0 };
  let pipes = [];
  let score = 0;
  let level = 1;
  let highScore = parseInt(localStorage.getItem('flappyHigh') || '0', 10);
  let lastTime = 0;
  let spawnTimer = 0;
  let animId = null;
  let groundOffset = 0;
  let clouds = [];
  let particles = [];
  let flashAlpha = 0;

  let audioCtx = null;
  let muted = localStorage.getItem('flappyMuted') === 'true';

  function initAudio() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }

  function tone(freq, dur, type = 'sine', vol = 0.06) {
    if (muted || !audioCtx) return;
    try {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.setValueAtTime(vol, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      o.connect(g);
      g.connect(audioCtx.destination);
      o.start();
      o.stop(audioCtx.currentTime + dur);
    } catch (_) {}
  }

  function sfxFlap() { tone(420, 0.05, 'triangle', 0.05); }
  function sfxScore() { tone(620, 0.07, 'sine', 0.06); setTimeout(() => tone(780, 0.08, 'sine', 0.05), 60); }
  function sfxHit() { tone(140, 0.12, 'sine', 0.08); setTimeout(() => tone(90, 0.2, 'sine', 0.06), 70); }
  function sfxClick() { tone(360, 0.03, 'sine', 0.04); }
  function sfxLevel() { tone(500, 0.06, 'sine', 0.05); setTimeout(() => tone(700, 0.08, 'sine', 0.05), 80); }

  function init() {
    highScoreEl.textContent = highScore;
    overlayHighEl.textContent = highScore;
    updateMuteIcon();
    resize();
    window.addEventListener('resize', resize);
    setupInput();
    draw();
  }

  function resize() {
    const panel = canvas.parentElement;
    const rect = panel.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.floor(rect.width);
    H = Math.floor(rect.height);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (gameState === 'idle' || gameState === 'ready') resetBird();
  }

  function groundY() { return H * (1 - GROUND_RATIO); }
  function birdX() { return W * BIRD_X_RATIO; }

  function resetBird() {
    bird.x = birdX();
    bird.y = H * 0.42;
    bird.vy = 0;
    bird.rot = 0;
  }

  function showScreen(screen) {
    [startScreen, readyScreen, gameOverScreen].forEach(s => s.classList.remove('active'));
    if (screen) screen.classList.add('active');
    overlay.classList.toggle('hidden', !screen);
  }

  function getSpeed() {
    return BASE_SPEED + (level - 1) * 0.28;
  }

  function getGap() {
    return Math.max(120, BASE_GAP - (level - 1) * 6);
  }

  function getSpawn() {
    return Math.max(1200, BASE_SPAWN - (level - 1) * 80);
  }

  function startReady() {
    initAudio();
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    sfxClick();
    score = 0;
    level = 1;
    pipes = [];
    particles = [];
    spawnTimer = 0;
    groundOffset = 0;
    flashAlpha = 0;
    updateUI();
    resetBird();
    initClouds();
    gameState = 'ready';
    showScreen(readyScreen);
    document.body.classList.add('playing');
    lastTime = performance.now();
    loop(lastTime);
  }

  function startPlaying() {
    if (gameState !== 'ready') return;
    gameState = 'playing';
    showScreen(null);
    bird.vy = FLAP_V;
    sfxFlap();
    spawnFlapParticles();
  }

  function die() {
    if (gameState === 'dead') return;
    gameState = 'dead';
    sfxHit();
    flashAlpha = 0.4;
    document.body.classList.remove('playing');

    if (score > highScore) {
      highScore = score;
      localStorage.setItem('flappyHigh', highScore);
      highScoreEl.textContent = highScore;
      overlayHighEl.textContent = highScore;
      newHighEl.hidden = false;
    } else {
      newHighEl.hidden = true;
    }
    finalScoreEl.textContent = score;
    finalLevelEl.textContent = level;
    setTimeout(() => {
      if (gameState === 'dead') showScreen(gameOverScreen);
    }, 600);
  }

  function restart() {
    if (animId) cancelAnimationFrame(animId);
    startReady();
  }

  function flap() {
    if (gameState === 'ready') {
      startPlaying();
      return;
    }
    if (gameState !== 'playing') return;
    bird.vy = FLAP_V;
    sfxFlap();
    spawnFlapParticles();
  }

  function update(dt) {
    const scale = H / 600;
    const g = GRAVITY * scale * (dt / 16.67);
    const maxFall = MAX_FALL * scale;
    const pSpeed = getSpeed() * scale * (dt / 16.67) * (W / 400);
    const gY = groundY();

    groundOffset = (groundOffset + pSpeed * 1.1) % 36;

    clouds.forEach(c => {
      c.x -= pSpeed * 0.2;
      if (c.x + c.w < 0) {
        c.x = W + 20;
        c.y = 40 + Math.random() * (gY * 0.35);
      }
    });

    if (gameState === 'playing' || gameState === 'dead') {
      bird.vy = Math.min(bird.vy + g, maxFall);
      bird.y += bird.vy * (dt / 16.67);

      // Soft ceiling — NO death on top
      const topLimit = BIRD_R * scale + 4;
      if (bird.y < topLimit) {
        bird.y = topLimit;
        if (bird.vy < 0) bird.vy = 0;
      }

      const targetRot = Math.max(-0.4, Math.min(0.95, bird.vy * 0.07));
      bird.rot += (targetRot - bird.rot) * 0.12;

      if (gameState === 'playing') {
        spawnTimer += dt;
        if (spawnTimer >= getSpawn()) {
          spawnTimer = 0;
          spawnPipe();
        }

        for (let i = pipes.length - 1; i >= 0; i--) {
          const p = pipes[i];
          p.x -= pSpeed;

          if (!p.scored && p.x + PIPE_W * (W / 400) < bird.x) {
            p.scored = true;
            score++;
            sfxScore();
            bumpScore();

            const newLevel = Math.floor(score / LEVEL_EVERY) + 1;
            if (newLevel > level) {
              level = newLevel;
              sfxLevel();
            }
            updateUI();
          }

          if (p.x + PIPE_W * (W / 400) < -30) pipes.splice(i, 1);
        }

        // Only ground kills
        if (bird.y + BIRD_R * scale > gY) {
          die();
        } else {
          checkPipeCollision(scale);
        }
      } else if (gameState === 'dead') {
        if (bird.y + BIRD_R * scale > gY) {
          bird.y = gY - BIRD_R * scale;
          bird.vy = 0;
        }
      }
    } else if (gameState === 'ready') {
      bird.y = H * 0.42 + Math.sin(performance.now() / 320) * 6;
      bird.rot = Math.sin(performance.now() / 320) * 0.08;
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.06;
      p.life -= 0.035;
      if (p.life <= 0) particles.splice(i, 1);
    }

    if (flashAlpha > 0) flashAlpha = Math.max(0, flashAlpha - dt * 0.0018);
  }

  function spawnPipe() {
    const gY = groundY();
    const gap = getGap() * (H / 600);
    const minTop = 50;
    const maxTop = gY - gap - 50;
    const topH = minTop + Math.random() * Math.max(10, maxTop - minTop);
    pipes.push({ x: W + 10, topH, gap, scored: false });
  }

  function checkPipeCollision(scale) {
    const r = BIRD_R * scale * 0.82;
    const bx = bird.x;
    const by = bird.y;
    const pw = PIPE_W * (W / 400);

    for (const p of pipes) {
      if (bx + r > p.x && bx - r < p.x + pw) {
        if (by - r < p.topH || by + r > p.topH + p.gap) {
          die();
          return;
        }
      }
    }
  }

  function initClouds() {
    clouds = [];
    for (let i = 0; i < 4; i++) {
      clouds.push({
        x: Math.random() * W,
        y: 50 + Math.random() * (groundY() * 0.3),
        w: 55 + Math.random() * 50,
        h: 16 + Math.random() * 10
      });
    }
  }

  function spawnFlapParticles() {
    for (let i = 0; i < 5; i++) {
      particles.push({
        x: bird.x - 6,
        y: bird.y,
        vx: -1 - Math.random() * 1.5,
        vy: (Math.random() - 0.5) * 2.5,
        life: 1,
        size: 1.8 + Math.random() * 2.5
      });
    }
  }

  function draw() {
    const gY = groundY();
    const scale = H / 600;
    const pw = PIPE_W * (W / 400);

    const sky = ctx.createLinearGradient(0, 0, 0, gY);
    sky.addColorStop(0, '#c8dff0');
    sky.addColorStop(0.6, '#dce8e0');
    sky.addColorStop(1, '#e8efe4');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = 'rgba(255, 220, 160, 0.35)';
    ctx.beginPath();
    ctx.arc(W * 0.8, H * 0.1, W * 0.12, 0, Math.PI * 2);
    ctx.fill();

    clouds.forEach(c => {
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, c.w * 0.5, c.h * 0.5, 0, 0, Math.PI * 2);
      ctx.ellipse(c.x - c.w * 0.22, c.y + 3, c.w * 0.28, c.h * 0.38, 0, 0, Math.PI * 2);
      ctx.ellipse(c.x + c.w * 0.22, c.y + 2, c.w * 0.3, c.h * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
    });

    pipes.forEach(p => drawPipe(p, pw, gY));
    drawGround(gY);
    drawBird(scale);

    particles.forEach(p => {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = '#e8a838';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    });

    if (flashAlpha > 0) {
      ctx.fillStyle = `rgba(255,255,255,${flashAlpha})`;
      ctx.fillRect(0, 0, W, H);
    }

    if (gameState === 'playing') {
      ctx.font = `700 ${Math.floor(H * 0.07)}px "Space Grotesk", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(44, 36, 22, 0.15)';
      ctx.fillText(String(score), W / 2 + 1, H * 0.12 + 1);
      ctx.fillStyle = '#2c2416';
      ctx.fillText(String(score), W / 2, H * 0.12);
    }
  }

  function drawPipe(p, pw, gY) {
    ctx.fillStyle = '#5a9e6f';
    ctx.fillRect(p.x, 0, pw, p.topH);
    ctx.fillStyle = '#3d7a50';
    ctx.fillRect(p.x, 0, 5, p.topH);
    ctx.fillStyle = '#6bb07f';
    ctx.fillRect(p.x - 3, p.topH - 18, pw + 6, 18);
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 1;
    ctx.strokeRect(p.x - 3, p.topH - 18, pw + 6, 18);

    const botY = p.topH + p.gap;
    const botH = gY - botY;
    ctx.fillStyle = '#5a9e6f';
    ctx.fillRect(p.x, botY, pw, botH);
    ctx.fillStyle = '#3d7a50';
    ctx.fillRect(p.x, botY, 5, botH);
    ctx.fillStyle = '#6bb07f';
    ctx.fillRect(p.x - 3, botY, pw + 6, 18);
    ctx.strokeRect(p.x - 3, botY, pw + 6, 18);
  }

  function drawGround(gY) {
    const grad = ctx.createLinearGradient(0, gY, 0, H);
    grad.addColorStop(0, '#c4b896');
    grad.addColorStop(1, '#a89870');
    ctx.fillStyle = grad;
    ctx.fillRect(0, gY, W, H - gY);

    ctx.fillStyle = '#8fbc6a';
    ctx.fillRect(0, gY, W, 5);

    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    for (let x = -groundOffset; x < W + 40; x += 36) {
      ctx.fillRect(x, gY + 10, 16, 3);
    }
  }

  function drawBird(scale) {
    const r = BIRD_R * scale;
    ctx.save();
    ctx.translate(bird.x, bird.y);
    ctx.rotate(bird.rot);

    ctx.fillStyle = '#e8a838';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.1, r * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f5d78e';
    ctx.beginPath();
    ctx.ellipse(r * 0.1, r * 0.25, r * 0.55, r * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();

    const wingY = Math.sin(performance.now() / 90) * 2.5 * (gameState === 'playing' || gameState === 'ready' ? 1 : 0);
    ctx.fillStyle = '#d4922a';
    ctx.beginPath();
    ctx.ellipse(-r * 0.1, wingY, r * 0.5, r * 0.32, -0.25, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(r * 0.42, -r * 0.22, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2c2416';
    ctx.beginPath();
    ctx.arc(r * 0.5, -r * 0.2, r * 0.14, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e07a3d';
    ctx.beginPath();
    ctx.moveTo(r * 0.65, 0);
    ctx.lineTo(r * 1.35, r * 0.08);
    ctx.lineTo(r * 0.65, r * 0.25);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function loop(now) {
    const dt = Math.min(now - lastTime, 40);
    lastTime = now;
    if (gameState !== 'idle') {
      update(dt);
      draw();
    }
    if (gameState === 'ready' || gameState === 'playing' || gameState === 'dead') {
      animId = requestAnimationFrame(loop);
    }
  }

  function updateUI() {
    scoreEl.textContent = score;
    levelEl.textContent = level;
    levelBadge.textContent = 'Lv ' + level;
  }

  function bumpScore() {
    scoreEl.classList.remove('bump');
    void scoreEl.offsetWidth;
    scoreEl.classList.add('bump');
  }

  function updateMuteIcon() {
    const sound = muteBtn.querySelector('.icon-sound');
    const mute = muteBtn.querySelector('.icon-mute');
    if (muted) {
      sound.classList.add('hidden');
      mute.classList.remove('hidden');
    } else {
      sound.classList.remove('hidden');
      mute.classList.add('hidden');
    }
  }

  function setupInput() {
    const doFlap = (e) => {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      if (gameState === 'idle') { startReady(); return; }
      if (gameState === 'ready' || gameState === 'playing') flap();
    };

    canvas.addEventListener('touchstart', doFlap, { passive: false });
    canvas.addEventListener('mousedown', doFlap);

    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (gameState === 'idle' || gameState === 'dead') {
          if (gameState === 'dead') restart();
          else startReady();
        } else flap();
      }
    });

    startBtn.addEventListener('click', (e) => { e.stopPropagation(); startReady(); });
    restartBtn.addEventListener('click', (e) => { e.stopPropagation(); restart(); });

    muteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      muted = !muted;
      localStorage.setItem('flappyMuted', muted);
      updateMuteIcon();
      sfxClick();
    });

    document.addEventListener('touchmove', (e) => {
      if (gameState === 'playing' || gameState === 'ready') e.preventDefault();
    }, { passive: false });
  }

  init();
})();