'use client';

import React, { useEffect } from 'react';
import { isRecaptchaEnabled, recaptchaSiteKey, preloadRecaptcha } from '../../lib/recaptcha';

export { isRecaptchaEnabled };

export function RecaptchaBox() {
  useEffect(() => {
    if (isRecaptchaEnabled && recaptchaSiteKey) {
      preloadRecaptcha().catch(() => {});
    }
  }, []);

  if (!isRecaptchaEnabled) return null;

  if (!recaptchaSiteKey) {
    return (
      <div
        role="alert"
        style={{
          marginTop: '12px',
          padding: '10px 12px',
          borderRadius: '8px',
          background: '#fffbeb',
          border: '1px solid #fde68a',
          color: '#92400e',
          fontSize: '12px'
        }}
      >
        Google reCAPTCHA v3 is enabled, but `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` is missing.
      </div>
    );
  }

  return (
    <div
      data-testid="checkout-recaptcha-badge"
      data-recaptcha-mode="v3"
      data-recaptcha-sitekey={recaptchaSiteKey}
      style={{
        marginTop: '14px',
        fontSize: '11.5px',
        color: 'var(--muted)',
        lineHeight: 1.45,
        textAlign: 'center'
      }}
    >
      Protected silently by Google reCAPTCHA v3 ·{' '}
      <a
        href="https://policies.google.com/privacy"
        target="_blank"
        rel="noopener noreferrer"
        style={{ color: 'var(--muted)', textDecoration: 'underline' }}
      >
        Privacy
      </a>
      {' & '}
      <a
        href="https://policies.google.com/terms"
        target="_blank"
        rel="noopener noreferrer"
        style={{ color: 'var(--muted)', textDecoration: 'underline' }}
      >
        Terms
      </a>
    </div>
  );
}

export default RecaptchaBox;
