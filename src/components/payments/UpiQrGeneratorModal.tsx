import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  History,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { formatMoney } from '../../lib/currencies';
import { getEffectiveInvoiceStatus, isQuoteDocument } from '../../lib/finance';
import { extractReadableError } from '../../lib/firebase';
import { formatClientPrimaryLabel } from '../../lib/salutation';
import { uploadWorkspaceAsset } from '../../lib/storage';
import {
  DEFAULT_UPI_INSTRUCTIONS_HEADING,
  DEFAULT_UPI_INSTRUCTIONS_STEPS,
  DEFAULT_UPI_QR_CONFIG,
  MAX_UPI_AMOUNT,
  STANDARD_UPI_TXN_LIMIT,
  UPI_QR_PRESETS,
  UPI_QR_TEMPLATES,
  UPI_SECURITY_NOTICE,
  buildUpiUri,
  clearUpiQrLocalPrefs,
  formatInrAmount,
  generateUpiQrDataUrl,
  loadUpiQrLocalPrefs,
  renderUpiQrCardPngBlob,
  resolveInitialUpiAmount,
  resolveSafeQrColors,
  resolveTemplateIdFromPreset,
  sanitizeUpiAmount,
  sanitizeUpiQrConfig,
  saveUpiQrLocalPrefs,
  validateUpiId,
  type UpiQrTemplateId,
} from '../../lib/upi';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, ModalPortal } from '../ui/SharedUi';
import { UpiQrPaymentCard } from './UpiQrPaymentCard';
import { UpiTemplateSelector } from './UpiTemplateSelector';
import type {
  UpiPaymentRequest,
  UpiQrCardConfig,
  UpiQrLogoPosition,
  UpiQrPresetId,
} from '../../types/models';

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
  const previewSectionRef = useRef<HTMLDivElement>(null);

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

  // Payment details
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [upiId, setUpiId] = useState('');
  const [payeeName, setPayeeName] = useState('');
  const [description, setDescription] = useState('');

  // Strict separation between authenticated user preferences and demo mode
  const prefsScopeId = authMode === 'cloud' && cloudUser?.uid ? cloudUser.uid : 'sandbox';

  // Design customization & persistent preferences
  const [config, setConfig] = useState<UpiQrCardConfig>(() =>
    sanitizeUpiQrConfig(settings.upiQrDesign, DEFAULT_UPI_QR_CONFIG)
  );
  const [customLogoDataUrl, setCustomLogoDataUrl] = useState<string>('');
  const [logoUploading, setLogoUploading] = useState(false);
  const [savingRequest, setSavingRequest] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [rememberCustomAmount, setRememberCustomAmount] = useState(false);
  const [usedSavedSettings, setUsedSavedSettings] = useState(false);
  const [savedAtLabel, setSavedAtLabel] = useState('');
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const initSessionRef = useRef<string | null>(null);
  const initialDraftRef = useRef<string | null>(null);
  const lastAutoSavedRef = useRef<string>('');
  const backdropPointerDownRef = useRef(false);

  // Sync saved preferences once per open session, account scope, or invoice/request target
  useEffect(() => {
    if (!open) {
      initSessionRef.current = null;
      initialDraftRef.current = null;
      lastAutoSavedRef.current = '';
      setConfirmDiscardOpen(false);
      return;
    }

    const sessionKey = `${prefsScopeId}|${
      initialRequest
        ? `req:${initialRequest.paymentId}`
        : initialInvoiceId
          ? `inv:${initialInvoiceId}`
          : 'blank'
    }`;
    if (initSessionRef.current === sessionKey) return;
    initSessionRef.current = sessionKey;

    const localPrefs = loadUpiQrLocalPrefs(prefsScopeId);
    const hasSavedCloudDesign = Boolean(settings.upiQrDesign);
    const hasSavedLocal = Boolean(
      localPrefs.design || localPrefs.lastUsedAt || localPrefs.lastPaymentNote
    );
    const nextConfig = sanitizeUpiQrConfig(
      settings.upiQrDesign ?? localPrefs.design,
      DEFAULT_UPI_QR_CONFIG
    );
    const nextLogo = businessProfile.logoDataUrl || '';
    const savedUpi = (settings.upiId || '').trim();
    const savedName = (settings.upiPayeeName || businessProfile.businessName || '').trim();
    const savedNote = (settings.upiInstructions || localPrefs.lastPaymentNote || '').trim();

    let nextInvId = '';
    let nextUpi = savedUpi;
    let nextPayee = savedName;
    let nextDesc = savedNote;
    let targetInv: (typeof collectibleInvoices)[number] | null = null;

    if (initialRequest) {
      nextInvId = initialRequest.invoiceId || '';
      nextUpi = initialRequest.upiId || savedUpi;
      nextPayee = initialRequest.payeeName || savedName;
      nextDesc = initialRequest.paymentDescription || savedNote;
    } else if (initialInvoiceId) {
      const inv = collectibleInvoices.find((i) => i.id === initialInvoiceId);
      if (inv) {
        targetInv = inv;
        nextInvId = inv.id;
        nextDesc = `Payment for ${inv.invoiceNumber} · ${formatClientPrimaryLabel(inv.clientSnapshot)}`.slice(
          0,
          120
        );
      }
    }

    // Payment amount protection: blank for new standalone QR unless explicitly opted in
    const nextAmt = resolveInitialUpiAmount({
      requestAmount: initialRequest?.amount,
      invoice: targetInv,
      prefs: localPrefs,
    });

    const restoredAny =
      hasSavedCloudDesign || hasSavedLocal || Boolean(savedUpi) || Boolean(savedNote);
    setUsedSavedSettings(restoredAny);
    setSavedAtLabel(
      localPrefs.lastUsedAt
        ? new Date(localPrefs.lastUsedAt).toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
          })
        : ''
    );
    setRememberCustomAmount(Boolean(localPrefs.rememberCustomAmount));
    setCustomizeOpen(false);
    setConfig(nextConfig);
    setCustomLogoDataUrl(nextLogo);
    setSelectedInvoiceId(nextInvId);
    setAmountInput(nextAmt);
    setUpiId(nextUpi);
    setPayeeName(nextPayee);
    setDescription(nextDesc);

    lastAutoSavedRef.current = '';
    initialDraftRef.current = JSON.stringify({
      selectedInvoiceId: nextInvId,
      amountInput: nextAmt,
      upiId: nextUpi,
      payeeName: nextPayee,
      description: nextDesc,
      config: nextConfig,
      customLogoDataUrl: nextLogo,
    });
  }, [
    open,
    prefsScopeId,
    initialInvoiceId,
    initialRequest,
    settings,
    businessProfile,
    collectibleInvoices,
  ]);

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
      setDescription(
        `Payment for ${inv.invoiceNumber} · ${formatClientPrimaryLabel(inv.clientSnapshot)}`.slice(
          0,
          120
        )
      );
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
  const activeTemplateId = useMemo(
    () => resolveTemplateIdFromPreset(config.presetId),
    [config.presetId]
  );

  // Silent auto-save of last successfully generated settings (including standalone payment note)
  useEffect(() => {
    if (!open || !qrReady || !validateUpiId(cleanUpiId) || !cleanPayeeName || parsedAmount === null) {
      return;
    }
    const cleanCfg = sanitizeUpiQrConfig(config);
    const persistAmount = rememberCustomAmount && !selectedInvoice ? parsedAmount : null;
    const persistNote = !selectedInvoice ? cleanDescription : undefined;
    const signature = JSON.stringify({
      scope: prefsScopeId,
      upiId: cleanUpiId,
      payeeName: cleanPayeeName,
      templateId: activeTemplateId,
      rememberCustomAmount,
      persistAmount,
      persistNote,
      cfg: cleanCfg,
    });
    if (lastAutoSavedRef.current === signature) return;
    lastAutoSavedRef.current = signature;

    const nowIso = new Date().toISOString();
    saveUpiQrLocalPrefs(prefsScopeId, {
      lastUsedAt: nowIso,
      lastTemplateId: activeTemplateId,
      ...(persistNote !== undefined ? { lastPaymentNote: persistNote } : {}),
      rememberCustomAmount,
      lastCustomAmount: persistAmount,
      design: cleanCfg,
    });

    const cloudDesignChanged =
      JSON.stringify(sanitizeUpiQrConfig(settings.upiQrDesign, DEFAULT_UPI_QR_CONFIG)) !==
      JSON.stringify(cleanCfg);
    const cloudUpiChanged = (settings.upiId || '').trim() !== cleanUpiId;
    const cloudPayeeChanged = (settings.upiPayeeName || '').trim() !== cleanPayeeName;
    const cloudNoteChanged =
      persistNote !== undefined && (settings.upiInstructions || '').trim() !== persistNote;

    if (cloudDesignChanged || cloudUpiChanged || cloudPayeeChanged || cloudNoteChanged) {
      void updateSettings({
        upiQrDesign: cleanCfg,
        ...(cloudUpiChanged ? { upiEnabled: true, upiId: cleanUpiId } : {}),
        ...(cloudPayeeChanged ? { upiPayeeName: cleanPayeeName } : {}),
        ...(cloudNoteChanged ? { upiInstructions: persistNote } : {}),
      }).catch(() => {
        // Silent auto-save never interrupts the user; explicit Save Preferences surfaces errors.
      });
    }
  }, [
    open,
    qrReady,
    cleanUpiId,
    cleanPayeeName,
    cleanDescription,
    parsedAmount,
    config,
    rememberCustomAmount,
    selectedInvoice,
    prefsScopeId,
    activeTemplateId,
    settings.upiQrDesign,
    settings.upiId,
    settings.upiPayeeName,
    settings.upiInstructions,
    updateSettings,
  ]);

  // Action states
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

  const applyTemplate = useCallback((templateId: UpiQrTemplateId) => {
    const tpl = UPI_QR_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    setConfig((prev) => ({
      ...prev,
      presetId: tpl.wirePresetId,
      cardBgColor: tpl.cardBgColor,
      accentColor: tpl.accentColor,
      textColor: tpl.textColor,
      qrFgColor: tpl.qrFgColor,
      qrBgColor: tpl.qrBgColor,
      borderRadius: tpl.borderRadius,
    }));
  }, []);

  const applyPreset = useCallback(
    (presetId: UpiQrPresetId) => {
      const preset = UPI_QR_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      if (presetId === 'brand-custom') {
        const brandAccent =
          settings.defaultColorTheme?.primary || settings.defaultAccentColor || preset.accentColor;
        setConfig((prev) => ({
          ...prev,
          presetId,
          accentColor: /^#[0-9a-fA-F]{6}$/.test(brandAccent)
            ? brandAccent.toUpperCase()
            : preset.accentColor,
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
    },
    [settings.defaultAccentColor, settings.defaultColorTheme?.primary]
  );

  const handleToggleRememberAmount = (nextChecked: boolean) => {
    setRememberCustomAmount(nextChecked);
    saveUpiQrLocalPrefs(prefsScopeId, {
      rememberCustomAmount: nextChecked,
      lastCustomAmount: nextChecked && !selectedInvoice ? parsedAmount : null,
    });
  };

  const handleResetToDefaults = () => {
    clearUpiQrLocalPrefs(prefsScopeId);
    lastAutoSavedRef.current = '';
    setRememberCustomAmount(false);
    setUsedSavedSettings(false);
    setSavedAtLabel('');
    setConfig({ ...DEFAULT_UPI_QR_CONFIG });
    setCustomLogoDataUrl(businessProfile.logoDataUrl || '');
    if (!selectedInvoice) {
      setDescription('');
    }
    pushToast({ title: 'QR preferences reset to defaults', variant: 'info' });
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

  const handleRemoveLogo = () => {
    setCustomLogoDataUrl('');
    updateConfig({ showBusinessLogo: false });
  };

  const handleSavePreferences = async () => {
    if (savingPrefs) return;
    if (cleanUpiId && !validateUpiId(cleanUpiId)) {
      pushToast({
        title: 'Invalid UPI ID',
        description: 'Enter a valid UPI ID such as name@bankhandle.',
        variant: 'error',
      });
      return;
    }
    setSavingPrefs(true);
    try {
      const cleanCfg = sanitizeUpiQrConfig(config);
      const persistNote = !selectedInvoice ? cleanDescription : undefined;
      saveUpiQrLocalPrefs(prefsScopeId, {
        lastUsedAt: new Date().toISOString(),
        lastTemplateId: activeTemplateId,
        ...(persistNote !== undefined ? { lastPaymentNote: persistNote } : {}),
        rememberCustomAmount,
        lastCustomAmount: rememberCustomAmount && !selectedInvoice ? parsedAmount : null,
        design: cleanCfg,
      });
      await updateSettings({
        upiQrDesign: cleanCfg,
        ...(validateUpiId(cleanUpiId) ? { upiEnabled: true, upiId: cleanUpiId } : {}),
        ...(cleanPayeeName ? { upiPayeeName: cleanPayeeName } : {}),
        ...(persistNote !== undefined ? { upiInstructions: persistNote } : {}),
        upiQrMode: 'dynamic',
      });
      setUsedSavedSettings(true);
      setSavedAtLabel(
        new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
      );
      pushToast({
        title: 'QR preferences saved',
        description:
          authMode === 'cloud' ? 'Synced to your account.' : 'Saved separately in demo workspace.',
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Could not save preferences',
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
        customerName: selectedInvoice
          ? formatClientPrimaryLabel(selectedInvoice.clientSnapshot, '')
          : '',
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

  const handlePreviewTemplate = () => {
    previewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (!open) return null;

  const inputCls =
    'w-full px-3 py-2 text-xs rounded-[8px] border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] placeholder:text-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors';
  const labelCls = 'block text-[11.5px] font-medium text-[var(--mute)] mb-1';
  const stepHeadingCls =
    'text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink)] flex items-center gap-2';
  const stepBadgeCls =
    'w-4.5 h-4.5 rounded-[5px] bg-[var(--pri-soft)] text-[var(--pri)] text-[10px] font-semibold grid place-items-center font-inter-num shrink-0';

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
        <div className="w-full max-w-[1140px] max-h-[94vh] h-[94vh] flex flex-col bg-[var(--card)] border border-[var(--line)] rounded-[16px] shadow-[var(--sh)] overflow-hidden text-[var(--ink)]">
          {/* Header */}
          <div className="shrink-0 px-4 sm:px-6 py-3.5 border-b border-[var(--line)] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-[8px] bg-[var(--pri-soft)] text-[var(--pri)] grid place-items-center shrink-0">
                  <QrCode className="w-4 h-4" />
                </div>
                <h2
                  id="upi-qr-modal-title"
                  className="font-display font-bold text-[17px] sm:text-[19px] tracking-[-0.02em] truncate"
                >
                  UPI QR Scanner Maker
                </h2>
              </div>
              <p className="text-[11.5px] text-[var(--mute)] mt-0.5 truncate">
                Create, style, and download scannable INR payment cards in one workflow
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleResetToDefaults}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-medium border border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--ink)] hover:border-[var(--pri)] transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
              <button
                type="button"
                aria-label="Close UPI QR Scanner Maker"
                onClick={requestClose}
                className="w-9 h-9 grid place-items-center rounded-[8px] border border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--ink)] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Unified Single-Scroll Layout on Mobile / Balanced Two-Column Layout on Desktop */}
          <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden flex flex-col lg:grid lg:grid-cols-12">
            {/* LEFT COLUMN: Steps 1 → 2 → 3 (+ optional customization) */}
            <div className="lg:col-span-6 lg:overflow-y-auto lg:border-r border-[var(--line)] divide-y divide-[var(--line)]">
              {/* Saved settings notice */}
              {usedSavedSettings && (
                <div className="px-4 sm:px-6 py-2.5 bg-[var(--pri-soft)]/50 flex items-center justify-between gap-2 text-[11px] text-[var(--ink)]">
                  <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                    <History className="w-3.5 h-3.5 text-[var(--pri)] shrink-0" />
                    <span className="truncate">
                      Using your last saved settings{savedAtLabel ? ` · ${savedAtLabel}` : ''}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={handleResetToDefaults}
                    className="text-[11px] font-medium text-[var(--pri)] hover:underline shrink-0"
                  >
                    Reset
                  </button>
                </div>
              )}

              {/* STEP 1: Business & UPI Details */}
              <section className="px-4 sm:px-6 py-4 space-y-3">
                <h3 className={stepHeadingCls}>
                  <span className={stepBadgeCls}>1</span>
                  Business &amp; UPI Details
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                </div>

                {/* Compact Inline Business Logo Row */}
                <div className="flex items-center justify-between gap-3 pt-1">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-[8px] border border-[var(--line)] bg-white grid place-items-center overflow-hidden shrink-0">
                      {customLogoDataUrl ? (
                        <img
                          src={customLogoDataUrl}
                          alt="Business logo"
                          className="w-full h-full object-contain p-1"
                        />
                      ) : (
                        <Upload className="w-4 h-4 text-[#94A3B8]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[var(--ink)] truncate">
                        Business logo
                      </p>
                      <p className="text-[10.5px] text-[var(--mute)] truncate">
                        PNG, JPEG, or WebP · shown on card header
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={logoUploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2.5 py-1.5 rounded-[8px] text-[11px] font-medium border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)] text-[var(--ink)] inline-flex items-center gap-1 disabled:opacity-60"
                    >
                      {logoUploading ? (
                        <InlineSpinner className="w-3 h-3" />
                      ) : (
                        <Upload className="w-3 h-3" />
                      )}
                      {customLogoDataUrl ? 'Change' : 'Upload'}
                    </button>
                    {customLogoDataUrl && (
                      <button
                        type="button"
                        onClick={handleRemoveLogo}
                        aria-label="Remove logo from card"
                        title="Remove logo"
                        className="p-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--c2)] text-[var(--bad)] hover:border-[var(--bad)]/50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </section>

              {/* STEP 2: Payment Amount & Optional Payment Note */}
              <section className="px-4 sm:px-6 py-4 space-y-3">
                <h3 className={stepHeadingCls}>
                  <span className={stepBadgeCls}>2</span>
                  Payment Amount &amp; Note
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label
                        htmlFor="qr-amount-input"
                        className="text-[11.5px] font-medium text-[var(--mute)]"
                      >
                        Amount (INR) *
                      </label>
                      {selectedInvoice && selectedInvoice.currency === 'INR' && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setAmountInput(String(selectedInvoice.outstandingBalance))}
                            className="text-[10.5px] font-medium text-[var(--pri)] hover:underline"
                          >
                            Full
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
                  </div>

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
                      <option value="">Standalone payment</option>
                      {collectibleInvoices.map((inv) => (
                        <option key={inv.id} value={inv.id}>
                          {inv.invoiceNumber} — {formatClientPrimaryLabel(inv.clientSnapshot)} (
                          {formatMoney(inv.outstandingBalance, inv.currency)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {selectedInvoice && selectedInvoice.currency !== 'INR' && (
                  <p className="text-[11px] text-[var(--warn)]">
                    This invoice is billed in {selectedInvoice.currency}. Enter the agreed INR amount manually.
                  </p>
                )}
                {parsedAmount !== null && parsedAmount > STANDARD_UPI_TXN_LIMIT && (
                  <p className="text-[11px] text-[var(--warn)]">
                    Above ₹1,00,000 standard daily UPI limit — verify your customer&apos;s bank limit.
                  </p>
                )}

                <div>
                  <label htmlFor="qr-description" className={labelCls}>
                    Payment Note (optional)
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

                {!selectedInvoice && (
                  <label className="flex items-start gap-2 cursor-pointer select-none pt-0.5">
                    <input
                      type="checkbox"
                      checked={rememberCustomAmount}
                      onChange={(e) => handleToggleRememberAmount(e.target.checked)}
                      className="mt-0.5 rounded-[4px] border-[var(--line)] accent-[var(--pri)]"
                    />
                    <span className="text-[11px] text-[var(--mute)] leading-snug">
                      Remember amount for new standalone QRs (off by default to prevent accidental reuse)
                    </span>
                  </label>
                )}
              </section>

              {/* STEP 3: Choose Design (Three Visual Previews Integrated Directly Here) */}
              <section className="px-4 sm:px-6 py-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className={stepHeadingCls}>
                    <span className={stepBadgeCls}>3</span>
                    Choose Design
                  </h3>
                  <span className="text-[10.5px] text-[var(--mute)]">
                    All designs keep a crisp white QR area
                  </span>
                </div>

                <UpiTemplateSelector
                  selectedTemplateId={activeTemplateId}
                  onSelect={applyTemplate}
                  onPreview={handlePreviewTemplate}
                />

                {/* Optional Collapsible Appearance Customization */}
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setCustomizeOpen((prev) => !prev)}
                    aria-expanded={customizeOpen}
                    className="w-full px-3 py-2 rounded-[8px] border border-[var(--line)] bg-[var(--c2)]/50 hover:border-[var(--pri)]/60 flex items-center justify-between gap-2 text-xs font-medium text-[var(--ink)] transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--pri)]" />
                      Customize appearance &amp; card details
                    </span>
                    {customizeOpen ? (
                      <ChevronUp className="w-3.5 h-3.5 text-[var(--mute)]" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-[var(--mute)]" />
                    )}
                  </button>

                  {customizeOpen && (
                    <div className="mt-3 pt-3 border-t border-[var(--line)] space-y-4">
                      {/* Presentation toggles */}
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
                          label="Show payment note"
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
                          description="Google Pay, PhonePe, Paytm & BHIM as compatible examples."
                          checked={config.showAppLogos}
                          onChange={(v) => updateConfig({ showAppLogos: v })}
                        />
                      </div>

                      {/* Brand accent override & custom colors */}
                      <div className="pt-3 border-t border-[var(--line)] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className={labelCls}>Colors</span>
                          <button
                            type="button"
                            onClick={() => applyPreset('brand-custom')}
                            className="text-[10.5px] font-medium text-[var(--pri)] hover:underline"
                          >
                            Use workspace brand accent
                          </button>
                        </div>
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
                          <div className="mt-1 p-2.5 rounded-[8px] border border-[var(--warn)]/40 bg-[var(--warn)]/10 text-[11px] text-[var(--warn)] flex items-start gap-2">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>
                              {qrColors.isInverted
                                ? 'QR foreground must be darker than background. Using high-contrast dark-on-white so apps can scan.'
                                : `Contrast ratio ${qrColors.contrastRatio}:1 is too low for reliable scanning. Auto-adjusted to safe high contrast.`}
                            </span>
                          </div>
                        ) : (
                          <p className="text-[11px] text-[var(--ok)] flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5" /> Scan contrast{' '}
                            {qrColors.contrastRatio}:1 (safe)
                          </p>
                        )}
                      </div>

                      {/* Geometry & Logo Position */}
                      <div className="pt-3 border-t border-[var(--line)] space-y-3">
                        <div>
                          <span className={labelCls}>Logo Position</span>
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
                                className={`py-1.5 px-2 rounded-[8px] text-[11px] font-medium border transition-colors ${
                                  config.logoPosition === pos.id
                                    ? 'border-[var(--pri)] bg-[var(--pri-soft)] text-[var(--pri)]'
                                    : 'border-[var(--line)] bg-[var(--c2)] text-[var(--mute)]'
                                }`}
                              >
                                {pos.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <div className="flex justify-between text-[11px] mb-1">
                              <span className="text-[var(--ink)] font-medium">Corner Radius</span>
                              <span className="font-inter-num text-[var(--mute)]">
                                {config.borderRadius}px
                              </span>
                            </div>
                            <input
                              type="range"
                              min={8}
                              max={36}
                              value={config.borderRadius}
                              onChange={(e) =>
                                updateConfig({ borderRadius: Number(e.target.value) })
                              }
                              className="w-full accent-[var(--pri)]"
                            />
                          </div>
                          <div>
                            <div className="flex justify-between text-[11px] mb-1">
                              <span className="text-[var(--ink)] font-medium">QR Size</span>
                              <span className="font-inter-num text-[var(--mute)]">
                                {config.qrSize}px
                              </span>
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

                      {/* Instructions & Footer */}
                      <div className="pt-3 border-t border-[var(--line)] space-y-3">
                        <div>
                          <label htmlFor="qr-inst-heading" className={labelCls}>
                            Instructions Heading
                          </label>
                          <input
                            id="qr-inst-heading"
                            type="text"
                            maxLength={80}
                            value={config.instructionsHeading}
                            onChange={(e) =>
                              updateConfig({ instructionsHeading: e.target.value })
                            }
                            placeholder={DEFAULT_UPI_INSTRUCTIONS_HEADING}
                            className={inputCls}
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label
                              htmlFor="qr-inst-steps"
                              className="text-[11.5px] font-medium text-[var(--mute)]"
                            >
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
                            rows={4}
                            maxLength={600}
                            value={config.instructionsText}
                            onChange={(e) => updateConfig({ instructionsText: e.target.value })}
                            className={`${inputCls} resize-y leading-relaxed`}
                          />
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
                            placeholder="e.g., Thank you · billing@studio.com"
                            className={inputCls}
                          />
                        </div>
                        <p className="text-[10.5px] text-[var(--warn)] leading-snug">
                          Security notice always shown: {UPI_SECURITY_NOTICE}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Preferences Action Row */}
                <div className="pt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={savingPrefs}
                    onClick={() => void handleSavePreferences()}
                    className="flex-1 min-w-[160px] py-2 px-3 rounded-[8px] text-xs font-medium border border-[var(--line)] bg-[var(--card)] hover:border-[var(--pri)] text-[var(--ink)] inline-flex items-center justify-center gap-1.5 disabled:opacity-55 transition-colors"
                  >
                    {savingPrefs ? (
                      <InlineSpinner className="w-3.5 h-3.5" />
                    ) : (
                      <Save className="w-3.5 h-3.5 text-[var(--pri)]" />
                    )}
                    {savingPrefs ? 'Saving...' : 'Save preferences'}
                  </button>
                  <button
                    type="button"
                    onClick={handleResetToDefaults}
                    className="py-2 px-3 rounded-[8px] text-xs font-medium border border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset to defaults
                  </button>
                </div>
              </section>
            </div>

            {/* RIGHT COLUMN: Step 4 (Live QR Preview) & Step 5 (Generate & Download Actions) */}
            <div
              ref={previewSectionRef}
              className="lg:col-span-6 flex flex-col min-h-0 lg:h-full bg-[color-mix(in_srgb,var(--c2)_75%,var(--bg))] border-t lg:border-t-0 border-[var(--line)]"
            >
              <div className="px-4 sm:px-6 pt-4 pb-1 flex items-center justify-between gap-2 shrink-0">
                <h3 className={stepHeadingCls}>
                  <span className={stepBadgeCls}>4</span>
                  Live QR Preview
                </h3>
                <span className="text-[11px] font-medium text-[var(--mute)]">
                  {UPI_QR_TEMPLATES.find((t) => t.id === activeTemplateId)?.label}
                </span>
              </div>

              <div className="flex-1 lg:min-h-0 lg:overflow-y-auto overscroll-contain px-4 sm:px-6 py-4">
                <div className="w-full flex flex-col items-center">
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
                  <p className="text-[10.5px] text-[var(--mute)] mt-3 text-center max-w-[360px]">
                    Compatible UPI app logos are shown as examples only. Spot-check a phone scan before printing standees.
                  </p>
                </div>
              </div>

              {/* STEP 5: Generate & Download Actions */}
              <div className="shrink-0 px-4 sm:px-6 py-3.5 border-t border-[var(--line)] bg-[var(--card)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className={stepHeadingCls}>
                    <span className={stepBadgeCls}>5</span>
                    Generate &amp; Download
                  </h3>
                  <button
                    type="button"
                    disabled={!qrReady || savingRequest}
                    onClick={() => void handleSaveAsPendingRequest()}
                    className="text-[11px] font-medium text-[var(--pri)] hover:underline inline-flex items-center gap-1 disabled:opacity-45 whitespace-nowrap"
                  >
                    {savingRequest && <InlineSpinner className="w-3 h-3" />}
                    Track as &ldquo;Awaiting payment&rdquo;
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!qrReady || downloading}
                    onClick={() => void handleDownloadPng()}
                    className="flex-1 min-w-[140px] py-2.5 px-4 rounded-[8px] text-xs font-semibold bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors whitespace-nowrap"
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
                    className="py-2.5 px-3 rounded-[8px] text-xs font-medium border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)] text-[var(--ink)] inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                  >
                    {copiedUpi ? (
                      <Check className="w-3.5 h-3.5 text-[var(--ok)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedUpi ? 'Copied' : 'Copy UPI'}
                  </button>
                  <button
                    type="button"
                    disabled={!qrReady || sharing}
                    onClick={() => void handleShareCard()}
                    className="py-2.5 px-3 rounded-[8px] text-xs font-medium border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)] text-[var(--ink)] inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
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
                    className="py-2.5 px-3 rounded-[8px] text-xs font-medium border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)] text-[var(--ink)] inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print
                  </button>
                  <button
                    type="button"
                    disabled={!upiUri || qrLoading}
                    title="Regenerate QR code"
                    aria-label="Regenerate QR code"
                    onClick={() => setRegenNonce((n) => n + 1)}
                    className="p-2.5 rounded-[8px] border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)] text-[var(--mute)] hover:text-[var(--ink)] disabled:opacity-45"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${qrLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                <p className="text-[10.5px] text-[var(--mute)]">
                  Generating a QR never marks an invoice paid automatically.
                </p>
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
