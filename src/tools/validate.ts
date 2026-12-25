import { InputError, roundTo, type Args } from '../schemas.js';

const IBAN_SPECS: Record<string, { length: number; country: string }> = {
  AD: { length: 24, country: 'Andorra' },
  AE: { length: 23, country: 'United Arab Emirates' },
  AL: { length: 28, country: 'Albania' },
  AT: { length: 20, country: 'Austria' },
  AZ: { length: 28, country: 'Azerbaijan' },
  BA: { length: 20, country: 'Bosnia and Herzegovina' },
  BE: { length: 16, country: 'Belgium' },
  BG: { length: 22, country: 'Bulgaria' },
  BH: { length: 22, country: 'Bahrain' },
  BI: { length: 27, country: 'Burundi' },
  BR: { length: 29, country: 'Brazil' },
  BY: { length: 28, country: 'Belarus' },
  CH: { length: 21, country: 'Switzerland' },
  CR: { length: 22, country: 'Costa Rica' },
  CY: { length: 28, country: 'Cyprus' },
  CZ: { length: 24, country: 'Czechia' },
  DE: { length: 22, country: 'Germany' },
  DJ: { length: 27, country: 'Djibouti' },
  DK: { length: 18, country: 'Denmark' },
  DO: { length: 28, country: 'Dominican Republic' },
  EE: { length: 20, country: 'Estonia' },
  EG: { length: 29, country: 'Egypt' },
  ES: { length: 24, country: 'Spain' },
  FI: { length: 18, country: 'Finland' },
  FK: { length: 18, country: 'Falkland Islands' },
  FO: { length: 18, country: 'Faroe Islands' },
  FR: { length: 27, country: 'France' },
  GB: { length: 22, country: 'United Kingdom' },
  GE: { length: 22, country: 'Georgia' },
  GI: { length: 23, country: 'Gibraltar' },
  GL: { length: 18, country: 'Greenland' },
  GR: { length: 27, country: 'Greece' },
  GT: { length: 28, country: 'Guatemala' },
  HR: { length: 21, country: 'Croatia' },
  HU: { length: 28, country: 'Hungary' },
  IE: { length: 22, country: 'Ireland' },
  IL: { length: 23, country: 'Israel' },
  IQ: { length: 23, country: 'Iraq' },
  IS: { length: 26, country: 'Iceland' },
  IT: { length: 27, country: 'Italy' },
  JO: { length: 30, country: 'Jordan' },
  KW: { length: 30, country: 'Kuwait' },
  KZ: { length: 20, country: 'Kazakhstan' },
  LB: { length: 28, country: 'Lebanon' },
  LC: { length: 32, country: 'Saint Lucia' },
  LI: { length: 21, country: 'Liechtenstein' },
  LT: { length: 20, country: 'Lithuania' },
  LU: { length: 20, country: 'Luxembourg' },
  LV: { length: 21, country: 'Latvia' },
  LY: { length: 25, country: 'Libya' },
  MC: { length: 27, country: 'Monaco' },
  MD: { length: 24, country: 'Moldova' },
  ME: { length: 22, country: 'Montenegro' },
  MK: { length: 19, country: 'North Macedonia' },
  MN: { length: 20, country: 'Mongolia' },
  MR: { length: 27, country: 'Mauritania' },
  MT: { length: 31, country: 'Malta' },
  MU: { length: 30, country: 'Mauritius' },
  NI: { length: 28, country: 'Nicaragua' },
  NL: { length: 18, country: 'Netherlands' },
  NO: { length: 15, country: 'Norway' },
  OM: { length: 23, country: 'Oman' },
  PK: { length: 24, country: 'Pakistan' },
  PL: { length: 28, country: 'Poland' },
  PS: { length: 29, country: 'Palestine' },
  PT: { length: 25, country: 'Portugal' },
  QA: { length: 29, country: 'Qatar' },
  RO: { length: 24, country: 'Romania' },
  RS: { length: 22, country: 'Serbia' },
  RU: { length: 33, country: 'Russia' },
  SA: { length: 24, country: 'Saudi Arabia' },
  SC: { length: 31, country: 'Seychelles' },
  SD: { length: 18, country: 'Sudan' },
  SE: { length: 24, country: 'Sweden' },
  SI: { length: 19, country: 'Slovenia' },
  SK: { length: 24, country: 'Slovakia' },
  SM: { length: 27, country: 'San Marino' },
  SO: { length: 23, country: 'Somalia' },
  ST: { length: 25, country: 'Sao Tome and Principe' },
  SV: { length: 28, country: 'El Salvador' },
  TL: { length: 23, country: 'Timor-Leste' },
  TN: { length: 24, country: 'Tunisia' },
  TR: { length: 26, country: 'Turkey' },
  UA: { length: 29, country: 'Ukraine' },
  VA: { length: 22, country: 'Vatican City' },
  VG: { length: 24, country: 'British Virgin Islands' },
  XK: { length: 20, country: 'Kosovo' },
  YE: { length: 30, country: 'Yemen' },
};

const EU_VAT_SPECS: Record<string, { country: string; pattern: RegExp; isEuMember: boolean }> = {
  AT: { country: 'Austria', pattern: /^ATU\d{8}$/, isEuMember: true },
  BE: { country: 'Belgium', pattern: /^BE[01]\d{9}$/, isEuMember: true },
  BG: { country: 'Bulgaria', pattern: /^BG\d{9,10}$/, isEuMember: true },
  CY: { country: 'Cyprus', pattern: /^CY\d{8}[A-Z]$/, isEuMember: true },
  CZ: { country: 'Czechia', pattern: /^CZ\d{8,10}$/, isEuMember: true },
  DE: { country: 'Germany', pattern: /^DE\d{9}$/, isEuMember: true },
  DK: { country: 'Denmark', pattern: /^DK\d{8}$/, isEuMember: true },
  EE: { country: 'Estonia', pattern: /^EE\d{9}$/, isEuMember: true },
  EL: { country: 'Greece', pattern: /^EL\d{9}$/, isEuMember: true },
  ES: { country: 'Spain', pattern: /^ES([A-Z]\d{7}[A-Z0-9]|\d{8}[A-Z])$/, isEuMember: true },
  FI: { country: 'Finland', pattern: /^FI\d{8}$/, isEuMember: true },
  FR: { country: 'France', pattern: /^FR[A-HJ-NP-Z0-9]{2}\d{9}$/, isEuMember: true },
  HR: { country: 'Croatia', pattern: /^HR\d{11}$/, isEuMember: true },
  HU: { country: 'Hungary', pattern: /^HU\d{8}$/, isEuMember: true },
  IE: { country: 'Ireland', pattern: /^IE(\d{7}[A-Z]{1,2}|\d[A-Z+*]\d{5}[A-Z])$/, isEuMember: true },
  IT: { country: 'Italy', pattern: /^IT\d{11}$/, isEuMember: true },
  LT: { country: 'Lithuania', pattern: /^LT(\d{9}|\d{12})$/, isEuMember: true },
  LU: { country: 'Luxembourg', pattern: /^LU\d{8}$/, isEuMember: true },
  LV: { country: 'Latvia', pattern: /^LV\d{11}$/, isEuMember: true },
  MT: { country: 'Malta', pattern: /^MT\d{8}$/, isEuMember: true },
  NL: { country: 'Netherlands', pattern: /^NL\d{9}B\d{2}$/, isEuMember: true },
  PL: { country: 'Poland', pattern: /^PL\d{10}$/, isEuMember: true },
  PT: { country: 'Portugal', pattern: /^PT\d{9}$/, isEuMember: true },
  RO: { country: 'Romania', pattern: /^RO\d{2,10}$/, isEuMember: true },
  SE: { country: 'Sweden', pattern: /^SE\d{12}$/, isEuMember: true },
  SI: { country: 'Slovenia', pattern: /^SI\d{8}$/, isEuMember: true },
  SK: { country: 'Slovakia', pattern: /^SK\d{10}$/, isEuMember: true },
  XI: {
    country: 'United Kingdom (Northern Ireland EU VAT Protocol)',
    pattern: /^XI(\d{9}|\d{12}|GD\d{3}|HA\d{3})$/,
    isEuMember: false,
  },
};

function expandAlphaNumericToDigits(alnum: string): string {
  let out = '';
  for (let i = 0; i < alnum.length; i += 1) {
    const code = alnum.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      out += alnum[i];
    } else if (code >= 65 && code <= 90) {
      out += String(code - 55);
    } else {
      throw new Error('Unexpected character in mod-97 input');
    }
  }
  return out;
}

function mod97IsOne(alnum: string): boolean {
  const expanded = expandAlphaNumericToDigits(alnum);
  return BigInt(expanded) % 97n === 1n;
}

export function validateIban(raw: string) {
  const normalized = raw.replace(/[\s-]+/g, '').toUpperCase();
  const errors: string[] = [];
  const countryCode = normalized.slice(0, 2);
  const checkDigits = normalized.slice(2, 4);
  const spec = IBAN_SPECS[countryCode];

  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]+$/.test(normalized)) {
    errors.push('IBAN must start with 2 country letters, 2 check digits, and alphanumeric BBAN');
  }
  if (!spec) {
    errors.push(`Unsupported or unknown IBAN country code: ${countryCode || '(missing)'}`);
  } else if (normalized.length !== spec.length) {
    errors.push(
      `Invalid IBAN length for ${countryCode}: expected ${spec.length}, got ${normalized.length}`,
    );
  }
  if (/^\d{2}$/.test(checkDigits)) {
    const num = Number(checkDigits);
    if (num < 2 || num > 98) {
      errors.push('IBAN check digits must be between 02 and 98 per ISO 13616');
    }
  }

  let checksumValid = false;
  if (errors.length === 0) {
    const rearranged = normalized.slice(4) + normalized.slice(0, 4);
    checksumValid = mod97IsOne(rearranged);
    if (!checksumValid) {
      errors.push('ISO 13616 mod-97 checksum failed');
    }
  }

  return {
    normalized,
    formatted: normalized.replace(/(.{4})/g, '$1 ').trim(),
    countryCode: /^[A-Z]{2}$/.test(countryCode) ? countryCode : null,
    countryName: spec?.country ?? null,
    expectedLength: spec?.length ?? null,
    actualLength: normalized.length,
    checkDigits: /^\d{2}$/.test(checkDigits) ? checkDigits : null,
    checksumValid,
    valid: errors.length === 0 && checksumValid,
    errors,
  };
}

function detectCardNetwork(digits: string): { network: string; expectedLengths: number[] } {
  const p2 = Number(digits.slice(0, 2));
  const p3 = Number(digits.slice(0, 3));
  const p4 = Number(digits.slice(0, 4));
  const p6 = Number(digits.slice(0, 6));

  if (digits.startsWith('4')) {
    return { network: 'Visa', expectedLengths: [13, 16, 19] };
  }
  if ((p2 >= 51 && p2 <= 55) || (p4 >= 2221 && p4 <= 2720)) {
    return { network: 'Mastercard', expectedLengths: [16] };
  }
  if (p2 === 34 || p2 === 37) {
    return { network: 'American Express', expectedLengths: [15] };
  }
  if (
    p4 === 6011 ||
    p2 === 65 ||
    (p3 >= 644 && p3 <= 649) ||
    (p6 >= 622126 && p6 <= 622925)
  ) {
    return { network: 'Discover', expectedLengths: [16, 17, 18, 19] };
  }
  if (p4 >= 3528 && p4 <= 3589) {
    return { network: 'JCB', expectedLengths: [16, 17, 18, 19] };
  }
  if ((p3 >= 300 && p3 <= 305) || p2 === 36 || p2 === 38 || p2 === 39) {
    return { network: 'Diners Club', expectedLengths: [14, 16, 19] };
  }
  if (p2 === 62) {
    return { network: 'UnionPay', expectedLengths: [16, 17, 18, 19] };
  }
  return { network: 'Unknown', expectedLengths: [13, 14, 15, 16, 17, 18, 19] };
}

function luhnCheck(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = digits.charCodeAt(i) - 48;
    if (shouldDouble) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

export function validateCardMasked(raw: string, index: number) {
  const stripped = raw.replace(/[\s-]+/g, '');
  const errors: string[] = [];

  if (!/^\d+$/.test(stripped)) {
    return {
      index,
      masked: '[REDACTED]',
      bin: null,
      last4: null,
      length: stripped.length,
      network: 'Unknown',
      luhnValid: false,
      lengthValid: false,
      valid: false,
      errors: ['Card number must contain only digits, spaces, or hyphens'],
    };
  }

  const length = stripped.length;
  const lengthValid = length >= 13 && length <= 19;
  const bin = length >= 13 ? stripped.slice(0, 6) : null;
  const last4 = length >= 13 ? stripped.slice(-4) : null;
  const masked =
    length >= 13
      ? `${stripped.slice(0, 6)}${'*'.repeat(length - 10)}${stripped.slice(-4)}`
      : '*'.repeat(Math.min(length, 16));

  if (!lengthValid) {
    errors.push(`Invalid card length: expected 13-19 digits, got ${length}`);
  }

  const { network, expectedLengths } = length >= 6 ? detectCardNetwork(stripped) : { network: 'Unknown', expectedLengths: [13, 14, 15, 16, 17, 18, 19] };
  if (lengthValid && network !== 'Unknown' && !expectedLengths.includes(length)) {
    errors.push(`${network} cards must be ${expectedLengths.join('/')} digits, got ${length}`);
  }

  const luhnValid = lengthValid ? luhnCheck(stripped) : false;
  if (lengthValid && !luhnValid) {
    errors.push('Luhn checksum failed');
  }

  return {
    index,
    masked,
    bin,
    last4,
    length,
    network,
    luhnValid,
    lengthValid,
    valid: errors.length === 0 && luhnValid,
    errors,
  };
}

export function validateEuVat(raw: string) {
  const normalized = raw.replace(/[\s.-]+/g, '').toUpperCase();
  const countryCode = normalized.slice(0, 2);
  const errors: string[] = [];

  if (countryCode === 'GR') {
    errors.push('Greece EU VAT numbers use prefix EL (not GR)');
  } else if (countryCode === 'GB') {
    errors.push('GB is no longer an EU VAT prefix post-Brexit (use XI for Northern Ireland EU VAT)');
  }

  const spec = EU_VAT_SPECS[countryCode];
  if (!spec && errors.length === 0) {
    errors.push(`Unknown or non-EU VAT country prefix: ${countryCode || '(missing)'}`);
  }

  const formatValid = spec ? spec.pattern.test(normalized) : false;
  if (spec && !formatValid) {
    errors.push(`VAT number does not match ${spec.country} (${countryCode}) format`);
  }

  return {
    normalized,
    countryCode: /^[A-Z]{2}$/.test(countryCode) ? countryCode : null,
    countryName: spec?.country ?? null,
    isEuMember: spec?.isEuMember ?? false,
    formatValid,
    valid: formatValid,
    note: 'Deterministic format and country-prefix check only; does not query live VIES registry.',
    errors,
  };
}

export function validateLei(raw: string) {
  const normalized = raw.replace(/[\s-]+/g, '').toUpperCase();
  const errors: string[] = [];

  if (normalized.length !== 20) {
    errors.push(`LEI must be exactly 20 characters, got ${normalized.length}`);
  }
  if (!/^[0-9A-Z]{18}[0-9]{2}$/.test(normalized)) {
    errors.push('LEI must consist of 18 alphanumeric characters followed by 2 numeric check digits');
  }

  const checkDigits = normalized.length === 20 ? normalized.slice(18, 20) : null;
  if (checkDigits && /^\d{2}$/.test(checkDigits)) {
    const num = Number(checkDigits);
    if (num < 2 || num > 98) {
      errors.push('LEI check digits must be between 02 and 98 per ISO 17442');
    }
  }

  let checksumValid = false;
  if (errors.length === 0) {
    checksumValid = mod97IsOne(normalized);
    if (!checksumValid) {
      errors.push('ISO 17442 mod-97 checksum failed');
    }
  }

  return {
    normalized,
    louPrefix: normalized.length >= 4 ? normalized.slice(0, 4) : null,
    entityId: normalized.length === 20 ? normalized.slice(4, 18) : null,
    checkDigits,
    checksumValid,
    valid: errors.length === 0 && checksumValid,
    errors,
  };
}

type InvoiceInput = NonNullable<Args<'validate_financial_ids'>['invoices']>[number];

export function reconcileInvoice(inv: InvoiceInput, index: number) {
  const tolerance = inv.tolerance;
  const lineIssues: Array<{
    lineIndex: number;
    description?: string;
    computedLineTotal: number;
    claimedLineTotal: number;
    diff: number;
  }> = [];

  const hasPerLineTax = inv.lineItems.some((item) => item.taxRatePct !== undefined);
  let rawLinesSubtotal = 0;
  let computedTaxAccum = 0;

  const lines = inv.lineItems.map((item, idx) => {
    const gross = item.quantity * item.unitPrice;
    const pctDiscount = gross * (item.discountPct / 100);
    const computedLineTotal = roundTo(gross - pctDiscount - item.discountAmount, 2);
    rawLinesSubtotal += computedLineTotal;

    const effectiveTaxRate = item.taxRatePct ?? inv.invoiceTaxRatePct ?? 0;
    const lineTax = hasPerLineTax ? roundTo(computedLineTotal * (effectiveTaxRate / 100), 2) : 0;
    computedTaxAccum += lineTax;

    if (item.claimedLineTotal !== undefined) {
      const diff = roundTo(item.claimedLineTotal - computedLineTotal, 2);
      if (Math.abs(diff) > tolerance) {
        lineIssues.push({
          lineIndex: idx,
          description: item.description,
          computedLineTotal,
          claimedLineTotal: item.claimedLineTotal,
          diff,
        });
      }
    }

    return {
      lineIndex: idx,
      description: item.description,
      computedLineTotal,
      ...(hasPerLineTax ? { lineTax } : {}),
    };
  });

  const computedSubtotal = roundTo(rawLinesSubtotal - inv.invoiceDiscountAmount, 2);
  const computedTax = hasPerLineTax
    ? roundTo(computedTaxAccum, 2)
    : roundTo(computedSubtotal * ((inv.invoiceTaxRatePct ?? 0) / 100), 2);
  const computedTotal = roundTo(computedSubtotal + computedTax + inv.shippingAmount, 2);

  const discrepancies: Array<{
    field: 'subtotal' | 'tax' | 'total';
    computed: number;
    claimed: number;
    diff: number;
  }> = [];

  if (inv.claimedSubtotal !== undefined) {
    const diff = roundTo(inv.claimedSubtotal - computedSubtotal, 2);
    if (Math.abs(diff) > tolerance) {
      discrepancies.push({
        field: 'subtotal',
        computed: computedSubtotal,
        claimed: inv.claimedSubtotal,
        diff,
      });
    }
  }
  if (inv.claimedTax !== undefined) {
    const diff = roundTo(inv.claimedTax - computedTax, 2);
    if (Math.abs(diff) > tolerance) {
      discrepancies.push({
        field: 'tax',
        computed: computedTax,
        claimed: inv.claimedTax,
        diff,
      });
    }
  }
  const totalDiff = roundTo(inv.claimedTotal - computedTotal, 2);
  if (Math.abs(totalDiff) > tolerance) {
    discrepancies.push({
      field: 'total',
      computed: computedTotal,
      claimed: inv.claimedTotal,
      diff: totalDiff,
    });
  }

  return {
    invoiceId: inv.invoiceId ?? `INV-${index + 1}`,
    currency: inv.currency ? inv.currency.toUpperCase() : undefined,
    lineCount: lines.length,
    computedSubtotal,
    computedTax,
    shippingAmount: roundTo(inv.shippingAmount, 2),
    computedTotal,
    claimedTotal: roundTo(inv.claimedTotal, 2),
    tolerance,
    valid: lineIssues.length === 0 && discrepancies.length === 0,
    discrepancies,
    lineIssues,
  };
}

export function validateFinancialIds(args: Args<'validate_financial_ids'>) {
  const hasAny =
    (args.ibans && args.ibans.length > 0) ||
    (args.cards && args.cards.length > 0) ||
    (args.euVats && args.euVats.length > 0) ||
    (args.leis && args.leis.length > 0) ||
    (args.invoices && args.invoices.length > 0);

  if (!hasAny) {
    throw new InputError('Provide at least one item in ibans, cards, euVats, leis, or invoices');
  }

  const ibans = args.ibans?.map((v) => validateIban(v));
  const cards = args.cards?.map((v, idx) => validateCardMasked(v, idx));
  const euVats = args.euVats?.map((v) => validateEuVat(v));
  const leis = args.leis?.map((v) => validateLei(v));
  const invoices = args.invoices?.map((v, idx) => reconcileInvoice(v, idx));

  const count = (arr?: Array<{ valid: boolean }>) => {
    if (!arr) return { checked: 0, valid: 0, invalid: 0 };
    const valid = arr.filter((x) => x.valid).length;
    return { checked: arr.length, valid, invalid: arr.length - valid };
  };

  const byCategory = {
    ibans: count(ibans),
    cards: count(cards),
    euVats: count(euVats),
    leis: count(leis),
    invoices: count(invoices),
  };

  const totalChecked = Object.values(byCategory).reduce((s, c) => s + c.checked, 0);
  const totalValid = Object.values(byCategory).reduce((s, c) => s + c.valid, 0);

  return {
    source: 'deterministic_financial_validator' as const,
    summary: {
      totalChecked,
      totalValid,
      totalInvalid: totalChecked - totalValid,
      allValid: totalChecked === totalValid,
      byCategory,
    },
    ...(ibans ? { ibans } : {}),
    ...(cards ? { cards } : {}),
    ...(euVats ? { euVats } : {}),
    ...(leis ? { leis } : {}),
    ...(invoices ? { invoices } : {}),
  };
}
