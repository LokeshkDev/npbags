export function sanitizeText(value, maxLen = 300) {
  const cleaned = String(value ?? '')
    .replace(/\0/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/[<>]/g, '')
    .trim();
  return maxLen > 0 ? cleaned.slice(0, maxLen) : cleaned;
}

export function extractIndianPhoneDigits(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export function isValidIndianPhone(value) {
  return /^[6-9]\d{9}$/.test(extractIndianPhoneDigits(value));
}

export function isValidEmail(value) {
  const clean = String(value ?? '').trim();
  return clean.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

export function isValidPostalCode(value) {
  return /^\d{6}$/.test(String(value ?? '').trim());
}

export function validateCheckoutFields(formData = {}) {
  const errors = {};
  const name = sanitizeText(formData.name, 100);
  const email = sanitizeText(formData.email, 160).toLowerCase();
  const phoneDigits = extractIndianPhoneDigits(formData.phone);
  const line1 = sanitizeText(formData.address_line1, 200);
  const line2 = sanitizeText(formData.address_line2, 200);
  const city = sanitizeText(formData.city, 100);
  const state = sanitizeText(formData.state, 100);
  const postalCode = sanitizeText(formData.postal_code, 10);

  if (name.length < 2) errors.name = 'Please enter a valid full name (at least 2 characters).';
  if (!isValidEmail(email)) errors.email = 'Please enter a valid email address.';
  if (!/^[6-9]\d{9}$/.test(phoneDigits)) errors.phone = 'Please enter a valid 10-digit Indian mobile number.';
  if (line1.length < 3) errors.address_line1 = 'Please enter your complete street address / house no.';
  if (city.length < 2) errors.city = 'Please enter a valid city or town name.';
  if (!isValidPostalCode(postalCode)) errors.postal_code = 'Please enter a valid 6-digit PIN code.';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized: {
      name,
      email,
      phone: phoneDigits,
      address_line1: line1,
      address_line2: line2,
      city,
      state,
      postal_code: postalCode
    }
  };
}

export function validateAuthFields({ mode = 'login', name, email, phone, password }) {
  const cleanEmail = sanitizeText(email, 160).toLowerCase();
  if (!isValidEmail(cleanEmail)) {
    return { valid: false, message: 'Please enter a valid email address.' };
  }
  if (!password || String(password).length < 6) {
    return { valid: false, message: 'Password must be at least 6 characters long.' };
  }
  if (mode === 'register') {
    const cleanName = sanitizeText(name, 100);
    if (cleanName.length < 2) {
      return { valid: false, message: 'Full name must be at least 2 characters.' };
    }
    if (!isValidIndianPhone(phone)) {
      return { valid: false, message: 'Please enter a valid 10-digit mobile number.' };
    }
    return {
      valid: true,
      sanitized: { name: cleanName, email: cleanEmail, phone: extractIndianPhoneDigits(phone), password }
    };
  }
  return { valid: true, sanitized: { email: cleanEmail, password } };
}

export function validateContactFields({ name, email, subject, message }) {
  const cleanName = sanitizeText(name, 100);
  const cleanEmail = sanitizeText(email, 160).toLowerCase();
  const cleanSubject = sanitizeText(subject, 150);
  const cleanMessage = sanitizeText(message, 2000);

  if (cleanName.length < 2) return { valid: false, message: 'Please enter your full name (at least 2 characters).' };
  if (!isValidEmail(cleanEmail)) return { valid: false, message: 'Please enter a valid email address.' };
  if (cleanMessage.length < 5) return { valid: false, message: 'Please enter a message (at least 5 characters).' };

  return {
    valid: true,
    sanitized: { name: cleanName, email: cleanEmail, subject: cleanSubject, message: cleanMessage }
  };
}
