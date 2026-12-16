'use client';

const SITE_KEY = (process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY || '').trim();
const EXPLICITLY_ENABLED = process.env.NEXT_PUBLIC_RECAPTCHA_ENABLED === 'true';

export const isRecaptchaEnabled = EXPLICITLY_ENABLED;
export const recaptchaSiteKey = SITE_KEY;

let scriptPromise = null;

export function preloadRecaptcha() {
  if (!EXPLICITLY_ENABLED || !SITE_KEY || typeof window === 'undefined') {
    return Promise.resolve(false);
  }
  if (window.grecaptcha?.execute) {
    return Promise.resolve(true);
  }
  if (scriptPromise) {
    return scriptPromise;
  }

  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-npgrand-recaptcha="v3"]');
    if (existing) {
      if (window.grecaptcha?.execute) {
        resolve(true);
        return;
      }
      existing.addEventListener('load', () => resolve(true), { once: true });
      existing.addEventListener('error', () => {
        scriptPromise = null;
        reject(new Error('Unable to load Google reCAPTCHA security script.'));
      }, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(SITE_KEY)}`;
    script.async = true;
    script.defer = true;
    script.setAttribute('data-npgrand-recaptcha', 'v3');
    script.onload = () => resolve(true);
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('Unable to load Google reCAPTCHA security script. Please check your connection.'));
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
    }, 6000);

    try {
      const api = window.grecaptcha;
      if (!api || typeof api.ready !== 'function' || typeof api.execute !== 'function') {
        clearTimeout(timer);
        reject(new Error('Google reCAPTCHA is unavailable right now. Please refresh and try again.'));
        return;
      }
      api.ready(() => {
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
