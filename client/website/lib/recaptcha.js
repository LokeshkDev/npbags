'use client';

const SITE_KEY = (process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY || '').trim();
const EXPLICITLY_ENABLED = process.env.NEXT_PUBLIC_RECAPTCHA_ENABLED === 'true';

export const isRecaptchaEnabled = EXPLICITLY_ENABLED;
export const recaptchaSiteKey = SITE_KEY;

const LOAD_TIMEOUT_MS = 14000;
const EXECUTE_TIMEOUT_MS = 15000;
const SCRIPT_SELECTOR = 'script[data-npgrand-recaptcha="v3"]';
const API_HOSTS = [
  'https://www.google.com/recaptcha/api.js',
  'https://www.recaptcha.net/recaptcha/api.js'
];

let loadPromise = null;
let readyConfirmed = false;
let activeHostIndex = 0;
const inFlightExecutions = new Map();

function ensurePreconnect(href, key, crossOrigin = false) {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.querySelector(`link[data-npgrand-preconnect="${key}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'preconnect';
  link.href = href;
  if (crossOrigin) link.crossOrigin = 'anonymous';
  link.setAttribute('data-npgrand-preconnect', key);
  document.head.appendChild(link);
}

function isApiReady() {
  return (
    typeof window !== 'undefined' &&
    typeof window.grecaptcha?.ready === 'function' &&
    typeof window.grecaptcha?.execute === 'function'
  );
}

function clearRecaptchaGlobals() {
  if (typeof document !== 'undefined') {
    document
      .querySelectorAll(`${SCRIPT_SELECTOR}, script[src*="google.com/recaptcha"], script[src*="recaptcha.net/recaptcha"], script[src*="gstatic.com/recaptcha"]`)
      .forEach((el) => el.remove());
    document.querySelectorAll('.grecaptcha-badge').forEach((el) => {
      const parent = el.parentElement;
      if (parent && parent.parentElement === document.body && parent.children.length === 1) {
        parent.remove();
      } else {
        el.remove();
      }
    });
  }
  if (typeof window !== 'undefined') {
    try { delete window.grecaptcha; } catch (_) { window.grecaptcha = undefined; }
    try { delete window.___grecaptcha_cfg; } catch (_) { window.___grecaptcha_cfg = undefined; }
    try { delete window.__npgrandRecaptchaOnload; } catch (_) { window.__npgrandRecaptchaOnload = undefined; }
  }
}

export function resetRecaptcha(hard = false) {
  loadPromise = null;
  readyConfirmed = false;
  inFlightExecutions.clear();
  if (hard) {
    clearRecaptchaGlobals();
    return;
  }
  if (typeof document !== 'undefined') {
    const stale = document.querySelector(SCRIPT_SELECTOR);
    if (stale) stale.remove();
  }
}

function loadRecaptchaOnce(hostUrl) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let pollTimer = null;
    let timeoutTimer = null;
    let readyQueued = false;

    const cleanup = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
    };

    const succeed = () => {
      if (settled) return;
      settled = true;
      readyConfirmed = true;
      cleanup();
      resolve(true);
    };

    const fail = (err, hardReset = false) => {
      if (settled) return;
      settled = true;
      readyConfirmed = false;
      cleanup();
      loadPromise = null;
      if (hardReset) {
        clearRecaptchaGlobals();
      }
      reject(err);
    };

    const waitReadyCallback = () => {
      if (settled || readyQueued) return;
      if (typeof window === 'undefined' || typeof window.grecaptcha?.ready !== 'function') return;
      readyQueued = true;
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      try {
        window.grecaptcha.ready(() => {
          if (typeof window.grecaptcha?.execute === 'function') {
            succeed();
          } else {
            fail(new Error('Google reCAPTCHA v3 execution is unavailable. Ensure a v3 site key is configured.'), true);
          }
        });
      } catch (_) {
        fail(new Error('Google reCAPTCHA failed to initialize. Please refresh and try again.'), true);
      }
    };

    timeoutTimer = setTimeout(() => {
      fail(
        new Error('Security verification took too long to load. Please check your internet connection or ad blocker and try again.'),
        true
      );
    }, LOAD_TIMEOUT_MS);

    if (typeof window !== 'undefined' && typeof window.grecaptcha?.ready === 'function') {
      waitReadyCallback();
      return;
    }

    window.__npgrandRecaptchaOnload = () => {
      waitReadyCallback();
    };

    const existing = document.querySelector(SCRIPT_SELECTOR);
    if (existing) {
      pollTimer = setInterval(() => {
        if (typeof window !== 'undefined' && typeof window.grecaptcha?.ready === 'function') {
          waitReadyCallback();
        }
      }, 60);
      return;
    }

    const script = document.createElement('script');
    script.src = `${hostUrl}?onload=__npgrandRecaptchaOnload&render=${encodeURIComponent(SITE_KEY)}`;
    script.async = true;
    script.defer = true;
    script.setAttribute('data-npgrand-recaptcha', 'v3');
    script.onload = () => {
      waitReadyCallback();
    };
    script.onerror = () => {
      fail(
        new Error('Unable to load Google reCAPTCHA security script. Please check your connection or ad blocker.'),
        true
      );
    };
    document.head.appendChild(script);

    pollTimer = setInterval(() => {
      if (typeof window !== 'undefined' && typeof window.grecaptcha?.ready === 'function') {
        waitReadyCallback();
      }
    }, 80);
  });
}

export function preloadRecaptcha() {
  if (!EXPLICITLY_ENABLED || !SITE_KEY || typeof window === 'undefined') {
    return Promise.resolve(false);
  }
  ensurePreconnect('https://www.google.com', 'google-recaptcha');
  ensurePreconnect('https://www.gstatic.com', 'gstatic-recaptcha', true);
  ensurePreconnect('https://www.recaptcha.net', 'recaptcha-net');

  if (readyConfirmed && isApiReady()) {
    return Promise.resolve(true);
  }
  if (loadPromise) {
    return loadPromise;
  }

  const primaryHost = API_HOSTS[activeHostIndex] || API_HOSTS[0];
  loadPromise = loadRecaptchaOnce(primaryHost).catch((err) => {
    // Hard reset dirty globals and try alternate official Google endpoint once
    const nextIdx = (activeHostIndex + 1) % API_HOSTS.length;
    if (API_HOSTS[nextIdx] && API_HOSTS[nextIdx] !== primaryHost) {
      activeHostIndex = nextIdx;
      clearRecaptchaGlobals();
      loadPromise = loadRecaptchaOnce(API_HOSTS[nextIdx]);
      return loadPromise;
    }
    throw err;
  });

  return loadPromise;
}

function executeOnce(action) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('Security verification timed out. Please try again.'));
    }, EXECUTE_TIMEOUT_MS);

    const finishOk = (token) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(token);
    };

    const finishErr = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    };

    const runExecute = () => {
      try {
        const api = window.grecaptcha;
        if (!api || typeof api.execute !== 'function') {
          finishErr(new Error('Google reCAPTCHA v3 execution is unavailable. Ensure a v3 site key is configured.'));
          return;
        }
        Promise.resolve(api.execute(SITE_KEY, { action }))
          .then((token) => {
            if (!token) {
              finishErr(new Error('Failed to verify security check. Please refresh and try again.'));
              return;
            }
            finishOk(token);
          })
          .catch(() => {
            finishErr(new Error('Security verification failed. Ensure your reCAPTCHA v3 keys and domain are configured.'));
          });
      } catch (_) {
        finishErr(new Error('Unable to run security verification. Please try again.'));
      }
    };

    try {
      const api = window.grecaptcha;
      if (!api) {
        finishErr(new Error('Google reCAPTCHA is unavailable right now. Please refresh and try again.'));
        return;
      }
      if (readyConfirmed && typeof api.execute === 'function') {
        runExecute();
        return;
      }
      if (typeof api.ready === 'function') {
        api.ready(runExecute);
        return;
      }
      finishErr(new Error('Google reCAPTCHA is unavailable right now. Please refresh and try again.'));
    } catch (_) {
      finishErr(new Error('Unable to run security verification. Please try again.'));
    }
  });
}

export async function executeRecaptcha(action = 'submit') {
  if (!EXPLICITLY_ENABLED) return '';
  if (!SITE_KEY) {
    throw new Error('Security verification is misconfigured (missing NEXT_PUBLIC_RECAPTCHA_SITE_KEY).');
  }

  // Deduplicate simultaneous execute calls for the same action so rapid clicks cannot wedge grecaptcha
  const existingExec = inFlightExecutions.get(action);
  if (existingExec) {
    return existingExec;
  }

  const execPromise = (async () => {
    try {
      await preloadRecaptcha();
      return await executeOnce(action);
    } catch (err) {
      const msg = err?.message || '';
      const isColdOrTimeout = /timed out|took too long|unavailable|failed to initialize/i.test(msg);
      if (!isColdOrTimeout) throw err;

      // Always hard-reset stale/wedged globals and switch to alternate Google host on timeout
      activeHostIndex = (activeHostIndex + 1) % API_HOSTS.length;
      resetRecaptcha(true);
      await preloadRecaptcha();
      return await executeOnce(action);
    } finally {
      inFlightExecutions.delete(action);
    }
  })();

  inFlightExecutions.set(action, execPromise);
  return execPromise;
}
