import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  LogOut,
  Monitor,
  Moon,
  QrCode,
  RotateCcw,
  Save,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { CURRENCY_LIST } from '../../lib/currencies';
import {
  importWorkspacePayloadToSupabase,
  migrateSignedInFirebaseAccountToSupabase,
  summarizeMigrationReport,
  type RawBackupPayload,
} from '../../lib/firebaseMigration';
import {
  INVOICE_THEME_PRESETS,
  TEMPLATE_DEFAULT_THEMES,
  buildThemeFromPrimary,
  cleanColorThemeForStorage,
  resolveInvoiceTheme,
} from '../../lib/invoiceColors';
import {
  uploadWorkspaceAsset,
  useResolvedAssetUrl,
} from '../../lib/storage';
import { buildUpiUri, validateUpiId } from '../../lib/upi';
import { TEMPLATE_CATALOG } from '../invoices/InvoiceTemplateRenderer';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog } from '../ui/SharedUi';
import type {
  CurrencyCode,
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
    changePassword,
    loadSampleDataIntoCloud,
    resetSandboxData,
    logout,
    deleteAccount,
    pushToast,
  } = useAppData();

  const [sectionView, setSectionView] = useState<'overview' | 'extended' | 'account'>('overview');

  // Business form
  const [bizName, setBizName] = useState(businessProfile.businessName);
  const [bizLogo, setBizLogo] = useState(businessProfile.logoDataUrl || '');
  const [bizEmail, setBizEmail] = useState(businessProfile.email || '');
  const [bizPhone, setBizPhone] = useState(businessProfile.phone || '');
  const [bizAddress, setBizAddress] = useState(businessProfile.address || '');
  const [bizWebsite, setBizWebsite] = useState(businessProfile.website || '');
  const [bizCountry, setBizCountry] = useState(businessProfile.country || '');
  const [bizTax, setBizTax] = useState(businessProfile.taxNumber || '');

  // Invoice defaults form
  const [prefix, setPrefix] = useState(settings.invoicePrefix);
  const [nextNumber, setNextNumber] = useState(String(settings.nextInvoiceNumber));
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
    settings.defaultTemplate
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
  const [hasCustomDefaultTheme, setHasCustomDefaultTheme] = useState<boolean>(() =>
    Boolean(settings.defaultColorTheme?.primary || settings.defaultAccentColor)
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
  const [appearanceChoice, setAppearanceChoice] = useState<'light' | 'dark' | 'system'>(
    settings.theme
  );

  useEffect(() => {
    setBizName(businessProfile.businessName);
    setBizLogo(businessProfile.logoDataUrl || '');
    setBizEmail(businessProfile.email || '');
    setBizPhone(businessProfile.phone || '');
    setBizAddress(businessProfile.address || '');
    setBizWebsite(businessProfile.website || '');
    setBizCountry(businessProfile.country || '');
    setBizTax(businessProfile.taxNumber || '');
  }, [businessProfile]);

  useEffect(() => {
    setPrefix(settings.invoicePrefix);
    setNextNumber(String(settings.nextInvoiceNumber));
    setDefaultCurrency(settings.defaultCurrency);
    setDefaultTaxEnabled(Boolean(settings.defaultTaxEnabled));
    setDefaultTaxLabel(settings.defaultTaxLabel || 'GST');
    setDefaultTaxRate(String(settings.defaultTaxRate));
    setTaxMode(settings.taxMode);
    setPaymentTerms(settings.defaultPaymentTerms);
    setDefaultNotes(settings.defaultNotes);
    setPaymentInstructions(settings.defaultPaymentInstructions);
    setBankDetails(settings.bankDetails);
    setPaymentLink(settings.paymentLink);
    setDefaultTemplate(settings.defaultTemplate);
    setUpiEnabled(Boolean(settings.upiEnabled));
    setUpiId(settings.upiId || '');
    setUpiPayeeName(settings.upiPayeeName || businessProfile.businessName);
    setUpiQrMode(settings.upiQrMode || 'dynamic');
    setUpiStaticQrDataUrl(settings.upiStaticQrDataUrl || '');
    setUpiInstructions(settings.upiInstructions || '');
  }, [settings, businessProfile.businessName]);

  // Account & loading feedback
  const [displayName, setDisplayName] = useState(activeUserName);
  const [newPassword, setNewPassword] = useState('');
  const [confirmDeleteAcc, setConfirmDeleteAcc] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [savingAll, setSavingAll] = useState(false);
  const [migratingFirebase, setMigratingFirebase] = useState(false);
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

    if (authMode === 'cloud' && cloudUser) {
      setUploadingLogo(true);
      try {
        const ref = await uploadWorkspaceAsset(file, cloudUser.id, 'logos');
        setBizLogo(ref);
      } catch (err) {
        pushToast({
          title: 'Logo upload failed',
          description: err instanceof Error ? err.message : undefined,
          variant: 'error',
        });
      } finally {
        setUploadingLogo(false);
      }
      return;
    }

    if (file.size > 140000) {
      pushToast({ title: 'Logo must be under 140 KB', variant: 'error' });
      return;
    }
    setUploadingLogo(true);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setBizLogo(reader.result);
      setUploadingLogo(false);
    };
    reader.onerror = () => {
      setUploadingLogo(false);
      pushToast({ title: 'Unable to read logo image', variant: 'error' });
    };
    reader.readAsDataURL(file);
  };

  const handleStaticQrUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (authMode === 'cloud' && cloudUser) {
      setUploadingQr(true);
      try {
        const ref = await uploadWorkspaceAsset(file, cloudUser.id, 'upi-qr');
        setUpiStaticQrDataUrl(ref);
        setUpiQrMode('static');
      } catch (err) {
        pushToast({
          title: 'Static QR upload failed',
          description: err instanceof Error ? err.message : undefined,
          variant: 'error',
        });
      } finally {
        setUploadingQr(false);
      }
      return;
    }

    if (file.size > 140000) {
      pushToast({ title: 'Static QR image must be under 140 KB', variant: 'error' });
      return;
    }
    setUploadingQr(true);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUpiStaticQrDataUrl(reader.result);
        setUpiQrMode('static');
      }
      setUploadingQr(false);
    };
    reader.onerror = () => {
      setUploadingQr(false);
      pushToast({ title: 'Unable to read QR image', variant: 'error' });
    };
    reader.readAsDataURL(file);
  };

  const handleImportBackupJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || authMode !== 'cloud' || !cloudUser) return;
    setImportingBackup(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as RawBackupPayload;
      const report = await importWorkspacePayloadToSupabase(cloudUser.id, parsed);
      const summary = summarizeMigrationReport(report);
      await refreshWorkspaceData();
      pushToast({
        title: `Imported ${summary.imported} record(s)`,
        description: `${summary.skipped} skipped, ${summary.failed} failed`,
        variant: summary.failed > 0 ? 'warning' : 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Backup import failed',
        description: err instanceof Error ? err.message : 'Invalid backup JSON file.',
        variant: 'error',
      });
    } finally {
      setImportingBackup(false);
    }
  };

  const handleMigrateFromFirebase = async () => {
    if (authMode !== 'cloud' || !cloudUser) return;
    setMigratingFirebase(true);
    try {
      const report = await migrateSignedInFirebaseAccountToSupabase(cloudUser.id);
      const summary = summarizeMigrationReport(report);
      await refreshWorkspaceData();
      pushToast({
        title: `Firebase migration complete (${summary.imported} imported)`,
        description: `${summary.skipped} skipped, ${summary.failed} failed. Firebase source data was preserved.`,
        variant: summary.failed > 0 ? 'warning' : 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Firebase migration error',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    } finally {
      setMigratingFirebase(false);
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
    a.download = `invo-gen-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveAll = async () => {
    setUpiError('');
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
        businessName: bizName.trim() || businessProfile.businessName,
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
          : TEMPLATE_DEFAULT_THEMES[defaultTemplate]
      );

      await updateSettings({
        invoicePrefix: prefix.trim() || 'INV',
        nextInvoiceNumber: Math.max(1, Number(nextNumber) || 1),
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
        upiPayeeName: upiPayeeName.trim() || bizName || businessProfile.businessName,
        upiQrMode,
        upiStaticQrDataUrl,
        upiInstructions: upiInstructions.trim(),
      });
    } finally {
      setSavingAll(false);
    }
  };

  const handleThemeChoice = (choice: 'light' | 'dark' | 'system') => {
    setAppearanceChoice(choice);
    if (choice === 'system') {
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-color-scheme: dark)').matches;
      void updateSettings({ theme: prefersDark ? 'dark' : 'light' });
    } else {
      void updateSettings({ theme: choice });
    }
  };

  const cardCls =
    'bg-white dark:bg-[#111923] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-xl p-5 sm:p-6';
  const inputCls =
    'w-full px-3 py-2 text-sm rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:border-[#2B82C9] dark:focus:border-[#3B96DF]';
  const labelCls = 'block text-xs font-medium text-[#64748B] dark:text-[#94A3B8] mb-1.5';

  return (
    <div className="space-y-6 max-w-5xl font-sans">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#111827] dark:text-[#F3F6FA] leading-tight">
            Settings
          </h1>
          <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8] mt-1">
            Business profile, defaults and appearance
          </p>
        </div>

        <button
          type="button"
          disabled={savingAll}
          onClick={() => void handleSaveAll()}
          className="w-full sm:w-auto justify-center min-h-[38px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors shadow-xs"
        >
          {savingAll ? <InlineSpinner className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
          {savingAll ? 'Saving...' : 'Save changes'}
        </button>
      </div>

      {authMode === 'sandbox' && (
        <div className="rounded-xl bg-[#E5F1FA]/80 dark:bg-[#17304A]/60 border border-[#BFDBFE] dark:border-[#24476B] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#1E6091] dark:text-[#6FB7EE]">
              You are in a demo account now
            </p>
            <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-0.5">
              BEYOND MOTION · Creative Media &amp; Production — We move ideas beyond imagination.
            </p>
          </div>
          <span className="text-[11px] font-medium text-[#1E6091] dark:text-[#93C5FD]">
            INR (₹) · IST (UTC+5:30)
          </span>
        </div>
      )}

      {/* Section Switcher Pills */}
      <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 -mx-1 px-1 sm:mx-0 sm:px-0">
        {(
          [
            ['overview', 'General & Defaults'],
            ['extended', 'Templates, Themes & Bank'],
            ['account', 'Account & Data'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSectionView(id)}
            className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 text-xs font-medium rounded-full border transition-colors ${
              sectionView === id
                ? 'bg-[#E5F1FA] dark:bg-[#17304A] border-[#7FB6E3] dark:border-[#3B96DF] text-[#1E6091] dark:text-[#6FB7EE]'
                : 'bg-white dark:bg-[#111923] border-[#E5EAF0] dark:border-[#1F2A37] text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {sectionView === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* Card 1: Business profile */}
          <section className={`${cardCls} space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
                Business profile
              </h2>
              <label className="text-xs font-medium text-[#2B82C9] dark:text-[#60A5FA] hover:underline cursor-pointer inline-flex items-center gap-1">
                {uploadingLogo ? <InlineSpinner className="w-3 h-3" /> : <Upload className="w-3 h-3" />}
                {bizLogo ? 'Change logo' : 'Upload logo'}
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={handleLogoUpload}
                  className="hidden"
                />
              </label>
            </div>

            {bizLogo && (
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F8FAFC] dark:bg-[#0D131C] flex items-center justify-center overflow-hidden">
                  {resolvedLogoPreview ? (
                    <img
                      src={resolvedLogoPreview}
                      alt="Business logo"
                      className="w-full h-full object-contain p-1"
                    />
                  ) : (
                    <InlineSpinner className="w-4 h-4 text-[#2B82C9]" />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setBizLogo('')}
                  className="text-xs text-rose-500 hover:underline"
                >
                  Remove logo
                </button>
              </div>
            )}

            <div>
              <label htmlFor="s-biz-name" className={labelCls}>Business name</label>
              <input
                id="s-biz-name"
                required
                value={bizName}
                onChange={(e) => setBizName(e.target.value)}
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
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
                  placeholder="www.beyondmotion.studio"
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
              <div className="pt-3 border-t border-[#E5EAF0] dark:border-[#1F2A37] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold tracking-wide text-[#111827] dark:text-[#F3F6FA]">
                      BEYOND MOTION.
                    </p>
                    <p className="text-[11px] font-medium text-[#2B82C9] dark:text-[#6FB7EE]">
                      CREATIVE MEDIA &amp; PRODUCTION · FILM · DESIGN · MOTION · DIGITAL
                    </p>
                  </div>
                  <span className="text-[11px] font-medium text-[#1E6091] dark:text-[#6FB7EE]">
                    Demo agency profile
                  </span>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] rounded-lg p-3">
                  <div>
                    <dt className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Brand name</dt>
                    <dd className="font-medium text-[#111827] dark:text-[#F3F6FA]">BEYOND MOTION</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Founded</dt>
                    <dd className="font-medium text-[#111827] dark:text-[#F3F6FA]">2020</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Business type</dt>
                    <dd className="font-medium text-[#111827] dark:text-[#F3F6FA]">
                      Multimedia &amp; Creative Production Agency
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Industry</dt>
                    <dd className="font-medium text-[#111827] dark:text-[#F3F6FA]">
                      Film, Advertising, Digital Media &amp; Design
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Tagline</dt>
                    <dd className="font-medium text-[#111827] dark:text-[#F3F6FA]">
                      We move ideas beyond imagination.
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Currency</dt>
                    <dd className="font-medium text-[#111827] dark:text-[#F3F6FA]">INR (₹)</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Time zone</dt>
                    <dd className="font-medium text-[#111827] dark:text-[#F3F6FA]">IST (UTC+5:30)</dd>
                  </div>
                </dl>
              </div>
            )}
          </section>

          {/* Card 2: Invoice defaults */}
          <section className={`${cardCls} space-y-4`}>
            <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
              Invoice defaults
            </h2>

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
                <label htmlFor="s-inv-prefix" className={labelCls}>Prefix</label>
                <input
                  id="s-inv-prefix"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  className={`${inputCls} font-inter-num`}
                />
              </div>
              <div>
                <label htmlFor="s-inv-next" className={labelCls}>Next #</label>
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

            <div className="p-3.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0D131C] border border-[#E5EAF0] dark:border-[#1F2A37] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#111827] dark:text-[#F3F6FA]">
                  Default tax ({defaultTaxLabel || 'GST'})
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={defaultTaxEnabled}
                  onClick={() => setDefaultTaxEnabled((v) => !v)}
                  className={`px-3 py-1 text-xs font-medium rounded-full transition-colors ${
                    defaultTaxEnabled
                      ? 'bg-[#2B82C9] text-white'
                      : 'bg-[#E5EAF0] dark:bg-[#1F2A37] text-[#64748B] dark:text-[#94A3B8]'
                  }`}
                >
                  {defaultTaxEnabled ? `On (${defaultTaxRate}%)` : 'Off'}
                </button>
              </div>
              {defaultTaxEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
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
          <section className={`${cardCls} space-y-4`}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
                UPI QR code
              </h2>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#64748B] dark:text-[#94A3B8] cursor-pointer">
                <input
                  type="checkbox"
                  aria-label="Enable UPI QR on new invoices"
                  checked={upiEnabled}
                  onChange={(e) => setUpiEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#2B82C9] rounded cursor-pointer"
                />
                Enabled
              </label>
            </div>

            {upiError && (
              <div className="text-xs bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 rounded-lg p-3">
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
                  placeholder="e.g. aarav@okicici"
                  className={`${inputCls} font-inter-num`}
                />
                {upiId.trim() && (
                  <p
                    className={`text-[11px] mt-1 flex items-center gap-1 ${
                      upiIdIsValid
                        ? 'text-[#1D8A4E] dark:text-emerald-400'
                        : 'text-[#C83A3A] dark:text-rose-400'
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
                className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                  upiQrMode === 'dynamic'
                    ? 'border-[#7FB6E3] dark:border-[#3B96DF] bg-[#E5F1FA] dark:bg-[#17304A] text-[#1E6091] dark:text-[#6FB7EE]'
                    : 'border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F8FAFC] dark:bg-[#0D131C] text-[#64748B] dark:text-[#94A3B8]'
                }`}
              >
                Dynamic QR
              </button>
              <button
                type="button"
                onClick={() => setUpiQrMode('static')}
                className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                  upiQrMode === 'static'
                    ? 'border-[#7FB6E3] dark:border-[#3B96DF] bg-[#E5F1FA] dark:bg-[#17304A] text-[#1E6091] dark:text-[#6FB7EE]'
                    : 'border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F8FAFC] dark:bg-[#0D131C] text-[#64748B] dark:text-[#94A3B8]'
                }`}
              >
                Static QR Image
              </button>
            </div>

            {/* Dashed sky-blue QR box matching PDF Page 8 */}
            <div className="p-4 rounded-xl border border-dashed border-[#7FB6E3] dark:border-[#244E74] bg-[#F3F8FD] dark:bg-[#0D1926] flex flex-col sm:flex-row items-start sm:items-center gap-3.5 sm:gap-4">
              <div className="w-16 h-16 rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] bg-white flex items-center justify-center overflow-hidden shrink-0">
                {uploadingQr ? (
                  <InlineSpinner className="w-5 h-5 text-[#2B82C9]" />
                ) : upiQrMode === 'static' && upiStaticQrDataUrl ? (
                  resolvedStaticQrPreview ? (
                    <img
                      src={resolvedStaticQrPreview}
                      alt="Static UPI QR"
                      className="w-full h-full object-contain p-1"
                    />
                  ) : (
                    <InlineSpinner className="w-5 h-5 text-[#2B82C9]" />
                  )
                ) : (
                  <QrCode className="w-7 h-7 text-[#2B82C9]" />
                )}
              </div>
              <div className="space-y-1.5 min-w-0 w-full">
                <p className="text-xs font-medium text-[#111827] dark:text-[#F3F6FA]">
                  {upiQrMode === 'static' ? 'Static UPI QR image' : 'Auto-generated dynamic QR'}
                </p>
                <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">
                  {upiQrMode === 'static'
                    ? upiStaticQrDataUrl
                      ? 'Uploaded and ready on invoices'
                      : 'Upload QR from GPay, PhonePe, or Paytm'
                    : sampleUpiUri || 'Enter UPI ID above to preview QR'}
                </p>
                <div className="flex items-center gap-4 pt-0.5">
                  <label className="text-xs font-medium text-[#2B82C9] dark:text-[#60A5FA] hover:underline cursor-pointer py-1">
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
                      className="text-xs text-rose-500 hover:underline py-1"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Card 4: Appearance */}
          <section className={`${cardCls} space-y-4`}>
            <div>
              <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
                Appearance
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                Switch workspace theme. Invoice documents always preserve white paper formatting.
              </p>
            </div>

            <div>
              <span className={labelCls}>Theme</span>
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleThemeChoice('light')}
                  className={`px-3 py-2.5 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                    appearanceChoice === 'light' && settings.theme === 'light'
                      ? 'border-[#7FB6E3] bg-[#E5F1FA] text-[#1E6091]'
                      : 'border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F8FAFC] dark:bg-[#0D131C] text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA]'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" /> Light
                </button>
                <button
                  type="button"
                  onClick={() => handleThemeChoice('dark')}
                  className={`px-3 py-2.5 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                    appearanceChoice === 'dark' && settings.theme === 'dark'
                      ? 'border-[#3B96DF] bg-[#17304A] text-[#6FB7EE]'
                      : 'border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F8FAFC] dark:bg-[#0D131C] text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA]'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" /> Dark
                </button>
                <button
                  type="button"
                  onClick={() => handleThemeChoice('system')}
                  className={`px-3 py-2.5 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                    appearanceChoice === 'system'
                      ? 'border-[#7FB6E3] dark:border-[#3B96DF] bg-[#E5F1FA] dark:bg-[#17304A] text-[#1E6091] dark:text-[#6FB7EE]'
                      : 'border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F8FAFC] dark:bg-[#0D131C] text-[#64748B] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F3F6FA]'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" /> System
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {sectionView === 'extended' && (
        <div className={`${cardCls} space-y-5`}>
          <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
            Templates, Color Themes & Payment Details
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Default Template</label>
              <select
                value={defaultTemplate}
                onChange={(e) => {
                  const nextTpl = e.target.value as InvoiceTemplateId;
                  setDefaultTemplate(nextTpl);
                  if (!hasCustomDefaultTheme) {
                    setDefaultColorTheme(TEMPLATE_DEFAULT_THEMES[nextTpl]);
                  }
                }}
                className={inputCls}
              >
                {TEMPLATE_CATALOG.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code}: {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Website</label>
              <input
                value={bizWebsite}
                onChange={(e) => setBizWebsite(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Country</label>
              <input
                value={bizCountry}
                onChange={(e) => setBizCountry(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
          </div>

          {/* Default Invoice Color Theme */}
          <div className="space-y-3 pt-2 border-t border-[#E5EAF0] dark:border-[#1F2A37]">
            <div className="flex items-center justify-between">
              <div>
                <span className={labelCls}>Default Invoice Color Theme</span>
                <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  Active: <strong className="text-[#111827] dark:text-[#F3F6FA]">{defaultColorTheme.name}</strong>
                </p>
              </div>
              {hasCustomDefaultTheme && (
                <button
                  type="button"
                  onClick={() => {
                    setDefaultColorTheme(TEMPLATE_DEFAULT_THEMES[defaultTemplate]);
                    setHasCustomDefaultTheme(false);
                  }}
                  className="text-[11px] text-[#2B82C9] dark:text-[#60A5FA] hover:underline inline-flex items-center gap-1"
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
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border transition-colors ${
                      selected
                        ? 'border-[#2B82C9] dark:border-[#3B96DF] bg-[#E5F1FA] dark:bg-[#17304A]'
                        : 'border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F8FAFC] dark:bg-[#0D131C]'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-xs border border-black/10"
                      style={{ backgroundColor: preset.primary }}
                    />
                    <span
                      className="w-3 h-3 rounded-xs border border-black/10"
                      style={{ backgroundColor: preset.secondary }}
                    />
                    <span
                      className="w-3 h-3 rounded-xs border border-black/10"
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
                className="w-7 h-7 p-0 border border-[#E5EAF0] dark:border-[#1F2A37] rounded cursor-pointer bg-transparent"
              />
            </div>

            {(settings.customThemes?.length ?? 0) > 0 && (
              <div className="pt-2 space-y-2">
                <span className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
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
                        className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
                          active
                            ? 'border-[#2B82C9] dark:border-[#3B96DF] bg-[#E5F1FA] dark:bg-[#17304A]'
                            : 'border-[#E5EAF0] dark:border-[#1F2A37] bg-[#F8FAFC] dark:bg-[#0D131C]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setDefaultColorTheme(saved.theme);
                            setHasCustomDefaultTheme(true);
                          }}
                          className="inline-flex items-center gap-1.5 text-[#111827] dark:text-[#F3F6FA]"
                        >
                          <span
                            className="w-3 h-3 rounded-xs border border-black/10"
                            style={{ backgroundColor: saved.theme.primary }}
                          />
                          {saved.theme.name}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete saved theme ${saved.theme.name}`}
                          onClick={() =>
                            void updateSettings({
                              customThemes: (settings.customThemes ?? []).filter(
                                (item) => item.id !== saved.id
                              ),
                            })
                          }
                          className="text-[#64748B] hover:text-rose-500"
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
      )}

      {sectionView === 'account' && (
        <div className="space-y-6">
          <div className={`${cardCls} space-y-4`}>
            <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
              Account Profile
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Signed in via{' '}
              {authMode === 'cloud'
                ? 'Supabase Cloud Account'
                : 'Demo Account — You are in a demo account now'}{' '}
              ({activeUserEmail})
            </p>
            {authMode === 'cloud' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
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
                      onClick={() => void updateUserDisplayName(displayName)}
                      className="min-h-[38px] sm:min-h-0 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white shrink-0"
                    >
                      Save
                    </button>
                  </div>
                </div>
                <div className="space-y-2">
                  <label className={labelCls}>New Password</label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="password"
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      className={`${inputCls} min-w-0 flex-1`}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (newPassword.length < 6) return;
                        try {
                          await changePassword(newPassword);
                          setNewPassword('');
                        } catch (err) {
                          pushToast({
                            title:
                              err instanceof Error
                                ? err.message
                                : 'Re-authenticate to update password',
                            variant: 'error',
                          });
                        }
                      }}
                      className="min-h-[38px] sm:min-h-0 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] shrink-0"
                    >
                      Update
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className={`${cardCls} space-y-4`}>
            <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F3F6FA]">
              Data Backup & Workspace Actions
            </h2>
            <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={handleBackupJson}
                className="justify-center sm:justify-start min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-2"
              >
                <Download className="w-3.5 h-3.5 text-[#2B82C9] dark:text-[#60A5FA]" />{' '}
                Download JSON Backup
              </button>
              {authMode === 'cloud' ? (
                <>
                  <label className="justify-center sm:justify-start min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-2 cursor-pointer">
                    {importingBackup ? (
                      <InlineSpinner className="w-3.5 h-3.5 text-[#2B82C9]" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 text-[#2B82C9] dark:text-[#60A5FA]" />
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
                    disabled={migratingFirebase}
                    onClick={() => void handleMigrateFromFirebase()}
                    className="justify-center sm:justify-start min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-2 disabled:opacity-60"
                  >
                    {migratingFirebase ? (
                      <InlineSpinner className="w-3.5 h-3.5 text-[#2B82C9]" />
                    ) : (
                      <Database className="w-3.5 h-3.5 text-[#2B82C9] dark:text-[#60A5FA]" />
                    )}{' '}
                    Migrate from Firebase Backup
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadSampleDataIntoCloud()}
                    className="justify-center sm:justify-start min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-2"
                  >
                    <Database className="w-3.5 h-3.5 text-[#2B82C9] dark:text-[#60A5FA]" />{' '}
                    Load Starter Studio Data
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void resetSandboxData()}
                  className="justify-center sm:justify-start min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-2"
                >
                  <Database className="w-3.5 h-3.5 text-[#2B82C9] dark:text-[#60A5FA]" />{' '}
                  Reset Demo Data
                </button>
              )}
              <button
                type="button"
                onClick={() => void logout()}
                className="justify-center sm:justify-start min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg border border-[#E5EAF0] dark:border-[#1F2A37] hover:bg-[#F4F7FA] dark:hover:bg-[#16202C] inline-flex items-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteAcc(true)}
                className="justify-center sm:justify-start min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-2"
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
            className="w-full justify-center min-h-[42px] px-4 py-2.5 text-xs font-medium rounded-lg bg-[#2B82C9] hover:bg-[#1E6BA8] text-white inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors shadow-xs"
          >
            {savingAll ? <InlineSpinner className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            {savingAll ? 'Saving...' : 'Save changes'}
          </button>
        </div>
      )}

      <ConfirmDialog
        open={confirmDeleteAcc}
        title="Delete account?"
        description="This permanently deletes your profile and signs you out."
        confirmLabel="Delete Account"
        destructive
        onCancel={() => setConfirmDeleteAcc(false)}
        onConfirm={async () => {
          await deleteAccount();
          setConfirmDeleteAcc(false);
        }}
      />
    </div>
  );
};

