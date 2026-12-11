'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import '../../styles/launch-curtain.css';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
const LAUNCH_SEEN_VERSION_KEY = 'npgrand_launch_seen_version_v1';
const LAUNCH_ACTIVE_HINT_KEY = 'npgrand_launch_cached_active_v1';

const FIREWORK_PALETTE = [
  '#fbbf24', // Festive Gold
  '#fde68a', // Warm Sparkle
  '#ef4444', // Crimson Cracker
  '#10b981', // NP Emerald
  '#38bdf8', // Sky Spark
  '#f472b6', // Rose Burst
  '#ffffff'  // Strobe White
];

function runFireworksShow(canvas, prefersReducedMotion) {
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let width = window.innerWidth;
  let height = window.innerHeight;

  const resize = () => {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize);

  const rockets = [];
  const particles = [];
  const confetti = [];
  let animId = 0;
  let stopped = false;

  const rand = (min, max) => min + Math.random() * (max - min);
  const pickColor = () => FIREWORK_PALETTE[Math.floor(Math.random() * FIREWORK_PALETTE.length)];

  const spawnBurst = (x, y, count = 58, baseColor = null, withCrackle = true) => {
    const c1 = baseColor || pickColor();
    const c2 = pickColor();
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + rand(-0.08, 0.08);
      const speed = rand(2.2, 8.6);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: i % 3 === 0 ? c2 : c1,
        alpha: 1,
        decay: rand(0.012, 0.022),
        size: rand(1.8, 3.6),
        gravity: 0.11,
        drag: 0.965,
        flicker: withCrackle && Math.random() > 0.52,
        trail: []
      });
    }
    // Inner golden cracker core
    for (let j = 0; j < 18; j += 1) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(0.8, 3.2);
      particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: '#fef08a',
        alpha: 1,
        decay: rand(0.02, 0.032),
        size: rand(1.4, 2.4),
        gravity: 0.08,
        drag: 0.95,
        flicker: true,
        trail: []
      });
    }
  };

  const spawnConfetti = (x, y, count = 26) => {
    const colors = ['#fbbf24', '#c8102e', '#065935', '#fef3c7', '#10b981'];
    for (let i = 0; i < count; i += 1) {
      const angle = rand(-Math.PI * 0.9, -Math.PI * 0.1);
      const speed = rand(3.5, 9.5);
      confetti.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - rand(1, 3),
        w: rand(6, 10),
        h: rand(4, 7),
        rot: rand(0, Math.PI * 2),
        vRot: rand(-0.22, 0.22),
        color: colors[i % colors.length],
        alpha: 1
      });
    }
  };

  const launchRocket = (startXFrac, targetYFrac, delayMs, burstColor) => {
    setTimeout(() => {
      if (stopped) return;
      const sx = width * startXFrac;
      const sy = height + 10;
      const ty = height * targetYFrac;
      rockets.push({
        x: sx,
        y: sy,
        vx: rand(-1.6, 1.6),
        vy: -Math.sqrt(2 * 0.24 * (sy - ty)) - rand(0.5, 2),
        color: burstColor || pickColor(),
        trail: []
      });
    }, delayMs);
  };

  // Immediate center ribboncracker & corner cracker fountains on button click
  spawnBurst(width * 0.5, height * 0.48, prefersReducedMotion ? 28 : 76, '#fbbf24', true);
  spawnConfetti(width * 0.5, height * 0.5, prefersReducedMotion ? 16 : 42);

  if (!prefersReducedMotion) {
    // Bottom-left and bottom-right festive cracker fountains
    spawnBurst(width * 0.16, height * 0.72, 42, '#c8102e', true);
    spawnBurst(width * 0.84, height * 0.72, 42, '#10b981', true);
    spawnConfetti(width * 0.18, height * 0.82, 24);
    spawnConfetti(width * 0.82, height * 0.82, 24);

    // Choreographed aerial fireworks waves across 2.8 seconds
    launchRocket(0.24, 0.24, 140, '#fbbf24');
    launchRocket(0.76, 0.22, 240, '#10b981');
    launchRocket(0.5, 0.18, 420, '#ef4444');
    launchRocket(0.35, 0.28, 760, '#38bdf8');
    launchRocket(0.66, 0.26, 940, '#fde68a');
    launchRocket(0.18, 0.3, 1280, '#f472b6');
    launchRocket(0.82, 0.28, 1460, '#fbbf24');
    launchRocket(0.48, 0.2, 1750, '#10b981');
    launchRocket(0.32, 0.24, 2120, '#ef4444');
    launchRocket(0.68, 0.22, 2280, '#fbbf24');
  }

  const renderFrame = () => {
    ctx.clearRect(0, 0, width, height);

    // 1. Update & render climbing firework rockets
    for (let i = rockets.length - 1; i >= 0; i -= 1) {
      const r = rockets[i];
      r.trail.push({ x: r.x, y: r.y });
      if (r.trail.length > 10) r.trail.shift();

      r.x += r.vx;
      r.y += r.vy;
      r.vy += 0.24;

      ctx.save();
      for (let t = 0; t < r.trail.length; t += 1) {
        const pt = r.trail[t];
        const ratio = (t + 1) / r.trail.length;
        ctx.fillStyle = r.color;
        ctx.globalAlpha = ratio * 0.65;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 1.5 + ratio * 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(r.x, r.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (r.vy >= -0.6) {
        spawnBurst(r.x, r.y, 62, r.color, true);
        rockets.splice(i, 1);
      }
    }

    // 2. Update & render burst cracker particles
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 5) p.trail.shift();

      p.vx *= p.drag;
      p.vy *= p.drag;
      p.vy += p.gravity;
      p.x += p.vx;
      p.y += p.vy;
      p.alpha -= p.decay;

      if (p.alpha <= 0.02) {
        particles.splice(i, 1);
        continue;
      }

      const visibility = p.flicker && Math.random() > 0.62 ? 0.35 : 1;
      ctx.save();
      ctx.strokeStyle = p.color;
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.alpha * visibility);
      if (p.trail.length > 1) {
        ctx.lineWidth = p.size * 0.8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.trail[0].x, p.trail[0].y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 3. Update & render festive ribbon confetti
    for (let i = confetti.length - 1; i >= 0; i -= 1) {
      const c = confetti[i];
      c.vx *= 0.985;
      c.vy += 0.14;
      c.x += c.vx + Math.sin(c.rot) * 0.6;
      c.y += c.vy;
      c.rot += c.vRot;
      c.alpha -= 0.008;

      if (c.alpha <= 0.02 || c.y > height + 30) {
        confetti.splice(i, 1);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = Math.max(0, c.alpha);
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.restore();
    }

    if (!stopped || particles.length > 0 || rockets.length > 0 || confetti.length > 0) {
      animId = window.requestAnimationFrame(renderFrame);
    }
  };

  animId = window.requestAnimationFrame(renderFrame);

  return () => {
    stopped = true;
    window.removeEventListener('resize', resize);
    if (animId) window.cancelAnimationFrame(animId);
  };
}

export function GrandLaunchOverlay() {
  const [stage, setStage] = useState('checking'); // 'checking' | 'ready' | 'celebrating' | 'done' | 'hidden'
  const canvasRef = useRef(null);
  const cleanupShowRef = useRef(null);
  const forcedReplayRef = useRef(false);
  const launchVersionRef = useRef('1');

  useEffect(() => {
    let cancelled = false;
    const clearPending = () => {
      if (typeof document !== 'undefined') {
        document.documentElement.classList.remove('np-launch-pending');
      }
    };

    if (typeof window !== 'undefined') {
      window.__npLaunchMounted = true;
    }

    let forcedReplay = false;
    let cachedActive = false;
    try {
      const params = new URLSearchParams(window.location.search);
      forcedReplay = params.get('launch') === '1' || params.get('relaunch') === '1';
      forcedReplayRef.current = forcedReplay;
      cachedActive = window.localStorage.getItem(LAUNCH_ACTIVE_HINT_KEY) === '1';
    } catch (_) {}

    if (forcedReplay) {
      clearPending();
      setStage('ready');
      return () => {
        cancelled = true;
      };
    }

    let controller = null;
    let timer = null;
    let idleTimer = null;

    const checkLaunchStatus = () => {
      if (cancelled) return;
      controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      timer = controller ? setTimeout(() => controller.abort(), 3500) : null;

      fetch(`${API_BASE}/settings/launch-screen`, {
        method: 'GET',
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {})
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((payload) => {
          if (cancelled) return;
          const data = payload?.data || payload || {};
          const enabled = Boolean(data.enabled);
          const version = String(data.version || '1');
          launchVersionRef.current = version;

          let seenVersion = '';
          try {
            seenVersion = window.localStorage.getItem(LAUNCH_SEEN_VERSION_KEY) || '';
          } catch (_) {}

          if (enabled && seenVersion !== version) {
            try {
              window.localStorage.setItem(LAUNCH_ACTIVE_HINT_KEY, '1');
            } catch (_) {}
            clearPending();
            setStage('ready');
          } else {
            try {
              window.localStorage.removeItem(LAUNCH_ACTIVE_HINT_KEY);
            } catch (_) {}
            clearPending();
            setStage('hidden');
          }
        })
        .catch(() => {
          if (cancelled) return;
          try {
            window.localStorage.removeItem(LAUNCH_ACTIVE_HINT_KEY);
          } catch (_) {}
          clearPending();
          setStage('hidden');
        })
        .finally(() => {
          if (timer) clearTimeout(timer);
        });
    };

    if (cachedActive) {
      checkLaunchStatus();
    } else if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(checkLaunchStatus, { timeout: 1200 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(idleId);
        if (timer) clearTimeout(timer);
        if (controller) controller.abort();
      };
    } else {
      idleTimer = setTimeout(checkLaunchStatus, 600);
    }

    return () => {
      cancelled = true;
      if (idleTimer) clearTimeout(idleTimer);
      if (timer) clearTimeout(timer);
      if (controller) controller.abort();
    };
  }, []);

  // Lock page scrolling while curtains are closed so launch presentation sits cleanly centered
  useEffect(() => {
    if (stage === 'ready') {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [stage]);

  useEffect(() => {
    return () => {
      if (cleanupShowRef.current) cleanupShowRef.current();
    };
  }, []);

  const markSeen = useCallback(() => {
    try {
      window.localStorage.setItem(LAUNCH_SEEN_VERSION_KEY, launchVersionRef.current || '1');
      window.localStorage.removeItem(LAUNCH_ACTIVE_HINT_KEY);
    } catch (_) {}

    if (!forcedReplayRef.current) {
      fetch(`${API_BASE}/settings/launch-screen/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: launchVersionRef.current }),
        keepalive: true
      }).catch(() => {});
    }
  }, []);

  const handleLaunch = useCallback(() => {
    if (stage !== 'ready') return;
    markSeen();
    setStage('celebrating');

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    setTimeout(() => {
      cleanupShowRef.current = runFireworksShow(canvasRef.current, prefersReducedMotion);
    }, 30);

    const fadeMs = prefersReducedMotion ? 1400 : 3800;
    const hideMs = prefersReducedMotion ? 2000 : 4400;

    setTimeout(() => {
      setStage((prev) => (prev === 'celebrating' ? 'done' : prev));
    }, fadeMs);

    setTimeout(() => {
      if (cleanupShowRef.current) {
        cleanupShowRef.current();
        cleanupShowRef.current = null;
      }
      setStage('hidden');
    }, hideMs);
  }, [stage, markSeen]);

  const handleSkip = useCallback(() => {
    markSeen();
    setStage('hidden');
  }, [markSeen]);

  if (stage === 'checking' || stage === 'hidden') return null;

  return (
    <div
      className={`np-launch-overlay np-launch-overlay--${stage}`}
      role={stage === 'ready' ? 'dialog' : undefined}
      aria-modal={stage === 'ready' ? 'true' : undefined}
      aria-label="NP Grand Shopping Official Launch"
    >
      <div className="np-launch-backdrop" />
      <div className="np-launch-valance" aria-hidden="true" />
      <div className="np-curtain np-curtain--left" aria-hidden="true" />
      <div className="np-curtain np-curtain--right" aria-hidden="true" />
      <div className="np-ribbon-band" aria-hidden="true" />

      <div className="np-launch-center">

        <div className="np-launch-logo-ring">
          <div className="np-launch-logo-inner">
            <img src="/assets/brand-logo.png" alt="NP Grand Shopping" />
          </div>
        </div>

        <h1 className="np-launch-title">
          Welcome to <span>NP Grand Shopping</span>
        </h1>
        <p className="np-launch-sub">
          Everyday, Elevated — Handbags, Jewellery, Footwear &amp; Lifestyle Essentials now unveiled online.
        </p>

        <button
          type="button"
          className="np-launch-cta"
          onClick={handleLaunch}
          autoFocus
        >
          <span>Launch Website</span>
        </button>

        <div className="np-launch-skip-wrap">
          <button
            type="button"
            className="np-launch-skip"
            onClick={handleSkip}
          >
            Enter Store Directly &rarr;
          </button>
        </div>
      </div>

      {(stage === 'celebrating' || stage === 'done') && (
        <canvas ref={canvasRef} className="np-fireworks-canvas" aria-hidden="true" />
      )}
    </div>
  );
}

export default GrandLaunchOverlay;
