'use client';

import React, { useState } from 'react';
import { submitContact } from '../../lib/api';
import { validateContactFields } from '../../lib/formValidation';

export function ContactFormClient() {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    subject: '',
    message: ''
  });
  const [status, setStatus] = useState({ state: 'idle', message: '' });

  const handleSubmit = async (e) => {
    e.preventDefault();
    const check = validateContactFields(formData);
    if (!check.valid) {
      setStatus({ state: 'error', message: check.message });
      return;
    }

    setStatus({ state: 'loading', message: '' });
    try {
      await submitContact(check.sanitized);
      setStatus({ state: 'success', message: 'Thank you! Your message has been sent. We will respond within 24 hours.' });
      setFormData({ name: '', email: '', subject: '', message: '' });
    } catch (err) {
      setStatus({ state: 'error', message: err.message || 'Failed to send message. Please try again.' });
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '18px' }}>
      <div>
        <label htmlFor="contact-name" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
          Your Name *
        </label>
        <input
          id="contact-name"
          type="text"
          required
          placeholder="Your full name"
          value={formData.name}
          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
          style={{ width: '100%', padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--line)' }}
        />
      </div>

      <div>
        <label htmlFor="contact-email" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
          Email Address *
        </label>
        <input
          id="contact-email"
          type="email"
          required
          placeholder="you@domain.com"
          value={formData.email}
          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
          style={{ width: '100%', padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--line)' }}
        />
      </div>

      <div>
        <label htmlFor="contact-subject" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
          Subject (optional)
        </label>
        <input
          id="contact-subject"
          type="text"
          placeholder="Order tracking, product inquiry, etc."
          value={formData.subject}
          onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
          style={{ width: '100%', padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--line)' }}
        />
      </div>

      <div>
        <label htmlFor="contact-message" style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
          Your Message *
        </label>
        <textarea
          id="contact-message"
          required
          rows={5}
          placeholder="How can we help you today?"
          value={formData.message}
          onChange={(e) => setFormData({ ...formData, message: e.target.value })}
          style={{ width: '100%', padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--line)', fontFamily: 'inherit' }}
        />
      </div>

      {status.state === 'success' && (
        <div style={{ color: 'var(--brand-green)', fontWeight: 600, fontSize: '14px', background: 'rgba(8, 166, 83, 0.08)', padding: '12px', borderRadius: '6px' }}>
          {status.message}
        </div>
      )}
      {status.state === 'error' && (
        <div style={{ color: 'var(--brand-red)', fontWeight: 600, fontSize: '14px', background: 'rgba(237, 28, 42, 0.08)', padding: '12px', borderRadius: '6px' }}>
          {status.message}
        </div>
      )}

      <button
        type="submit"
        className="btn"
        disabled={status.state === 'loading'}
        style={{ width: '100%', padding: '14px' }}
      >
        {status.state === 'loading' ? 'Sending message...' : 'Send Message →'}
      </button>
    </form>
  );
}
