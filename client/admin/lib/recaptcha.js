'use client';

const SITE_KEY = (process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY || '').trim();
const EXPLICITLY_ENABLED = process.env.NEXT_PUBLIC_RECAPTCHA_ENABLED === 'true';

export const isRecaptchaEnabled = EXPLICITLY_ENABLED;
export const recaptchaSiteKey = SITE_KEY;

let scriptPromise = null;

function waitForGrecaptchaReady(timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    if (typeof window !== 'undefined' && typeof window.grecaptcha?.ready === 'function') {
      resolve(window.grecaptcha);
      return;
    }

    const start = Date.now();
    const interval = setInterval(() => {
      if (typeof window !== 'undefined' && typeof window.grecaptcha?.ready === 'function') {
        clearInterval(interval);
        resolve(window.grecaptcha);
        return;
      }
      if (Date.now() - start >= timeoutMs) {
        clearInterval(interval);
        reject(new Error('Google reCAPTCHA did not initialize in time. Please check network/ad-blocker and try again.'));
      }
    }, 50);
  });
}

export function preloadRecaptcha() {
  if (!EXPLICITLY_ENABLED || !SITE_KEY || typeof window === 'undefined') {
    return Promise.resolve(false);
  }
  if (typeof window.grecaptcha?.ready === 'function') {
    return Promise.resolve(true);
  }
  if (scriptPromise) {
    return scriptPromise;
  }

  scriptPromise = new Promise((resolve, reject) => {
    window.__npgrandRecaptchaOnload = () => {
      waitForGrecaptchaReady(5000).then(() => resolve(true)).catch(reject);
    };

    const existing = document.querySelector('script[data-npgrand-recaptcha="v3"]');
    if (existing) {
      waitForGrecaptchaReady(6000)
        .then(() => resolve(true))
        .catch(() => {
          existing.remove();
          scriptPromise = null;
          preloadRecaptcha().then(resolve).catch(reject);
        });
      return;
    }

    const script = document.createElement('script');
    script.src = `https://www.google.com/recaptcha/api.js?onload=__npgrandRecaptchaOnload&render=${encodeURIComponent(SITE_KEY)}`;
    script.async = true;
    script.defer = true;
    script.setAttribute('data-npgrand-recaptcha', 'v3');
    script.onload = () => {
      waitForGrecaptchaReady(6000)
        .then(() => resolve(true))
        .catch((err) => {
          scriptPromise = null;
          reject(err);
        });
    };
    script.onerror = () => {
      script.remove();
      scriptPromise = null;
      reject(new Error('Unable to load Google reCAPTCHA security script. Please check your connection or ad blocker.'));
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
    }, 8000);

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
