import React, { useEffect, useMemo, useRef, useState } from 'react';
import { sendEmailVerification } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  LogOut,
  MailCheck,
  Monitor,
  Moon,
  QrCode,
  RotateCcw,
  Save,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { CURRENCY_LIST } from '../../lib/currencies';
import { extractReadableError } from '../../lib/firebase';
import { addLocalDaysIso, toLocalIsoDate } from '../../lib/finance';
import {
  importWorkspacePayloadToFirestore,
  summarizeWorkspaceImportReport,
  type RawBackupPayload,
} from '../../lib/workspaceImport';
import {
  INVOICE_THEME_PRESETS,
  TEMPLATE_DEFAULT_THEMES,
  buildThemeFromPrimary,
  cleanColorThemeForStorage,
  isDefaultThemeForTemplate,
  normalizeTemplateId,
  resolveInvoiceTheme,
} from '../../lib/invoiceColors';
import {
  uploadWorkspaceAsset,
  useResolvedAssetUrl,
} from '../../lib/storage';
import { buildUpiUri, validateUpiId } from '../../lib/upi';
import { InvoiceTemplateRenderer, TEMPLATE_CATALOG } from '../invoices/InvoiceTemplateRenderer';
import { TemplateGalleryCards } from '../invoices/TemplateGalleryCards';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, ModalPortal } from '../ui/SharedUi';
import type {
  CurrencyCode,
  Invoice,
  InvoiceColorTheme,
  InvoiceTemplateId,
  TaxMode,
  UpiQrMode,
} from '../../types/models';

export const SettingsView: React.FC = () => {
  const {
    authMode,
    cloudUser,
    activeUserName,
    activeUserEmail,
    businessProfile,
    settings,
    clients,
    invoices,
    payments,
    transactions,
    refreshWorkspaceData,
    updateBusinessProfile,
    updateSettings,
    updateUserDisplayName,
    resetAllData,
    resetSandboxData,
    setShowLandingForSignedIn,
    logout,
    deleteAccount,
    pushToast,
  } = useAppData();

  const [sectionView, setSectionView] = useState<'overview' | 'extended' | 'account'>('overview');
  const [previewTplId, setPreviewTplId] = useState<InvoiceTemplateId | null>(null);

  // Business form
  const [bizName, setBizName] = useState(businessProfile.businessName);
  const [bizLogo, setBizLogo] = useState(businessProfile.logoDataUrl || '');
  const [bizEmail, setBizEmail] = useState(businessProfile.email || '');
  const [bizPhone, setBizPhone] = useState(businessProfile.phone || '');
  const [bizAddress, setBizAddress] = useState(businessProfile.address || '');
  const [bizWebsite, setBizWebsite] = useState(businessProfile.website || '');
  const [bizCountry, setBizCountry] = useState(businessProfile.country || '');
  const [bizTax, setBizTax] = useState(businessProfile.taxNumber || '');
  const [bizError, setBizError] = useState('');

  // Invoice defaults form
  const [prefix, setPrefix] = useState(settings.invoicePrefix);
  const [nextNumber, setNextNumber] = useState(String(settings.nextInvoiceNumber));
  const [quotePrefix, setQuotePrefix] = useState(settings.quotePrefix || 'QT');
  const [nextQuoteNumber, setNextQuoteNumber] = useState(
    String(settings.nextQuoteNumber ?? 1001)
  );
  const [defaultCurrency, setDefaultCurrency] = useState<CurrencyCode>(
    settings.defaultCurrency
  );
  const [defaultTaxEnabled, setDefaultTaxEnabled] = useState<boolean>(
    Boolean(settings.defaultTaxEnabled)
  );
  const [defaultTaxLabel, setDefaultTaxLabel] = useState(
    settings.defaultTaxLabel || 'GST'
  );
  const [defaultTaxRate, setDefaultTaxRate] = useState(
    String(settings.defaultTaxRate)
  );
  const [taxMode, setTaxMode] = useState<TaxMode>(settings.taxMode);
  const [paymentTerms, setPaymentTerms] = useState(settings.defaultPaymentTerms);
  const [defaultNotes, setDefaultNotes] = useState(settings.defaultNotes);
  const [paymentInstructions, setPaymentInstructions] = useState(
    settings.defaultPaymentInstructions
  );
  const [bankDetails, setBankDetails] = useState(settings.bankDetails);
  const [paymentLink, setPaymentLink] = useState(settings.paymentLink);
  const [defaultTemplate, setDefaultTemplate] = useState<InvoiceTemplateId>(
    normalizeTemplateId(settings.defaultTemplate)
  );
  const [defaultColorTheme, setDefaultColorTheme] = useState<InvoiceColorTheme>(() =>
    settings.defaultColorTheme?.primary
      ? resolveInvoiceTheme(settings.defaultTemplate, settings.defaultColorTheme)
      : resolveInvoiceTheme(
          settings.defaultTemplate,
          undefined,
          settings.defaultAccentColor
        )
  );
  const [hasCustomDefaultTheme, setHasCustomDefaultTheme] = useState<boolean>(
    () =>
      !isDefaultThemeForTemplate(
        settings.defaultTemplate,
        settings.defaultColorTheme,
        settings.defaultAccentColor
      )
  );

  // UPI Payments form
  const [upiEnabled, setUpiEnabled] = useState<boolean>(
    Boolean(settings.upiEnabled)
  );
  const [upiId, setUpiId] = useState(settings.upiId || '');
  const [upiPayeeName, setUpiPayeeName] = useState(
    settings.upiPayeeName || businessProfile.businessName
  );
  const [upiQrMode, setUpiQrMode] = useState<UpiQrMode>(
    settings.upiQrMode || 'dynamic'
  );
  const [upiStaticQrDataUrl, setUpiStaticQrDataUrl] = useState(
    settings.upiStaticQrDataUrl || ''
  );
  const [upiInstructions, setUpiInstructions] = useState(
    settings.upiInstructions || ''
  );
  const [upiError, setUpiError] = useState('');

  // Appearance selection (supports Light, Dark, and System OS sync)
  const [appearanceChoice, setAppearanceChoice] = useState<'light' | 'dark' | 'system'>(() => {
    if (authMode !== 'sandbox') {
      try {
        const savedMode = window.localStorage.getItem('ig-theme-mode');
        if (savedMode === 'system' || savedMode === 'light' || savedMode === 'dark') {
          return savedMode;
        }
      } catch {
        // Ignore storage restrictions
      }
    }
    return settings.theme;
  });

  const prevBusinessRef = useRef(businessProfile);
  const prevSettingsRef = useRef(settings);

  useEffect(() => {
    const prev = prevBusinessRef.current;
    const ownerChanged = prev.ownerId !== businessProfile.ownerId;
    if (ownerChanged || prev.businessName !== businessProfile.businessName) {
      setBizName(businessProfile.businessName);
    }
    if (ownerChanged || prev.logoDataUrl !== businessProfile.logoDataUrl) {
      setBizLogo(businessProfile.logoDataUrl || '');
    }
    if (ownerChanged || prev.email !== businessProfile.email) {
      setBizEmail(businessProfile.email || '');
    }
    if (ownerChanged || prev.phone !== businessProfile.phone) {
      setBizPhone(businessProfile.phone || '');
    }
    if (ownerChanged || prev.address !== businessProfile.address) {
      setBizAddress(businessProfile.address || '');
    }
    if (ownerChanged || prev.website !== businessProfile.website) {
      setBizWebsite(businessProfile.website || '');
    }
    if (ownerChanged || prev.country !== businessProfile.country) {
      setBizCountry(businessProfile.country || '');
    }
    if (ownerChanged || prev.taxNumber !== businessProfile.taxNumber) {
      setBizTax(businessProfile.taxNumber || '');
    }
    prevBusinessRef.current = businessProfile;
  }, [businessProfile]);

  useEffect(() => {
    const prev = prevSettingsRef.current;
    const ownerChanged = prev.ownerId !== settings.ownerId;
    if (ownerChanged || prev.invoicePrefix !== settings.invoicePrefix) {
      setPrefix(settings.invoicePrefix);
    }
    if (ownerChanged || prev.nextInvoiceNumber !== settings.nextInvoiceNumber) {
      setNextNumber(String(settings.nextInvoiceNumber));
    }
    if (ownerChanged || prev.quotePrefix !== settings.quotePrefix) {
      setQuotePrefix(settings.quotePrefix || 'QT');
    }
    if (ownerChanged || prev.nextQuoteNumber !== settings.nextQuoteNumber) {
      setNextQuoteNumber(String(settings.nextQuoteNumber ?? 1001));
    }
    if (ownerChanged || prev.defaultCurrency !== settings.defaultCurrency) {
      setDefaultCurrency(settings.defaultCurrency);
    }
    if (ownerChanged || prev.defaultTaxEnabled !== settings.defaultTaxEnabled) {
      setDefaultTaxEnabled(Boolean(settings.defaultTaxEnabled));
    }
    if (ownerChanged || prev.defaultTaxLabel !== settings.defaultTaxLabel) {
      setDefaultTaxLabel(settings.defaultTaxLabel || 'GST');
    }
    if (ownerChanged || prev.defaultTaxRate !== settings.defaultTaxRate) {
      setDefaultTaxRate(String(settings.defaultTaxRate));
    }
    if (ownerChanged || prev.taxMode !== settings.taxMode) {
      setTaxMode(settings.taxMode);
    }
    if (ownerChanged || prev.defaultPaymentTerms !== settings.defaultPaymentTerms) {
      setPaymentTerms(settings.defaultPaymentTerms);
    }
    if (ownerChanged || prev.defaultNotes !== settings.defaultNotes) {
      setDefaultNotes(settings.defaultNotes);
    }
    if (ownerChanged || prev.defaultPaymentInstructions !== settings.defaultPaymentInstructions) {
      setPaymentInstructions(settings.defaultPaymentInstructions);
    }
    if (ownerChanged || prev.bankDetails !== settings.bankDetails) {
      setBankDetails(settings.bankDetails);
    }
    if (ownerChanged || prev.paymentLink !== settings.paymentLink) {
      setPaymentLink(settings.paymentLink);
    }
    if (
      ownerChanged ||
      prev.defaultTemplate !== settings.defaultTemplate ||
      prev.defaultColorTheme !== settings.defaultColorTheme ||
      prev.defaultAccentColor !== settings.defaultAccentColor
    ) {
      setDefaultTemplate(normalizeTemplateId(settings.defaultTemplate));
      setDefaultColorTheme(
        settings.defaultColorTheme?.primary
          ? resolveInvoiceTheme(settings.defaultTemplate, settings.defaultColorTheme)
          : resolveInvoiceTheme(
              settings.defaultTemplate,
              undefined,
              settings.defaultAccentColor
            )
      );
      setHasCustomDefaultTheme(
        !isDefaultThemeForTemplate(
          settings.defaultTemplate,
          settings.defaultColorTheme,
          settings.defaultAccentColor
        )
      );
    }
    if (ownerChanged || prev.theme !== settings.theme) {
      setAppearanceChoice((curr) => (curr === 'system' ? curr : settings.theme));
    }
    if (ownerChanged || prev.upiEnabled !== settings.upiEnabled) {
      setUpiEnabled(Boolean(settings.upiEnabled));
    }
    if (ownerChanged || prev.upiId !== settings.upiId) {
      setUpiId(settings.upiId || '');
    }
    if (ownerChanged || prev.upiPayeeName !== settings.upiPayeeName) {
      setUpiPayeeName(settings.upiPayeeName || businessProfile.businessName);
    }
    if (ownerChanged || prev.upiQrMode !== settings.upiQrMode) {
      setUpiQrMode(settings.upiQrMode || 'dynamic');
    }
    if (ownerChanged || prev.upiStaticQrDataUrl !== settings.upiStaticQrDataUrl) {
      setUpiStaticQrDataUrl(settings.upiStaticQrDataUrl || '');
    }
    if (ownerChanged || prev.upiInstructions !== settings.upiInstructions) {
      setUpiInstructions(settings.upiInstructions || '');
    }
    prevSettingsRef.current = settings;
  }, [settings, businessProfile.businessName]);

  // Account & loading feedback
  const [displayName, setDisplayName] = useState(activeUserName);
  useEffect(() => {
    setDisplayName(activeUserName);
  }, [activeUserName]);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [resettingAllData, setResettingAllData] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [confirmDeleteAcc, setConfirmDeleteAcc] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [savingAll, setSavingAll] = useState(false);
  const [importingBackup, setImportingBackup] = useState(false);

  const resolvedLogoPreview = useResolvedAssetUrl(bizLogo);
  const resolvedStaticQrPreview = useResolvedAssetUrl(upiStaticQrDataUrl);

  const upiIdIsValid = useMemo(() => validateUpiId(upiId), [upiId]);
  const sampleUpiUri = useMemo(() => {
    if (!upiIdIsValid) return '';
    return buildUpiUri({
      upiId,
      payeeName: upiPayeeName || businessProfile.businessName,
      amount: 1000,
      invoiceNumber: `${prefix || 'INV'}-0001`,
      currency: 'INR',
    });
  }, [upiId, upiIdIsValid, upiPayeeName, businessProfile.businessName, prefix]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingLogo(true);
    try {
      const encoded = await uploadWorkspaceAsset(file, cloudUser?.uid || 'sandbox', 'logos');
      setBizLogo(encoded);
    } catch (err) {
      pushToast({
        title: 'Logo upload failed',
        description: extractReadableError(err, 'Could not upload logo.'),
        variant: 'error',
      });
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleStaticQrUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingQr(true);
    try {
      const encoded = await uploadWorkspaceAsset(file, cloudUser?.uid || 'sandbox', 'upi-qr');
      setUpiStaticQrDataUrl(encoded);
      setUpiQrMode('static');
    } catch (err) {
      pushToast({
        title: 'Static QR upload failed',
        description: extractReadableError(err, 'Could not upload QR image.'),
        variant: 'error',
      });
    } finally {
      setUploadingQr(false);
    }
  };

  const handleImportBackupJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || authMode !== 'cloud' || !cloudUser) return;
    setImportingBackup(true);
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Backup file must contain a valid JSON object.');
      }
      const report = await importWorkspacePayloadToFirestore(
        cloudUser.uid,
        parsed as RawBackupPayload
      );
      const summary = summarizeWorkspaceImportReport(report);
      await refreshWorkspaceData();
      pushToast({
        title: `Imported ${summary.imported} record(s)`,
        description: `${summary.skipped} skipped, ${summary.failed} failed`,
        variant: summary.failed > 0 ? 'warning' : 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Backup import failed',
        description: extractReadableError(err, 'Invalid backup JSON file.'),
        variant: 'error',
      });
    } finally {
      setImportingBackup(false);
    }
  };

  const handleBackupJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      businessProfile,
      settings,
      clients,
      invoices,
      payments,
      transactions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `invo-gen-backup-${toLocalIsoDate()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveAll = async () => {
    if (savingAll) return;
    setBizError('');
    setUpiError('');
    const cleanBizName = bizName.trim();
    if (!cleanBizName) {
      setBizError('Business name is required.');
      setSectionView('overview');
      return;
    }
    const cleanBizEmail = bizEmail.trim();
    if (cleanBizEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanBizEmail)) {
      setBizError('Please enter a valid business email address.');
      setSectionView('overview');
      return;
    }
    const parsedTax = Number(defaultTaxRate);
    if (Number.isNaN(parsedTax) || parsedTax < 0 || parsedTax > 100) {
      pushToast({
        title: 'Invalid default tax rate',
        description: 'Default tax rate must be between 0% and 100%.',
        variant: 'error',
      });
      setSectionView('overview');
      return;
    }

    const trimmedId = upiId.trim();

    if (trimmedId && !validateUpiId(trimmedId)) {
      setUpiError('Enter a valid UPI ID (e.g., name@okaxis or studio@hdfcbank).');
      return;
    }
    if (upiEnabled && upiQrMode === 'dynamic' && !validateUpiId(trimmedId)) {
      setUpiError('A valid UPI ID is required for Dynamic UPI QR codes.');
      return;
    }
    if (upiEnabled && upiQrMode === 'static' && !upiStaticQrDataUrl) {
      setUpiError('Please upload a Static QR image or switch to Dynamic QR.');
      return;
    }

    setSavingAll(true);
    try {
      await updateBusinessProfile({
        businessName: cleanBizName,
        logoDataUrl: bizLogo,
        email: bizEmail,
        phone: bizPhone,
        address: bizAddress,
        website: bizWebsite,
        country: bizCountry,
        taxNumber: bizTax,
      });

      const cleanedDefaultTheme = cleanColorThemeForStorage(
        hasCustomDefaultTheme
          ? defaultColorTheme
          : TEMPLATE_DEFAULT_THEMES[normalizeTemplateId(defaultTemplate)]
      );

      await updateSettings({
        invoicePrefix: prefix.trim() || 'INV',
        nextInvoiceNumber: Math.max(1, Math.floor(Number(nextNumber) || 1)),
        quotePrefix: quotePrefix.trim() || 'QT',
        nextQuoteNumber: Math.max(1, Math.floor(Number(nextQuoteNumber) || 1001)),
        defaultCurrency,
        defaultTaxEnabled,
        defaultTaxLabel: defaultTaxLabel.trim() || 'GST',
        defaultTaxRate: Math.max(0, Number(defaultTaxRate) || 0),
        taxMode,
        defaultPaymentTerms: paymentTerms,
        defaultNotes,
        defaultPaymentInstructions: paymentInstructions,
        bankDetails,
        paymentLink,
        defaultTemplate,
        defaultAccentColor: hasCustomDefaultTheme
          ? defaultColorTheme.primary
          : '',
        ...(cleanedDefaultTheme
          ? { defaultColorTheme: cleanedDefaultTheme }
          : {}),
        upiEnabled,
        upiId: trimmedId,
        upiPayeeName: upiPayeeName.trim() || cleanBizName,
        upiQrMode,
        upiStaticQrDataUrl,
        upiInstructions: upiInstructions.trim(),
      });
    } catch (err) {
      pushToast({
        title: 'Could not save settings',
        description: extractReadableError(err, 'Please try again.'),
        variant: 'error',
      });
    } finally {
      setSavingAll(false);
    }
  };

  const handleSelectDefaultTemplate = async (nextTpl: InvoiceTemplateId) => {
    if (savingTemplate) return;
    const safeNext = normalizeTemplateId(nextTpl);
    const nextTheme = hasCustomDefaultTheme
      ? defaultColorTheme
      : TEMPLATE_DEFAULT_THEMES[safeNext];
    setDefaultTemplate(safeNext);
    if (!hasCustomDefaultTheme) {
      setDefaultColorTheme(nextTheme);
    }
    setSavingTemplate(true);
    try {
      const cleaned = cleanColorThemeForStorage(nextTheme);
      await updateSettings({
        defaultTemplate: safeNext,
        defaultAccentColor: hasCustomDefaultTheme ? nextTheme.primary : '',
        ...(cleaned ? { defaultColorTheme: cleaned } : {}),
      });
    } catch (err) {
      pushToast({
        title: 'Could not save default template',
        description: extractReadableError(err, 'Please try again.'),
        variant: 'error',
      });
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleThemeChoice = async (choice: 'light' | 'dark' | 'system') => {
    setAppearanceChoice(choice);
    if (authMode !== 'sandbox') {
      try {
        window.localStorage.setItem('ig-theme-mode', choice);
      } catch {
        // Ignore storage restriction
      }
    }
    const resolvedTheme =
      choice === 'system'
        ? typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
        : choice;
    try {
      await updateSettings({ theme: resolvedTheme });
    } catch (err) {
      pushToast({
        title: 'Theme preference failed',
        description: extractReadableError(err, 'Could not save theme.'),
        variant: 'error',
      });
    }
  };

  const cardCls = 'ig-card p-4 sm:p-[22px]';
  const inputCls =
    'w-full px-3.5 py-2.5 text-sm rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)]';
  const labelCls = 'block text-[13px] text-[var(--mute)] mb-1.5';

  return (
    <div className="space-y-4 font-sans">
      {/* Page Header (.ph) */}
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display font-bold text-[30px] sm:text-[36px] leading-[1.1] tracking-[-0.025em] text-[var(--ink)]">
            Settings
          </h1>
          <p className="text-[var(--mute)] mt-1.5 text-sm">
            Business details, invoice defaults and preferences
          </p>
        </div>

        <button
          type="button"
          disabled={savingAll}
          onClick={() => void handleSaveAll()}
          className="w-full sm:w-auto min-h-[44px] sm:min-h-0 justify-center px-[18px] py-2.5 text-[14px] font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center gap-2 disabled:opacity-60 transition-all hover:-translate-y-0.5 whitespace-nowrap"
        >
          {savingAll ? <InlineSpinner className="w-3.5 h-3.5" /> : <Save className="w-4 h-4" />}
          {savingAll ? 'Saving...' : 'Save changes'}
        </button>
      </div>

      {/* Section Switcher & Demo Status Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {(
            [
              ['overview', 'General & Defaults'],
              ['extended', 'Templates & Details'],
              ['account', 'Account & Data'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSectionView(id)}
              className={`shrink-0 whitespace-nowrap px-3.5 py-[7px] text-[13px] rounded-full border transition-colors ${
                sectionView === id
                  ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)] font-medium'
                  : 'border-[var(--line)] text-[var(--mute)] hover:text-[var(--ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {authMode === 'sandbox' && (
          <div className="w-full lg:w-auto rounded-full bg-[color-mix(in_srgb,var(--pri)_11%,transparent)] border border-[color-mix(in_srgb,var(--pri)_25%,transparent)] px-3.5 py-1.5 flex items-center justify-between gap-3 text-xs">
            <span className="font-medium text-[var(--pri)] truncate">
              Demo studio · BEYOND MOTION
            </span>
            <span className="text-[11px] font-medium text-[var(--pri)] font-inter-num shrink-0">
              INR (₹) · IST
            </span>
          </div>
        )}
      </div>

      {sectionView === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-start">
          {/* Left Laptop Column: Business profile + Appearance */}
          <div className="contents lg:flex lg:flex-col lg:gap-3.5">
            {/* Card 1: Business profile */}
            <section className={`${cardCls} space-y-3.5 order-1 lg:order-none`}>
              <div className="flex items-center justify-between mb-1">
                <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
                  Business profile
                </h3>
                <label className="text-xs font-medium text-[var(--pri)] hover:underline cursor-pointer inline-flex items-center gap-1">
                  {uploadingLogo ? <InlineSpinner className="w-3 h-3" /> : <Upload className="w-3 h-3" />}
                  {bizLogo ? 'Change logo' : 'Upload logo'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </label>
              </div>

              {bizError && (
                <div
                  role="alert"
                  className="text-xs bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] border border-[color-mix(in_srgb,var(--bad)_30%,transparent)] text-[var(--bad)] rounded-[12px] p-3"
                >
                  {bizError}
                </div>
              )}

              {bizLogo && (
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-[12px] border border-[var(--line)] bg-[var(--c2)] flex items-center justify-center overflow-hidden">
                    {resolvedLogoPreview ? (
                      <img
                        src={resolvedLogoPreview}
                        alt="Business logo"
                        className="w-full h-full object-contain p-1"
                      />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-[var(--warn)]" aria-label="Unavailable logo" />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setBizLogo('')}
                    className="text-xs text-[var(--bad)] hover:underline"
                  >
                    Remove logo
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="s-biz-name" className={labelCls}>Business name</label>
                  <input
                    id="s-biz-name"
                    required
                    value={bizName}
                    onChange={(e) => {
                      setBizName(e.target.value);
                      if (bizError) setBizError('');
                    }}
                    className={inputCls}
                  />
                </div>

                <div>
                  <label htmlFor="s-biz-email" className={labelCls}>Email</label>
                  <input
                    id="s-biz-email"
                    type="email"
                    value={bizEmail}
                    onChange={(e) => setBizEmail(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="s-biz-addr" className={labelCls}>Address</label>
                <textarea
                  id="s-biz-addr"
                  rows={2}
                  value={bizAddress}
                  onChange={(e) => setBizAddress(e.target.value)}
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-0.5">
                <div>
                  <label htmlFor="s-biz-phone" className={labelCls}>Phone</label>
                  <input
                    id="s-biz-phone"
                    value={bizPhone}
                    onChange={(e) => setBizPhone(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="s-biz-tax" className={labelCls}>Tax / GST ID</label>
                  <input
                    id="s-biz-tax"
                    value={bizTax}
                    onChange={(e) => setBizTax(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="s-biz-website" className={labelCls}>Website</label>
                  <input
                    id="s-biz-website"
                    value={bizWebsite}
                    onChange={(e) => setBizWebsite(e.target.value)}
                    placeholder="www.yourstudio.com"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="s-biz-country" className={labelCls}>Country</label>
                  <input
                    id="s-biz-country"
                    value={bizCountry}
                    onChange={(e) => setBizCountry(e.target.value)}
                    placeholder="India"
                    className={inputCls}
                  />
                </div>
              </div>

              {authMode === 'sandbox' && (
                <div className="pt-3 border-t border-[var(--line)] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold tracking-wide text-[var(--ink)]">
                        BEYOND MOTION.
                      </p>
                      <p className="text-[11px] font-medium text-[var(--pri)]">
                        CREATIVE MEDIA &amp; PRODUCTION · FILM · DESIGN · MOTION · DIGITAL
                      </p>
                    </div>
                    <span className="text-[11px] font-medium text-[var(--pri)]">
                      Demo agency profile
                    </span>
                  </div>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs bg-[var(--c2)] border border-[var(--line)] rounded-[12px] p-3">
                    <div>
                      <dt className="text-[11px] text-[var(--mute)]">Brand name</dt>
                      <dd className="font-medium text-[var(--ink)]">BEYOND MOTION</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[var(--mute)]">Founded</dt>
                      <dd className="font-medium text-[var(--ink)]">2020</dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-[11px] text-[var(--mute)]">Business type</dt>
                      <dd className="font-medium text-[var(--ink)]">
                        Multimedia &amp; Creative Production Agency
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-[11px] text-[var(--mute)]">Industry</dt>
                      <dd className="font-medium text-[var(--ink)]">
                        Film, Advertising, Digital Media &amp; Design
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-[11px] text-[var(--mute)]">Tagline</dt>
                      <dd className="font-medium text-[var(--ink)]">
                        We move ideas beyond imagination.
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[var(--mute)]">Currency</dt>
                      <dd className="font-medium text-[var(--ink)]">INR (₹)</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-[var(--mute)]">Time zone</dt>
                      <dd className="font-medium text-[var(--ink)]">IST (UTC+5:30)</dd>
                    </div>
                  </dl>
                </div>
              )}
            </section>

            {/* Card 4: Appearance (placed in left column on laptop, 4th on mobile/tablet) */}
            <section className={`${cardCls} space-y-4 order-4 lg:order-none`}>
              <div>
                <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
                  Appearance
                </h3>
                <p className="text-xs text-[var(--mute)] mt-1">
                  Switch workspace theme. Invoice documents always preserve white paper formatting.
                </p>
              </div>

              <div>
                <span className={labelCls}>Theme</span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleThemeChoice('dark')}
                    className={`flex-1 min-w-[90px] px-4 py-2.5 rounded-full border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                      appearanceChoice === 'dark' && settings.theme === 'dark'
                        ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" /> Dark
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleThemeChoice('light')}
                    className={`flex-1 min-w-[90px] px-4 py-2.5 rounded-full border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                      appearanceChoice === 'light' && settings.theme === 'light'
                        ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" /> Light
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleThemeChoice('system')}
                    className={`flex-1 min-w-[90px] px-4 py-2.5 rounded-full border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                      appearanceChoice === 'system'
                        ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" /> System
                  </button>
                </div>
              </div>
            </section>
          </div>

          {/* Right Laptop Column: Invoice defaults + UPI QR code */}
          <div className="contents lg:flex lg:flex-col lg:gap-3.5">
            {/* Card 2: Invoice defaults */}
            <section className={`${cardCls} space-y-3.5 order-2 lg:order-none`}>
              <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)] mb-1">
                Invoice defaults
              </h3>

              <div>
                <label htmlFor="s-inv-cur" className={labelCls}>Currency</label>
                <select
                  id="s-inv-cur"
                  value={defaultCurrency}
                  onChange={(e) => setDefaultCurrency(e.target.value as CurrencyCode)}
                  className={inputCls}
                >
                  {CURRENCY_LIST.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.symbol}) — {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="s-inv-terms" className={labelCls}>Payment terms / Due in</label>
                <input
                  id="s-inv-terms"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  placeholder="e.g. Net 15"
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="s-inv-prefix" className={labelCls}>Invoice prefix</label>
                  <input
                    id="s-inv-prefix"
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                    className={`${inputCls} font-inter-num`}
                  />
                </div>
                <div>
                  <label htmlFor="s-inv-next" className={labelCls}>Next invoice #</label>
                  <input
                    id="s-inv-next"
                    type="number"
                    min="1"
                    value={nextNumber}
                    onChange={(e) => setNextNumber(e.target.value)}
                    className={`${inputCls} font-inter-num`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="s-qt-prefix" className={labelCls}>Quote prefix</label>
                  <input
                    id="s-qt-prefix"
                    value={quotePrefix}
                    onChange={(e) => setQuotePrefix(e.target.value)}
                    className={`${inputCls} font-inter-num`}
                  />
                </div>
                <div>
                  <label htmlFor="s-qt-next" className={labelCls}>Next quote #</label>
                  <input
                    id="s-qt-next"
                    type="number"
                    min="1"
                    value={nextQuoteNumber}
                    onChange={(e) => setNextQuoteNumber(e.target.value)}
                    className={`${inputCls} font-inter-num`}
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--line)] space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <b className="text-sm font-medium text-[var(--ink)] block">
                      Default tax ({defaultTaxLabel || 'GST'})
                    </b>
                    <small className="text-xs text-[var(--mute)]">
                      Apply default tax rate on new invoices
                    </small>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={defaultTaxEnabled}
                    aria-label="Toggle default tax"
                    onClick={() => setDefaultTaxEnabled((v) => !v)}
                    className={`ig-sw ${defaultTaxEnabled ? 'on' : ''}`}
                  />
                </div>
                {defaultTaxEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                    <input
                      aria-label="Default Tax Label"
                      value={defaultTaxLabel}
                      onChange={(e) => setDefaultTaxLabel(e.target.value)}
                      placeholder="GST"
                      className={inputCls}
                    />
                    <input
                      aria-label="Default Tax Rate (%)"
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={defaultTaxRate}
                      onChange={(e) => setDefaultTaxRate(e.target.value)}
                      className={`${inputCls} font-inter-num`}
                    />
                    <select
                      aria-label="Default Tax Mode"
                      value={taxMode}
                      onChange={(e) => setTaxMode(e.target.value as TaxMode)}
                      className={inputCls}
                    >
                      <option value="exclusive">Excl.</option>
                      <option value="inclusive">Incl.</option>
                    </select>
                  </div>
                )}
              </div>
            </section>

            {/* Card 3: UPI QR code */}
            <section className={`${cardCls} space-y-4 order-3 lg:order-none`}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
                    UPI QR code
                  </h3>
                  <p className="text-xs text-[var(--mute)] mt-0.5">
                    Show a scannable QR on every invoice
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={upiEnabled}
                  aria-label="Enable UPI QR on new invoices"
                  onClick={() => setUpiEnabled((v) => !v)}
                  className={`ig-sw ${upiEnabled ? 'on' : ''}`}
                />
              </div>

              {upiError && (
                <div className="text-xs bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] border border-[color-mix(in_srgb,var(--bad)_30%,transparent)] text-[var(--bad)] rounded-[12px] p-3">
                  {upiError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="settings-upi-id" className={labelCls}>UPI ID (VPA)</label>
                  <input
                    id="settings-upi-id"
                    value={upiId}
                    onChange={(e) => {
                      setUpiId(e.target.value);
                      setUpiError('');
                    }}
                    placeholder="e.g. name@bank"
                    className={`${inputCls} font-inter-num`}
                  />
                  {upiId.trim() && (
                    <p
                      className={`text-[11px] mt-1 flex items-center gap-1 ${
                        upiIdIsValid ? 'text-[var(--ok)]' : 'text-[var(--bad)]'
                      }`}
                    >
                      {upiIdIsValid ? (
                        <>
                          <CheckCircle2 className="w-3 h-3" /> Valid VPA
                        </>
                      ) : (
                        'Expected handle@bank'
                      )}
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="settings-upi-payee" className={labelCls}>Payee name</label>
                  <input
                    id="settings-upi-payee"
                    value={upiPayeeName}
                    onChange={(e) => setUpiPayeeName(e.target.value)}
                    placeholder={businessProfile.businessName}
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setUpiQrMode('dynamic')}
                  className={`px-3.5 py-2 rounded-full border text-xs font-medium text-center transition-colors ${
                    upiQrMode === 'dynamic'
                      ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                      : 'border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--ink)]'
                  }`}
                >
                  Dynamic QR
                </button>
                <button
                  type="button"
                  onClick={() => setUpiQrMode('static')}
                  className={`px-3.5 py-2 rounded-full border text-xs font-medium text-center transition-colors ${
                    upiQrMode === 'static'
                      ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                      : 'border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--ink)]'
                  }`}
                >
                  Static QR Image
                </button>
              </div>

              <div className="p-4 rounded-[16px] border border-dashed border-[color-mix(in_srgb,var(--pri)_45%,transparent)] bg-[color-mix(in_srgb,var(--pri)_8%,transparent)] flex flex-col sm:flex-row items-start sm:items-center gap-3.5 sm:gap-4">
                <div className="w-16 h-16 rounded-[12px] border border-[var(--line)] bg-white flex items-center justify-center overflow-hidden shrink-0">
                  {uploadingQr ? (
                    <InlineSpinner className="w-5 h-5 text-[var(--pri)]" />
                  ) : upiQrMode === 'static' && upiStaticQrDataUrl ? (
                    resolvedStaticQrPreview ? (
                      <img
                        src={resolvedStaticQrPreview}
                        alt="Static UPI QR"
                        className="w-full h-full object-contain p-1"
                      />
                    ) : (
                      <QrCode className="w-6 h-6 text-[var(--warn)]" />
                    )
                  ) : (
                    <QrCode className="w-7 h-7 text-[var(--pri)]" />
                  )}
                </div>
                <div className="space-y-1.5 min-w-0 w-full">
                  <p className="text-xs font-medium text-[var(--ink)]">
                    {upiQrMode === 'static' ? 'Static UPI QR image' : 'Auto-generated dynamic QR'}
                  </p>
                  <p className="text-[11px] text-[var(--mute)] truncate">
                    {upiQrMode === 'static'
                      ? upiStaticQrDataUrl
                        ? 'Uploaded and ready on invoices'
                        : 'Upload QR from GPay, PhonePe, or Paytm'
                      : sampleUpiUri || 'Enter UPI ID above to preview QR'}
                  </p>
                  <div className="flex items-center gap-4 pt-0.5">
                    <label className="text-xs font-medium text-[var(--pri)] hover:underline cursor-pointer py-1">
                      {upiStaticQrDataUrl ? 'Replace QR' : 'Upload QR'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleStaticQrUpload}
                        className="hidden"
                      />
                    </label>
                    {upiStaticQrDataUrl && (
                      <button
                        type="button"
                        onClick={() => setUpiStaticQrDataUrl('')}
                        className="text-xs text-[var(--bad)] hover:underline py-1"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {sectionView === 'extended' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
          {/* Left Card: Templates & Color Themes */}
          <div className={`lg:col-span-7 ${cardCls} space-y-5`}>
            <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
              Templates &amp; Color Themes
            </h3>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className={labelCls}>Default Invoice Template</span>
                  <p className="text-[11px] text-[var(--mute)]">
                    Selected:{' '}
                    <strong className="text-[var(--ink)]">
                      {TEMPLATE_CATALOG.find((t) => t.id === defaultTemplate)?.name}
                    </strong>
                    {savingTemplate ? ' · Saving...' : ''}
                  </p>
                </div>
                <span className="text-[11px] text-[var(--mute)]">
                  Click any card to select or preview full sheet
                </span>
              </div>
              <TemplateGalleryCards
                selectedTemplateId={defaultTemplate}
                activeColorTheme={hasCustomDefaultTheme ? defaultColorTheme : undefined}
                onSelect={(nextTpl) => void handleSelectDefaultTemplate(nextTpl)}
                onPreviewTemplate={(tplId) => setPreviewTplId(tplId)}
              />
            </div>

          {/* Default Invoice Color Theme */}
          <div className="space-y-3 pt-3 border-t border-[var(--line)]">
            <div className="flex items-center justify-between">
              <div>
                <span className={labelCls}>Default Invoice Color Theme</span>
                <p className="text-[11px] text-[var(--mute)]">
                  Active: <strong className="text-[var(--ink)]">{defaultColorTheme.name}</strong>
                </p>
              </div>
              {hasCustomDefaultTheme && (
                <button
                  type="button"
                  onClick={() => {
                    const tplTheme = TEMPLATE_DEFAULT_THEMES[defaultTemplate];
                    setDefaultColorTheme(tplTheme);
                    setHasCustomDefaultTheme(false);
                    const cleaned = cleanColorThemeForStorage(tplTheme);
                    void updateSettings({
                      defaultAccentColor: '',
                      ...(cleaned ? { defaultColorTheme: cleaned } : {}),
                    }).catch((err) => {
                      pushToast({
                        title: 'Could not reset color theme',
                        description: extractReadableError(err, 'Please try again.'),
                        variant: 'error',
                      });
                    });
                  }}
                  className="text-[11px] text-[var(--pri)] hover:underline inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" /> Use template default
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {INVOICE_THEME_PRESETS.map((preset) => {
                const selected =
                  hasCustomDefaultTheme &&
                  (defaultColorTheme.presetId === preset.presetId ||
                    defaultColorTheme.primary === preset.primary);
                return (
                  <button
                    key={preset.presetId}
                    type="button"
                    title={preset.name}
                    aria-label={`Default theme ${preset.name}`}
                    onClick={() => {
                      setDefaultColorTheme(preset);
                      setHasCustomDefaultTheme(true);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border transition-colors ${
                      selected
                        ? 'border-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_14%,transparent)]'
                        : 'border-[var(--line)] bg-[var(--c2)]'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-black/10"
                      style={{ backgroundColor: preset.primary }}
                    />
                    <span
                      className="w-3 h-3 rounded-full border border-black/10"
                      style={{ backgroundColor: preset.secondary }}
                    />
                    <span
                      className="w-3 h-3 rounded-full border border-black/10"
                      style={{ backgroundColor: preset.lightBg }}
                    />
                  </button>
                );
              })}
              <input
                type="color"
                aria-label="Custom default color theme"
                value={defaultColorTheme.primary}
                onChange={(e) => {
                  setDefaultColorTheme(
                    buildThemeFromPrimary(e.target.value.toUpperCase(), 'Custom Default')
                  );
                  setHasCustomDefaultTheme(true);
                }}
                className="w-7 h-7 p-0 border border-[var(--line)] rounded-full cursor-pointer bg-transparent"
              />
            </div>

            {(settings.customThemes?.length ?? 0) > 0 && (
              <div className="pt-2 space-y-2">
                <span className="block text-[11px] font-medium text-[var(--mute)]">
                  Saved Custom Themes ({settings.customThemes!.length}/12)
                </span>
                <div className="flex flex-wrap gap-2">
                  {settings.customThemes!.map((saved) => {
                    const active =
                      hasCustomDefaultTheme &&
                      defaultColorTheme.name === saved.theme.name &&
                      defaultColorTheme.primary === saved.theme.primary;
                    return (
                      <div
                        key={saved.id}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs ${
                          active
                            ? 'border-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_14%,transparent)]'
                            : 'border-[var(--line)] bg-[var(--c2)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setDefaultColorTheme(saved.theme);
                            setHasCustomDefaultTheme(true);
                          }}
                          className="inline-flex items-center gap-1.5 text-[var(--ink)]"
                        >
                          <span
                            className="w-3 h-3 rounded-full border border-black/10"
                            style={{ backgroundColor: saved.theme.primary }}
                          />
                          {saved.theme.name}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete saved theme ${saved.theme.name}`}
                          onClick={async () => {
                            try {
                              await updateSettings({
                                customThemes: (settings.customThemes ?? []).filter(
                                  (item) => item.id !== saved.id
                                ),
                              });
                            } catch (err) {
                              pushToast({
                                title: 'Could not delete saved theme',
                                description: extractReadableError(err, 'Please try again.'),
                                variant: 'error',
                              });
                            }
                          }}
                          className="text-[var(--mute)] hover:text-[var(--bad)]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            </div>
          </div>

          {/* Right Card: Payment Links, Bank & Default Notes */}
          <div className={`lg:col-span-5 ${cardCls} space-y-4`}>
            <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
              Payment Details &amp; Notes
            </h3>

            <div>
              <label className={labelCls}>Payment Link</label>
              <input
                value={paymentLink}
                onChange={(e) => setPaymentLink(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>UPI Payment Instructions</label>
              <input
                value={upiInstructions}
                onChange={(e) => setUpiInstructions(e.target.value)}
                placeholder="e.g. Scan using GPay, PhonePe, or Paytm"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Bank Details</label>
              <textarea
                rows={2}
                value={bankDetails}
                onChange={(e) => setBankDetails(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Default Payment Instructions</label>
              <textarea
                rows={2}
                value={paymentInstructions}
                onChange={(e) => setPaymentInstructions(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Default Invoice Notes</label>
              <textarea
                rows={2}
                value={defaultNotes}
                onChange={(e) => setDefaultNotes(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>
        </div>
      )}

      {sectionView === 'account' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
          <div className={`lg:col-span-5 ${cardCls} space-y-4`}>
            <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
              Account Profile
            </h3>
            <p className="text-xs text-[var(--mute)]">
              Signed in via{' '}
              {authMode === 'cloud'
                ? 'Firebase Cloud Account'
                : 'Demo Account — You are in a demo account now'}{' '}
              ({activeUserEmail})
            </p>
            {authMode === 'cloud' && (
              <div className="space-y-3.5 pt-2">
                <div className="space-y-2">
                  <label className={labelCls}>Display Name</label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className={`${inputCls} min-w-0 flex-1`}
                    />
                    <button
                      type="button"
                      disabled={savingName}
                      onClick={async () => {
                        if (savingName) return;
                        if (!displayName.trim()) {
                          pushToast({
                            title: 'Display name required',
                            description: 'Please enter a display name before saving.',
                            variant: 'error',
                          });
                          return;
                        }
                        setSavingName(true);
                        try {
                          await updateUserDisplayName(displayName.trim());
                        } catch (err) {
                          pushToast({
                            title: 'Could not update display name',
                            description: extractReadableError(err, 'Please try again.'),
                            variant: 'error',
                          });
                        } finally {
                          setSavingName(false);
                        }
                      }}
                      className="px-4 py-2 text-xs font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] shrink-0 disabled:opacity-60"
                    >
                      {savingName ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                </div>
                {cloudUser && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--line)]">
                    <span className="text-xs text-[var(--mute)] inline-flex items-center gap-1.5">
                      <MailCheck className="w-3.5 h-3.5 text-[var(--pri)]" />
                      {cloudUser.emailVerified ? 'Email verified' : 'Email not yet verified'}
                    </span>
                    {!cloudUser.emailVerified && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await sendEmailVerification(cloudUser);
                            pushToast({
                              title: 'Verification email sent',
                              description: `Check ${cloudUser.email} to verify your email address.`,
                              variant: 'success',
                            });
                          } catch (err) {
                            pushToast({
                              title: 'Could not send verification email',
                              description: extractReadableError(
                                err,
                                'Please try again shortly.'
                              ),
                              variant: 'error',
                            });
                          }
                        }}
                        className="text-xs font-medium text-[var(--pri)] hover:underline"
                      >
                        Send verification email
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className={`lg:col-span-7 ${cardCls} space-y-4`}>
            <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
              Data Backup &amp; Workspace Actions
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={handleBackupJson}
                className="min-h-[44px] sm:min-h-0 justify-center sm:justify-start px-4 py-2.5 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center gap-2 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-[var(--pri)]" /> Download JSON Backup
              </button>
              {authMode === 'cloud' ? (
                <>
                  <label className="min-h-[44px] sm:min-h-0 justify-center sm:justify-start px-4 py-2.5 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center gap-2 cursor-pointer transition-colors">
                    {importingBackup ? (
                      <InlineSpinner className="w-3.5 h-3.5 text-[var(--pri)]" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 text-[var(--pri)]" />
                    )}{' '}
                    Import JSON Backup
                    <input
                      type="file"
                      accept="application/json"
                      disabled={importingBackup}
                      onChange={(e) => void handleImportBackupJson(e)}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowLandingForSignedIn(true)}
                    className="min-h-[44px] sm:min-h-0 justify-center sm:justify-start px-4 py-2.5 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center gap-2 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--pri)]" /> Visit Home Page
                  </button>
                  <button
                    type="button"
                    disabled={resettingAllData}
                    onClick={() => setConfirmResetAll(true)}
                    className="min-h-[44px] sm:min-h-0 justify-center sm:justify-start px-4 py-2.5 text-xs font-medium rounded-full border border-[color-mix(in_srgb,var(--warn)_45%,transparent)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--warn)] inline-flex items-center gap-2 disabled:opacity-60 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[var(--warn)]" /> Reset All Data
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void resetSandboxData()}
                  className="min-h-[44px] sm:min-h-0 justify-center sm:justify-start px-4 py-2.5 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center gap-2 transition-colors"
                >
                  <Database className="w-3.5 h-3.5 text-[var(--pri)]" /> Load Starter Studio Data
                </button>
              )}
              <button
                type="button"
                disabled={signingOut}
                onClick={() => {
                  if (authMode === 'sandbox') {
                    void logout();
                  } else {
                    setConfirmSignOut(true);
                  }
                }}
                className="min-h-[44px] sm:min-h-0 justify-center sm:justify-start px-4 py-2.5 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center gap-2 disabled:opacity-60 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteAcc(true)}
                className="min-h-[44px] sm:min-h-0 justify-center sm:justify-start px-4 py-2.5 text-xs font-medium rounded-full border border-[color-mix(in_srgb,var(--bad)_40%,transparent)] text-[var(--bad)] hover:bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] inline-flex items-center gap-2 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete Account
              </button>
            </div>
          </div>
        </div>
      )}

      {(sectionView === 'overview' || sectionView === 'extended') && (
        <div className="sm:hidden pt-1">
          <button
            type="button"
            disabled={savingAll}
            onClick={() => void handleSaveAll()}
            className="w-full min-h-[44px] justify-center px-5 py-3 text-xs font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors"
          >
            {savingAll ? <InlineSpinner className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            {savingAll ? 'Saving...' : 'Save changes'}
          </button>
        </div>
      )}

      <ConfirmDialog
        open={confirmResetAll}
        title="Reset all workspace data?"
        description="This permanently clears all clients, invoices, quotes, payments, transactions, notifications, activity logs, and custom business or invoice settings so your account starts fresh. You will stay signed in."
        confirmLabel="Reset All Data"
        destructive
        busy={resettingAllData}
        onCancel={() => {
          if (!resettingAllData) setConfirmResetAll(false);
        }}
        onConfirm={async () => {
          if (resettingAllData) return;
          setResettingAllData(true);
          try {
            await resetAllData();
            setAppearanceChoice('light');
            setBizError('');
            setUpiError('');
            setConfirmResetAll(false);
          } catch {
            // Error toast handled by resetAllData
          } finally {
            setResettingAllData(false);
          }
        }}
      />

      <ConfirmDialog
        open={confirmSignOut && authMode === 'cloud'}
        title="Sign out of your account?"
        description="You will be signed out on this device and returned to the home page. Your cloud data stays safely saved."
        confirmLabel="Sign Out"
        destructive
        busy={signingOut}
        onCancel={() => {
          if (!signingOut) setConfirmSignOut(false);
        }}
        onConfirm={async () => {
          if (signingOut) return;
          setSigningOut(true);
          try {
            await logout();
            setConfirmSignOut(false);
          } finally {
            setSigningOut(false);
          }
        }}
      />

      <ConfirmDialog
        open={confirmDeleteAcc}
        title="Delete account?"
        description="This permanently deletes your profile and signs you out."
        confirmLabel="Delete Account"
        destructive
        busy={deletingAccount}
        onCancel={() => {
          if (!deletingAccount) setConfirmDeleteAcc(false);
        }}
        onConfirm={async () => {
          if (deletingAccount) return;
          setDeletingAccount(true);
          try {
            await deleteAccount();
            setConfirmDeleteAcc(false);
          } catch {
            // Error toast handled by deleteAccount
          } finally {
            setDeletingAccount(false);
          }
        }}
      />

      {previewTplId && (() => {
        const previewTheme = hasCustomDefaultTheme
          ? resolveInvoiceTheme(previewTplId, defaultColorTheme)
          : TEMPLATE_DEFAULT_THEMES[previewTplId];
        const sampleInvoice: Invoice = {
          id: 'tpl_preview',
          ownerId: 'preview',
          clientId: 'preview_client',
          documentType: 'invoice',
          invoiceNumber: `${prefix || 'INV'}-1042`,
          templateId: previewTplId,
          accentColor: previewTheme.primary,
          colorTheme: previewTheme,
          status: 'Sent',
          issueDate: toLocalIsoDate(),
          dueDate: addLocalDaysIso(15),
          currency: defaultCurrency,
          paymentTerms: paymentTerms || 'Net 15',
          referenceNumber: 'PO-2026-08',
          taxEnabled: defaultTaxEnabled,
          taxLabel: defaultTaxLabel || 'GST',
          taxMode,
          discountType: 'percentage',
          discountValue: 0,
          invoiceTaxRate: Number(defaultTaxRate) || 18,
          additionalCharges: 0,
          subtotal: 45000,
          totalDiscounts: 0,
          totalTaxes: defaultTaxEnabled ? 8100 : 0,
          grandTotal: defaultTaxEnabled ? 53100 : 45000,
          amountPaid: 0,
          outstandingBalance: defaultTaxEnabled ? 53100 : 45000,
          paymentInstructions: paymentInstructions || 'Bank transfer or UPI accepted.',
          notes: defaultNotes || 'Thank you for your business.',
          terms: 'Payment is due by the specified due date.',
          signatureName: bizName || businessProfile.businessName,
          businessSnapshot: {
            businessName: bizName || businessProfile.businessName || 'Your Studio',
            logoDataUrl: bizLogo || businessProfile.logoDataUrl,
            email: bizEmail || 'hello@studio.example',
            phone: bizPhone,
            address: bizAddress || '120 Studio Avenue',
            website: bizWebsite,
            country: bizCountry || 'India',
            taxNumber: bizTax,
          },
          clientSnapshot: {
            name: 'Rohan Kapoor',
            company: 'Northwind Digital',
            email: 'billing@northwind.example',
            billingAddress: '44 Residency Road, Bengaluru',
            country: 'India',
          },
          items: [
            {
              id: 'sample_1',
              ownerId: 'preview',
              invoiceId: 'tpl_preview',
              sortOrder: 0,
              description: 'Brand Identity & Design System',
              quantity: 1,
              unit: 'Project',
              unitPrice: 30000,
              discountType: 'fixed',
              discountValue: 0,
              taxRate: defaultTaxEnabled ? Number(defaultTaxRate) || 18 : 0,
              lineTotal: 30000,
            },
            {
              id: 'sample_2',
              ownerId: 'preview',
              invoiceId: 'tpl_preview',
              sortOrder: 1,
              description: 'Interactive Web Prototype',
              quantity: 15,
              unit: 'Hours',
              unitPrice: 1000,
              discountType: 'fixed',
              discountValue: 0,
              taxRate: defaultTaxEnabled ? Number(defaultTaxRate) || 18 : 0,
              lineTotal: 15000,
            },
          ],
        };

        return (
          <ModalPortal>
            <div
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex flex-col overflow-hidden print-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label={`Preview template ${previewTplId}`}
            >
              <div className="no-print px-4 sm:px-6 py-3 bg-[var(--card)] border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    aria-label="Close template preview"
                    onClick={() => setPreviewTplId(null)}
                    className="w-9 h-9 rounded-full border border-[var(--line)] bg-[var(--c2)] grid place-items-center text-[var(--mute)] hover:text-[var(--ink)]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                  <div>
                    <h4 className="font-display text-sm font-semibold text-[var(--ink)]">
                      {TEMPLATE_CATALOG.find((t) => t.id === previewTplId)?.name}
                    </h4>
                    <p className="text-[11px] text-[var(--mute)]">
                      Sample preview using your business profile
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void handleSelectDefaultTemplate(previewTplId);
                      setPreviewTplId(null);
                    }}
                    className="px-4 py-1.5 text-xs font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] transition-colors"
                  >
                    Use as default template
                  </button>
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-6 md:p-10 bg-[var(--bg)] print-modal-scroll">
                <div className="max-w-[800px] mx-auto overflow-x-auto print:overflow-visible">
                  <InvoiceTemplateRenderer invoice={sampleInvoice} />
                </div>
              </div>
            </div>
          </ModalPortal>
        );
      })()}
    </div>
  );
};
