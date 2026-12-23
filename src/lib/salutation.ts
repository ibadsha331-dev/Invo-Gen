import type { ClientSalutation } from '../types/models';

export const CLIENT_SALUTATIONS: readonly ClientSalutation[] = [
  'Mr.',
  'Mrs.',
  'Ms.',
  'Miss',
  'Dr.',
  'Prof.',
  'Mx.',
  'None',
] as const;

export const DEFAULT_CLIENT_SALUTATION: ClientSalutation = 'Mr.';

const SALUTATION_LOOKUP = new Map<string, ClientSalutation>([
  ['mr', 'Mr.'],
  ['mr.', 'Mr.'],
  ['mrs', 'Mrs.'],
  ['mrs.', 'Mrs.'],
  ['ms', 'Ms.'],
  ['ms.', 'Ms.'],
  ['miss', 'Miss'],
  ['miss.', 'Miss'],
  ['dr', 'Dr.'],
  ['dr.', 'Dr.'],
  ['prof', 'Prof.'],
  ['prof.', 'Prof.'],
  ['mx', 'Mx.'],
  ['mx.', 'Mx.'],
  ['none', 'None'],
]);

const LEADING_SALUTATION_REGEX = /^(mr|mrs|ms|miss|dr|prof|mx)\.?\s+/i;

/**
 * Normalizes any raw salutation input into one of the allowed ClientSalutation values.
 * Missing or blank values default to "Mr." so legacy client records behave consistently.
 */
export function normalizeSalutation(
  raw: unknown,
  fallback: ClientSalutation = DEFAULT_CLIENT_SALUTATION
): ClientSalutation {
  if (typeof raw !== 'string') return fallback;
  const key = raw.trim().toLowerCase();
  if (!key) return fallback;
  return SALUTATION_LOOKUP.get(key) ?? fallback;
}

/**
 * Returns the salutation if a client name string begins with a known title prefix.
 */
export function extractLeadingSalutation(name: string): ClientSalutation | null {
  const match = name.trim().match(LEADING_SALUTATION_REGEX);
  if (!match) return null;
  return SALUTATION_LOOKUP.get(match[1].toLowerCase()) ?? null;
}

/**
 * Removes a single known leading salutation prefix from a client name.
 */
export function stripLeadingSalutation(name: string): string {
  return name.trim().replace(LEADING_SALUTATION_REGEX, '').trim();
}

/**
 * Formats a client contact name dynamically with its salutation while preventing
 * duplicate titles when the stored name already starts with a title prefix.
 * Stored client names are never mutated.
 */
export function formatClientName(
  name: string | undefined | null,
  salutation?: ClientSalutation | string | null
): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return '';

  const resolved = normalizeSalutation(salutation, DEFAULT_CLIENT_SALUTATION);
  if (resolved === 'None') {
    return trimmed;
  }

  const existingTitle = extractLeadingSalutation(trimmed);
  if (existingTitle) {
    if (existingTitle === resolved) {
      return trimmed;
    }
    const baseName = stripLeadingSalutation(trimmed);
    return baseName ? `${resolved} ${baseName}` : trimmed;
  }

  return `${resolved} ${trimmed}`;
}

/**
 * Formats a client display label using the company name when requested and available,
 * otherwise falling back to the salutation-prefixed contact name.
 */
export function formatClientPrimaryLabel(
  client:
    | {
        name?: string | null;
        company?: string | null;
        salutation?: ClientSalutation | string | null;
      }
    | null
    | undefined,
  fallback = 'Client'
): string {
  if (!client) return fallback;
  const company = (client.company || '').trim();
  if (company) return company;
  return formatClientName(client.name, client.salutation) || fallback;
}

/**
 * Formats a client option label for selectors: "Company (Mr. Name)" or "Mr. Name".
 */
export function formatClientSelectLabel(client: {
  name?: string | null;
  company?: string | null;
  salutation?: ClientSalutation | string | null;
}): string {
  const formattedName = formatClientName(client.name, client.salutation);
  const company = (client.company || '').trim();
  if (company && formattedName) {
    return `${company} (${formattedName})`;
  }
  return company || formattedName || 'Client';
}
