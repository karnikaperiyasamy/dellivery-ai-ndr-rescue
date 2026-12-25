import { getEnv } from './env.js';

export type ServiceabilityStatus = 'VERIFIED_SERVICEABLE' | 'UNSERVICEABLE' | 'UNVERIFIED';

export interface PincodeValidationResult {
  validFormat: boolean;
  pincode: string;
  serviceability: ServiceabilityStatus;
  note: string;
}

const PINCODE_REGEX = /^[1-9]\d{5}$/;

export function isValidIndianPincodeFormat(pin: string): boolean {
  return PINCODE_REGEX.test(pin.trim());
}

/**
 * Validates Indian 6-digit PIN format and optionally queries an external
 * serviceability integration when configured. Never treats valid PIN format
 * as proof of serviceability.
 */
export async function checkPincodeServiceability(pincode: string): Promise<PincodeValidationResult> {
  const normalized = pincode.trim();
  if (!isValidIndianPincodeFormat(normalized)) {
    return {
      validFormat: false,
      pincode: normalized,
      serviceability: 'UNVERIFIED',
      note: 'PIN code must be a valid 6-digit Indian postal code (cannot start with 0).',
    };
  }

  const env = getEnv();
  if (!env.SERVICEABILITY_API_URL) {
    return {
      validFormat: true,
      pincode: normalized,
      serviceability: 'UNVERIFIED',
      note: 'PIN format is valid, but live courier serviceability API is not configured — marked as UNVERIFIED.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const url = new URL(env.SERVICEABILITY_API_URL);
    url.searchParams.set('pincode', normalized);
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: env.SERVICEABILITY_API_KEY ? { 'x-api-key': env.SERVICEABILITY_API_KEY } : {},
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        validFormat: true,
        pincode: normalized,
        serviceability: 'UNVERIFIED',
        note: `Serviceability lookup returned HTTP ${res.status}; marked as UNVERIFIED.`,
      };
    }
    const data = (await res.json()) as { serviceable?: boolean };
    if (data.serviceable === true) {
      return {
        validFormat: true,
        pincode: normalized,
        serviceability: 'VERIFIED_SERVICEABLE',
        note: 'Verified serviceable by external serviceability API.',
      };
    }
    if (data.serviceable === false) {
      return {
        validFormat: true,
        pincode: normalized,
        serviceability: 'UNSERVICEABLE',
        note: 'PIN code reported as unserviceable by external serviceability API.',
      };
    }
    return {
      validFormat: true,
      pincode: normalized,
      serviceability: 'UNVERIFIED',
      note: 'Serviceability response ambiguous; marked as UNVERIFIED.',
    };
  } catch {
    return {
      validFormat: true,
      pincode: normalized,
      serviceability: 'UNVERIFIED',
      note: 'Serviceability API unreachable; marked as UNVERIFIED.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
