import { CURRENCIES } from './currencies';
import { addLocalDaysIso, roundCurrency, toLocalIsoDate } from './finance';
import {
  DEFAULT_CLIENT_SALUTATION,
  extractLeadingSalutation,
  normalizeSalutation,
} from './salutation';
import type {
  ClientSalutation,
  CurrencyCode,
  DocumentType,
  InvoiceStatus,
  TaxMode,
} from '../types/models';

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Mitigate spreadsheet formula injection when opened in Excel/Sheets
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...bodyLines].join('\r\n');
}

export function downloadCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Parses RFC-4180 CSV text (including UTF-8 BOM, quoted fields, escaped quotes, and embedded newlines).
 */
export function parseCsvMatrix(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell);
  if (row.some((c) => c.trim() !== '')) {
    rows.push(row);
  }

  return rows;
}

export function normalizeCsvHeader(header: string): string {
  return header.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Strips leading apostrophe added by escapeCsvCell when re-importing exported CSVs.
 */
function unescapeSpreadsheetGuard(value: string): string {
  const trimmed = value.trim();
  if (/^'[=+\-@]/.test(trimmed)) {
    return trimmed.slice(1);
  }
  return trimmed;
}

function getCol(record: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    const val = record[normalizeCsvHeader(alias)];
    if (val !== undefined && val !== '') {
      return val;
    }
  }
  return '';
}

function clampStr(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidCalendarYmd(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function addDaysToIsoYmd(isoYmd: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoYmd);
  if (!m) return addLocalDaysIso(days);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days);
  return toLocalIsoDate(d);
}

function parseIsoDateStrict(
  raw: string,
  fallback: string,
  fieldLabel: string
): { ok: true; value: string } | { ok: false; error: string } {
  const clean = raw.trim();
  if (!clean) return { ok: true, value: fallback };

  const ymd = clean.match(/^(\d{4})[/\-](\d{1,2})[/\-](\d{1,2})$/);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (!isValidCalendarYmd(year, month, day)) {
      return { ok: false, error: `Invalid ${fieldLabel} "${clean}".` };
    }
    return { ok: true, value: formatYmd(year, month, day) };
  }

  // Support DD/MM/YYYY, DD-MM-YYYY, or MM/DD/YYYY
  const dmy = clean.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})$/);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    const year = Number(dmy[3]);
    const day = second > 12 ? second : first;
    const month = second > 12 ? first : second;
    if (!isValidCalendarYmd(year, month, day)) {
      return { ok: false, error: `Invalid ${fieldLabel} "${clean}".` };
    }
    return { ok: true, value: formatYmd(year, month, day) };
  }

  // Allow natural named-month dates (e.g. "Dec 15, 2026") only when month letters are present
  if (/[a-zA-Z]{3,}/.test(clean)) {
    const parsed = new Date(clean);
    if (!Number.isNaN(parsed.getTime())) {
      const y = parsed.getFullYear();
      if (y >= 1900 && y <= 2100) {
        return { ok: true, value: toLocalIsoDate(parsed) };
      }
    }
  }

  return { ok: false, error: `Invalid ${fieldLabel} "${clean}". Expected YYYY-MM-DD.` };
}

function parseNumericStrict(
  raw: string,
  fallback: number,
  fieldLabel: string
): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: fallback };
  // Strip whitespace, currency symbols, and grouping commas while preserving sign and decimals
  const normalized = trimmed
    .replace(/[\s,$₹€£¥]/g, '')
    .replace(/^(?:INR|USD|EUR|GBP|AED|SAR|CAD|AUD|SGD|JPY|CHF|NZD)/i, '');
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) {
    return { ok: false, error: `Invalid numeric ${fieldLabel} "${trimmed}".` };
  }
  const n = Number(normalized);
  if (!Number.isFinite(n)) {
    return { ok: false, error: `Invalid numeric ${fieldLabel} "${trimmed}".` };
  }
  return { ok: true, value: n };
}

export interface ParsedClientImportRow {
  rowNumber: number;
  salutation: ClientSalutation;
  name: string;
  company: string;
  email: string;
  phone: string;
  billingAddress: string;
  country: string;
  taxNumber: string;
  notes: string;
  archived: boolean;
}

export interface CsvParseError {
  rowNumber: number;
  message: string;
}

export function parseClientsCsv(rawText: string): {
  rows: ParsedClientImportRow[];
  errors: CsvParseError[];
} {
  const matrix = parseCsvMatrix(rawText);
  if (matrix.length < 2) {
    return {
      rows: [],
      errors: [{ rowNumber: 1, message: 'CSV must include a header row and at least one data row.' }],
    };
  }

  const headers = matrix[0].map(normalizeCsvHeader);
  const rows: ParsedClientImportRow[] = [];
  const errors: CsvParseError[] = [];

  for (let i = 1; i < matrix.length; i++) {
    const rawCells = matrix[i];
    const record: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) record[h] = unescapeSpreadsheetGuard(rawCells[idx] ?? '');
    });

    const rawName = getCol(record, ['name', 'contactname', 'clientname', 'fullname', 'contact']);
    const rawCompany = getCol(record, ['company', 'companyname', 'businessname', 'organization', 'org']);
    const name = clampStr(rawName || rawCompany, 160);
    const company = clampStr(rawCompany, 160);

    if (!name) {
      errors.push({ rowNumber: i + 1, message: 'Missing client name or company.' });
      continue;
    }

    const email = clampStr(
      getCol(record, ['email', 'emailaddress', 'mail', 'workemail', 'clientemail']),
      200
    );
    if (email && !EMAIL_REGEX.test(email)) {
      errors.push({ rowNumber: i + 1, message: `${name}: Invalid email address "${email}".` });
      continue;
    }

    const statusVal = getCol(record, ['status', 'archived']).toLowerCase();
    const archived = statusVal === 'archived' || statusVal === 'true' || statusVal === 'yes' || statusVal === '1';

    const rawSalutation = getCol(record, ['salutation', 'title', 'prefix', 'honorific']);
    const salutation: ClientSalutation = rawSalutation
      ? normalizeSalutation(rawSalutation, DEFAULT_CLIENT_SALUTATION)
      : extractLeadingSalutation(rawName || '') ?? DEFAULT_CLIENT_SALUTATION;

    rows.push({
      rowNumber: i + 1,
      salutation,
      name,
      company: company === name && !rawName ? '' : company,
      email,
      phone: clampStr(getCol(record, ['phone', 'phonenumber', 'mobile', 'telephone']), 40),
      billingAddress: clampStr(getCol(record, ['billingaddress', 'address', 'streetaddress']), 400),
      country: clampStr(getCol(record, ['country', 'region']), 80),
      taxNumber: clampStr(getCol(record, ['taxid', 'taxnumber', 'gst', 'gstin', 'vat', 'vatnumber']), 80),
      notes: clampStr(getCol(record, ['notes', 'note', 'comments']), 2000),
      archived,
    });
  }

  return { rows, errors };
}

export interface ParsedInvoiceItemImport {
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  taxRate: number;
}

export interface ParsedInvoiceImportRow {
  rowNumber: number;
  documentType: DocumentType;
  invoiceNumber: string;
  clientSalutation: ClientSalutation;
  clientName: string;
  clientCompany: string;
  clientEmail: string;
  issueDate: string;
  dueDate: string;
  currency: CurrencyCode;
  status: InvoiceStatus;
  paymentTerms: string;
  taxEnabled: boolean;
  taxMode: TaxMode;
  invoiceTaxRate: number;
  notes: string;
  items: ParsedInvoiceItemImport[];
}

const VALID_INVOICE_STATUSES: InvoiceStatus[] = [
  'Draft',
  'Sent',
  'Viewed',
  'Partially Paid',
  'Paid',
  'Overdue',
  'Cancelled',
  'Accepted',
  'Declined',
  'Expired',
];

function resolveStatus(raw: string, docType: DocumentType): InvoiceStatus {
  const clean = raw.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  const matched = VALID_INVOICE_STATUSES.find((s) => s.toLowerCase() === clean);
  if (matched) return matched;
  if (clean === 'partiallypaid' || clean === 'partial' || clean === 'part paid' || clean === 'partial payment') {
    return docType === 'quote' ? 'Sent' : 'Partially Paid';
  }
  if (clean === 'settled' || clean === 'complete' || clean === 'completed' || clean === 'paid in full') {
    return docType === 'quote' ? 'Accepted' : 'Paid';
  }
  if (clean === 'unpaid' || clean === 'open' || clean === 'pending' || clean === 'awaiting payment' || clean === 'issued' || clean === 'due') {
    return 'Sent';
  }
  if (clean === 'void' || clean === 'voided' || clean === 'canceled') {
    return 'Cancelled';
  }
  if (clean === 'approved') {
    return docType === 'quote' ? 'Accepted' : 'Sent';
  }
  if (clean === 'rejected') {
    return docType === 'quote' ? 'Declined' : 'Cancelled';
  }
  return 'Draft';
}

function resolveCurrencyStrict(
  raw: string,
  fallback: CurrencyCode
): { ok: true; value: CurrencyCode } | { ok: false; error: string } {
  const upper = raw.trim().toUpperCase() as CurrencyCode;
  if (!upper) return { ok: true, value: fallback };
  if (Object.prototype.hasOwnProperty.call(CURRENCIES, upper)) {
    return { ok: true, value: upper };
  }
  return { ok: false, error: `Unsupported currency "${upper}".` };
}

export function parseInvoicesCsv(
  rawText: string,
  defaults: {
    currency: CurrencyCode;
    taxRate: number;
    paymentTerms: string;
    defaultDocType?: DocumentType;
  }
): {
  rows: ParsedInvoiceImportRow[];
  errors: CsvParseError[];
} {
  const matrix = parseCsvMatrix(rawText);
  if (matrix.length < 2) {
    return {
      rows: [],
      errors: [{ rowNumber: 1, message: 'CSV must include a header row and at least one data row.' }],
    };
  }

  const headers = matrix[0].map(normalizeCsvHeader);
  const grouped = new Map<string, ParsedInvoiceImportRow>();
  const errors: CsvParseError[] = [];
  const todayIso = toLocalIsoDate();

  for (let i = 1; i < matrix.length; i++) {
    const rawCells = matrix[i];
    const record: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) record[h] = unescapeSpreadsheetGuard(rawCells[idx] ?? '');
    });

    const invoiceNumber = clampStr(
      getCol(record, [
        'invoicenumber',
        'invoice',
        'invoiceno',
        'invoiceid',
        'quotenumber',
        'quoteno',
        'docnumber',
        'number',
        'id',
      ]),
      40
    );
    const clientName = clampStr(
      getCol(record, [
        'clientname',
        'client',
        'customer',
        'customername',
        'name',
        'billedto',
        'billto',
        'clientcompany',
      ]),
      160
    );
    const clientCompany = clampStr(
      getCol(record, ['clientcompany', 'company', 'companyname', 'organization', 'org']),
      160
    );
    const clientEmail = clampStr(
      getCol(record, ['clientemail', 'email', 'customeremail', 'workemail']),
      200
    );

    const rawClientSalutation = getCol(record, [
      'clientsalutation',
      'salutation',
      'clienttitle',
      'title',
      'prefix',
    ]);
    const clientSalutation: ClientSalutation = rawClientSalutation
      ? normalizeSalutation(rawClientSalutation, DEFAULT_CLIENT_SALUTATION)
      : extractLeadingSalutation(clientName || '') ?? DEFAULT_CLIENT_SALUTATION;

    if (!invoiceNumber) {
      errors.push({ rowNumber: i + 1, message: 'Missing Invoice Number.' });
      continue;
    }
    if (!clientName && !clientCompany) {
      errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: Missing Client Name or Company.` });
      continue;
    }
    if (clientEmail && !EMAIL_REGEX.test(clientEmail)) {
      errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: Invalid client email "${clientEmail}".` });
      continue;
    }

    const rawDocType = getCol(record, ['documenttype', 'type', 'doctype']).toLowerCase();
    const inferredQuote =
      rawDocType === 'quote' ||
      rawDocType === 'quotation' ||
      rawDocType === 'estimate' ||
      (rawDocType === '' &&
        (defaults.defaultDocType === 'quote' || /^qt[-\s]/i.test(invoiceNumber)));
    const documentType: DocumentType = inferredQuote ? 'quote' : 'invoice';

    const currencyRes = resolveCurrencyStrict(getCol(record, ['currency', 'curr']), defaults.currency);
    if (currencyRes.ok === false) {
      errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: ${currencyRes.error}` });
      continue;
    }
    const currency = currencyRes.value;

    const rawDescription = clampStr(
      getCol(record, [
        'itemdescription',
        'description',
        'item',
        'itemname',
        'service',
        'services',
        'lineitem',
        'product',
        'task',
        'deliverable',
      ]),
      400
    );

    const qtyRes = parseNumericStrict(getCol(record, ['quantity', 'qty', 'hours']), 1, 'quantity');
    if (qtyRes.ok === false) {
      errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: ${qtyRes.error}` });
      continue;
    }
    if (qtyRes.value <= 0) {
      errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: Quantity must be greater than 0.` });
      continue;
    }
    const quantity = qtyRes.value;

    const explicitUnitPriceRaw = getCol(record, ['unitprice', 'rate', 'price', 'unitrate']);
    const lineAmountRaw = getCol(record, ['linetotal', 'amount', 'subtotal', 'total', 'grandtotal', 'amountdue']);
    let unitPrice = 0;
    if (explicitUnitPriceRaw !== '') {
      const priceRes = parseNumericStrict(explicitUnitPriceRaw, 0, 'unit price');
      if (priceRes.ok === false) {
        errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: ${priceRes.error}` });
        continue;
      }
      if (priceRes.value < 0) {
        errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: Unit price cannot be negative.` });
        continue;
      }
      unitPrice = priceRes.value;
    } else if (lineAmountRaw !== '') {
      const amountRes = parseNumericStrict(lineAmountRaw, 0, 'line total');
      if (amountRes.ok === false) {
        errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: ${amountRes.error}` });
        continue;
      }
      if (amountRes.value < 0) {
        errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: Amount cannot be negative.` });
        continue;
      }
      unitPrice = roundCurrency(amountRes.value / quantity, currency);
    }

    const itemTaxRaw = getCol(record, ['taxrate', 'tax', 'gst', 'vat', 'taxpercent', 'taxpct']);
    const taxRes = parseNumericStrict(itemTaxRaw, 0, 'tax rate');
    if (taxRes.ok === false) {
      errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: ${taxRes.error}` });
      continue;
    }
    if (taxRes.value < 0 || taxRes.value > 100) {
      errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: Tax rate must be between 0% and 100%.` });
      continue;
    }
    const parsedTaxRate = taxRes.value;

    const rawIssueCol = getCol(record, ['issuedate', 'date', 'createddate', 'dateissued', 'issued', 'created']);
    const issueRes = parseIsoDateStrict(rawIssueCol, todayIso, 'issue date');
    if (issueRes.ok === false) {
      errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: ${issueRes.error}` });
      continue;
    }
    const issueDate = issueRes.value;

    const rawDueCol = getCol(record, ['duedate', 'validuntil', 'expirydate', 'due', 'paymentdue']);
    const dueRes = parseIsoDateStrict(rawDueCol, addDaysToIsoYmd(issueDate, 14), 'due date');
    if (dueRes.ok === false) {
      errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: ${dueRes.error}` });
      continue;
    }
    const dueDate = dueRes.value;

    if (dueDate < issueDate) {
      errors.push({
        rowNumber: i + 1,
        message: `${invoiceNumber}: Due date (${dueDate}) cannot be earlier than issue date (${issueDate}).`,
      });
      continue;
    }

    const rawStatusCol = getCol(record, ['status', 'state']);
    const status = resolveStatus(rawStatusCol, documentType);
    const rawTaxMode = getCol(record, ['taxmode']).toLowerCase();
    const taxMode: TaxMode = rawTaxMode === 'inclusive' ? 'inclusive' : 'exclusive';

    const item: ParsedInvoiceItemImport = {
      description: rawDescription || `Imported ${documentType === 'quote' ? 'quote' : 'invoice'} item`,
      quantity,
      unit: clampStr(getCol(record, ['unit', 'uom']), 40),
      unitPrice,
      taxRate: parsedTaxRate,
    };

    const groupKey = invoiceNumber.toLowerCase();
    const existing = grouped.get(groupKey);
    if (existing) {
      const existingClientKey = (existing.clientCompany || existing.clientName).trim().toLowerCase();
      const rowClientKey = (clientCompany || clientName).trim().toLowerCase();
      if (existingClientKey !== rowClientKey || (existing.clientEmail && clientEmail && existing.clientEmail.toLowerCase() !== clientEmail.toLowerCase())) {
        errors.push({
          rowNumber: i + 1,
          message: `${invoiceNumber}: Conflicting client details across rows for the same invoice number.`,
        });
        continue;
      }
      if (existing.currency !== currency || existing.documentType !== documentType) {
        errors.push({
          rowNumber: i + 1,
          message: `${invoiceNumber}: Conflicting currency or document type across rows for the same invoice number.`,
        });
        continue;
      }
      if ((rawIssueCol && existing.issueDate !== issueDate) || (rawDueCol && existing.dueDate !== dueDate)) {
        errors.push({
          rowNumber: i + 1,
          message: `${invoiceNumber}: Conflicting issue or due dates across rows for the same invoice number.`,
        });
        continue;
      }
      if (rawStatusCol && existing.status !== status) {
        errors.push({
          rowNumber: i + 1,
          message: `${invoiceNumber}: Conflicting status across rows for the same invoice number.`,
        });
        continue;
      }
      existing.items.push(item);
      if (parsedTaxRate > 0) existing.taxEnabled = true;
      continue;
    }

    grouped.set(groupKey, {
      rowNumber: i + 1,
      documentType,
      invoiceNumber,
      clientSalutation,
      clientName: clientName || clientCompany,
      clientCompany,
      clientEmail,
      issueDate,
      dueDate,
      currency,
      status,
      paymentTerms: clampStr(
        getCol(record, ['paymentterms', 'terms']) || defaults.paymentTerms,
        160
      ),
      taxEnabled: parsedTaxRate > 0,
      taxMode,
      invoiceTaxRate: 0,
      notes: clampStr(getCol(record, ['notes', 'note', 'memo']), 2000),
      items: [item],
    });
  }

  return { rows: Array.from(grouped.values()), errors };
}

export const CLIENTS_SAMPLE_CSV = buildCsv(
  ['Salutation', 'Name', 'Company', 'Email', 'Phone', 'Billing Address', 'Country', 'Tax ID', 'Notes'],
  [
    [
      'Mr.',
      'Rohan Kapoor',
      'Kapoor Ventures Pvt Ltd',
      'rohan@kapoorventures.in',
      '+91 98201 44510',
      '402 Nariman Point, Mumbai 400021',
      'India',
      '27AABCK1234F1Z5',
      'Retainer design client',
    ],
    [
      'Ms.',
      'Elena Vance',
      'Northstar Labs',
      'elena@northstarlabs.io',
      '+1 415 555 0198',
      '548 Market St, San Francisco, CA',
      'United States',
      '',
      'Quarterly product sprint',
    ],
  ]
);

export const INVOICES_SAMPLE_CSV = buildCsv(
  [
    'Invoice Number',
    'Document Type',
    'Client Salutation',
    'Client Name',
    'Client Email',
    'Issue Date',
    'Due Date',
    'Currency',
    'Status',
    'Item Description',
    'Quantity',
    'Unit',
    'Unit Price',
    'Tax Rate',
    'Notes',
  ],
  [
    [
      'INV-2001',
      'invoice',
      'Mr.',
      'Kapoor Ventures Pvt Ltd',
      'rohan@kapoorventures.in',
      '2026-12-01',
      '2026-12-15',
      'INR',
      'Sent',
      'Brand Identity & Design System',
      1,
      'project',
      45000,
      18,
      'Thank you for your business.',
    ],
    [
      'INV-2001',
      'invoice',
      'Mr.',
      'Kapoor Ventures Pvt Ltd',
      'rohan@kapoorventures.in',
      '2026-12-01',
      '2026-12-15',
      'INR',
      'Sent',
      'Marketing Landing Page Build',
      10,
      'hrs',
      2500,
      18,
      'Thank you for your business.',
    ],
    [
      'QT-2001',
      'quote',
      'Ms.',
      'Northstar Labs',
      'elena@northstarlabs.io',
      '2026-12-02',
      '2026-12-20',
      'USD',
      'Draft',
      'Q1 UX Architecture Workshop',
      1,
      'sprint',
      3200,
      0,
      'Valid for 18 days.',
    ],
  ]
);
