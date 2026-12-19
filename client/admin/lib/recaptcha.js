'use client';

const SITE_KEY = (process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY || '').trim();
const EXPLICITLY_ENABLED = process.env.NEXT_PUBLIC_RECAPTCHA_ENABLED === 'true';

export const isRecaptchaEnabled = EXPLICITLY_ENABLED;
export const recaptchaSiteKey = SITE_KEY;

const LOAD_TIMEOUT_MS = 12000;
const EXECUTE_TIMEOUT_MS = 10000;
const SCRIPT_SELECTOR = 'script[data-npgrand-recaptcha="v3"]';

let loadPromise = null;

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

export function resetRecaptcha() {
  loadPromise = null;
  if (typeof document === 'undefined') return;
  const stale = document.querySelector(SCRIPT_SELECTOR);
  if (stale) stale.remove();
}

function loadRecaptchaOnce() {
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
      cleanup();
      resolve(true);
    };

    const fail = (err, removeScript = false) => {
      if (settled) return;
      settled = true;
      cleanup();
      loadPromise = null;
      if (removeScript && typeof document !== 'undefined') {
        const el = document.querySelector(SCRIPT_SELECTOR);
        if (el) el.remove();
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
            fail(new Error('Google reCAPTCHA v3 execution is unavailable. Ensure a v3 site key is configured.'));
          }
        });
      } catch (_) {
        fail(new Error('Google reCAPTCHA failed to initialize. Please refresh and try again.'));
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

    // Single onload hook shared across script tag and window callback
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
    script.src = `https://www.google.com/recaptcha/api.js?onload=__npgrandRecaptchaOnload&render=${encodeURIComponent(SITE_KEY)}`;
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

    // Fallback poll in case onload fires before api.ready is attached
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

  if (isApiReady()) {
    return Promise.resolve(true);
  }
  if (loadPromise) {
    return loadPromise;
  }

  // Single-flight load with at most one clean retry if an existing stale script failed
  const hadExistingScript = Boolean(document.querySelector(SCRIPT_SELECTOR));
  loadPromise = loadRecaptchaOnce().catch((err) => {
    if (hadExistingScript) {
      resetRecaptcha();
      loadPromise = loadRecaptchaOnce();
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

    try {
      const api = window.grecaptcha;
      if (!api || typeof api.ready !== 'function') {
        finishErr(new Error('Google reCAPTCHA is unavailable right now. Please refresh and try again.'));
        return;
      }

      api.ready(() => {
        if (typeof api.execute !== 'function') {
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
      });
    } catch (_) {
      finishErr(new Error('Unable to run security verification. Please try again.'));
    }
  });
}

export async function executeRecaptcha(action = 'admin_login') {
  if (!EXPLICITLY_ENABLED) return '';
  if (!SITE_KEY) {
    throw new Error('Security verification is misconfigured (missing NEXT_PUBLIC_RECAPTCHA_SITE_KEY).');
  }

  try {
    await preloadRecaptcha();
    return await executeOnce(action);
  } catch (err) {
    const msg = err?.message || '';
    const isColdOrTimeout = /timed out|took too long|unavailable|failed to initialize/i.test(msg);
    if (!isColdOrTimeout) throw err;

    // On a cold first attempt, reset stale script state only if the API isn't ready and retry once cleanly
    if (!isApiReady()) {
      resetRecaptcha();
      await preloadRecaptcha();
    }
    return await executeOnce(action);
  }
}
