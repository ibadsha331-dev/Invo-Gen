import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import {
  CLIENTS_SAMPLE_CSV,
  INVOICES_SAMPLE_CSV,
  downloadCsv,
  parseClientsCsv,
  parseInvoicesCsv,
} from '../../lib/csv';
import { formatMoney } from '../../lib/currencies';
import { calculateInvoiceTotals, normalizeItemsWithTotals } from '../../lib/finance';
import { extractReadableError } from '../../lib/firebase';
import {
  formatClientName,
  formatClientPrimaryLabel,
  stripLeadingSalutation,
} from '../../lib/salutation';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ModalPortal } from '../ui/SharedUi';
import type { DocumentType } from '../../types/models';

export const CsvImportModal: React.FC<{
  open: boolean;
  mode: 'clients' | 'invoices';
  defaultDocType?: DocumentType;
  onClose: () => void;
}> = ({ open, mode, defaultDocType = 'invoice', onClose }) => {
  const { clients, invoices, settings, importClients, importInvoices } = useAppData();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importInFlightRef = useRef(false);
  const [fileName, setFileName] = useState('');
  const [rawText, setRawText] = useState('');
  const [pasteMode, setPasteMode] = useState(false);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [importResult, setImportResult] = useState<{
    imported: number;
    skipped: number;
    clientsCreated: number;
    invalidCount: number;
    failedCount: number;
    failureReasons: string[];
    errors: { rowNumber: number; message: string }[];
  } | null>(null);

  const resetAndClose = () => {
    setFileName('');
    setRawText('');
    setPasteMode(false);
    setErrorMsg('');
    setImportResult(null);
    setImporting(false);
    importInFlightRef.current = false;
    onClose();
  };

  const readCsvFile = (file: File) => {
    setErrorMsg('');
    if (!file.name.toLowerCase().endsWith('.csv') && !file.type.includes('csv') && file.type && !file.type.startsWith('text/')) {
      setErrorMsg('Please select a valid .csv file.');
      return;
    }
    if (file.size === 0) {
      setErrorMsg('The selected CSV file is empty.');
      return;
    }
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawText(reader.result);
      }
    };
    reader.onerror = () => {
      setErrorMsg('Unable to read the selected CSV file.');
    };
    reader.readAsText(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    readCsvFile(file);
    e.target.value = '';
  };

  const clientPreview = useMemo(() => {
    if (mode !== 'clients' || !rawText.trim()) return null;
    const parsed = parseClientsCsv(rawText);
    const existingEmails = new Set(
      clients.map((c) => (c.email || '').trim().toLowerCase()).filter(Boolean)
    );
    const existingNames = new Set(
      clients.map((c) => (c.company || c.name).trim().toLowerCase())
    );
    const batchEmails = new Set<string>();
    const batchNames = new Set<string>();

    const annotated = parsed.rows.map((row) => {
      const eKey = row.email.trim().toLowerCase();
      const nKey = (row.company || row.name).trim().toLowerCase();
      const isDuplicate =
        (Boolean(eKey) && (existingEmails.has(eKey) || batchEmails.has(eKey))) ||
        existingNames.has(nKey) ||
        batchNames.has(nKey);
      if (eKey) batchEmails.add(eKey);
      batchNames.add(nKey);
      return { ...row, isDuplicate };
    });

    const readyCount = skipDuplicates
      ? annotated.filter((r) => !r.isDuplicate).length
      : annotated.length;
    return {
      rows: annotated,
      errors: parsed.errors,
      readyCount,
      duplicateCount: annotated.filter((r) => r.isDuplicate).length,
    };
  }, [mode, rawText, clients, skipDuplicates]);

  const invoicePreview = useMemo(() => {
    if (mode !== 'invoices' || !rawText.trim()) return null;
    const parsed = parseInvoicesCsv(rawText, {
      currency: settings.defaultCurrency,
      taxRate: settings.defaultTaxRate,
      paymentTerms: settings.defaultPaymentTerms,
      defaultDocType,
    });
    const existingNumbers = new Set(
      invoices.map((i) => i.invoiceNumber.trim().toLowerCase())
    );
    const knownEmails = new Set(
      clients.map((c) => (c.email || '').trim().toLowerCase()).filter(Boolean)
    );
    const knownNames = new Set(
      clients.flatMap((c) =>
        [
          c.name.trim().toLowerCase(),
          stripLeadingSalutation(c.name).toLowerCase(),
          (c.company || '').trim().toLowerCase(),
        ].filter(Boolean)
      )
    );

    const annotated = parsed.rows.map((row) => {
      const isDuplicate = existingNumbers.has(row.invoiceNumber.trim().toLowerCase());
      const eKey = row.clientEmail.trim().toLowerCase();
      const rowNameKeys = [
        row.clientCompany.trim().toLowerCase(),
        row.clientName.trim().toLowerCase(),
        stripLeadingSalutation(row.clientName).toLowerCase(),
      ].filter(Boolean);
      const clientExists =
        (Boolean(eKey) && knownEmails.has(eKey)) ||
        rowNameKeys.some((key) => knownNames.has(key));
      const previewItems = normalizeItemsWithTotals(
        row.items.map((it, idx) => ({
          id: `pv_${idx}`,
          ownerId: 'preview',
          invoiceId: 'preview',
          sortOrder: idx,
          description: it.description,
          quantity: it.quantity,
          unit: it.unit,
          unitPrice: it.unitPrice,
          discountType: 'fixed',
          discountValue: 0,
          taxRate: row.taxEnabled ? it.taxRate : 0,
          lineTotal: 0,
        })),
        row.currency,
        row.invoiceTaxRate,
        row.taxMode,
        row.taxEnabled
      );
      const totals = calculateInvoiceTotals({
        items: previewItems,
        currency: row.currency,
        taxEnabled: row.taxEnabled,
        taxMode: row.taxMode,
        discountType: 'fixed',
        discountValue: 0,
        invoiceTaxRate: row.invoiceTaxRate,
        additionalCharges: 0,
        amountPaid: 0,
      });
      return {
        ...row,
        isDuplicate,
        clientExists,
        totalEstimate: totals.grandTotal,
      };
    });

    const readyCount = annotated.filter((r) => !r.isDuplicate).length;
    return {
      rows: annotated,
      errors: parsed.errors,
      readyCount,
      duplicateCount: annotated.filter((r) => r.isDuplicate).length,
    };
  }, [mode, rawText, settings, defaultDocType, invoices, clients]);

  if (!open) return null;

  const activePreview = mode === 'clients' ? clientPreview : invoicePreview;
  const readyCount = activePreview?.readyCount ?? 0;

  const handleImport = async () => {
    if (importing || importInFlightRef.current || !activePreview || readyCount === 0) return;
    importInFlightRef.current = true;
    setImporting(true);
    setErrorMsg('');
    try {
      if (mode === 'clients' && clientPreview) {
        const res = await importClients(clientPreview.rows, { skipDuplicates });
        setImportResult({
          imported: res.imported,
          skipped: res.skipped,
          clientsCreated: 0,
          invalidCount: clientPreview.errors.length,
          failedCount: 0,
          failureReasons: [],
          errors: clientPreview.errors,
        });
      } else if (mode === 'invoices' && invoicePreview) {
        const res = await importInvoices(invoicePreview.rows);
        setImportResult({
          imported: res.imported,
          skipped: res.skipped,
          clientsCreated: res.clientsCreated,
          invalidCount: invoicePreview.errors.length,
          failedCount: res.failed ?? 0,
          failureReasons: res.failureReasons ?? [],
          errors: invoicePreview.errors,
        });
      }
      setImporting(false);
    } catch (err) {
      setErrorMsg(extractReadableError(err, 'Unable to complete CSV import.'));
      setImporting(false);
    } finally {
      importInFlightRef.current = false;
    }
  };

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 overflow-y-auto bg-black/55 backdrop-blur-xs p-3 sm:p-4 flex items-center justify-center"
        role="dialog"
        aria-modal="true"
        aria-labelledby="csv-import-title"
      >
        <div className="my-auto w-full max-w-2xl bg-[var(--card)] border border-[var(--line)] rounded-[16px] shadow-[var(--sh)] overflow-hidden text-[var(--ink)]">
          {/* Header */}
          <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[var(--line)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-[12px] bg-[color-mix(in_srgb,var(--pri)_15%,transparent)] text-[var(--pri)] flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2
                  id="csv-import-title"
                  className="font-display text-base sm:text-lg font-semibold leading-tight tracking-[-0.015em] text-[var(--ink)]"
                >
                  {mode === 'clients' ? 'Import Clients from CSV' : 'Import Invoices & Quotes from CSV'}
                </h2>
                <p className="text-[11px] sm:text-xs text-[var(--mute)] mt-0.5">
                  {mode === 'clients'
                    ? 'Bulk add contacts from a spreadsheet or exported CSV file'
                    : 'Bulk import invoices or quotes (rows sharing an invoice number become line items)'}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close CSV import modal"
              onClick={resetAndClose}
              className="p-2 sm:p-1.5 rounded-[8px] text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)] transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 sm:p-6 space-y-4 max-h-[76vh] overflow-y-auto">
            {importResult ? (
              <div className="space-y-4">
                <div className="rounded-[16px] border border-[var(--line)] bg-[var(--c2)] p-4 sm:p-5 space-y-3">
                  <div className="flex items-center gap-2.5">
                    {importResult.failedCount > 0 || (importResult.imported === 0 && importResult.invalidCount > 0) ? (
                      <AlertCircle className="w-5 h-5 text-[var(--warn)] shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-5 h-5 text-[var(--ok)] shrink-0" />
                    )}
                    <div>
                      <p className="font-display text-base font-semibold text-[var(--ink)]">
                        {importResult.failedCount > 0
                          ? 'Import completed with errors'
                          : importResult.imported === 0 && importResult.invalidCount > 0
                            ? 'No records imported'
                            : 'Import completed'}
                      </p>
                      <p className="text-xs text-[var(--mute)]">
                        Summary of processed CSV records
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                    <div className="rounded-[12px] bg-[var(--card)] border border-[var(--line)] p-3">
                      <p className="font-inter-num text-lg font-bold text-[var(--ok)]">
                        {importResult.imported}
                      </p>
                      <p className="text-[11px] text-[var(--mute)]">Imported</p>
                    </div>
                    {mode === 'invoices' && (
                      <div className="rounded-[12px] bg-[var(--card)] border border-[var(--line)] p-3">
                        <p className="font-inter-num text-lg font-bold text-[var(--pri)]">
                          {importResult.clientsCreated}
                        </p>
                        <p className="text-[11px] text-[var(--mute)]">Clients created</p>
                      </div>
                    )}
                    <div className="rounded-[12px] bg-[var(--card)] border border-[var(--line)] p-3">
                      <p className="font-inter-num text-lg font-bold text-[var(--ink)]">
                        {importResult.skipped}
                      </p>
                      <p className="text-[11px] text-[var(--mute)]">Duplicates skipped</p>
                    </div>
                    <div className="rounded-[12px] bg-[var(--card)] border border-[var(--line)] p-3">
                      <p className={`font-inter-num text-lg font-bold ${importResult.invalidCount + importResult.failedCount > 0 ? 'text-[var(--warn)]' : 'text-[var(--ink)]'}`}>
                        {importResult.invalidCount + importResult.failedCount}
                      </p>
                      <p className="text-[11px] text-[var(--mute)]">
                        {importResult.failedCount > 0 ? 'Invalid / Failed' : 'Invalid rows'}
                      </p>
                    </div>
                  </div>
                  {importResult.failureReasons.length > 0 && (
                    <div className="text-xs text-[var(--bad)] bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] border border-[color-mix(in_srgb,var(--bad)_25%,transparent)] rounded-[12px] p-3 space-y-1 max-h-36 overflow-y-auto">
                      <p className="font-semibold">Records that failed to save:</p>
                      {importResult.failureReasons.slice(0, 12).map((reason, idx) => (
                        <p key={idx}>{reason}</p>
                      ))}
                    </div>
                  )}
                  {importResult.errors.length > 0 && (
                    <div className="text-xs text-[var(--warn)] bg-[color-mix(in_srgb,var(--warn)_10%,transparent)] border border-[color-mix(in_srgb,var(--warn)_25%,transparent)] rounded-[12px] p-3 space-y-1 max-h-36 overflow-y-auto">
                      <p className="font-semibold">Rows not imported due to validation errors:</p>
                      {importResult.errors.slice(0, 12).map((err, idx) => (
                        <p key={idx}>
                          Row {err.rowNumber}: {err.message}
                        </p>
                      ))}
                      {importResult.errors.length > 12 && (
                        <p className="opacity-75">
                          +{importResult.errors.length - 12} more row errors
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
            <>
            {/* Sample CSV + Paste Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    mode === 'clients' ? 'invo-gen-clients-sample.csv' : 'invo-gen-invoices-sample.csv',
                    mode === 'clients' ? CLIENTS_SAMPLE_CSV : INVOICES_SAMPLE_CSV
                  )
                }
                className="text-[var(--pri)] hover:underline inline-flex items-center gap-1.5 font-medium"
              >
                <Download className="w-3.5 h-3.5" />
                Download sample CSV template
              </button>

              <button
                type="button"
                onClick={() => setPasteMode((p) => !p)}
                className="text-[var(--mute)] hover:text-[var(--ink)] font-medium transition-colors"
              >
                {pasteMode ? 'Upload .csv file instead' : 'Or paste CSV text'}
              </button>
            </div>

            {/* File Input or Paste Area */}
            {!pasteMode ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file) readCsvFile(file);
                }}
                className="border-2 border-dashed border-[var(--line)] hover:border-[var(--pri)] rounded-[16px] p-5 sm:p-6 text-center cursor-pointer bg-[var(--c2)]/60 transition-colors"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <Upload className="w-6 h-6 text-[var(--pri)] mx-auto mb-2" />
                <p className="text-sm font-medium text-[var(--ink)]">
                  {fileName ? `Selected: ${fileName}` : 'Click to choose a CSV file or drag and drop'}
                </p>
                <p className="text-[11px] text-[var(--mute)] mt-1">
                  {mode === 'clients'
                    ? 'Columns: Name, Company, Email, Phone, Billing Address, Country, Tax ID, Notes'
                    : 'Columns: Invoice Number, Client Name, Client Email, Issue Date, Due Date, Currency, Status, Item Description, Quantity, Unit Price, Tax Rate'}
                </p>
              </div>
            ) : (
              <div>
                <textarea
                  rows={5}
                  value={rawText}
                  onChange={(e) => {
                    setFileName('');
                    setRawText(e.target.value);
                  }}
                  placeholder={
                    mode === 'clients'
                      ? 'Name,Company,Email,Phone\nRohan Kapoor,Kapoor Ventures,rohan@kapoor.in,+91 98201 44510'
                      : 'Invoice Number,Client Name,Issue Date,Due Date,Currency,Status,Item Description,Quantity,Unit Price\nINV-2001,Kapoor Ventures,2026-12-01,2026-12-15,INR,Sent,Design Retainer,1,45000'
                  }
                  className="w-full px-3.5 py-2.5 text-xs font-sans rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                />
              </div>
            )}

            {errorMsg && (
              <div className="flex items-start gap-2 text-xs text-[var(--bad)] bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] border border-[color-mix(in_srgb,var(--bad)_25%,transparent)] rounded-[12px] p-3">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Preview & Validation Summary */}
            {activePreview && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-xs">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {readyCount > 0 ? (
                      <CheckCircle2 className="w-4 h-4 text-[var(--ok)] shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-[var(--warn)] shrink-0" />
                    )}
                    <span className="font-medium text-[var(--ink)]">
                      <span className="font-inter-num">{readyCount}</span> ready to import
                    </span>
                    {activePreview.duplicateCount > 0 && (
                      <span className="text-[var(--mute)]">
                        · <span className="font-inter-num">{activePreview.duplicateCount}</span> duplicate
                        {activePreview.duplicateCount === 1 ? '' : 's'}
                      </span>
                    )}
                    {activePreview.errors.length > 0 && (
                      <span className="text-[var(--warn)]">
                        · <span className="font-inter-num">{activePreview.errors.length}</span> invalid row
                        {activePreview.errors.length === 1 ? '' : 's'} skipped
                      </span>
                    )}
                  </div>

                  {mode === 'clients' && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--mute)] hover:text-[var(--ink)] transition-colors">
                      <input
                        type="checkbox"
                        checked={skipDuplicates}
                        onChange={(e) => setSkipDuplicates(e.target.checked)}
                        className="rounded accent-[var(--pri)]"
                      />
                      Skip duplicate clients
                    </label>
                  )}
                </div>

                {activePreview.errors.length > 0 && (
                  <div
                    role="alert"
                    className="text-xs text-[var(--warn)] bg-[color-mix(in_srgb,var(--warn)_10%,transparent)] border border-[color-mix(in_srgb,var(--warn)_25%,transparent)] rounded-[12px] p-3 space-y-1 max-h-32 overflow-y-auto"
                  >
                    {readyCount === 0 && (
                      <p className="font-semibold">
                        No valid rows can be imported until the CSV errors below are corrected.
                      </p>
                    )}
                    {activePreview.errors.slice(0, 6).map((err, idx) => (
                      <p key={idx}>
                        Row {err.rowNumber}: {err.message}
                      </p>
                    ))}
                    {activePreview.errors.length > 6 && (
                      <p className="opacity-75">+{activePreview.errors.length - 6} more row warnings</p>
                    )}
                  </div>
                )}

                {mode === 'clients' && clientPreview && clientPreview.rows.length > 0 && (
                  <div className="border border-[var(--line)] rounded-[14px] overflow-hidden">
                    <div className="overflow-x-auto max-h-56">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[var(--c2)] border-b border-[var(--line)] text-[var(--mute)]">
                            <th className="py-2 px-3 font-medium">Name / Company</th>
                            <th className="py-2 px-3 font-medium">Email</th>
                            <th className="py-2 px-3 font-medium">Country</th>
                            <th className="py-2 px-3 text-right font-medium">State</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--line)]">
                          {clientPreview.rows.slice(0, 8).map((r, idx) => (
                            <tr key={idx}>
                              <td className="py-2 px-3">
                                <p className="font-medium text-[var(--ink)]">
                                  {formatClientPrimaryLabel(r)}
                                </p>
                                {r.company && r.name !== r.company && (
                                  <p className="text-[11px] text-[var(--mute)]">
                                    {formatClientName(r.name, r.salutation)}
                                  </p>
                                )}
                              </td>
                              <td className="py-2 px-3 text-[var(--mute)]">{r.email || '—'}</td>
                              <td className="py-2 px-3 text-[var(--mute)]">{r.country || '—'}</td>
                              <td className="py-2 px-3 text-right">
                                {r.isDuplicate && skipDuplicates ? (
                                  <span className="text-[11px] text-[var(--warn)] font-medium">
                                    Skip duplicate
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-[var(--ok)] font-medium">
                                    Import
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {clientPreview.rows.length > 8 && (
                      <p className="px-3 py-1.5 text-[11px] text-[var(--mute)] bg-[var(--c2)]/60 border-t border-[var(--line)]">
                        Showing first 8 of {clientPreview.rows.length} parsed clients
                      </p>
                    )}
                  </div>
                )}

                {mode === 'invoices' && invoicePreview && invoicePreview.rows.length > 0 && (
                  <div className="border border-[var(--line)] rounded-[14px] overflow-hidden">
                    <div className="overflow-x-auto max-h-56">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[var(--c2)] border-b border-[var(--line)] text-[var(--mute)]">
                            <th className="py-2 px-3 font-medium">Document</th>
                            <th className="py-2 px-3 font-medium">Client</th>
                            <th className="py-2 px-3 font-medium">Items</th>
                            <th className="py-2 px-3 text-right font-medium">Amount</th>
                            <th className="py-2 px-3 text-right font-medium">State</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--line)]">
                          {invoicePreview.rows.slice(0, 8).map((r, idx) => (
                            <tr key={idx}>
                              <td className="py-2 px-3 font-inter-num font-semibold text-[var(--ink)]">
                                {r.invoiceNumber}
                                <span className="ml-1.5 text-[10px] font-sans font-normal text-[var(--mute)]">
                                  ({r.documentType === 'quote' ? 'Quote' : r.status})
                                </span>
                              </td>
                              <td className="py-2 px-3">
                                <span className="text-[var(--ink)]">
                                  {r.clientCompany ||
                                    formatClientName(r.clientName, r.clientSalutation)}
                                </span>
                                {!r.clientExists && !r.isDuplicate && (
                                  <span className="ml-1.5 text-[10px] text-[var(--pri)]">
                                    + New client
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 font-inter-num text-[var(--mute)]">
                                {r.items.length}
                              </td>
                              <td className="py-2 px-3 text-right font-inter-num font-medium text-[var(--ink)]">
                                {formatMoney(r.totalEstimate, r.currency)}
                              </td>
                              <td className="py-2 px-3 text-right">
                                {r.isDuplicate ? (
                                  <span className="text-[11px] text-[var(--warn)] font-medium">
                                    Skip duplicate
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-[var(--ok)] font-medium">
                                    Import
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {invoicePreview.rows.length > 8 && (
                      <p className="px-3 py-1.5 text-[11px] text-[var(--mute)] bg-[var(--c2)]/60 border-t border-[var(--line)]">
                        Showing first 8 of {invoicePreview.rows.length} parsed documents
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
            </>
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-t border-[var(--line)] flex items-center justify-end gap-2.5 bg-[var(--c2)]/40">
            {importResult ? (
              <button
                type="button"
                onClick={resetAndClose}
                className="ig-btn-primary"
              >
                Done
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={importing}
                  onClick={resetAndClose}
                  className="ig-btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={importing || readyCount === 0}
                  onClick={() => void handleImport()}
                  className="ig-btn-primary"
                >
                  {importing && <InlineSpinner />}
                  {importing
                    ? 'Importing...'
                    : mode === 'clients'
                      ? `Import ${readyCount} ${readyCount === 1 ? 'Client' : 'Clients'}`
                      : `Import ${readyCount} ${readyCount === 1 ? 'Document' : 'Documents'}`}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
