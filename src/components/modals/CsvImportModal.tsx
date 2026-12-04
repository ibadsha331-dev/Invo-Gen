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
  const [fileName, setFileName] = useState('');
  const [rawText, setRawText] = useState('');
  const [pasteMode, setPasteMode] = useState(false);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const resetAndClose = () => {
    setFileName('');
    setRawText('');
    setPasteMode(false);
    setErrorMsg('');
    setImporting(false);
    onClose();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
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
        [c.name.trim().toLowerCase(), (c.company || '').trim().toLowerCase()].filter(Boolean)
      )
    );

    const annotated = parsed.rows.map((row) => {
      const isDuplicate = existingNumbers.has(row.invoiceNumber.trim().toLowerCase());
      const eKey = row.clientEmail.trim().toLowerCase();
      const nKey = (row.clientCompany || row.clientName).trim().toLowerCase();
      const clientExists = (Boolean(eKey) && knownEmails.has(eKey)) || knownNames.has(nKey);
      const totalEstimate = row.items.reduce((s, it) => s + it.quantity * it.unitPrice, 0);
      return {
        ...row,
        isDuplicate,
        clientExists,
        totalEstimate,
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
    if (!activePreview || readyCount === 0) return;
    setImporting(true);
    setErrorMsg('');
    try {
      if (mode === 'clients' && clientPreview) {
        await importClients(clientPreview.rows, { skipDuplicates });
      } else if (mode === 'invoices' && invoicePreview) {
        await importInvoices(invoicePreview.rows);
      }
      resetAndClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete CSV import.');
      setImporting(false);
    }
  };

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 overflow-y-auto bg-black/50 backdrop-blur-xs p-3 sm:p-4 flex items-center justify-center"
        role="dialog"
        aria-modal="true"
        aria-labelledby="csv-import-title"
      >
        <div className="my-auto w-full max-w-2xl bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl shadow-xl overflow-hidden text-[#111827] dark:text-[#F3F6FA]">
          {/* Header */}
          <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[#E5EAF0] dark:border-[#1F2A37] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#E5F1FA] dark:bg-[#17304A] text-[#2B82C9] dark:text-[#6FB7EE] flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 id="csv-import-title" className="text-sm sm:text-base font-semibold leading-tight">
                  {mode === 'clients' ? 'Import Clients from CSV' : 'Import Invoices & Quotes from CSV'}
                </h2>
                <p className="text-[11px] sm:text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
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
              className="p-2 sm:p-1.5 rounded-lg text-[#64748B] hover:text-[#111827] dark:hover:text-[#F3F6FA] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 sm:p-6 space-y-4 max-h-[76vh] overflow-y-auto">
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
                className="text-[#2B82C9] dark:text-[#6FB7EE] hover:underline inline-flex items-center gap-1.5 font-medium"
              >
                <Download className="w-3.5 h-3.5" />
                Download sample CSV template
              </button>

              <button
                type="button"
                onClick={() => setPasteMode((p) => !p)}
                className="text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA] font-medium"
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
                  if (!file) return;
                  setFileName(file.name);
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') setRawText(reader.result);
                  };
                  reader.readAsText(file);
                }}
                className="border-2 border-dashed border-[#D3DCE6] dark:border-[#243242] hover:border-[#2B82C9] dark:hover:border-[#3B96DF] rounded-xl p-4 sm:p-6 text-center cursor-pointer bg-[#F8FAFC] dark:bg-[#0D131C]/60 transition-colors"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <Upload className="w-6 h-6 text-[#2B82C9] dark:text-[#6FB7EE] mx-auto mb-2" />
                <p className="text-sm font-medium">
                  {fileName ? `Selected: ${fileName}` : 'Click to choose a CSV file or drag and drop'}
                </p>
                <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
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
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] focus:outline-none focus:border-[#2B82C9]"
                />
              </div>
            )}

            {errorMsg && (
              <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg p-3">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Preview & Validation Summary */}
            {activePreview && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#F4F7FA] dark:bg-[#16202C] border border-[#E5EAF0] dark:border-[#1F2A37] text-xs">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <CheckCircle2 className="w-4 h-4 text-[#1D8A4E] dark:text-emerald-400 shrink-0" />
                    <span className="font-medium">
                      <span className="font-inter-num">{readyCount}</span> ready to import
                    </span>
                    {activePreview.duplicateCount > 0 && (
                      <span className="text-[#64748B] dark:text-[#94A3B8]">
                        · <span className="font-inter-num">{activePreview.duplicateCount}</span> duplicate
                        {activePreview.duplicateCount === 1 ? '' : 's'}
                      </span>
                    )}
                    {activePreview.errors.length > 0 && (
                      <span className="text-amber-600 dark:text-amber-400">
                        · <span className="font-inter-num">{activePreview.errors.length}</span> skipped error
                        {activePreview.errors.length === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>

                  {mode === 'clients' && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#475569] dark:text-[#CBD5E1]">
                      <input
                        type="checkbox"
                        checked={skipDuplicates}
                        onChange={(e) => setSkipDuplicates(e.target.checked)}
                        className="rounded accent-[#2B82C9]"
                      />
                      Skip duplicate clients
                    </label>
                  )}
                </div>

                {activePreview.errors.length > 0 && (
                  <div className="text-xs text-amber-800 dark:text-amber-200 bg-amber-500/10 border border-amber-500/20 rounded-lg p-3 space-y-1 max-h-28 overflow-y-auto">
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
                  <div className="border border-[#E5EAF0] dark:border-[#1F2A37] rounded-lg overflow-hidden">
                    <div className="overflow-x-auto max-h-56">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#F4F7FA] dark:bg-[#16202C] border-b border-[#E5EAF0] dark:border-[#1F2A37] text-[#64748B] dark:text-[#94A3B8]">
                            <th className="py-2 px-3 font-medium">Name / Company</th>
                            <th className="py-2 px-3 font-medium">Email</th>
                            <th className="py-2 px-3 font-medium">Country</th>
                            <th className="py-2 px-3 text-right font-medium">State</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
                          {clientPreview.rows.slice(0, 8).map((r, idx) => (
                            <tr key={idx}>
                              <td className="py-2 px-3">
                                <p className="font-medium text-[#111827] dark:text-[#F3F6FA]">
                                  {r.company || r.name}
                                </p>
                                {r.company && r.name !== r.company && (
                                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">{r.name}</p>
                                )}
                              </td>
                              <td className="py-2 px-3 text-[#475569] dark:text-[#CBD5E1]">{r.email || '—'}</td>
                              <td className="py-2 px-3 text-[#475569] dark:text-[#CBD5E1]">{r.country || '—'}</td>
                              <td className="py-2 px-3 text-right">
                                {r.isDuplicate && skipDuplicates ? (
                                  <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                                    Skip duplicate
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-[#1D8A4E] dark:text-emerald-400 font-medium">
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
                      <p className="px-3 py-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8] bg-[#F8FAFC] dark:bg-[#0D131C] border-t border-[#E5EAF0] dark:border-[#1F2A37]">
                        Showing first 8 of {clientPreview.rows.length} parsed clients
                      </p>
                    )}
                  </div>
                )}

                {mode === 'invoices' && invoicePreview && invoicePreview.rows.length > 0 && (
                  <div className="border border-[#E5EAF0] dark:border-[#1F2A37] rounded-lg overflow-hidden">
                    <div className="overflow-x-auto max-h-56">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#F4F7FA] dark:bg-[#16202C] border-b border-[#E5EAF0] dark:border-[#1F2A37] text-[#64748B] dark:text-[#94A3B8]">
                            <th className="py-2 px-3 font-medium">Document</th>
                            <th className="py-2 px-3 font-medium">Client</th>
                            <th className="py-2 px-3 font-medium">Items</th>
                            <th className="py-2 px-3 text-right font-medium">Amount</th>
                            <th className="py-2 px-3 text-right font-medium">State</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5EAF0] dark:divide-[#1F2A37]">
                          {invoicePreview.rows.slice(0, 8).map((r, idx) => (
                            <tr key={idx}>
                              <td className="py-2 px-3 font-inter-num font-semibold">
                                {r.invoiceNumber}
                                <span className="ml-1.5 text-[10px] font-sans font-normal text-[#64748B] dark:text-[#94A3B8]">
                                  ({r.documentType === 'quote' ? 'Quote' : r.status})
                                </span>
                              </td>
                              <td className="py-2 px-3">
                                <span className="text-[#111827] dark:text-[#F3F6FA]">
                                  {r.clientCompany || r.clientName}
                                </span>
                                {!r.clientExists && !r.isDuplicate && (
                                  <span className="ml-1.5 text-[10px] text-[#2B82C9] dark:text-[#6FB7EE]">
                                    + New client
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 font-inter-num text-[#475569] dark:text-[#CBD5E1]">
                                {r.items.length}
                              </td>
                              <td className="py-2 px-3 text-right font-inter-num font-medium">
                                {formatMoney(r.totalEstimate, r.currency)}
                              </td>
                              <td className="py-2 px-3 text-right">
                                {r.isDuplicate ? (
                                  <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                                    Skip duplicate
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-[#1D8A4E] dark:text-emerald-400 font-medium">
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
                      <p className="px-3 py-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8] bg-[#F8FAFC] dark:bg-[#0D131C] border-t border-[#E5EAF0] dark:border-[#1F2A37]">
                        Showing first 8 of {invoicePreview.rows.length} parsed documents
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-t border-[#E5EAF0] dark:border-[#1F2A37] flex items-center justify-end gap-2.5 bg-[#F8FAFC] dark:bg-[#0D131C]/60">
            <button
              type="button"
              disabled={importing}
              onClick={resetAndClose}
              className="min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white dark:bg-[#111923] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing || readyCount === 0}
              onClick={() => void handleImport()}
              className="min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#216CAD] text-white inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors"
            >
              {importing && <InlineSpinner />}
              {importing
                ? 'Importing...'
                : mode === 'clients'
                  ? `Import ${readyCount} ${readyCount === 1 ? 'Client' : 'Clients'}`
                  : `Import ${readyCount} ${readyCount === 1 ? 'Document' : 'Documents'}`}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
