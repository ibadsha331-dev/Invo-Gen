import { CURRENCIES } from './currencies';
import { addLocalDaysIso, roundCurrency, toLocalIsoDate } from './finance';
import type { CurrencyCode, DocumentType, InvoiceStatus, TaxMode } from '../types/models';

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

function toIsoDateOrFallback(raw: string, fallback: string): string {
  const clean = raw.trim();
  if (!clean) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const ymdSlash = clean.match(/^(\d{4})[/\-](\d{1,2})[/\-](\d{1,2})$/);
  if (ymdSlash) {
    const year = Number(ymdSlash[1]);
    const month = Number(ymdSlash[2]);
    const day = Number(ymdSlash[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  // Support DD/MM/YYYY or DD-MM-YYYY or MM/DD/YYYY or parseable Date strings
  const dmy = clean.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})$/);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    const year = Number(dmy[3]);
    // Heuristic: if second > 12 it is month/day; otherwise interpret as DD/MM/YYYY
    const day = second > 12 ? second : first;
    const month = second > 12 ? first : second;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const parsed = new Date(clean);
  if (!Number.isNaN(parsed.getTime())) {
    return toLocalIsoDate(parsed);
  }
  return fallback;
}

function parseNumericCell(raw: string, fallback = 0): number {
  if (!raw.trim()) return fallback;
  const cleaned = raw.replace(/[^0-9.\-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

export interface ParsedClientImportRow {
  rowNumber: number;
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

    const statusVal = getCol(record, ['status', 'archived']).toLowerCase();
    const archived = statusVal === 'archived' || statusVal === 'true' || statusVal === 'yes' || statusVal === '1';

    rows.push({
      rowNumber: i + 1,
      name,
      company: company === name && !rawName ? '' : company,
      email: clampStr(getCol(record, ['email', 'emailaddress', 'mail', 'workemail', 'clientemail']), 200),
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

function resolveCurrency(raw: string, fallback: CurrencyCode): CurrencyCode {
  const upper = raw.trim().toUpperCase() as CurrencyCode;
  if (Object.prototype.hasOwnProperty.call(CURRENCIES, upper)) {
    return upper;
  }
  return fallback;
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
  const defaultDueIso = addLocalDaysIso(14);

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

    if (!invoiceNumber) {
      errors.push({ rowNumber: i + 1, message: 'Missing Invoice Number.' });
      continue;
    }
    if (!clientName && !clientCompany) {
      errors.push({ rowNumber: i + 1, message: `${invoiceNumber}: Missing Client Name or Company.` });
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

    const currency = resolveCurrency(getCol(record, ['currency', 'curr']), defaults.currency);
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
    const rawQty = parseNumericCell(getCol(record, ['quantity', 'qty', 'hours']), 1);
    const quantity = rawQty > 0 ? rawQty : 1;

    const explicitUnitPriceRaw = getCol(record, ['unitprice', 'rate', 'price', 'unitrate']);
    const lineAmountRaw = getCol(record, ['linetotal', 'amount', 'subtotal', 'total', 'grandtotal', 'amountdue']);
    let unitPrice = 0;
    if (explicitUnitPriceRaw !== '') {
      unitPrice = Math.max(0, parseNumericCell(explicitUnitPriceRaw, 0));
    } else if (lineAmountRaw !== '') {
      const parsedTotal = Math.max(0, parseNumericCell(lineAmountRaw, 0));
      unitPrice = roundCurrency(parsedTotal / quantity, currency);
    }

    const itemTaxRaw = getCol(record, ['taxrate', 'tax', 'gst', 'vat', 'taxpercent', 'taxpct']);
    const parsedTaxRate = Math.min(100, Math.max(0, parseNumericCell(itemTaxRaw, 0)));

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
      existing.items.push(item);
      if (parsedTaxRate > 0) existing.taxEnabled = true;
      continue;
    }

    const issueDate = toIsoDateOrFallback(
      getCol(record, ['issuedate', 'date', 'createddate', 'dateissued', 'issued', 'created']),
      todayIso
    );
    const dueDate = toIsoDateOrFallback(
      getCol(record, ['duedate', 'validuntil', 'expirydate', 'due', 'paymentdue']),
      defaultDueIso
    );
    const status = resolveStatus(getCol(record, ['status', 'state']), documentType);
    const rawTaxMode = getCol(record, ['taxmode']).toLowerCase();
    const taxMode: TaxMode = rawTaxMode === 'inclusive' ? 'inclusive' : 'exclusive';

    grouped.set(groupKey, {
      rowNumber: i + 1,
      documentType,
      invoiceNumber,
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
  ['Name', 'Company', 'Email', 'Phone', 'Billing Address', 'Country', 'Tax ID', 'Notes'],
  [
    [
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
