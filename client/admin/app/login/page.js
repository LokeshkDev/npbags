'use client';

import React, { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Icon } from '../../components/Icons';
import { loginAdmin, setAdminToken, removeAdminToken } from '../../lib/api';

const RECAPTCHA_ENABLED = process.env.NEXT_PUBLIC_RECAPTCHA_ENABLED === 'true';
const RECAPTCHA_SITE_KEY = (process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY || '').trim();

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isExpired = searchParams?.get('expired') === '1';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isExpired) {
      removeAdminToken();
    }
    if (RECAPTCHA_ENABLED && RECAPTCHA_SITE_KEY) {
      import('../../lib/recaptcha').then((m) => m.preloadRecaptcha()).catch(() => {});
    }
  }, [isExpired]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const recaptchaToken = RECAPTCHA_ENABLED
        ? await (await import('../../lib/recaptcha')).executeRecaptcha('admin_login')
        : '';
      const data = await loginAdmin(email, password, recaptchaToken);
      if (data && data.token) {
        setAdminToken(data.token);
        if (typeof window !== 'undefined' && data.user) {
          localStorage.setItem('npgrand_admin_user', JSON.stringify(data.user));
        }
        router.push('/dashboard');
      } else {
        setError('Login failed: No authorization token received.');
      }
    } catch (err) {
      setError(err.message || 'Invalid administrator credentials. Please check your email and password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#191f1c', padding: '20px' }}>
      <div style={{ width: '100%', maxWidth: '420px', background: '#ffffff', borderRadius: '16px', padding: '36px 32px', boxShadow: '0 25px 60px rgba(0,0,0,0.3)' }}>
        <div style={{ textAlign: 'center', marginBottom: '28px' }}>
          <img
            src="/assets/brand-logo.png"
            alt="NP Grand"
            style={{ height: '44px', width: 'auto', marginBottom: '16px' }}
          />
          <h1 style={{ fontSize: '20px', fontWeight: 700, color: 'var(--ink)', fontFamily: 'var(--font-heading)' }}>
            Admin Control Center
          </h1>
          <p style={{ color: 'var(--muted)', fontSize: '13px', marginTop: '6px' }}>
            Authorized administrative access only
          </p>
        </div>

        {error && (
          <div style={{ background: isExpired && !loading ? '#fffbeb' : '#fef2f2', color: isExpired && !loading ? '#b45309' : '#991b1b', padding: '10px 14px', borderRadius: '8px', fontSize: '13px', marginBottom: '20px', border: `1px solid ${isExpired && !loading ? '#fde68a' : '#fecaca'}` }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Admin Email Address</label>
            <div style={{ position: 'relative' }}>
              <input
                type="email"
                className="form-control"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                style={{ paddingLeft: '38px' }}
              />
              <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)', display: 'flex' }}>
                <Icon name="mail" size={16} />
              </span>
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: '24px' }}>
            <label className="form-label">Password</label>
            <div style={{ position: 'relative' }}>
              <input
                type="password"
                className="form-control"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                style={{ paddingLeft: '38px' }}
              />
              <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)', display: 'flex' }}>
                <Icon name="shieldCheck" size={16} />
              </span>
            </div>
          </div>

          <button
            type="submit"
            className="admin-btn admin-btn-primary"
            disabled={loading}
            style={{ width: '100%', padding: '12px', fontSize: '14px', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
          >
            <Icon name="check" size={16} />
            <span>{loading ? 'Authenticating...' : 'Sign In to Dashboard'}</span>
          </button>

          {RECAPTCHA_ENABLED && (
            <div style={{ marginTop: '14px', fontSize: '11.5px', color: 'var(--muted)', textAlign: 'center', lineHeight: 1.45 }}>
              Protected silently by Google reCAPTCHA v3 ·{' '}
              <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--muted)', textDecoration: 'underline' }}>
                Privacy
              </a>
              {' & '}
              <a href="https://policies.google.com/terms" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--muted)', textDecoration: 'underline' }}>
                Terms
              </a>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <React.Suspense fallback={<div style={{ minHeight: '100vh', background: '#191f1c' }} />}>
      <LoginForm />
    </React.Suspense>
  );
}

