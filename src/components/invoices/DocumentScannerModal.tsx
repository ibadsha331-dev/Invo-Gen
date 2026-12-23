import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileImage,
  Plus,
  RefreshCw,
  ScanLine,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CURRENCIES, CURRENCY_LIST, formatMoney } from '../../lib/currencies';
import { addLocalDaysIso, toLocalIsoDate } from '../../lib/finance';
import { generateId } from '../../lib/ids';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, ModalPortal } from '../ui/SharedUi';
import type { CurrencyCode, DiscountType, DocumentType } from '../../types/models';

export interface OcrLineItemDraft {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  taxRate: number;
}

export interface OcrUncertainField {
  field: string;
  reason: string;
}

export interface OcrReviewedDraft {
  documentType: DocumentType;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  currency: CurrencyCode;
  clientName: string;
  clientCompany: string;
  clientEmail: string;
  clientPhone: string;
  clientAddress: string;
  clientTaxNumber: string;
  taxEnabled: boolean;
  taxLabel: string;
  taxRate: number;
  discountType: DiscountType;
  discountValue: number;
  additionalCharges: number;
  paymentTerms: string;
  referenceNumber: string;
  notes: string;
  items: OcrLineItemDraft[];
  uncertainFields: OcrUncertainField[];
  summary?: string;
}

interface RawOcrResponse {
  extraction?: {
    documentType?: string;
    invoiceNumber?: string;
    issueDate?: string;
    dueDate?: string;
    currency?: string;
    clientName?: string;
    clientCompany?: string;
    clientEmail?: string;
    clientPhone?: string;
    clientAddress?: string;
    clientTaxNumber?: string;
    vendorName?: string;
    taxEnabled?: boolean;
    taxLabel?: string;
    taxRate?: number;
    discountType?: string;
    discountValue?: number;
    additionalCharges?: number;
    subtotal?: number;
    totalTaxes?: number;
    grandTotal?: number;
    paymentTerms?: string;
    referenceNumber?: string;
    notes?: string;
    summary?: string;
    items?: Array<{
      description?: string;
      quantity?: number;
      unit?: string;
      unitPrice?: number;
      taxRate?: number;
      lineTotal?: number;
    }>;
    uncertainFields?: Array<{
      field?: string;
      reason?: string;
    }>;
  };
  error?: string;
}

function normalizeCurrency(code: string | undefined, fallback: CurrencyCode): CurrencyCode {
  const upper = (code || '').toUpperCase().trim() as CurrencyCode;
  return upper in CURRENCIES ? upper : fallback;
}

function normalizeIsoDate(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dt = new Date(trimmed);
  if (!Number.isNaN(dt.getTime())) {
    return toLocalIsoDate(dt);
  }
  return fallback;
}

async function compressImageDataUrl(dataUrl: string, maxDim = 1800): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * ratio));
      const h = Math.max(1, Math.round(img.height * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl, mimeType: 'image/jpeg' });
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const out = canvas.toDataURL('image/jpeg', 0.88);
      resolve({ dataUrl: out, mimeType: 'image/jpeg' });
    };
    img.onerror = () => resolve({ dataUrl, mimeType: 'image/jpeg' });
    img.src = dataUrl;
  });
}

export const DocumentScannerModal: React.FC<{
  open: boolean;
  defaultCurrency: CurrencyCode;
  defaultTaxRate: number;
  defaultPaymentTerms: string;
  onClose: () => void;
  onApplyDraft: (draft: OcrReviewedDraft) => void;
}> = ({
  open,
  defaultCurrency,
  defaultTaxRate,
  defaultPaymentTerms,
  onClose,
  onApplyDraft,
}) => {
  const [sourceMode, setSourceMode] = useState<'upload' | 'camera'>('upload');
  const [stage, setStage] = useState<'capture' | 'review'>('capture');
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  const [previewMime, setPreviewMime] = useState<string>('image/jpeg');
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');

  // Camera refs & state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');

  // Review state
  const [draft, setDraft] = useState<OcrReviewedDraft | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const requestClose = useCallback(() => {
    if (scanning) return;
    if (stage === 'review' && draft) {
      setConfirmDiscardOpen(true);
    } else {
      onClose();
    }
  }, [scanning, stage, draft, onClose]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setStage('capture');
      setPreviewDataUrl('');
      setDraft(null);
      setError('');
      setCameraError('');
      setConfirmDiscardOpen(false);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !scanning) {
        if (confirmDiscardOpen) return;
        e.stopPropagation();
        requestClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, scanning, confirmDiscardOpen, requestClose, stopCamera]);

  useEffect(() => {
    if (!open || stage !== 'capture' || sourceMode !== 'camera' || previewDataUrl) {
      stopCamera();
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraError('Live camera access is unavailable in this browser. Please upload an image instead.');
      return;
    }

    let cancelled = false;
    setCameraError('');
    setCameraReady(false);

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
          setCameraReady(true);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const msg =
            err instanceof Error && err.name === 'NotAllowedError'
              ? 'Camera permission was denied. Allow camera access or switch to Upload Image.'
              : 'Could not start camera. Please upload a document photo instead.';
          setCameraError(msg);
        }
      });

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, stage, sourceMode, previewDataUrl, stopCamera]);

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    stopCamera();
    setPreviewDataUrl(dataUrl);
    setPreviewMime('image/jpeg');
    setError('');
  };

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please select a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError('Image is larger than 15 MB. Please choose a smaller image.');
      return;
    }

    setError('');
    const reader = new FileReader();
    reader.onload = async () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      if (!raw) return;
      try {
        const compressed = await compressImageDataUrl(raw);
        setPreviewDataUrl(compressed.dataUrl);
        setPreviewMime(compressed.mimeType);
      } catch {
        setError('Could not process the selected image. Please try another file.');
      }
    };
    reader.onerror = () => {
      setError('Could not read the selected image file. Please try again.');
    };
    reader.readAsDataURL(file);
  };

  const handleScanOcr = async () => {
    if (!previewDataUrl || scanning) return;
    setScanning(true);
    setError('');

    try {
      const resp = await fetch('/api/ocr/scan-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: previewDataUrl,
          mimeType: previewMime,
        }),
      });
      let json: RawOcrResponse | null = null;
      try {
        json = (await resp.json()) as RawOcrResponse;
      } catch {
        json = null;
      }
      if (!resp.ok || !json?.extraction) {
        throw new Error(json?.error || `OCR failed (HTTP ${resp.status})`);
      }

      const ext = json.extraction;
      const todayIso = toLocalIsoDate();
      const dueFallback = addLocalDaysIso(15);
      const extractedCurrency = normalizeCurrency(ext.currency, defaultCurrency);
      const extractedTaxRate =
        typeof ext.taxRate === 'number' && Number.isFinite(ext.taxRate) && ext.taxRate >= 0
          ? ext.taxRate
          : defaultTaxRate;
      const taxEnabled =
        typeof ext.taxEnabled === 'boolean'
          ? ext.taxEnabled
          : (typeof ext.totalTaxes === 'number' && ext.totalTaxes > 0) || extractedTaxRate > 0;

      const items: OcrLineItemDraft[] =
        Array.isArray(ext.items) && ext.items.length > 0
          ? ext.items.map((item) => {
              const qty =
                typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1;
              const price =
                typeof item.unitPrice === 'number' && item.unitPrice >= 0
                  ? item.unitPrice
                  : typeof item.lineTotal === 'number' && item.lineTotal > 0
                    ? Number((item.lineTotal / qty).toFixed(2))
                    : 0;
              return {
                id: generateId('item'),
                description: (item.description || '').trim() || 'Scanned item',
                quantity: qty,
                unit: (item.unit || '').trim() || 'Item',
                unitPrice: price,
                taxRate:
                  typeof item.taxRate === 'number' && item.taxRate >= 0
                    ? item.taxRate
                    : extractedTaxRate,
              };
            })
          : [
              {
                id: generateId('item'),
                description: 'Scanned document amount',
                quantity: 1,
                unit: 'Item',
                unitPrice: typeof ext.grandTotal === 'number' ? ext.grandTotal : 0,
                taxRate: extractedTaxRate,
              },
            ];

      const uncertainFields: OcrUncertainField[] = Array.isArray(ext.uncertainFields)
        ? ext.uncertainFields
            .filter((u) => u && (u.field || u.reason))
            .map((u) => ({
              field: u.field || 'General',
              reason: u.reason || 'Please verify extracted value.',
            }))
        : [];

      const reviewed: OcrReviewedDraft = {
        documentType: ext.documentType === 'quote' ? 'quote' : 'invoice',
        invoiceNumber: (ext.invoiceNumber || '').trim(),
        issueDate: normalizeIsoDate(ext.issueDate, todayIso),
        dueDate: normalizeIsoDate(ext.dueDate, dueFallback),
        currency: extractedCurrency,
        clientName: (ext.clientName || ext.vendorName || '').trim(),
        clientCompany: (ext.clientCompany || '').trim(),
        clientEmail: (ext.clientEmail || '').trim(),
        clientPhone: (ext.clientPhone || '').trim(),
        clientAddress: (ext.clientAddress || '').trim(),
        clientTaxNumber: (ext.clientTaxNumber || '').trim(),
        taxEnabled,
        taxLabel: (ext.taxLabel || 'GST').trim(),
        taxRate: extractedTaxRate,
        discountType: ext.discountType === 'percentage' ? 'percentage' : 'fixed',
        discountValue:
          typeof ext.discountValue === 'number' && ext.discountValue > 0 ? ext.discountValue : 0,
        additionalCharges:
          typeof ext.additionalCharges === 'number' && ext.additionalCharges > 0
            ? ext.additionalCharges
            : 0,
        paymentTerms: (ext.paymentTerms || defaultPaymentTerms || 'Net 15').trim(),
        referenceNumber: (ext.referenceNumber || '').trim(),
        notes: (ext.notes || '').trim(),
        items,
        uncertainFields,
        summary: ext.summary,
      };

      setDraft(reviewed);
      setStage('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to extract document details.');
    } finally {
      setScanning(false);
    }
  };

  if (!open) return null;

  const inputCls =
    'w-full px-3 py-2 text-xs sm:text-sm rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors';
  const labelCls = 'block text-[11px] font-medium text-[var(--mute)] mb-1';

  const computedPreviewSubtotal = draft
    ? draft.items.reduce((sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0), 0)
    : 0;

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-5 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="doc-scanner-title"
      >
        <div className="my-auto w-full max-w-4xl bg-[var(--card)] border border-[var(--line)] rounded-[22px] shadow-[var(--sh)] overflow-hidden text-[var(--ink)]">
          {/* Header */}
          <div className="px-4 sm:px-6 py-4 border-b border-[var(--line)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-[10px] bg-[color-mix(in_srgb,var(--pri)_14%,transparent)] text-[var(--pri)] grid place-items-center shrink-0">
                <ScanLine className="w-4 h-4" />
              </span>
              <div>
                <h2 id="doc-scanner-title" className="font-display text-base sm:text-lg font-semibold">
                  {stage === 'capture' ? 'Scan Document with OCR' : 'Review Extracted Details'}
                </h2>
                <p className="text-[11px] text-[var(--mute)]">
                  {stage === 'capture'
                    ? 'Capture via camera or upload an invoice/receipt photo to populate a draft.'
                    : 'Verify and edit extracted fields before opening the invoice editor.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close document scanner"
              onClick={requestClose}
              className="w-9 h-9 rounded-full border border-[var(--line)] bg-[var(--c2)] grid place-items-center text-[var(--mute)] hover:text-[var(--ink)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Stage 1: Capture / Upload */}
          {stage === 'capture' && (
            <div className="p-4 sm:p-6 space-y-4">
              {/* Source mode tabs */}
              <div className="inline-flex items-center p-1 rounded-full bg-[var(--c2)] border border-[var(--line)]">
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('upload');
                    setError('');
                  }}
                  className={`px-4 py-1.5 text-xs font-medium rounded-full inline-flex items-center gap-1.5 transition-colors ${
                    sourceMode === 'upload'
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--mute)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" /> Upload Image
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('camera');
                    setPreviewDataUrl('');
                    setError('');
                  }}
                  className={`px-4 py-1.5 text-xs font-medium rounded-full inline-flex items-center gap-1.5 transition-colors ${
                    sourceMode === 'camera'
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--mute)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" /> Use Camera
                </button>
              </div>

              {error && (
                <div className="text-xs px-3.5 py-2.5 rounded-[12px] bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] border border-[color-mix(in_srgb,var(--bad)_25%,transparent)] text-[var(--bad)]">
                  {error}
                </div>
              )}

              {/* Preview when image exists */}
              {previewDataUrl ? (
                <div className="space-y-4">
                  <div className="rounded-[16px] border border-[var(--line)] bg-[var(--c2)]/60 p-3 flex items-center justify-center max-h-[380px] overflow-hidden">
                    <img
                      src={previewDataUrl}
                      alt="Captured document preview"
                      className="max-h-[340px] w-auto object-contain rounded-[10px]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <button
                      type="button"
                      disabled={scanning}
                      onClick={() => {
                        setPreviewDataUrl('');
                        setError('');
                      }}
                      className="px-4 py-2 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Retake / Choose Another
                    </button>
                    <button
                      type="button"
                      disabled={scanning}
                      onClick={() => void handleScanOcr()}
                      className="px-5 py-2.5 text-xs font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center gap-2 disabled:opacity-60"
                    >
                      {scanning ? (
                        <>
                          <InlineSpinner className="w-3.5 h-3.5" /> Extracting document data...
                        </>
                      ) : (
                        <>
                          <ScanLine className="w-3.5 h-3.5" /> Scan Document
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : sourceMode === 'camera' ? (
                <div className="space-y-3.5">
                  {cameraError ? (
                    <div className="p-6 rounded-[16px] border border-dashed border-[var(--line)] bg-[var(--c2)]/40 text-center space-y-3">
                      <p className="text-xs text-[var(--bad)]">{cameraError}</p>
                      <button
                        type="button"
                        onClick={() => setSourceMode('upload')}
                        className="px-4 py-2 text-xs font-medium rounded-full bg-[var(--pri)] text-[var(--on)] inline-flex items-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" /> Switch to Upload Image
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="relative rounded-[16px] overflow-hidden bg-black aspect-[4/3] max-h-[380px] mx-auto flex items-center justify-center border border-[var(--line)]">
                        <video
                          ref={videoRef}
                          playsInline
                          muted
                          className="w-full h-full object-contain"
                        />
                        {!cameraReady && (
                          <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-white/80 bg-black/50">
                            <InlineSpinner className="w-4 h-4" /> Starting camera...
                          </div>
                        )}
                      </div>
                      <div className="flex justify-center">
                        <button
                          type="button"
                          disabled={!cameraReady}
                          onClick={handleCapturePhoto}
                          className="px-6 py-2.5 text-xs font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center gap-2 disabled:opacity-50"
                        >
                          <Camera className="w-4 h-4" /> Capture Photo
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <label
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleFilePicked(e.dataTransfer.files?.[0]);
                  }}
                  className="block rounded-[18px] border-2 border-dashed border-[var(--line)] hover:border-[var(--pri)] bg-[var(--c2)]/35 p-8 sm:p-12 text-center cursor-pointer transition-colors"
                >
                  <FileImage className="w-9 h-9 mx-auto text-[var(--pri)] mb-3" />
                  <p className="text-sm font-medium text-[var(--ink)]">
                    Drop an invoice or receipt image here, or click to browse
                  </p>
                  <p className="text-xs text-[var(--mute)] mt-1">
                    Supports JPEG, PNG, and WebP · Mobile devices can capture directly from camera
                  </p>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      void handleFilePicked(file);
                    }}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          )}

          {/* Stage 2: Review & Edit Extracted Fields */}
          {stage === 'review' && draft && (
            <div className="p-4 sm:p-6 space-y-5 max-h-[78vh] overflow-y-auto">
              {draft.uncertainFields.length > 0 && (
                <div className="p-3.5 rounded-[14px] border border-[color-mix(in_srgb,var(--warn)_40%,transparent)] bg-[color-mix(in_srgb,var(--warn)_10%,transparent)] space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--warn)]">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Please verify {draft.uncertainFields.length} uncertain field(s)</span>
                  </div>
                  <ul className="text-xs text-[var(--ink)] space-y-1 pl-6 list-disc">
                    {draft.uncertainFields.map((u, idx) => (
                      <li key={idx}>
                        <strong className="font-medium">{u.field}:</strong> {u.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {draft.summary && (
                <div className="flex items-center gap-2 text-xs text-[var(--ok)] bg-[color-mix(in_srgb,var(--ok)_10%,transparent)] border border-[color-mix(in_srgb,var(--ok)_25%,transparent)] rounded-[12px] px-3.5 py-2.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{draft.summary}</span>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Thumbnail reference */}
                {previewDataUrl && (
                  <div className="lg:col-span-4 space-y-2">
                    <span className={labelCls}>Source Image</span>
                    <div className="rounded-[14px] border border-[var(--line)] bg-[var(--c2)]/40 p-2 max-h-[280px] overflow-hidden flex items-center justify-center">
                      <img
                        src={previewDataUrl}
                        alt="Scanned source"
                        className="max-h-[255px] w-auto object-contain rounded-[8px]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setStage('capture');
                        setPreviewDataUrl('');
                      }}
                      className="text-xs text-[var(--pri)] hover:underline inline-flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" /> Scan a different document
                    </button>
                  </div>
                )}

                {/* Editable Fields */}
                <div className={`${previewDataUrl ? 'lg:col-span-8' : 'lg:col-span-12'} space-y-4`}>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <label className={labelCls}>Document Type</label>
                      <select
                        value={draft.documentType}
                        onChange={(e) =>
                          setDraft({ ...draft, documentType: e.target.value as DocumentType })
                        }
                        className={inputCls}
                      >
                        <option value="invoice">Invoice</option>
                        <option value="quote">Quote</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Document #</label>
                      <input
                        value={draft.invoiceNumber}
                        onChange={(e) => setDraft({ ...draft, invoiceNumber: e.target.value })}
                        placeholder="Auto-assigned if blank"
                        className={`${inputCls} font-inter-num`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Currency</label>
                      <select
                        value={draft.currency}
                        onChange={(e) =>
                          setDraft({ ...draft, currency: e.target.value as CurrencyCode })
                        }
                        className={inputCls}
                      >
                        {CURRENCY_LIST.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} ({c.symbol})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Issue Date</label>
                      <input
                        type="date"
                        value={draft.issueDate}
                        onChange={(e) => setDraft({ ...draft, issueDate: e.target.value })}
                        className={`${inputCls} font-inter-num`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Due Date</label>
                      <input
                        type="date"
                        value={draft.dueDate}
                        onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })}
                        className={`${inputCls} font-inter-num`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Tax Rate (%)</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        value={draft.taxRate}
                        onChange={(e) => {
                          const rate = Number(e.target.value) || 0;
                          setDraft({
                            ...draft,
                            taxEnabled: rate > 0,
                            taxRate: rate,
                          });
                        }}
                        className={`${inputCls} font-inter-num`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--line)]">
                    <div>
                      <label className={labelCls}>Client / Contact Name</label>
                      <input
                        value={draft.clientName}
                        onChange={(e) => setDraft({ ...draft, clientName: e.target.value })}
                        placeholder="Client name"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Company Name</label>
                      <input
                        value={draft.clientCompany}
                        onChange={(e) => setDraft({ ...draft, clientCompany: e.target.value })}
                        placeholder="Company"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Client Email</label>
                      <input
                        type="email"
                        value={draft.clientEmail}
                        onChange={(e) => setDraft({ ...draft, clientEmail: e.target.value })}
                        placeholder="client@company.com"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Client Address</label>
                      <input
                        value={draft.clientAddress}
                        onChange={(e) => setDraft({ ...draft, clientAddress: e.target.value })}
                        placeholder="Billing address"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  {/* Line Items Review */}
                  <div className="pt-2 border-t border-[var(--line)] space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--ink)]">
                        Line Items ({draft.items.length})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            items: [
                              ...draft.items,
                              {
                                id: generateId('item'),
                                description: '',
                                quantity: 1,
                                unit: 'Item',
                                unitPrice: 0,
                                taxRate: draft.taxRate,
                              },
                            ],
                          })
                        }
                        className="text-xs font-medium text-[var(--pri)] hover:underline inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add item
                      </button>
                    </div>

                    <div className="space-y-2">
                      {draft.items.map((item, idx) => (
                        <div
                          key={item.id}
                          className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-[12px] bg-[var(--c2)]/60 border border-[var(--line)]"
                        >
                          <input
                            aria-label={`Extracted item ${idx + 1} description`}
                            value={item.description}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                items: draft.items.map((row) =>
                                  row.id === item.id
                                    ? { ...row, description: e.target.value }
                                    : row
                                ),
                              })
                            }
                            placeholder="Description"
                            className="col-span-12 sm:col-span-6 px-2.5 py-1.5 text-xs rounded-[10px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)]"
                          />
                          <input
                            aria-label={`Extracted item ${idx + 1} quantity`}
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={item.quantity}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                items: draft.items.map((row) =>
                                  row.id === item.id
                                    ? { ...row, quantity: Number(e.target.value) || 0 }
                                    : row
                                ),
                              })
                            }
                            className="col-span-4 sm:col-span-2 px-2.5 py-1.5 text-xs font-inter-num rounded-[10px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)]"
                          />
                          <input
                            aria-label={`Extracted item ${idx + 1} price`}
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.unitPrice}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                items: draft.items.map((row) =>
                                  row.id === item.id
                                    ? { ...row, unitPrice: Number(e.target.value) || 0 }
                                    : row
                                ),
                              })
                            }
                            className="col-span-6 sm:col-span-3 px-2.5 py-1.5 text-xs font-inter-num rounded-[10px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)]"
                          />
                          <button
                            type="button"
                            aria-label={`Remove item ${idx + 1}`}
                            disabled={draft.items.length <= 1}
                            onClick={() =>
                              setDraft({
                                ...draft,
                                items: draft.items.filter((row) => row.id !== item.id),
                              })
                            }
                            className="col-span-2 sm:col-span-1 p-1.5 rounded-[8px] text-[var(--mute)] hover:text-[var(--bad)] disabled:opacity-35 justify-self-end"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center justify-between pt-2 text-xs">
                      <span className="text-[var(--mute)]">
                        Items Subtotal ({draft.currency})
                      </span>
                      <span className="font-inter-num font-semibold text-sm text-[var(--ink)]">
                        {formatMoney(computedPreviewSubtotal, draft.currency)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-[var(--line)]">
                <button
                  type="button"
                  onClick={() => setStage('capture')}
                  className="ig-btn-secondary"
                >
                  Back to Image
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (draft.issueDate && draft.dueDate && draft.dueDate < draft.issueDate) {
                      setError('Due date cannot be earlier than the issue date.');
                      return;
                    }
                    const cleanedItems = draft.items.map((it) => ({
                      ...it,
                      taxRate: Math.max(0, Math.min(100, Number(it.taxRate) || 0)),
                    }));
                    if (
                      cleanedItems.length === 0 ||
                      cleanedItems.every((it) => !it.description.trim())
                    ) {
                      setError('Please include at least one line item with a description.');
                      return;
                    }
                    setError('');
                    onApplyDraft({
                      ...draft,
                      taxRate: Math.max(0, Math.min(100, Number(draft.taxRate) || 0)),
                      items: cleanedItems,
                    });
                  }}
                  className="ig-btn-primary"
                >
                  <CheckCircle2 className="w-4 h-4" /> Open in Invoice Editor
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirmDiscardOpen}
        title="Discard scanned draft?"
        description="You have extracted document details waiting for review. Closing now will discard them."
        confirmLabel="Discard"
        cancelLabel="Keep Reviewing"
        destructive
        onCancel={() => setConfirmDiscardOpen(false)}
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          onClose();
        }}
      />
    </ModalPortal>
  );
};
