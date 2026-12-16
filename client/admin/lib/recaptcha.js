'use client';

const SITE_KEY = (process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY || '').trim();
const EXPLICITLY_ENABLED = process.env.NEXT_PUBLIC_RECAPTCHA_ENABLED === 'true';

export const isRecaptchaEnabled = EXPLICITLY_ENABLED;
export const recaptchaSiteKey = SITE_KEY;

let scriptPromise = null;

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

function waitForGrecaptchaReady(timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    let readyCallbackQueued = false;

    const finishWhenReady = (api) => {
      if (readyCallbackQueued) return;
      readyCallbackQueued = true;
      const remaining = Math.max(2000, timeoutMs - (Date.now() - start));
      const warmTimer = setTimeout(() => {
        reject(new Error('Google reCAPTCHA did not initialize in time. Please check your connection and try again.'));
      }, remaining);

      try {
        api.ready(() => {
          clearTimeout(warmTimer);
          resolve(api);
        });
      } catch (_) {
        clearTimeout(warmTimer);
        reject(new Error('Google reCAPTCHA failed to initialize. Please refresh and try again.'));
      }
    };

    if (typeof window !== 'undefined' && typeof window.grecaptcha?.ready === 'function') {
      finishWhenReady(window.grecaptcha);
      return;
    }

    const interval = setInterval(() => {
      if (typeof window !== 'undefined' && typeof window.grecaptcha?.ready === 'function') {
        clearInterval(interval);
        finishWhenReady(window.grecaptcha);
        return;
      }
      if (Date.now() - start >= timeoutMs) {
        clearInterval(interval);
        reject(new Error('Google reCAPTCHA did not load in time. Please check your connection or ad blocker.'));
      }
    }, 50);
  });
}

export function preloadRecaptcha() {
  if (!EXPLICITLY_ENABLED || !SITE_KEY || typeof window === 'undefined') {
    return Promise.resolve(false);
  }
  ensurePreconnect('https://www.google.com', 'google-recaptcha');
  ensurePreconnect('https://www.gstatic.com', 'gstatic-recaptcha', true);

  if (typeof window.grecaptcha?.ready === 'function' && typeof window.grecaptcha?.execute === 'function') {
    return Promise.resolve(true);
  }
  if (scriptPromise) {
    return scriptPromise;
  }

  scriptPromise = new Promise((resolve, reject) => {
    let settled = false;
    const settleResolve = () => {
      if (settled) return;
      settled = true;
      resolve(true);
    };
    const settleReject = (err) => {
      if (settled) return;
      settled = true;
      scriptPromise = null;
      reject(err);
    };

    window.__npgrandRecaptchaOnload = () => {
      waitForGrecaptchaReady(15000).then(settleResolve).catch(settleReject);
    };

    const existing = document.querySelector('script[data-npgrand-recaptcha="v3"]');
    if (existing) {
      waitForGrecaptchaReady(15000)
        .then(settleResolve)
        .catch(() => {
          existing.remove();
          scriptPromise = null;
          if (!settled) {
            settled = true;
            preloadRecaptcha().then(resolve).catch(reject);
          }
        });
      return;
    }

    const script = document.createElement('script');
    script.src = `https://www.google.com/recaptcha/api.js?onload=__npgrandRecaptchaOnload&render=${encodeURIComponent(SITE_KEY)}`;
    script.async = true;
    script.defer = true;
    script.setAttribute('data-npgrand-recaptcha', 'v3');
    script.onload = () => {
      waitForGrecaptchaReady(15000).then(settleResolve).catch(settleReject);
    };
    script.onerror = () => {
      script.remove();
      settleReject(new Error('Unable to load Google reCAPTCHA security script. Please check your connection or ad blocker.'));
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

export async function executeRecaptcha(action = 'admin_login') {
  if (!EXPLICITLY_ENABLED) return '';
  if (!SITE_KEY) {
    throw new Error('Security verification is misconfigured (missing NEXT_PUBLIC_RECAPTCHA_SITE_KEY).');
  }

  await preloadRecaptcha();

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Security verification timed out. Please try again.'));
    }, 15000);

    try {
      const api = window.grecaptcha;
      if (!api || typeof api.ready !== 'function') {
        clearTimeout(timer);
        reject(new Error('Google reCAPTCHA is unavailable right now. Please refresh and try again.'));
        return;
      }

      api.ready(() => {
        if (typeof api.execute !== 'function') {
          clearTimeout(timer);
          reject(new Error('Google reCAPTCHA v3 execution is unavailable. Ensure a v3 site key is configured.'));
          return;
        }
        Promise.resolve(api.execute(SITE_KEY, { action }))
          .then((token) => {
            clearTimeout(timer);
            if (!token) {
              reject(new Error('Failed to verify security check. Please refresh and try again.'));
              return;
            }
            resolve(token);
          })
          .catch(() => {
            clearTimeout(timer);
            reject(new Error('Security verification failed. Ensure your reCAPTCHA v3 keys and domain are configured.'));
          });
      });
    } catch (_) {
      clearTimeout(timer);
      reject(new Error('Unable to run security verification. Please try again.'));
    }
  });
}
