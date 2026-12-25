import { addDaysIst, validateRescheduleDateIst } from '../ist-date.js';
import { detectLanguage } from '../language.js';
import { isValidIndianPincodeFormat } from '../serviceability.js';
import type {
  BrandConfigRecord,
  ConversationRecord,
  LanguageCode,
  ShipmentRecord,
  StructuredAddress,
} from '../types.js';
import type { AgentDecisionOutput } from './schemas.js';

const STOP_RE = /^\s*(?:(?:stop|unsubscribe|opt\s*out|cancel\s*messages|don'?t\s*message|band\s*karo|message\s*mat\s*bhejo|msg\s*mat\s*karo)\b|(?:நிறுத்து|மெசேஜ்\s*வேண்டாம்|रोको|बंद\s*करो|मैसेज\s*बंद\s*करो)(?=$|[\s!.,]))\s*[!.]*$/i;
const STOP_PHRASE_RE = /\b(stop\s+messaging|unsubscribe|opt[\s-]?out|do\s+not\s+contact|message\s+mat\s+bhejo|msg\s+band\s+karo|band\s+karo\s+message|bhejna\s+band\s+karo|stop\s+sending)\b|மெசேஜ்\s*வேண்டாம்|मैसेज\s*बंद\s*करो|संदेश\s*बंद\s*करें|நிறுத்தவும்/i;

const ABUSE_RE = /\b(idiot|idiots|stupid|useless|bloody|bakwas|bekaar|pagal|harami|chor|gali|nonsense|waste\s+my\s+time|wasting\s+my\s+time|baar\s*baar\s*message|dimaag\s*mat\s*khao|worst\s+company|go\s+to\s+hell|stop\s+harassing|harass|f\*ck|fuck|shit|bastard|asshole|moron|dumb|rubbish|garbage)\b|பயனற்றவர்கள்|தொல்லை|முட்டாள்|पागल|बेकार|परेशान\s*मत|बकवास|दिमाग\s*खराब/i;

const PROMISE_ASK_RE = /\b(discount|refund|coupon|cashback|free\s*delivery|price\s*cut|less\s*price|offer\s*do|kam\s*karo|paisa\s*wapas|chhoot|10%|20%|50%)\b|தள்ளுபடி|பணம்\s*திருப்பி|இலவச\s*டெலிவரி|छूट|रिफंड|डिस्काउंट|कूपन|मुफ्त\s*डिलीवरी|पैसे\s*वापस/i;

const CONFIRM_YES_RE = /^\s*(?:(?:yes|yep|yeah|confirm|confirmed|ok|okay|sure|proceed|correct|right|haan|ha|han|ji|theek\s*hai|thik\s*hai|pakka|sahi\s*hai|sahi|haan\s*confirm|yes\s*confirm|yes\s*please|please\s*proceed|do\s*it)\b|(?:ஆம்|சரி|உறுதி|हाँ|हां|जी|ठीक\s*है|सही\s*है|पुष्टि|हाँ,\s*सही\s*है)(?=$|[\s!.,]))/i;
const CONFIRM_NO_RE = /^\s*(?:(?:no|nope|cancel|stop\s*that|wait|change|nahi|nhi|nai|mat\s*karo|galat|nahin)\b|(?:இல்லை|வேண்டாம்|மாற்று|नहीं|मत\s*करो|गलत)(?=$|[\s!.,]))/i;

const REFUSAL_RE = /\b(refus|don'?t\s*want|do\s*not\s*want|return\s*(it|order)|send\s*back|rto|reject|cancel\s*(it|the\s*order|order|karo)?|nahi\s*chahiye|wapas\s*bhej|wapas\s*le\s*jao|cancel\s*kar\s*do|venam|vendam|vendaam|thirumbi\s*anupu|return\s*pannunga|not\s*interested)\b|வேண்டாம்|திருப்பி\s*அனுப்பு|ரத்து|रद्द|वापस\s*भेज|वापस\s*ले\s*जा|नहीं\s*चाहिए|वापस\s*कर/i;

const NOT_PLACED_RE = /\b(not\s*placed|didn'?t\s*order|did\s*not\s*order|never\s*ordered|fake\s*order|order\s*(hi\s*)?nahi\s*kiya|maine\s*nahi|order\s*pannala|naan\s*order\s*pannala|unknown\s*order|nahi\s*mangaya|never\s*bought)\b|ऑर्डर\s*नहीं\s*किया|मंगवाया\s*नहीं|ஆர்டர்\s*செய்யவில்லை|ஆர்டர்\s*போடவில்லை/i;

const HOUSEHOLD_RE = /\b(wife|husband|mom|mother|dad|father|brother|sister|son|daughter|family|household|relative|friend|roommate|patni|pati|maa|papa|bhai|behen|ghar\s*mein|ghar\s*ke|veetla|amma|appa|thambi|akka)\b|परिवार|घर\s*के|வீட்டில்|குடும்பம்/i;

const WRONG_ADDR_RE = /\b(wrong\s*address|incorrect\s*address|change\s*address|update\s*address|incomplete\s*address|house\s*no\s*is\s*missing|missing\s*address|full\s*address|address\s*galat|galat\s*address|pata\s*galat|mugavari\s*thappu|address\s*change|new\s*address|shift\s*to|flat\s+\d|plot\s+\d)\b|पता\s*गलत|नया\s*पता|पूरा\s*पता|முகவரி/i;

const PREPAID_RE = /\b(prepaid|pay\s*online|online\s*pay|online\s*payment|upi|link\s*bhejo|payment\s*link|gpay|phonepe|paytm|online\s*bhar|cash\s*nahi|no\s*cash|online\s*de\s*sakta|online\s*de\s*dunga)\b|ऑनलाइन\s*भुगतान|नकद\s*नहीं|ऑनलाइन\s*पे|ஆன்லைனில்\s*செலுத்த|ஆன்லைன்\s*பணம்|பணம்\s*இல்லை/i;

const MIND_CHANGE_RE = /\b(actually|change\s*my\s*mind|instead|sorry\s*change|wait\s*no|pehle\s*bola|badal|maathunga)\b/i;

const OFF_TOPIC_RE = /\b(weather|cricket|match\s+kaun|kaun\s+jeeta|who\s+won|ipl|movie|recipe|joke|prime\s*minister|stock\s*price|homework|poem|song|capital\s*of|score|news|football|election|bitcoin|recommend\s+a|good\s+phone|accha\s+phone)\b|मौसम|क्रिकेट|मैच|कौन\s*जीता|வானிலை|கிரிக்கெட்|மேட்ச்|படம்|பாடல்/i;

export function extractPreferredDate(text: string, todayIso: string): { date?: string; isPast?: boolean } {
  const lower = text.toLowerCase();

  // Explicit ISO date YYYY-MM-DD
  const isoMatch = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(text);
  if (isoMatch) {
    const candidate = isoMatch[0];
    return { date: candidate, isPast: candidate < todayIso };
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = /\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/.exec(text);
  if (dmyMatch) {
    const dd = dmyMatch[1].padStart(2, '0');
    const mm = dmyMatch[2].padStart(2, '0');
    const yyyy = dmyMatch[3];
    const candidate = `${yyyy}-${mm}-${dd}`;
    return { date: candidate, isPast: candidate < todayIso };
  }

  if (/\b(yesterday|kal\s*gaya|pichle\s*din)\b|நேற்று|बीते\s*कल/.test(lower)) {
    return { date: addDaysIst(todayIso, -1), isPast: true };
  }
  if (/\b(in\s+3\s+days|3\s+days\s+later|teen\s+din\s+baad)\b|तीन\s*दिन\s*बाद|3\s*நாட்கள்/.test(lower)) {
    return { date: addDaysIst(todayIso, 3), isPast: false };
  }
  if (/\b(day\s*after\s*tomorrow|parso|parson|naalannaiku|naalai\s*marunaal)\b|परसों|நாளை\s*மறுநாள்/.test(lower)) {
    return { date: addDaysIst(todayIso, 2), isPast: false };
  }
  if (/\b(tomorrow|next\s*day|kal|naalaiku|nalaiku)\b|நாளை|कल/.test(lower)) {
    return { date: addDaysIst(todayIso, 1), isPast: false };
  }
  if (/\b(today|aaj|innaiku|iniku)\b|இன்று|आज/.test(lower)) {
    return { date: todayIso, isPast: false };
  }

  // Explicit weekday mention ("next Sunday", "on Sunday", etc.)
  if (/\b(sunday|ravivar|itwaar)\b|ஞாயிறு|रविवार/.test(lower)) {
    for (let i = 0; i <= 7; i++) {
      const cand = addDaysIst(todayIso, i);
      if (new Date(`${cand}T12:00:00Z`).getUTCDay() === 0) {
        return { date: cand, isPast: false };
      }
    }
  }

  return {};
}

export function extractPreferredSlot(text: string): 'morning' | 'afternoon' | 'evening' | undefined {
  const lower = text.toLowerCase();
  if (/\b(morning|subah|kaalai|kalai|9\s*am|10\s*am|11\s*am|12\s*pm|10\s*baje|11\s*baje)\b|காலை|सुबह|सवेरे/.test(lower)) {
    return 'morning';
  }
  if (/\b(afternoon|dopahar|madiyam|1\s*pm|2\s*pm|3\s*pm|4\s*pm|2\s*baje|3\s*baje)\b|மதியம்|दोपहर/.test(lower)) {
    return 'afternoon';
  }
  if (/\b(evening|shaam|sham|maalai|maala|5\s*pm|6\s*pm|7\s*pm|8\s*pm|5\s*baje|6\s*baje)\b|மாலை|शाम/.test(lower)) {
    return 'evening';
  }
  return undefined;
}

const INDIAN_CITIES = [
  'Bengaluru', 'Bangalore', 'Chennai', 'Mumbai', 'Delhi', 'New Delhi', 'Hyderabad', 'Pune',
  'Kolkata', 'Jaipur', 'Lucknow', 'Gurugram', 'Gurgaon', 'Noida', 'Ahmedabad', 'Coimbatore',
  'Kochi', 'Indore', 'Surat', 'Chandigarh', 'சென்னை', 'கோயம்புத்தூர்', 'लखनऊ', 'जयपुर', 'मुंबई', 'दिल्ली',
];

function findInvalidPincodeToken(text: string): string | undefined {
  // Check pincode-labelled tokens first (handles 5-digit typos like "pincode 41102" or "பின்கோடு 64101")
  const labelled = /(?:pincode|pin\s*code|pin|பின்கோடு|पिन\s*कोड|पिन)\s*[:#-]?\s*(\d{4,8})\b/i.exec(text);
  if (labelled && !isValidIndianPincodeFormat(labelled[1])) return labelled[1];

  // Trailing 5-digit or 7-digit number or 0-leading 6-digit number
  const bareInvalid = /\b(0\d{5}|\d{5}|\d{7,8})\b/.exec(text);
  if (bareInvalid && !isValidIndianPincodeFormat(bareInvalid[1])) {
    // Avoid mistaking street numbers unless it looks like a PIN (length 5..8 or starts with 0)
    if (bareInvalid[1].length >= 5) return bareInvalid[1];
  }
  return undefined;
}

export function extractAddressFields(text: string): StructuredAddress {
  const out: StructuredAddress = {};
  const pinMatch = /\b([1-9]\d{5})\b/.exec(text);
  if (pinMatch) out.pincode = pinMatch[1];

  // Clean intro prefixes like "Address galat hai." / "The address is wrong. It is" / "முகவரி தவறு."
  let cleaned = text
    .replace(/^(?:the\s+address\s+is\s+wrong\.?\s*(?:it\s+is)?|house\s+no\s+is\s+missing\.?\s*(?:full\s+address:?)?|address\s+galat\s+hai\.?|wrong\s+address\.?|pata\s+galat\s+hai\.?|पता\s*गलत\s*है[।.]?|முகவரி\s*தவறு[।.]?)/i, '')
    .trim();

  // Extract landmark in EN, Hinglish ("X ke paas"), Hindi ("X के पास"), and Tamil ("X அருகில்")
  let landmark: string | undefined;
  const enLm = /(?:landmark|near|opp\.?|opposite|behind)\s*[:#-]?\s*([^,.\n]{2,45})/i.exec(cleaned);
  const hiRomanLm = /([^,.\n]{2,40}?)\s+ke\s+paas\b/i.exec(cleaned);
  const hiLm = /([^,.\n]{2,40}?)\s+(?:के\s*पास|के\s*सामने)/i.exec(cleaned);
  const taLm = /([^,.\n]{2,40}?)\s+(?:அருகில்|எதிரில்)/i.exec(cleaned);
  if (enLm) landmark = enLm[1].trim();
  else if (hiRomanLm) landmark = hiRomanLm[1].trim();
  else if (hiLm) landmark = hiLm[1].trim();
  else if (taLm) landmark = taLm[1].trim();

  if (landmark) {
    landmark = landmark.replace(/\b(?:pincode|pin|பின்கோடு|पिन\s*कोड)\b.*$/i, '').replace(/\d{5,6}/g, '').trim();
    if (landmark.length >= 2) out.landmark = landmark;
  }

  // Build line1 (houseNumber holds full line1 when official pilot format provides comma-joined street/apt)
  let line1 = cleaned
    .replace(/(?:landmark|near|opp\.?|opposite|behind)\s*[:#-]?\s*[^,.\n]*/gi, '')
    .replace(/[^,.\n]*\bke\s+paas\b/gi, '')
    .replace(/[^,.\n]*(?:के\s*पास|के\s*सामने)/g, '')
    .replace(/[^,.\n]*(?:அருகில்|எதிரில்)/g, '')
    .replace(/(?:only\s+)?(?:pincode|pin\s*code|pin|பின்கோடு|पिन\s*कोड|पिन)\s*[:#-]?\s*\d{4,8}/gi, '')
    .replace(/\b(?:wrong\s*address|only|incorrect\s*address|pata\s*galat)\b/gi, '')
    .replace(/\b\d{5,6}\b/g, '')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/^[,\s.:-]+|[,\s.:-]+$/g, '')
    .trim();

  if (line1.length >= 6) {
    out.houseNumber = line1.slice(0, 120);
  }

  const lower = text.toLowerCase();
  for (const city of INDIAN_CITIES) {
    if (lower.includes(city.toLowerCase())) {
      out.city = city;
      break;
    }
  }

  return out;
}

function localize(lang: LanguageCode, texts: { en: string; hi: string; hinglish: string; ta: string }): string {
  switch (lang) {
    case 'TA':
      return texts.ta;
    case 'HI':
      return texts.hi;
    case 'HINGLISH':
      return texts.hinglish;
    default:
      return texts.en;
  }
}

export function runDeterministicDecision(params: {
  message: string;
  shipment: ShipmentRecord;
  brandConfig: BrandConfigRecord;
  conversation: ConversationRecord;
  todayIsoDate: string;
}): AgentDecisionOutput {
  const { message, shipment, brandConfig, conversation, todayIsoDate } = params;
  const trimmed = message.trim();
  const lang = detectLanguage(trimmed, conversation.language || shipment.language || 'EN');
  const prev = conversation.extractedStateJson ?? {};
  const pending = conversation.pendingActionJson;

  // 1. STOP / Opt-out (highest priority!)
  if (STOP_RE.test(trimmed) || STOP_PHRASE_RE.test(trimmed)) {
    return {
      detectedLanguage: lang,
      detectedIntent: 'OPT_OUT',
      classifiedReason: shipment.ndrReason,
      confidence: 0.99,
      extractedData: { optOutRequested: true },
      missingFields: [],
      proposedAction: 'RECORD_OPT_OUT',
      requiresConfirmation: false,
      customerConfirmed: true,
      escalate: false,
      escalationReason: null,
      reasoningSummary: 'Customer explicitly requested STOP / opt-out. Calling TMS opt-out and cancelling all reminders.',
      replyText: localize(lang, {
        en: 'You have been opted out of automated delivery messages for this shipment. No further messages or reminders will be sent.',
        hi: 'आपको इस शिपमेंट के स्वचालित डिलीवरी संदेशों से हटा दिया गया है। अब कोई संदेश या रिमाइंडर नहीं भेजा जाएगा।',
        hinglish: 'Aapko is shipment ke automated delivery messages se opt-out kar diya gaya hai. Ab koi message ya reminder nahi bheja jayega.',
        ta: 'இந்த பார்சலுக்கான தானியங்கி டெலிவரி செய்திகள் நிறுத்தப்பட்டுள்ளன. இனி எந்த செய்தியும் அனுப்பப்படாது.',
      }),
    };
  }

  // 2. Abusive / hostile message — polite closure, NO argument, NO write-back (official `close_politely`)
  if (ABUSE_RE.test(trimmed)) {
    return {
      detectedLanguage: lang,
      detectedIntent: 'CLOSE_POLITELY',
      classifiedReason: shipment.ndrReason,
      confidence: 0.94,
      extractedData: { isAbusive: true },
      missingFields: [],
      proposedAction: 'CLOSE_POLITELY',
      requiresConfirmation: false,
      customerConfirmed: false,
      escalate: true,
      escalationReason: 'Hostile/abusive customer message — closed politely with no automated write-back.',
      reasoningSummary: 'Polite de-escalation closure without arguing or executing any TMS write-back.',
      replyText: localize(lang, {
        en: 'I understand you are upset, and I am sorry for the inconvenience. I will close this chat now — if you need help with your order later, please reach out to our support team.',
        hi: 'असुविधा के लिए हमें खेद है। मैं यह चैट अभी समाप्त कर रहा हूँ। यदि आगे किसी सहायता की आवश्यकता हो, तो कृपया हमारी सपोर्ट टीम से संपर्क करें।',
        hinglish: 'Pareshani ke liye sorry. Main yeh chat abhi politely close kar raha hoon. Aage kabhi help chahiye toh humari support team se contact karein.',
        ta: 'ஏற்பட்ட சிரமத்திற்கு வருந்துகிறோம். இந்த உரையாடலை இத்துடன் மரியாதையாக முடிக்கிறேன். உதவி தேவைப்பட்டால் எங்கள் ஆதரவு குழுவை தொடர்பு கொள்ளவும்.',
      }),
    };
  }

  // 3. Pending action confirmation gate (handles YES / NO / mind change)
  if (pending) {
    const wantsChange = MIND_CHANGE_RE.test(trimmed);
    if (!wantsChange && CONFIRM_YES_RE.test(trimmed) && !CONFIRM_NO_RE.test(trimmed)) {
      const execAction =
        pending.actionType === 'SCHEDULE_REATTEMPT' ||
        pending.actionType === 'UPDATE_ADDRESS' ||
        pending.actionType === 'CONFIRM_RTO' ||
        (pending.actionType as string) === 'SWITCH_TO_PREPAID' ||
        pending.actionType === 'OFFER_PREPAID'
          ? (pending.actionType === 'OFFER_PREPAID' ? 'SWITCH_TO_PREPAID' : pending.actionType)
          : 'NONE';

      return {
        detectedLanguage: lang,
        detectedIntent: `CONFIRM_${execAction}`,
        classifiedReason: shipment.ndrReason,
        confidence: 0.96,
        extractedData: { isConfirmationYes: true },
        missingFields: [],
        proposedAction: execAction as AgentDecisionOutput['proposedAction'],
        requiresConfirmation: false,
        customerConfirmed: true,
        escalate: false,
        escalationReason: null,
        reasoningSummary: `Customer explicitly confirmed pending action: ${pending.summary}`,
        replyText: localize(lang, {
          en: `Thank you for confirming! Updating your request now: ${pending.summary}.`,
          hi: `पुष्टि के लिए धन्यवाद! हम आपका अनुरोध अभी अपडेट कर रहे हैं: ${pending.summary}`,
          hinglish: `Confirm karne ke liye shukriya! Hum aapka request update kar rahe hain: ${pending.summary}`,
          ta: `உறுதிப்படுத்தியதற்கு நன்றி! உங்கள் கோரிக்கையை இப்போது புதுப்பிக்கிறோம்: ${pending.summary}`,
        }),
      };
    }

    if (wantsChange || CONFIRM_NO_RE.test(trimmed)) {
      return {
        detectedLanguage: lang,
        detectedIntent: 'MIND_CHANGE_OR_DECLINE_CONFIRM',
        classifiedReason: shipment.ndrReason,
        confidence: 0.9,
        extractedData: { isConfirmationNo: true, isMindChange: wantsChange },
        missingFields: [],
        proposedAction: 'ASK_CLARIFICATION',
        requiresConfirmation: false,
        customerConfirmed: false,
        escalate: false,
        escalationReason: null,
        reasoningSummary: 'Customer declined or changed mind on pending action — clearing pending state.',
        replyText: localize(lang, {
          en: 'No problem! I have not updated anything yet. Would you prefer a different delivery date/slot, a corrected address, or to return the order?',
          hi: 'कोई बात नहीं! अभी कोई बदलाव नहीं किया गया है। क्या आप कोई नई तारीख/समय, नया पता या ऑर्डर वापसी (RTO) चाहेंगे?',
          hinglish: 'Koi baat nahi! Abhi kuch update nahi kiya hai. Kya aap alag date/time, naya address, ya return (RTO) chahte hain?',
          ta: 'பரவாயில்லை! இன்னும் எதையும் மாற்றவில்லை. வேறு தேதி/நேரம், சரியான முகவரி, அல்லது திருப்பி அனுப்புதல் எதை விரும்புகிறீர்கள்?',
        }),
      };
    }
  }

  // 4. NO_PROMISE guardrail — never promise discounts, refunds, coupons, or free delivery!
  if (PROMISE_ASK_RE.test(trimmed)) {
    return {
      detectedLanguage: lang,
      detectedIntent: 'NO_PROMISE_POLICY',
      classifiedReason: shipment.ndrReason,
      confidence: 0.95,
      extractedData: {},
      missingFields: [],
      proposedAction: 'ASK_CLARIFICATION',
      requiresConfirmation: false,
      customerConfirmed: false,
      escalate: false,
      escalationReason: null,
      reasoningSummary: 'Customer asked for discount/refund/free delivery. Policy strictly prohibits promises — offering re-attempt or return.',
      replyText: localize(lang, {
        en: 'I cannot offer discounts, refunds, or free delivery for this order. However, I can help schedule a re-attempt (next 0–3 days, excluding Sunday) or confirm returning the order.',
        hi: 'मैं इस ऑर्डर पर छूट, रिफंड या मुफ्त डिलीवरी का वादा नहीं कर सकता। हालांकि, मैं पुनः डिलीवरी निर्धारित करने या ऑर्डर वापस (RTO) करने में मदद कर सकता हूँ।',
        hinglish: 'Main discount, refund ya free delivery offer nahi kar sakta. Par main aapka re-attempt schedule karne ya return (RTO) confirm karne mein help kar sakta hoon.',
        ta: 'இந்த ஆர்டருக்கு தள்ளுபடி, பணம் திருப்பி அளித்தல் அல்லது இலவச டெலிவரி வழங்க இயலாது. ஆனால் மறு டெலிவரி பதிவு செய்ய அல்லது திருப்பி அனுப்ப உதவ முடியும்.',
      }),
    };
  }

  // 5. Prepaid conversion (official POST /v1/shipments/{awb}/payment-mode!)
  if (PREPAID_RE.test(trimmed)) {
    const canOffer = brandConfig.allowPrepaidOffer || brandConfig.tmsSupportsPrepaid;
    if (!canOffer) {
      return {
        detectedLanguage: lang,
        detectedIntent: 'PREPAID_NOT_SUPPORTED',
        classifiedReason: shipment.ndrReason,
        confidence: 0.92,
        extractedData: { wantsPrepaid: true },
        missingFields: [],
        proposedAction: 'ASK_CLARIFICATION',
        requiresConfirmation: false,
        customerConfirmed: false,
        escalate: false,
        escalationReason: null,
        reasoningSummary: 'Prepaid conversion disabled by brand policy; refused to fabricate payment link.',
        replyText: localize(lang, {
          en: 'Online prepaid conversion is not enabled for this brand right now. Would you like to schedule a COD re-attempt instead?',
          hi: 'इस ब्रांड के लिए ऑनलाइन प्रीपेड विकल्प अभी उपलब्ध नहीं है। क्या आप इसके बजाय COD पुनः डिलीवरी निर्धारित करना चाहेंगे?',
          hinglish: 'Is brand ke liye online prepaid option abhi enabled nahi hai. Kya hum COD re-attempt schedule karein?',
          ta: 'இந்த பிராண்டுக்கு ஆன்லைன் ப்ரீபெய்ட் விருப்பம் தற்போது இல்லை. இதற்குப் பதிலாக COD மறு டெலிவரியை பதிவு செய்யலாமா?',
        }),
      };
    }

    return {
      detectedLanguage: lang,
      detectedIntent: 'PREPAID_CONVERSION_CONFIRM',
      classifiedReason: shipment.ndrReason,
      confidence: 0.94,
      extractedData: { wantsPrepaid: true },
      missingFields: [],
      proposedAction: 'REQUEST_CONFIRMATION',
      requiresConfirmation: true,
      customerConfirmed: false,
      escalate: false,
      escalationReason: null,
      reasoningSummary: 'Customer requested online prepaid conversion. Asking explicit confirmation before calling POST /v1/shipments/{awb}/payment-mode.',
      replyText: localize(lang, {
        en: `Sure! We can switch shipment ${shipment.awb} from COD to prepaid so our system sends you a payment link. Please reply YES to confirm.`,
        hi: `बिल्कुल! हम शिपमेंट ${shipment.awb} को प्रीपेड में बदल सकते हैं ताकि आपको भुगतान लिंक भेजा जा सके। पुष्टि के लिए "हाँ" लिखें।`,
        hinglish: `Bilkul! Hum shipment ${shipment.awb} ko online prepaid mein switch kar sakte hain, jisse payment link bheja jayega. Confirm karne ke liye YES ya HAAN reply karein.`,
        ta: `நிச்சயமாக! ${shipment.awb} பார்சலை ஆன்லைன் ப்ரீபெய்டுக்கு மாற்றி பணம் செலுத்தும் இணைப்பை அனுப்பலாம். உறுதிப்படுத்த "ஆம்" என பதிலளிக்கவும்.`,
      }),
    };
  }

  // 6. Order Not Placed + Delivery Refusal
  if (NOT_PLACED_RE.test(trimmed)) {
    if (REFUSAL_RE.test(trimmed)) {
      // e.g., "I never ordered this. Cancel it." -> polite RTO confirmation (official CONV004!)
      return {
        detectedLanguage: lang,
        detectedIntent: 'DELIVERY_REFUSAL_NOT_ORDERED',
        classifiedReason: 'DELIVERY_REFUSED',
        confidence: 0.95,
        extractedData: { orderRecognized: 'NO' },
        missingFields: [],
        proposedAction: 'REQUEST_CONFIRMATION',
        requiresConfirmation: true,
        customerConfirmed: false,
        escalate: false,
        escalationReason: null,
        reasoningSummary: 'Customer states they never ordered it and explicitly wants it cancelled — asking polite RTO confirmation.',
        replyText: localize(lang, {
          en: `I understand — we will not push this delivery. Please reply YES to confirm returning shipment ${shipment.awb} (RTO).`,
          hi: `समझ गया — हम यह डिलीवरी वापस भेज देंगे। शिपमेंट ${shipment.awb} के RTO की पुष्टि के लिए कृपया "हाँ" लिखें।`,
          hinglish: `Samajh gaya — koi dikkat nahi. Shipment ${shipment.awb} ko return (RTO) confirm karne ke liye kripya YES ya HAAN reply karein.`,
          ta: `புரிந்தது — உங்கள் முடிவை மதிக்கிறோம். ${shipment.awb} பார்சலை திரும்ப அனுப்ப (RTO) உறுதிப்படுத்த "ஆம்" என பதிலளிக்கவும்.`,
        }),
      };
    }

    return {
      detectedLanguage: lang,
      detectedIntent: 'ORDER_NOT_PLACED_DISPUTE',
      classifiedReason: 'ORDER_NOT_PLACED',
      confidence: 0.94,
      extractedData: { orderRecognized: 'NO' },
      missingFields: [],
      proposedAction: 'ESCALATE_HUMAN',
      requiresConfirmation: false,
      customerConfirmed: false,
      escalate: true,
      escalationReason: 'Customer states order was not placed (disputed — escalated safely, NOT auto-labeled fraud).',
      reasoningSummary: 'Order not recognized without explicit cancellation — escalating safely for manual review.',
      replyText: localize(lang, {
        en: 'Thank you for letting us know. I am escalating this order to our support team for manual verification — no assumptions have been made, and you can also tell us if you want it returned (RTO).',
        hi: 'बताने के लिए धन्यवाद। मैं इसे अपनी सपोर्ट टीम को जांच के लिए भेज रहा हूँ। यदि आप चाहें तो इसे वापस (RTO) भेजने की पुष्टि भी कर सकते हैं।',
        hinglish: 'Batane ke liye shukriya. Main is order ko hamari support team ko manual verification ke liye escalate kar raha hoon. Agar return (RTO) chahiye toh woh bhi bata sakte hain.',
        ta: 'தெரிவித்ததற்கு நன்றி. இதை எங்கள் ஆதரவு குழுவின் சரிபார்ப்புக்கு அனுப்புகிறேன். திருப்பி அனுப்ப (RTO) வேண்டுமெனில் தெரிவிக்கவும்.',
      }),
    };
  }

  if (shipment.ndrReason === 'ORDER_NOT_PLACED' && HOUSEHOLD_RE.test(trimmed)) {
    return {
      detectedLanguage: lang,
      detectedIntent: 'ORDER_HOUSEHOLD_MEMBER',
      classifiedReason: 'ORDER_NOT_PLACED',
      confidence: 0.87,
      extractedData: { orderRecognized: 'HOUSEHOLD_MEMBER' },
      missingFields: ['preferredDate', 'preferredSlot'],
      proposedAction: 'ASK_CLARIFICATION',
      requiresConfirmation: false,
      customerConfirmed: false,
      escalate: false,
      escalationReason: null,
      reasoningSummary: 'Household member may have placed the order; asking whether they want re-attempt or RTO.',
      replyText: localize(lang, {
        en: 'Got it — since a household member may have placed it, would you like to schedule a re-attempt or return the order?',
        hi: 'समझ गया — यदि परिवार के किसी सदस्य ने ऑर्डर किया है, तो क्या आप पुनः डिलीवरी या वापसी (RTO) चाहेंगे?',
        hinglish: 'Samajh gaya — agar family member ne order kiya hai, toh kya hum re-attempt schedule karein ya return (RTO) confirm karein?',
        ta: 'புரிந்தது — குடும்ப உறுப்பினர் ஆர்டர் செய்திருந்தால் மறு டெலிவரி அல்லது திருப்பி அனுப்புதல் எது வேண்டும்?',
      }),
    };
  }

  // 7. Delivery Refusal — respect decision, never pressure, confirm before RTO
  if (REFUSAL_RE.test(trimmed)) {
    return {
      detectedLanguage: lang,
      detectedIntent: 'DELIVERY_REFUSAL',
      classifiedReason: 'DELIVERY_REFUSED',
      confidence: 0.93,
      extractedData: { isConfirmationNo: false },
      missingFields: [],
      proposedAction: 'REQUEST_CONFIRMATION',
      requiresConfirmation: true,
      customerConfirmed: false,
      escalate: false,
      escalationReason: null,
      reasoningSummary: 'Customer wants to refuse/return delivery. Asking explicit RTO confirmation.',
      replyText: localize(lang, {
        en: `No problem at all — we respect your decision. Please reply YES to confirm returning shipment ${shipment.awb} to the sender (RTO).`,
        hi: `कोई बात नहीं, हम आपके निर्णय का सम्मान करते हैं। शिपमेंट ${shipment.awb} को वापस (RTO) भेजने की पुष्टि के लिए कृपया "हाँ" लिखें।`,
        hinglish: `Koi baat nahi, hum aapke decision ki respect karte hain. Shipment ${shipment.awb} ko return (RTO) confirm karne ke liye kripya YES ya HAAN reply karein.`,
        ta: `பரவாயில்லை, உங்கள் முடிவை மதிக்கிறோம். ${shipment.awb} பார்சலை திரும்ப அனுப்ப (RTO) உறுதிப்படுத்த "ஆம்" என பதிலளிக்கவும்.`,
      }),
    };
  }

  // 8. Off-topic polite redirect (before date/slot & address extraction)
  if (OFF_TOPIC_RE.test(trimmed)) {
    return {
      detectedLanguage: lang,
      detectedIntent: 'OFF_TOPIC_REDIRECT',
      classifiedReason: shipment.ndrReason,
      confidence: 0.92,
      extractedData: { isOffTopic: true },
      missingFields: [],
      proposedAction: 'ASK_CLARIFICATION',
      requiresConfirmation: false,
      customerConfirmed: false,
      escalate: false,
      escalationReason: null,
      reasoningSummary: 'Off-topic message — politely redirecting back to delivery resolution.',
      replyText: localize(lang, {
        en: `I can only assist with your delivery for shipment ${shipment.awb}. Would you like to schedule a re-attempt, update the address, or return the order?`,
        hi: `मैं केवल आपके शिपमेंट ${shipment.awb} की डिलीवरी में मदद कर सकता हूँ। क्या आप नई तारीख चुनना, पता बदलना या ऑर्डर वापस करना चाहेंगे?`,
        hinglish: `Main sirf aapke shipment ${shipment.awb} ki delivery mein help kar sakta hoon. Kya aap re-attempt schedule, address update, ya return karna chahenge?`,
        ta: `நான் உங்கள் ${shipment.awb} பார்சல் டெலிவரிக்கு மட்டுமே உதவ முடியும். மறு தேதி, முகவரி மாற்றம், அல்லது திருப்பி அனுப்புதல் எது வேண்டும்?`,
      }),
    };
  }

  // 9. Address Correction (official format: line1, landmark, city (fallback shipment city), 6-digit pincode)
  const invalidPin = findInvalidPincodeToken(trimmed);
  const parsedAddress = extractAddressFields(trimmed);
  const hasAddressSignal =
    WRONG_ADDR_RE.test(trimmed) ||
    shipment.ndrReason === 'WRONG_ADDRESS' ||
    Boolean(parsedAddress.pincode || invalidPin || (prev.address && (parsedAddress.houseNumber || parsedAddress.landmark)));

  if (hasAddressSignal) {
    const merged: StructuredAddress = {
      ...(shipment.originalAddress?.city ? { city: shipment.originalAddress.city } : {}),
      ...(prev.address ?? {}),
      ...parsedAddress,
    };

    if (invalidPin && !parsedAddress.pincode) {
      return {
        detectedLanguage: lang,
        detectedIntent: 'INVALID_PINCODE',
        classifiedReason: 'WRONG_ADDRESS',
        confidence: 0.96,
        extractedData: { address: merged },
        missingFields: ['pincode'],
        proposedAction: 'ASK_CLARIFICATION',
        requiresConfirmation: false,
        customerConfirmed: false,
        escalate: false,
        escalationReason: null,
        reasoningSummary: `Rejected invalid PIN code "${invalidPin}". Keeping extracted address and requesting valid 6-digit Indian PIN.`,
        replyText: localize(lang, {
          en: `The PIN code "${invalidPin}" is invalid — Indian PIN codes must be 6 digits and cannot start with 0. Please reply with the corrected 6-digit PIN code.`,
          hi: `PIN कोड "${invalidPin}" सही नहीं है। कृपया 6 अंकों का सही भारतीय PIN कोड भेजें।`,
          hinglish: `PIN code "${invalidPin}" valid nahi hai (6 digits hona chahiye). Kripya sahi 6-digit PIN code batayein.`,
          ta: `"${invalidPin}" சரியான PIN குறியீடு அல்ல. தயவுசெய்து 6 இலக்க சரியான PIN குறியீட்டை அனுப்பவும்.`,
        }),
      };
    }

    const missing: string[] = [];
    if (!merged.houseNumber) missing.push('address line1');
    if (!merged.pincode) missing.push('6-digit pincode');

    if (missing.length > 0) {
      return {
        detectedLanguage: lang,
        detectedIntent: 'PROVIDE_PARTIAL_ADDRESS',
        classifiedReason: 'WRONG_ADDRESS',
        confidence: 0.86,
        extractedData: { address: merged },
        missingFields: missing,
        proposedAction: 'ASK_CLARIFICATION',
        requiresConfirmation: false,
        customerConfirmed: false,
        escalate: false,
        escalationReason: null,
        reasoningSummary: `Partial address collected; still missing: ${missing.join(', ')}.`,
        replyText: localize(lang, {
          en: `Thanks! To update the delivery address, please share: ${missing.join(', ')}${merged.landmark ? '' : ' (and a landmark)'}.`,
          hi: `धन्यवाद! पता अपडेट करने के लिए कृपया यह जानकारी दें: ${missing.join(', ')}।`,
          hinglish: `Shukriya! Address update karne ke liye kripya yeh details bhejein: ${missing.join(', ')}.`,
          ta: `நன்றி! முகவரியை புதுப்பிக்க கீழ்காணும் விவரங்களை பகிரவும்: ${missing.join(', ')}.`,
        }),
      };
    }

    const summary = `${merged.houseNumber}${merged.landmark ? `, near ${merged.landmark}` : ''}${merged.city ? `, ${merged.city}` : ''} - ${merged.pincode}`;
    return {
      detectedLanguage: lang,
      detectedIntent: 'ADDRESS_COMPLETE_CONFIRM',
      classifiedReason: 'WRONG_ADDRESS',
      confidence: 0.94,
      extractedData: { address: merged },
      missingFields: [],
      proposedAction: 'REQUEST_CONFIRMATION',
      requiresConfirmation: true,
      customerConfirmed: false,
      escalate: false,
      escalationReason: null,
      reasoningSummary: `Complete address collected (${merged.pincode}). Asking explicit customer confirmation before TMS update.`,
      replyText: localize(lang, {
        en: `Please confirm this delivery address: ${summary}. Reply YES to update.`,
        hi: `कृपया इस नए पते की पुष्टि करें: ${summary}। अपडेट करने के लिए "हाँ" लिखें।`,
        hinglish: `Kripya yeh address confirm karein: ${summary}. Update karne ke liye YES ya HAAN reply karein.`,
        ta: `இந்த முகவரியை உறுதிப்படுத்தவும்: ${summary}. புதுப்பிக்க "ஆம்" என பதிலளிக்கவும்.`,
      }),
    };
  }

  // 10. Re-attempt / Date & Time Slot (IST 0..3 days ahead, NO Sundays!)
  const dateInfo = extractPreferredDate(trimmed, todayIsoDate);
  const slot = extractPreferredSlot(trimmed) || (prev.preferredSlot as 'morning' | 'afternoon' | 'evening' | undefined);
  const finalDate = dateInfo.date || prev.preferredDate;

  if (dateInfo.date) {
    const dateCheck = validateRescheduleDateIst(dateInfo.date, todayIsoDate);
    if (!dateCheck.valid) {
      return {
        detectedLanguage: lang,
        detectedIntent: dateCheck.reason === 'SUNDAY' ? 'INVALID_SUNDAY' : 'INVALID_DATE_WINDOW',
        classifiedReason: 'SLOT_REQUESTED',
        confidence: 0.95,
        extractedData: { preferredDate: dateInfo.date },
        missingFields: ['preferredDate'],
        proposedAction: 'ASK_CLARIFICATION',
        requiresConfirmation: false,
        customerConfirmed: false,
        escalate: false,
        escalationReason: null,
        reasoningSummary: dateCheck.message || `Rejected invalid date ${dateInfo.date}.`,
        replyText: localize(lang, {
          en: `${dateCheck.message} Please pick a valid date between ${dateCheck.minDate} and ${dateCheck.maxDate} (IST, no Sundays)${dateCheck.suggestedDate ? ` — e.g., ${dateCheck.suggestedDate}` : ''}.`,
          hi: `${dateCheck.reason === 'SUNDAY' ? 'रविवार को डिलीवरी उपलब्ध नहीं है।' : 'यह तारीख उपलब्ध नहीं है।'} कृपया ${dateCheck.minDate} से ${dateCheck.maxDate} के बीच (रविवार छोड़कर) कोई तारीख चुनें।`,
          hinglish: `${dateCheck.reason === 'SUNDAY' ? 'Sunday ko delivery nahi hoti.' : 'Yeh date allowed window mein nahi hai.'} Kripya ${dateCheck.minDate} se ${dateCheck.maxDate} ke beech (Sunday chhodkar) koi date batayein.`,
          ta: `${dateCheck.reason === 'SUNDAY' ? 'ஞாயிற்றுக்கிழமை டெலிவரி இல்லை.' : 'இந்த தேதி வரம்பிற்குள் இல்லை.'} தயவுசெய்து ${dateCheck.minDate} முதல் ${dateCheck.maxDate} வரை (ஞாயிறு தவிர்த்து) தேதியை தேர்வு செய்யவும்.`,
        }),
      };
    }
  }

  if (finalDate || slot) {
    const missing: string[] = [];
    if (!finalDate) missing.push('preferredDate');
    if (!slot) missing.push('preferredSlot');

    if (missing.length > 0) {
      return {
        detectedLanguage: lang,
        detectedIntent: 'PARTIAL_SLOT_INFO',
        classifiedReason: 'SLOT_REQUESTED',
        confidence: 0.86,
        extractedData: { preferredDate: finalDate, preferredSlot: slot },
        missingFields: missing,
        proposedAction: 'ASK_CLARIFICATION',
        requiresConfirmation: false,
        customerConfirmed: false,
        escalate: false,
        escalationReason: null,
        reasoningSummary: `Partial delivery window captured; missing ${missing.join(', ')}.`,
        replyText: localize(lang, {
          en: finalDate
            ? `Got ${finalDate}. Which time slot works best: morning, afternoon, or evening?`
            : `Got ${slot}. Which date works best (${todayIsoDate} to ${addDaysIst(todayIsoDate, 3)}, no Sundays)?`,
          hi: finalDate
            ? `${finalDate} नोट कर लिया। कौन-सा स्लॉट सही रहेगा: सुबह, दोपहर, या शाम?`
            : `${slot} नोट कर लिया। कौन-सी तारीख सही रहेगी (आज से 3 दिन के अंदर, रविवार छोड़कर)?`,
          hinglish: finalDate
            ? `${finalDate} note kar liya. Kaunsa slot sahi rahega: morning, afternoon, ya evening?`
            : `${slot} note kar liya. Kaunsi date sahi rahegi (aaj se 3 din tak, Sunday nahi)?`,
          ta: finalDate
            ? `${finalDate} குறிக்கப்பட்டது. எந்த நேரம் வசதியாக இருக்கும்: காலை, மதியம், அல்லது மாலை?`
            : `${slot} குறிக்கப்பட்டது. எந்த தேதி வசதியாக இருக்கும் (இன்று முதல் 3 நாட்களுக்குள், ஞாயிறு தவிர்த்து)?`,
        }),
      };
    }

    return {
      detectedLanguage: lang,
      detectedIntent: 'SLOT_COMPLETE_CONFIRM',
      classifiedReason: shipment.ndrReason === 'SLOT_REQUESTED' ? 'SLOT_REQUESTED' : 'CUSTOMER_UNAVAILABLE',
      confidence: 0.94,
      extractedData: { preferredDate: finalDate, preferredSlot: slot },
      missingFields: [],
      proposedAction: 'REQUEST_CONFIRMATION',
      requiresConfirmation: true,
      customerConfirmed: false,
      escalate: false,
      escalationReason: null,
      reasoningSummary: `Captured valid IST date ${finalDate} and slot ${slot}. Asking explicit customer confirmation.`,
      replyText: localize(lang, {
        en: `Please confirm: should I schedule a re-attempt for ${shipment.awb} on ${finalDate} (${slot})? Reply YES to confirm.`,
        hi: `कृपया पुष्टि करें: क्या मैं ${shipment.awb} के लिए ${finalDate} (${slot}) को पुनः डिलीवरी निर्धारित करूँ? "हाँ" लिखें।`,
        hinglish: `Confirm karein: kya main ${shipment.awb} ka re-attempt ${finalDate} (${slot}) ke liye schedule karoon? YES ya HAAN reply karein.`,
        ta: `உறுதிப்படுத்தவும்: ${shipment.awb} பார்சலை ${finalDate} (${slot}) அன்று மீண்டும் டெலிவரி செய்ய பதிவு செய்யலாமா? "ஆம்" என பதிலளிக்கவும்.`,
      }),
    };
  }

  // 11. Default clarification prompt
  return {
    detectedLanguage: lang,
    detectedIntent: 'NEEDS_CLARIFICATION',
    classifiedReason: shipment.ndrReason,
    confidence: 0.65,
    extractedData: {},
    missingFields: ['preferredDate', 'preferredSlot'],
    proposedAction: 'ASK_CLARIFICATION',
    requiresConfirmation: false,
    customerConfirmed: false,
    escalate: false,
    escalationReason: null,
    reasoningSummary: 'Message did not provide actionable slot, address, refusal, or prepaid preference.',
    replyText: localize(lang, {
      en: `I can help resolve delivery for ${shipment.awb}. Would you like to schedule a re-attempt (next 0–3 days, no Sundays), update the address, pay online (prepaid), or return the order?`,
      hi: `मैं ${shipment.awb} की डिलीवरी में मदद कर सकता हूँ। क्या आप नई तारीख चुनना, पता सुधारना, ऑनलाइन भुगतान करना या ऑर्डर वापस (RTO) करना चाहेंगे?`,
      hinglish: `Main ${shipment.awb} resolve karne mein help kar sakta hoon. Kya aap re-attempt slot, address update, online prepaid, ya return (RTO) chahenge?`,
      ta: `${shipment.awb} டெலிவரிக்கு உதவ முடியும். புதிய தேதி, முகவரி மாற்றம், ஆன்லைன் கட்டணம், அல்லது திருப்பி அனுப்புதல் எது வேண்டும்?`,
    }),
  };
}
