import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileText,
  Palette,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { formatMoney } from '../../lib/currencies';
import { getEffectiveInvoiceStatus, isQuoteDocument } from '../../lib/finance';
import { extractReadableError } from '../../lib/firebase';
import { uploadWorkspaceAsset } from '../../lib/storage';
import {
  DEFAULT_UPI_INSTRUCTIONS_HEADING,
  DEFAULT_UPI_INSTRUCTIONS_STEPS,
  DEFAULT_UPI_QR_CONFIG,
  MAX_UPI_AMOUNT,
  STANDARD_UPI_TXN_LIMIT,
  UPI_QR_PRESETS,
  UPI_SECURITY_NOTICE,
  buildUpiUri,
  formatInrAmount,
  generateUpiQrDataUrl,
  renderUpiQrCardPngBlob,
  resolveSafeQrColors,
  sanitizeUpiAmount,
  sanitizeUpiQrConfig,
  validateUpiId,
} from '../../lib/upi';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, ModalPortal } from '../ui/SharedUi';
import { UpiQrPaymentCard } from './UpiQrPaymentCard';
import type {
  UpiPaymentRequest,
  UpiQrCardConfig,
  UpiQrLogoPosition,
  UpiQrPresetId,
} from '../../types/models';

type ConfigTab = 'details' | 'branding' | 'design' | 'instructions';

function sanitizeFilename(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '') || 'upi-qr';
}

const ToggleRow: React.FC<{
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}> = ({ label, description, checked, onChange }) => (
  <div
    className="flex items-start justify-between gap-3 py-2 cursor-pointer select-none"
    onClick={() => onChange(!checked)}
  >
    <div className="min-w-0">
      <div className="text-xs font-medium text-[var(--ink)]">{label}</div>
      {description && (
        <div className="text-[11px] text-[var(--mute)] leading-snug mt-0.5">{description}</div>
      )}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={`relative shrink-0 w-9 h-5 rounded-full transition-colors mt-0.5 ${
        checked ? 'bg-[var(--pri)]' : 'bg-[var(--line)]'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  </div>
);

const ColorPickerRow: React.FC<{
  label: string;
  value: string;
  onChange: (val: string) => void;
}> = ({ label, value, onChange }) => (
  <div className="flex items-center justify-between gap-2 py-1.5">
    <span className="text-xs text-[var(--ink)]">{label}</span>
    <div className="flex items-center gap-2">
      <input
        type="text"
        value={value}
        onChange={(e) => {
          const v = e.target.value.trim().toUpperCase();
          if (/^#[0-9A-F]{0,6}$/.test(v)) onChange(v);
        }}
        aria-label={`${label} hex`}
        className="w-[78px] px-2 py-1 rounded-[8px] border border-[var(--line)] bg-[var(--c2)] text-[11px] font-inter-num font-medium text-[var(--ink)] uppercase focus:outline-none focus:border-[var(--pri)]"
      />
      <label className="relative w-7 h-7 rounded-[8px] border border-[var(--line)] overflow-hidden cursor-pointer shrink-0">
        <input
          type="color"
          value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : '#0F172A'}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
        <span
          className="block w-full h-full"
          style={{ backgroundColor: /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#0F172A' }}
        />
      </label>
    </div>
  </div>
);

export interface UpiQrGeneratorModalProps {
  open: boolean;
  onClose: () => void;
  initialInvoiceId?: string;
  initialRequest?: UpiPaymentRequest | null;
}

export const UpiQrGeneratorModal: React.FC<UpiQrGeneratorModalProps> = ({
  open,
  onClose,
  initialInvoiceId,
  initialRequest,
}) => {
  const {
    authMode,
    cloudUser,
    businessProfile,
    settings,
    invoices,
    updateBusinessProfile,
    updateSettings,
    createUpiPaymentRequest,
    pushToast,
  } = useAppData();

  const fileInputRef = useRef<HTMLInputElement>(null);

  const collectibleInvoices = useMemo(
    () =>
      invoices.filter((inv) => {
        if (isQuoteDocument(inv)) return false;
        const st = getEffectiveInvoiceStatus(inv);
        return (
          st !== 'Draft' &&
          st !== 'Cancelled' &&
          st !== 'Paid' &&
          inv.outstandingBalance > 0
        );
      }),
    [invoices]
  );

  const [mobileView, setMobileView] = useState<'configure' | 'preview'>('configure');
  const [activeTab, setActiveTab] = useState<ConfigTab>('details');

  // Payment details
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [upiId, setUpiId] = useState('');
  const [payeeName, setPayeeName] = useState('');
  const [description, setDescription] = useState('');

  // Design customization
  const [config, setConfig] = useState<UpiQrCardConfig>(() =>
    sanitizeUpiQrConfig(settings.upiQrDesign, DEFAULT_UPI_QR_CONFIG)
  );
  const [customLogoDataUrl, setCustomLogoDataUrl] = useState<string>('');
  const [logoUploading, setLogoUploading] = useState(false);
  const [savingRequest, setSavingRequest] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const initSessionRef = useRef<string | null>(null);
  const initialDraftRef = useRef<string | null>(null);
  const backdropPointerDownRef = useRef(false);

  // Sync defaults once per open session or explicit request/invoice target change
  useEffect(() => {
    if (!open) {
      initSessionRef.current = null;
      initialDraftRef.current = null;
      setConfirmDiscardOpen(false);
      return;
    }

    const sessionKey = initialRequest
      ? `req:${initialRequest.paymentId}`
      : initialInvoiceId
        ? `inv:${initialInvoiceId}`
        : 'blank';
    if (initSessionRef.current === sessionKey) return;
    initSessionRef.current = sessionKey;

    const nextConfig = sanitizeUpiQrConfig(settings.upiQrDesign, DEFAULT_UPI_QR_CONFIG);
    const nextLogo = businessProfile.logoDataUrl || '';
    const savedUpi = (settings.upiId || '').trim();
    const savedName = (settings.upiPayeeName || businessProfile.businessName || '').trim();
    const savedNote = (settings.upiInstructions || '').trim();

    let nextInvId = '';
    let nextAmt = '';
    let nextUpi = savedUpi;
    let nextPayee = savedName;
    let nextDesc = savedNote;

    if (initialRequest) {
      nextInvId = initialRequest.invoiceId || '';
      nextAmt = String(initialRequest.amount);
      nextUpi = initialRequest.upiId || savedUpi;
      nextPayee = initialRequest.payeeName || savedName;
      nextDesc = initialRequest.paymentDescription || savedNote;
    } else if (initialInvoiceId) {
      const inv = collectibleInvoices.find((i) => i.id === initialInvoiceId);
      if (inv) {
        nextInvId = inv.id;
        nextAmt = inv.currency === 'INR' ? String(inv.outstandingBalance) : '';
        nextDesc = `Payment for ${inv.invoiceNumber}`.slice(0, 120);
      }
    }

    setMobileView('configure');
    setActiveTab('details');
    setConfig(nextConfig);
    setCustomLogoDataUrl(nextLogo);
    setSelectedInvoiceId(nextInvId);
    setAmountInput(nextAmt);
    setUpiId(nextUpi);
    setPayeeName(nextPayee);
    setDescription(nextDesc);

    initialDraftRef.current = JSON.stringify({
      selectedInvoiceId: nextInvId,
      amountInput: nextAmt,
      upiId: nextUpi,
      payeeName: nextPayee,
      description: nextDesc,
      config: nextConfig,
      customLogoDataUrl: nextLogo,
    });
  }, [open, initialInvoiceId, initialRequest, settings, businessProfile, collectibleInvoices]);

  const currentDraftSignature = useMemo(
    () =>
      JSON.stringify({
        selectedInvoiceId,
        amountInput,
        upiId,
        payeeName,
        description,
        config,
        customLogoDataUrl,
      }),
    [selectedInvoiceId, amountInput, upiId, payeeName, description, config, customLogoDataUrl]
  );

  const isDirty =
    open &&
    initialDraftRef.current !== null &&
    currentDraftSignature !== initialDraftRef.current;

  const requestClose = useCallback(() => {
    if (savingRequest || logoUploading) return;
    if (isDirty) {
      setConfirmDiscardOpen(true);
    } else {
      onClose();
    }
  }, [savingRequest, logoUploading, isDirty, onClose]);

  // Escape key respects dirty state and nested confirmations
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDiscardOpen) return;
        e.stopPropagation();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, confirmDiscardOpen, requestClose]);

  const selectedInvoice = useMemo(
    () => collectibleInvoices.find((i) => i.id === selectedInvoiceId) ?? null,
    [collectibleInvoices, selectedInvoiceId]
  );

  const handleSelectInvoice = useCallback(
    (invId: string) => {
      setSelectedInvoiceId(invId);
      if (!invId) return;
      const inv = collectibleInvoices.find((i) => i.id === invId);
      if (!inv) return;
      if (inv.currency === 'INR') {
        setAmountInput(String(inv.outstandingBalance));
      } else {
        setAmountInput('');
      }
      setDescription(`Payment for ${inv.invoiceNumber}`.slice(0, 120));
    },
    [collectibleInvoices]
  );

  const cleanUpiId = upiId.trim();
  const cleanPayeeName = payeeName.trim();
  const cleanDescription = description.trim().slice(0, 120);
  const parsedAmount = sanitizeUpiAmount(amountInput);

  const amountError = useMemo(() => {
    if (!amountInput.trim()) return '';
    const raw = Number(amountInput.replace(/,/g, '').trim());
    if (!Number.isFinite(raw)) return 'Enter a valid numeric payment amount.';
    if (raw <= 0) return 'Payment amount must be greater than ₹0.';
    if (raw > MAX_UPI_AMOUNT) return 'Amount exceeds the supported maximum limit.';
    return '';
  }, [amountInput]);

  const overBalanceWarning = useMemo(() => {
    if (!selectedInvoice || selectedInvoice.currency !== 'INR' || parsedAmount === null) return '';
    if (parsedAmount > selectedInvoice.outstandingBalance + 0.009) {
      return `Exceeds remaining balance (${formatInrAmount(selectedInvoice.outstandingBalance)}).`;
    }
    return '';
  }, [selectedInvoice, parsedAmount]);

  const upiIdError = useMemo(() => {
    if (!cleanUpiId) return '';
    return validateUpiId(cleanUpiId) ? '' : 'Enter a valid UPI ID (e.g., name@bankhandle).';
  }, [cleanUpiId]);

  const effectiveDescription =
    cleanDescription || (selectedInvoice ? `Payment for ${selectedInvoice.invoiceNumber}` : '');

  const upiUri = useMemo(() => {
    if (!validateUpiId(cleanUpiId) || !cleanPayeeName || parsedAmount === null) return '';
    return buildUpiUri({
      upiId: cleanUpiId,
      payeeName: cleanPayeeName,
      amount: parsedAmount,
      invoiceNumber: selectedInvoice?.invoiceNumber,
      description: effectiveDescription || 'Payment',
      currency: 'INR',
    });
  }, [cleanUpiId, cleanPayeeName, parsedAmount, selectedInvoice?.invoiceNumber, effectiveDescription]);

  const qrColors = useMemo(
    () => resolveSafeQrColors(config.qrFgColor, config.qrBgColor),
    [config.qrFgColor, config.qrBgColor]
  );

  const [qrState, setQrState] = useState<{ key: string; dataUrl: string | null }>({
    key: '',
    dataUrl: null,
  });
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState('');
  const [regenNonce, setRegenNonce] = useState(0);

  const qrRenderKey = upiUri ? `${upiUri}|${qrColors.dark}|${qrColors.light}|${regenNonce}` : '';

  useEffect(() => {
    let cancelled = false;
    if (!open || !upiUri || !qrRenderKey) {
      setQrState({ key: '', dataUrl: null });
      setQrLoading(false);
      setQrError('');
      return;
    }

    setQrLoading(true);
    setQrError('');
    void generateUpiQrDataUrl(upiUri, {
      width: 520,
      margin: 3,
      dark: qrColors.dark,
      light: qrColors.light,
      errorCorrectionLevel: 'H',
    }).then((url) => {
      if (cancelled) return;
      if (!url) {
        setQrState({ key: '', dataUrl: null });
        setQrError('Could not generate QR code. Verify your details and retry.');
      } else {
        setQrState({ key: qrRenderKey, dataUrl: url });
      }
      setQrLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [open, upiUri, qrRenderKey, qrColors.dark, qrColors.light]);

  const activeQrDataUrl = qrState.key === qrRenderKey ? qrState.dataUrl : null;
  const qrReady = Boolean(upiUri && activeQrDataUrl && !qrLoading);

  // Action states
  const [savingConfig, setSavingConfig] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [printingQr, setPrintingQr] = useState(false);

  useEffect(() => {
    if (!printingQr) return;
    const onAfter = () => setPrintingQr(false);
    window.addEventListener('afterprint', onAfter);
    const t1 = window.setTimeout(() => window.print(), 80);
    const t2 = window.setTimeout(() => setPrintingQr(false), 5000);
    return () => {
      window.removeEventListener('afterprint', onAfter);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [printingQr]);

  const updateConfig = useCallback((patch: Partial<UpiQrCardConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const applyPreset = useCallback((presetId: UpiQrPresetId) => {
    const preset = UPI_QR_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (presetId === 'brand-custom') {
      const brandAccent = settings.defaultColorTheme?.primary || settings.defaultAccentColor || preset.accentColor;
      setConfig((prev) => ({
        ...prev,
        presetId,
        accentColor: /^#[0-9a-fA-F]{6}$/.test(brandAccent) ? brandAccent.toUpperCase() : preset.accentColor,
      }));
      return;
    }
    setConfig((prev) => ({
      ...prev,
      presetId: preset.id,
      cardBgColor: preset.cardBgColor,
      accentColor: preset.accentColor,
      textColor: preset.textColor,
      qrFgColor: preset.qrFgColor,
      qrBgColor: preset.qrBgColor,
      borderRadius: preset.borderRadius,
    }));
  }, [settings.defaultAccentColor, settings.defaultColorTheme?.primary]);

  const handleResetCustomization = () => {
    setConfig({ ...DEFAULT_UPI_QR_CONFIG });
    setCustomLogoDataUrl(businessProfile.logoDataUrl || '');
    pushToast({ title: 'Design reset to default', variant: 'info' });
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoUploading(true);
    try {
      const compressed = await uploadWorkspaceAsset(file, cloudUser?.uid || 'sandbox', 'logos');
      setCustomLogoDataUrl(compressed);
      updateConfig({ showBusinessLogo: true });
      await updateBusinessProfile({ logoDataUrl: compressed });
      pushToast({ title: 'Business logo updated', variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Could not upload logo',
        description: extractReadableError(err, 'Choose a PNG, JPEG, or WebP image under 5 MB.'),
        variant: 'error',
      });
    } finally {
      setLogoUploading(false);
    }
  };

  const handleRemoveLogo = async () => {
    setCustomLogoDataUrl('');
    updateConfig({ showBusinessLogo: false });
  };

  const handleSaveUpiDetails = async () => {
    if (savingConfig) return;
    if (!validateUpiId(cleanUpiId)) {
      pushToast({
        title: 'Invalid UPI ID',
        description: 'Enter a valid UPI ID such as name@bankhandle.',
        variant: 'error',
      });
      return;
    }
    if (!cleanPayeeName) {
      pushToast({
        title: 'Payee name required',
        description: 'Enter your business or recipient display name.',
        variant: 'error',
      });
      return;
    }
    setSavingConfig(true);
    try {
      await updateSettings({
        upiEnabled: true,
        upiId: cleanUpiId,
        upiPayeeName: cleanPayeeName,
        upiInstructions: cleanDescription,
        upiQrMode: 'dynamic',
      });
    } catch (err) {
      pushToast({
        title: 'Could not save UPI details',
        description: extractReadableError(err, 'Please try again.'),
        variant: 'error',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveDesignPrefs = async () => {
    if (savingPrefs) return;
    setSavingPrefs(true);
    try {
      const cleanCfg = sanitizeUpiQrConfig(config);
      await updateSettings({
        upiQrDesign: cleanCfg,
      });
      pushToast({
        title: 'QR card defaults saved',
        description: authMode === 'cloud' ? 'Synced to your account.' : 'Saved in demo workspace.',
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Could not save design defaults',
        description: extractReadableError(err, 'Please try again.'),
        variant: 'error',
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const buildCardPngBlob = async (): Promise<Blob | null> => {
    if (!activeQrDataUrl || parsedAmount === null) return null;
    return renderUpiQrCardPngBlob({
      qrDataUrl: activeQrDataUrl,
      amount: parsedAmount,
      payeeName: cleanPayeeName,
      upiId: cleanUpiId,
      description: effectiveDescription,
      invoiceNumber: selectedInvoice?.invoiceNumber,
      businessLogoDataUrl: customLogoDataUrl || undefined,
      config,
    });
  };

  const handleCopyUpi = async () => {
    if (!cleanUpiId) return;
    try {
      await navigator.clipboard.writeText(cleanUpiId);
      setCopiedUpi(true);
      pushToast({ title: 'UPI ID copied', description: cleanUpiId, variant: 'success' });
      window.setTimeout(() => setCopiedUpi(false), 1800);
    } catch {
      pushToast({
        title: 'Copy failed',
        description: 'Select and copy the UPI ID manually.',
        variant: 'warning',
      });
    }
  };

  const handleDownloadPng = async () => {
    if (!qrReady || downloading || parsedAmount === null) return;
    setDownloading(true);
    try {
      const blob = await buildCardPngBlob();
      if (!blob) throw new Error('Could not render payment card PNG.');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = selectedInvoice
        ? `upi-qr-${sanitizeFilename(selectedInvoice.invoiceNumber)}-${parsedAmount.toFixed(0)}`
        : `upi-qr-${parsedAmount.toFixed(0)}`;
      a.href = url;
      a.download = `${slug}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      pushToast({ title: 'Payment card downloaded (PNG)', variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Download failed',
        description: extractReadableError(err, 'Could not export PNG.'),
        variant: 'error',
      });
    } finally {
      setDownloading(false);
    }
  };

  const handleShareCard = async () => {
    if (!qrReady || sharing || parsedAmount === null) return;
    setSharing(true);
    const shareText = `${cleanPayeeName} — ${formatInrAmount(parsedAmount)} INR\nUPI ID: ${cleanUpiId}${
      selectedInvoice ? `\nInvoice: ${selectedInvoice.invoiceNumber}` : ''
    }${effectiveDescription ? `\n${effectiveDescription}` : ''}\n${upiUri}`;
    try {
      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      if (typeof nav.share === 'function') {
        const blob = await buildCardPngBlob();
        const file = blob
          ? new File(
              [blob],
              `${sanitizeFilename(selectedInvoice?.invoiceNumber || 'upi-payment-card')}.png`,
              { type: 'image/png' }
            )
          : null;
        if (file && typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
          await nav.share({
            title: `UPI Payment · ${formatInrAmount(parsedAmount)}`,
            text: shareText,
            files: [file],
          });
        } else {
          await nav.share({
            title: `UPI Payment · ${formatInrAmount(parsedAmount)}`,
            text: shareText,
          });
        }
        return;
      }
      await navigator.clipboard.writeText(shareText);
      pushToast({
        title: 'Payment details copied',
        description: 'Native sharing is unavailable here; details copied to clipboard.',
        variant: 'info',
      });
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      pushToast({
        title: 'Could not share card',
        description: 'Use Download PNG or Copy UPI ID instead.',
        variant: 'warning',
      });
    } finally {
      setSharing(false);
    }
  };

  const handleSaveAsPendingRequest = async () => {
    if (!qrReady || savingRequest || parsedAmount === null) return;
    setSavingRequest(true);
    try {
      const { duplicate } = await createUpiPaymentRequest({
        invoiceId: selectedInvoice?.id || '',
        invoiceNumber: selectedInvoice?.invoiceNumber || '',
        customerName:
          selectedInvoice?.clientSnapshot.company ||
          selectedInvoice?.clientSnapshot.name ||
          '',
        upiId: cleanUpiId,
        payeeName: cleanPayeeName,
        amount: parsedAmount,
        currency: 'INR',
        paymentDescription: effectiveDescription || 'Payment',
      });
      pushToast({
        title: duplicate ? 'Already tracked as awaiting payment' : 'Tracked as awaiting payment',
        description: duplicate
          ? 'An identical pending request already exists in Payments.'
          : 'Invoice stays open until you verify the UTR reference.',
        variant: duplicate ? 'info' : 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Could not track request',
        description: extractReadableError(err, 'Please try again.'),
        variant: 'error',
      });
    } finally {
      setSavingRequest(false);
    }
  };

  if (!open) return null;

  const inputCls =
    'w-full px-3 py-2 text-xs rounded-[10px] border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] placeholder:text-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors';
  const labelCls = 'block text-[11.5px] font-medium text-[var(--mute)] mb-1';

  const tabs: Array<{ id: ConfigTab; label: string; icon: React.ReactNode }> = [
    { id: 'details', label: 'Details', icon: <QrCode className="w-3.5 h-3.5" /> },
    { id: 'branding', label: 'Branding', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'design', label: 'Design', icon: <Palette className="w-3.5 h-3.5" /> },
    { id: 'instructions', label: 'Notes', icon: <FileText className="w-3.5 h-3.5" /> },
  ];

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4 font-sans"
        role="dialog"
        aria-modal="true"
        aria-labelledby="upi-qr-modal-title"
        onPointerDown={(e) => {
          backdropPointerDownRef.current = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget && backdropPointerDownRef.current) {
            requestClose();
          }
          backdropPointerDownRef.current = false;
        }}
      >
        <div className="w-full max-w-[1140px] h-[94vh] max-h-[94vh] flex flex-col bg-[var(--card)] border border-[var(--line)] rounded-[22px] shadow-[var(--sh)] overflow-hidden text-[var(--ink)]">
          {/* Header */}
          <div className="shrink-0 px-4 sm:px-6 py-4 border-b border-[var(--line)] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-[10px] bg-[color-mix(in_srgb,var(--pri)_14%,transparent)] text-[var(--pri)] grid place-items-center shrink-0">
                  <QrCode className="w-4 h-4" />
                </div>
                <h2
                  id="upi-qr-modal-title"
                  className="font-display font-bold text-[18px] sm:text-[20px] tracking-[-0.02em] truncate"
                >
                  Generate UPI QR
                </h2>
              </div>
              <p className="text-[11.5px] text-[var(--mute)] mt-0.5 truncate">
                Dynamic INR payment card with live preview &amp; high-resolution PNG export
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResetCustomization}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--ink)] hover:border-[var(--pri)] transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
              <button
                type="button"
                aria-label="Close UPI QR Generator"
                onClick={requestClose}
                className="w-9 h-9 grid place-items-center rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--ink)] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Mobile Configure / Preview Switcher */}
          <div className="lg:hidden shrink-0 px-4 py-2.5 border-b border-[var(--line)] bg-[var(--c2)]/40">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[var(--card)] border border-[var(--line)]">
              <button
                type="button"
                onClick={() => setMobileView('configure')}
                className={`py-1.5 rounded-full text-xs font-medium transition-colors ${
                  mobileView === 'configure'
                    ? 'bg-[var(--pri)] text-[var(--on)]'
                    : 'text-[var(--mute)]'
                }`}
              >
                Configure
              </button>
              <button
                type="button"
                onClick={() => setMobileView('preview')}
                className={`py-1.5 rounded-full text-xs font-medium transition-colors ${
                  mobileView === 'preview'
                    ? 'bg-[var(--pri)] text-[var(--on)]'
                    : 'text-[var(--mute)]'
                }`}
              >
                Live Preview
              </button>
            </div>
          </div>

          {/* Two-Panel Body */}
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
            {/* LEFT: Configuration Panel */}
            <div
              className={`lg:col-span-5 flex flex-col min-h-0 h-full overflow-hidden border-r border-[var(--line)] ${
                mobileView === 'preview' ? 'hidden lg:flex' : 'flex'
              }`}
            >
              {/* Sub-tab bar */}
              <div className="shrink-0 px-4 pt-3.5 pb-2.5 border-b border-[var(--line)]">
                <div className="grid grid-cols-4 gap-1 p-1 rounded-[12px] bg-[var(--c2)] border border-[var(--line)]">
                  {tabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex items-center justify-center gap-1 py-1.5 px-1 rounded-[8px] text-[11px] font-medium transition-all whitespace-nowrap ${
                        activeTab === tab.id
                          ? 'bg-[var(--card)] text-[var(--ink)] shadow-xs border border-[var(--line)]'
                          : 'text-[var(--mute)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Scrollable Tab Content */}
              <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
                {activeTab === 'details' && (
                  <div className="space-y-4">
                    <div>
                      <label htmlFor="qr-invoice-select" className={labelCls}>
                        Link Invoice (optional)
                      </label>
                      <select
                        id="qr-invoice-select"
                        value={selectedInvoiceId}
                        onChange={(e) => handleSelectInvoice(e.target.value)}
                        className={inputCls}
                      >
                        <option value="">Custom amount (no invoice linked)</option>
                        {collectibleInvoices.map((inv) => (
                          <option key={inv.id} value={inv.id}>
                            {inv.invoiceNumber} — {inv.clientSnapshot.company || inv.clientSnapshot.name} (
                            {formatMoney(inv.outstandingBalance, inv.currency)})
                          </option>
                        ))}
                      </select>
                      {selectedInvoice && selectedInvoice.currency !== 'INR' && (
                        <p className="text-[11px] text-[var(--warn)] mt-1">
                          This invoice is billed in {selectedInvoice.currency}. Enter the agreed INR amount manually.
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label htmlFor="qr-amount-input" className="text-[11.5px] font-medium text-[var(--mute)]">
                          Payment Amount (INR) *
                        </label>
                        {selectedInvoice && selectedInvoice.currency === 'INR' && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setAmountInput(String(selectedInvoice.outstandingBalance))}
                              className="text-[10.5px] font-medium text-[var(--pri)] hover:underline"
                            >
                              Full ({formatInrAmount(selectedInvoice.outstandingBalance)})
                            </button>
                            <span className="text-[var(--line)]">·</span>
                            <button
                              type="button"
                              onClick={() =>
                                setAmountInput(
                                  String(Math.round(selectedInvoice.outstandingBalance * 50) / 100)
                                )
                              }
                              className="text-[10.5px] font-medium text-[var(--pri)] hover:underline"
                            >
                              50%
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="relative">
                        <span className="absolute left-3 top-2 text-xs font-semibold text-[var(--mute)]">
                          ₹
                        </span>
                        <input
                          id="qr-amount-input"
                          type="number"
                          step="0.01"
                          min="0.01"
                          inputMode="decimal"
                          value={amountInput}
                          onChange={(e) => setAmountInput(e.target.value)}
                          placeholder="e.g. 5000"
                          className={`${inputCls} pl-7 font-inter-num font-semibold`}
                        />
                      </div>
                      {amountError && (
                        <p className="text-[11px] text-[var(--bad)] mt-1">{amountError}</p>
                      )}
                      {!amountError && overBalanceWarning && (
                        <p className="text-[11px] text-[var(--warn)] mt-1">{overBalanceWarning}</p>
                      )}
                      {parsedAmount !== null && parsedAmount > STANDARD_UPI_TXN_LIMIT && (
                        <p className="text-[11px] text-[var(--warn)] mt-1">
                          Above ₹1,00,000 standard daily UPI limit — verify your customer&apos;s bank limit.
                        </p>
                      )}
                    </div>

                    <div className="pt-2 border-t border-[var(--line)] space-y-3">
                      <div>
                        <label htmlFor="qr-upi-id" className={labelCls}>
                          UPI ID / VPA *
                        </label>
                        <input
                          id="qr-upi-id"
                          type="text"
                          value={upiId}
                          onChange={(e) => setUpiId(e.target.value)}
                          placeholder="yourbusiness@okaxis"
                          className={`${inputCls} font-inter-num`}
                        />
                        {upiIdError && (
                          <p className="text-[11px] text-[var(--bad)] mt-1">{upiIdError}</p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="qr-payee-name" className={labelCls}>
                          Business / Payee Name *
                        </label>
                        <input
                          id="qr-payee-name"
                          type="text"
                          maxLength={120}
                          value={payeeName}
                          onChange={(e) => setPayeeName(e.target.value)}
                          placeholder="Your Studio Name"
                          className={inputCls}
                        />
                      </div>

                      <div>
                        <label htmlFor="qr-description" className={labelCls}>
                          Payment Description
                        </label>
                        <input
                          id="qr-description"
                          type="text"
                          maxLength={120}
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          placeholder="Invoice payment, advance, or milestone"
                          className={inputCls}
                        />
                      </div>

                      <button
                        type="button"
                        disabled={savingConfig}
                        onClick={() => void handleSaveUpiDetails()}
                        className="w-full py-2 px-3 rounded-[10px] border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)] text-xs font-medium text-[var(--ink)] inline-flex items-center justify-center gap-1.5 disabled:opacity-55 transition-colors"
                      >
                        {savingConfig ? <InlineSpinner className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                        {savingConfig ? 'Saving UPI Details...' : 'Save UPI Details to Account'}
                      </button>
                    </div>
                  </div>
                )}

                {activeTab === 'branding' && (
                  <div className="space-y-4">
                    <div className="p-3.5 rounded-[14px] border border-[var(--line)] bg-[var(--c2)]/40 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[var(--ink)]">Business Logo</span>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleLogoUpload}
                          className="hidden"
                        />
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="w-16 h-16 rounded-[12px] border border-[var(--line)] bg-white grid place-items-center overflow-hidden shrink-0">
                          {customLogoDataUrl ? (
                            <img
                              src={customLogoDataUrl}
                              alt="Business logo"
                              className="w-full h-full object-contain p-1.5"
                            />
                          ) : (
                            <Upload className="w-5 h-5 text-[#94A3B8]" />
                          )}
                        </div>
                        <div className="flex flex-col gap-1.5 min-w-0">
                          <button
                            type="button"
                            disabled={logoUploading}
                            onClick={() => fileInputRef.current?.click()}
                            className="px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center gap-1.5 w-fit disabled:opacity-60"
                          >
                            {logoUploading ? (
                              <InlineSpinner className="w-3.5 h-3.5" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            {customLogoDataUrl ? 'Replace Logo' : 'Upload Logo'}
                          </button>
                          {customLogoDataUrl && (
                            <button
                              type="button"
                              onClick={() => void handleRemoveLogo()}
                              className="text-[11px] font-medium text-[var(--bad)] hover:underline inline-flex items-center gap-1 w-fit"
                            >
                              <Trash2 className="w-3 h-3" /> Hide / Remove from card
                            </button>
                          )}
                          <span className="text-[10.5px] text-[var(--mute)]">
                            PNG, JPEG, or WebP · auto-compressed
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="divide-y divide-[var(--line)]">
                      <ToggleRow
                        label="Show business logo"
                        checked={config.showBusinessLogo}
                        onChange={(v) => updateConfig({ showBusinessLogo: v })}
                      />
                      <ToggleRow
                        label="Show business name"
                        checked={config.showBusinessName}
                        onChange={(v) => updateConfig({ showBusinessName: v })}
                      />
                      <ToggleRow
                        label="Show UPI ID"
                        checked={config.showUpiId}
                        onChange={(v) => updateConfig({ showUpiId: v })}
                      />
                      <ToggleRow
                        label="Show invoice number"
                        checked={config.showInvoiceNumber}
                        onChange={(v) => updateConfig({ showInvoiceNumber: v })}
                      />
                      <ToggleRow
                        label="Show payment description"
                        checked={config.showDescription}
                        onChange={(v) => updateConfig({ showDescription: v })}
                      />
                      <ToggleRow
                        label="Show payment instructions"
                        checked={config.showInstructions}
                        onChange={(v) => updateConfig({ showInstructions: v })}
                      />
                      <ToggleRow
                        label="Show official UPI logo"
                        checked={config.showUpiLogo}
                        onChange={(v) => updateConfig({ showUpiLogo: v })}
                      />
                      <ToggleRow
                        label="Show compatible UPI app logos"
                        description="Displays Google Pay, PhonePe, Paytm & BHIM as example compatible apps."
                        checked={config.showAppLogos}
                        onChange={(v) => updateConfig({ showAppLogos: v })}
                      />
                    </div>
                  </div>
                )}

                {activeTab === 'design' && (
                  <div className="space-y-5">
                    <div>
                      <span className={labelCls}>Card Style Preset</span>
                      <div className="grid grid-cols-2 gap-2 mt-1.5">
                        {UPI_QR_PRESETS.map((preset) => {
                          const active = config.presetId === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => applyPreset(preset.id)}
                              className={`p-2.5 rounded-[12px] border text-left transition-all ${
                                active
                                  ? 'border-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_10%,transparent)]'
                                  : 'border-[var(--line)] bg-[var(--c2)]/40 hover:border-[var(--pri)]/50'
                              }`}
                            >
                              <div className="flex items-center gap-2 mb-1">
                                <span
                                  className="w-4 h-4 rounded-full border border-black/15 shrink-0"
                                  style={{ backgroundColor: preset.cardBgColor }}
                                />
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: preset.accentColor }}
                                />
                                <span className="text-[11.5px] font-semibold text-[var(--ink)] truncate">
                                  {preset.label}
                                </span>
                              </div>
                              <p className="text-[10.5px] text-[var(--mute)] leading-tight">
                                {preset.description}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[var(--line)] space-y-1">
                      <span className={labelCls}>Colors</span>
                      <ColorPickerRow
                        label="Card background"
                        value={config.cardBgColor}
                        onChange={(v) => updateConfig({ presetId: 'brand-custom', cardBgColor: v })}
                      />
                      <ColorPickerRow
                        label="Accent color"
                        value={config.accentColor}
                        onChange={(v) => updateConfig({ presetId: 'brand-custom', accentColor: v })}
                      />
                      <ColorPickerRow
                        label="Text color"
                        value={config.textColor}
                        onChange={(v) => updateConfig({ presetId: 'brand-custom', textColor: v })}
                      />
                      <ColorPickerRow
                        label="QR foreground"
                        value={config.qrFgColor}
                        onChange={(v) => updateConfig({ presetId: 'brand-custom', qrFgColor: v })}
                      />
                      <ColorPickerRow
                        label="QR background"
                        value={config.qrBgColor}
                        onChange={(v) => updateConfig({ presetId: 'brand-custom', qrBgColor: v })}
                      />
                      {qrColors.adjusted ? (
                        <div className="mt-2 p-2.5 rounded-[10px] border border-[var(--warn)]/40 bg-[var(--warn)]/10 text-[11px] text-[var(--warn)] flex items-start gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>
                            {qrColors.isInverted
                              ? 'QR foreground must be darker than background. Using high-contrast dark-on-white so apps can scan.'
                              : `Contrast ratio ${qrColors.contrastRatio}:1 is too low for reliable scanning. Auto-adjusted to safe high contrast.`}
                          </span>
                        </div>
                      ) : qrColors.isLowContrast ? (
                        <p className="mt-1 text-[11px] text-[var(--warn)]">
                          Contrast {qrColors.contrastRatio}:1 — darker QR dots recommended for dim cameras.
                        </p>
                      ) : (
                        <p className="mt-1 text-[11px] text-[var(--ok)] flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5" /> Scan contrast {qrColors.contrastRatio}:1 (safe)
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[var(--line)] space-y-3.5">
                      <div>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-[var(--ink)] font-medium">Logo Position</span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: 'top-center', label: 'Top Center' },
                              { id: 'top-left', label: 'Top Left' },
                              { id: 'above-qr', label: 'Above QR' },
                            ] as Array<{ id: UpiQrLogoPosition; label: string }>
                          ).map((pos) => (
                            <button
                              key={pos.id}
                              type="button"
                              onClick={() => updateConfig({ logoPosition: pos.id })}
                              className={`py-1.5 px-2 rounded-[9px] text-[11px] font-medium border transition-colors ${
                                config.logoPosition === pos.id
                                  ? 'border-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_12%,transparent)] text-[var(--pri)]'
                                  : 'border-[var(--line)] bg-[var(--c2)] text-[var(--mute)]'
                              }`}
                            >
                              {pos.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-[var(--ink)] font-medium">Border Radius</span>
                          <span className="font-inter-num text-[var(--mute)]">{config.borderRadius}px</span>
                        </div>
                        <input
                          type="range"
                          min={8}
                          max={36}
                          value={config.borderRadius}
                          onChange={(e) => updateConfig({ borderRadius: Number(e.target.value) })}
                          className="w-full accent-[var(--pri)]"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-[var(--ink)] font-medium">QR Code Size</span>
                          <span className="font-inter-num text-[var(--mute)]">{config.qrSize}px</span>
                        </div>
                        <input
                          type="range"
                          min={180}
                          max={280}
                          step={4}
                          value={config.qrSize}
                          onChange={(e) => updateConfig({ qrSize: Number(e.target.value) })}
                          className="w-full accent-[var(--pri)]"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'instructions' && (
                  <div className="space-y-4">
                    <div>
                      <label htmlFor="qr-inst-heading" className={labelCls}>
                        Instructions Heading
                      </label>
                      <input
                        id="qr-inst-heading"
                        type="text"
                        maxLength={80}
                        value={config.instructionsHeading}
                        onChange={(e) => updateConfig({ instructionsHeading: e.target.value })}
                        placeholder={DEFAULT_UPI_INSTRUCTIONS_HEADING}
                        className={inputCls}
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="qr-inst-steps" className="text-[11.5px] font-medium text-[var(--mute)]">
                          Steps (one per line)
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            updateConfig({
                              instructionsHeading: DEFAULT_UPI_INSTRUCTIONS_HEADING,
                              instructionsText: DEFAULT_UPI_INSTRUCTIONS_STEPS.join('\n'),
                            })
                          }
                          className="text-[10.5px] font-medium text-[var(--pri)] hover:underline"
                        >
                          Restore default steps
                        </button>
                      </div>
                      <textarea
                        id="qr-inst-steps"
                        rows={6}
                        maxLength={600}
                        value={config.instructionsText}
                        onChange={(e) => updateConfig({ instructionsText: e.target.value })}
                        className={`${inputCls} resize-y leading-relaxed`}
                      />
                    </div>

                    <div className="p-3 rounded-[12px] border border-[var(--warn)]/35 bg-[var(--warn)]/10 text-[11px] text-[var(--warn)] leading-snug">
                      <strong className="block mb-0.5">Security Notice (always included):</strong>
                      {UPI_SECURITY_NOTICE}
                    </div>

                    <div>
                      <label htmlFor="qr-footer-text" className={labelCls}>
                        Optional Footer Text
                      </label>
                      <input
                        id="qr-footer-text"
                        type="text"
                        maxLength={160}
                        value={config.footerText}
                        onChange={(e) => updateConfig({ footerText: e.target.value })}
                        placeholder="e.g., Thank you for your business · billing@studio.com"
                        className={inputCls}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Save Default Design Footer */}
              <div className="shrink-0 px-4 py-3 border-t border-[var(--line)] bg-[var(--c2)]/40 flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingPrefs}
                  onClick={() => void handleSaveDesignPrefs()}
                  className="flex-1 py-2 px-3 rounded-full text-xs font-medium border border-[var(--line)] bg-[var(--card)] hover:border-[var(--pri)] text-[var(--ink)] inline-flex items-center justify-center gap-1.5 disabled:opacity-55 transition-colors"
                >
                  {savingPrefs ? (
                    <InlineSpinner className="w-3.5 h-3.5" />
                  ) : (
                    <Save className="w-3.5 h-3.5 text-[var(--pri)]" />
                  )}
                  {savingPrefs ? 'Saving Defaults...' : 'Save Design as Default'}
                </button>
                <button
                  type="button"
                  onClick={handleResetCustomization}
                  className="sm:hidden p-2 rounded-full border border-[var(--line)] bg-[var(--card)] text-[var(--mute)]"
                  title="Reset customization"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* RIGHT: Live Preview Stage & Actions */}
            <div
              className={`lg:col-span-7 flex flex-col min-h-0 h-full overflow-hidden bg-[color-mix(in_srgb,var(--c2)_75%,var(--bg))] ${
                mobileView === 'configure' ? 'hidden lg:flex' : 'flex'
              }`}
            >
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-5">
                <div className="w-full flex flex-col items-center pb-2">
                  <UpiQrPaymentCard
                    config={config}
                    amount={parsedAmount}
                    payeeName={cleanPayeeName}
                    upiId={cleanUpiId}
                    invoiceNumber={selectedInvoice?.invoiceNumber}
                    description={effectiveDescription}
                    businessLogoUrl={customLogoDataUrl}
                    qrDataUrl={activeQrDataUrl}
                    qrLoading={qrLoading}
                    qrError={qrError}
                  />
                  <p className="text-[10.5px] text-[var(--mute)] mt-3 text-center max-w-[360px] shrink-0">
                    Compatible UPI app logos are shown as examples only. Scan test before printing large standees.
                  </p>
                </div>
              </div>

              {/* Action Bar */}
              <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-[var(--line)] bg-[var(--card)] space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!qrReady || downloading}
                    onClick={() => void handleDownloadPng()}
                    className="flex-1 min-w-[140px] py-2.5 px-4 rounded-full text-xs font-semibold bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    {downloading ? (
                      <InlineSpinner className="w-3.5 h-3.5" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    Download PNG
                  </button>
                  <button
                    type="button"
                    disabled={!cleanUpiId}
                    onClick={() => void handleCopyUpi()}
                    className="py-2.5 px-3.5 rounded-full text-xs font-medium border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)] text-[var(--ink)] inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                  >
                    {copiedUpi ? (
                      <Check className="w-3.5 h-3.5 text-[var(--ok)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedUpi ? 'Copied' : 'Copy UPI ID'}
                  </button>
                  <button
                    type="button"
                    disabled={!qrReady || sharing}
                    onClick={() => void handleShareCard()}
                    className="py-2.5 px-3.5 rounded-full text-xs font-medium border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)] text-[var(--ink)] inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                  >
                    {sharing ? (
                      <InlineSpinner className="w-3.5 h-3.5" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5" />
                    )}
                    Share
                  </button>
                  <button
                    type="button"
                    disabled={!qrReady}
                    onClick={() => setPrintingQr(true)}
                    className="py-2.5 px-3.5 rounded-full text-xs font-medium border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)] text-[var(--ink)] inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print
                  </button>
                  <button
                    type="button"
                    disabled={!upiUri || qrLoading}
                    title="Regenerate QR code"
                    onClick={() => setRegenNonce((n) => n + 1)}
                    className="p-2.5 rounded-full border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)] text-[var(--mute)] hover:text-[var(--ink)] disabled:opacity-45"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${qrLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[var(--mute)]">
                    Generating a QR never marks an invoice paid automatically.
                  </span>
                  <button
                    type="button"
                    disabled={!qrReady || savingRequest}
                    onClick={() => void handleSaveAsPendingRequest()}
                    className="font-medium text-[var(--pri)] hover:underline inline-flex items-center gap-1 disabled:opacity-45 whitespace-nowrap"
                  >
                    {savingRequest && <InlineSpinner className="w-3 h-3" />}
                    Track as &ldquo;Awaiting payment&rdquo;
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Print-only Portal Sheet (avoids window.open) */}
      {printingQr && activeQrDataUrl && parsedAmount !== null && (
        <ModalPortal>
          <div className="print-only-sheet fixed inset-0 z-[9999] bg-white flex items-center justify-center p-8">
            <UpiQrPaymentCard
              config={config}
              amount={parsedAmount}
              payeeName={cleanPayeeName}
              upiId={cleanUpiId}
              invoiceNumber={selectedInvoice?.invoiceNumber}
              description={effectiveDescription}
              businessLogoUrl={customLogoDataUrl}
              qrDataUrl={activeQrDataUrl}
              forPrint
            />
          </div>
        </ModalPortal>
      )}
      <ConfirmDialog
        open={confirmDiscardOpen}
        title="Discard unsaved QR changes?"
        description="You have unsaved customizations or payment details. Closing now will discard them."
        confirmLabel="Discard"
        cancelLabel="Keep Editing"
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
