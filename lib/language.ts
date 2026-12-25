import type { LanguageCode } from './types.js';

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const TAMIL_RE = /[\u0B80-\u0BFF]/;

const HINGLISH_MARKERS = [
  'kal', 'aaj', 'nahi', 'nhi', 'nai', 'mera', 'meri', 'mere', 'ghar', 'karo', 'kardo',
  'bhejo', 'bhej', 'de', 'dena', 'dijiye', 'kripya', 'haan', 'ha', 'han', 'ji', 'theek',
  'thik', 'subah', 'shaam', 'dopahar', 'raat', 'pata', 'galat', 'samay', 'baje', 'paas',
  'abhi', 'nahin', 'lena', 'chahiye', 'cancel', 'mat', 'wapas', 'order', 'maine', 'kiya',
  'bhaiya', 'aayega', 'aao', 'mil', 'sakte', 'sakta', 'hoon', 'hun', 'hai', 'hain', 'kya',
  'kyun', 'kaise', 'kab', 'par', 'pe', 'me', 'mein', 'ko', 'se', 'wala', 'wali', 'banda',
  'dobara', 'phir', 'fir', 'bhi', 'bilkul', 'pukka', 'pakka', 'rakh', 'chhod', 'ruk',
];

const TANGLISH_MARKERS = [
  'naan', 'naanu', 'nalaiku', 'naalaiku', 'innaiku', 'iniku', 'illa', 'illai', 'venam',
  'vendaam', 'vendam', 'anupunga', 'anuppunga', 'varuma', 'veetu', 'veedu', 'mugavari',
  'thappu', 'sari', 'seri', 'kaalai', 'maala', 'maalai', 'madiyam', 'romba', 'nandri',
  'vanakkam', 'unga', 'enga', 'iruken', 'irukken', 'edukka', 'mudiyadhu', 'mudiyathu',
  'thirumbi', 'mattum', 'kudunga', 'podunga', 'enna', 'eppo', 'aama', 'aamam', 'ama',
  'anna', 'akka', 'thambi', 'veetla', 'office-la', 'neram', 'pakkam', 'teva', 'thevai',
];

export function detectLanguage(text: string, fallback: LanguageCode = 'EN'): LanguageCode {
  const clean = text.trim();
  if (!clean) return fallback;

  // Native scripts take priority
  if (TAMIL_RE.test(clean)) return 'TA';
  if (DEVANAGARI_RE.test(clean)) return 'HI';

  const lower = clean.toLowerCase();
  const tokens = lower.split(/[^a-z0-9-]+/).filter(Boolean);
  if (tokens.length === 0) return fallback;

  let hiScore = 0;
  let taScore = 0;

  for (const t of tokens) {
    if (HINGLISH_MARKERS.includes(t)) hiScore += 1;
    if (TANGLISH_MARKERS.includes(t)) taScore += 1;
  }

  // Strong multi-word phrase boosts
  if (/\b(order nahi kiya|ghar par nahi|kal bhej|galat address|nahi chahiye|haan theek hai|kal subah|kal shaam|wapas bhej)\b/i.test(lower)) {
    hiScore += 3;
  }
  if (/\b(naan order pannala|order pannala|naalaiku anupunga|veetla illa|vendam|mugavari thappu|seri ok|aama seri)\b/i.test(lower)) {
    taScore += 3;
  }

  if (taScore >= 2 && taScore >= hiScore) return 'TA';
  if (hiScore >= 2) return 'HINGLISH';
  if (taScore === 1 && tokens.length <= 4) return 'TA';
  if (hiScore === 1 && tokens.length <= 4) return 'HINGLISH';

  return 'EN';
}

export function languageLabel(code: LanguageCode): string {
  switch (code) {
    case 'EN':
      return 'English';
    case 'HI':
      return 'Hindi (हिन्दी)';
    case 'HINGLISH':
      return 'Hinglish';
    case 'TA':
      return 'Tamil (தமிழ்)';
  }
}

export function normalizeAllowedLanguage(preferred: LanguageCode, allowed: LanguageCode[]): LanguageCode {
  if (allowed.includes(preferred)) return preferred;
  return allowed[0] || 'EN';
}
