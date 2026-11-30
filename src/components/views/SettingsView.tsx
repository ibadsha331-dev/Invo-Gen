import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  LogOut,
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
  INVOICE_THEME_PRESETS,
  TEMPLATE_DEFAULT_THEMES,
  buildThemeFromPrimary,
  cleanColorThemeForStorage,
  resolveInvoiceTheme,
} from '../../lib/invoiceColors';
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
    activeUserName,
    activeUserEmail,
    businessProfile,
    settings,
    clients,
    projects,
    invoices,
    payments,
    transactions,
    updateBusinessProfile,
    updateSettings,
    updateUserDisplayName,
    changePassword,
    loadSampleDataIntoFirebase,
    resetSandboxData,
    logout,
    deleteAccount,
    pushToast,
  } = useAppData();

  const [tab, setTab] = useState<
    'business' | 'invoice' | 'upi' | 'appearance' | 'account'
  >('business');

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

  // Account & loading feedback
  const [displayName, setDisplayName] = useState(activeUserName);
  const [newPassword, setNewPassword] = useState('');
  const [confirmDeleteAcc, setConfirmDeleteAcc] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [savingSection, setSavingSection] = useState<'business' | 'invoice' | 'upi' | null>(null);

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

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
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

  const handleStaticQrUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 140000) {
      pushToast({ title: 'Static QR image must be under 140 KB', variant: 'error' });
      return;
    }
    setUploadingQr(true);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setUpiStaticQrDataUrl(reader.result);
      setUploadingQr(false);
    };
    reader.onerror = () => {
      setUploadingQr(false);
      pushToast({ title: 'Unable to read QR image', variant: 'error' });
    };
    reader.readAsDataURL(file);
  };

  const handleBackupJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      businessProfile,
      settings,
      clients,
      projects,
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

  const cardCls =
    'bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] rounded-lg p-6';
  const inputCls =
    'w-full px-3 py-2 text-sm rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] text-[#202722] dark:text-[#F3F5F7] focus:outline-none focus:border-[#5489AA] dark:focus:border-[#83B8D8]';
  const labelCls = 'block text-xs text-[#515B54] dark:text-[#B7C0CA] mb-1';
  const primaryBtnCls =
    'px-5 py-2 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white inline-flex items-center gap-2 transition-colors';

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-white dark:bg-[#111821] border border-[#C9D1CA] dark:border-[#293440] w-fit">
        {(
          [
            ['business', 'Business Profile'],
            ['invoice', 'Invoice Defaults'],
            ['upi', 'UPI Payments'],
            ['appearance', 'Appearance'],
            ['account', 'Account & Data'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors ${
              tab === id
                ? 'bg-[#5489AA] text-white'
                : 'text-[#515B54] dark:text-[#B7C0CA] hover:text-[#202722] dark:hover:text-[#F3F5F7]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'business' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSavingSection('business');
            try {
              await updateBusinessProfile({
                businessName: bizName,
                logoDataUrl: bizLogo,
                email: bizEmail,
                phone: bizPhone,
                address: bizAddress,
                website: bizWebsite,
                country: bizCountry,
                taxNumber: bizTax,
              });
            } finally {
              setSavingSection(null);
            }
          }}
          className={`${cardCls} space-y-5`}
        >
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-16 h-16 rounded-lg border border-[#C9D1CA] dark:border-[#293440] bg-[#F5F6F3] dark:bg-[#0D1218] flex items-center justify-center overflow-hidden">
              {uploadingLogo ? (
                <InlineSpinner className="w-5 h-5 text-[#5489AA]" />
              ) : bizLogo ? (
                <img
                  src={bizLogo}
                  alt="Business logo"
                  className="w-full h-full object-contain p-1"
                />
              ) : (
                <span className="text-xs text-[#707B73] dark:text-[#8793A1]">No logo</span>
              )}
            </div>
            <div className="space-y-1.5">
              <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] cursor-pointer hover:bg-[#E8ECE8] dark:hover:bg-[#17212C]">
                {uploadingLogo ? (
                  <InlineSpinner className="w-3.5 h-3.5 text-[#416F8D] dark:text-[#83B8D8]" />
                ) : (
                  <Upload className="w-3.5 h-3.5 text-[#416F8D] dark:text-[#83B8D8]" />
                )}
                {uploadingLogo ? 'Reading logo...' : 'Upload Logo (PNG/JPG)'}
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={handleLogoUpload}
                  className="hidden"
                />
              </label>
              {bizLogo && (
                <button
                  type="button"
                  onClick={() => setBizLogo('')}
                  className="block text-[11px] text-rose-500 hover:underline"
                >
                  Remove logo
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Business / Studio Name *</label>
              <input
                required
                value={bizName}
                onChange={(e) => setBizName(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Business Email</label>
              <input
                type="email"
                value={bizEmail}
                onChange={(e) => setBizEmail(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Phone</label>
              <input
                value={bizPhone}
                onChange={(e) => setBizPhone(e.target.value)}
                className={inputCls}
              />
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
            <div>
              <label className={labelCls}>Tax / VAT / GST ID</label>
              <input
                value={bizTax}
                onChange={(e) => setBizTax(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className={labelCls}>Business Address</label>
            <textarea
              rows={3}
              value={bizAddress}
              onChange={(e) => setBizAddress(e.target.value)}
              className={inputCls}
            />
          </div>

          <button
            type="submit"
            disabled={savingSection === 'business'}
            className={`${primaryBtnCls} disabled:opacity-60`}
          >
            {savingSection === 'business' ? <InlineSpinner className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            {savingSection === 'business' ? 'Saving...' : 'Save Business Profile'}
          </button>
        </form>
      )}

      {tab === 'invoice' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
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
            });
          }}
          className={`${cardCls} space-y-5`}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Invoice Prefix</label>
              <input
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                className={`${inputCls} font-mono-num`}
              />
            </div>
            <div>
              <label className={labelCls}>Next Invoice Number</label>
              <input
                type="number"
                min="1"
                value={nextNumber}
                onChange={(e) => setNextNumber(e.target.value)}
                className={`${inputCls} font-mono-num`}
              />
            </div>
            <div>
              <label className={labelCls}>Default Currency</label>
              <select
                value={defaultCurrency}
                onChange={(e) => setDefaultCurrency(e.target.value as CurrencyCode)}
                className={inputCls}
              >
                {CURRENCY_LIST.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>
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
              <label className={labelCls}>Default Payment Terms</label>
              <input
                value={paymentTerms}
                onChange={(e) => setPaymentTerms(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Payment Link</label>
              <input
                value={paymentLink}
                onChange={(e) => setPaymentLink(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          {/* Default Tax Options */}
          <div className="p-4 rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <span className="text-xs font-medium text-[#202722] dark:text-[#F3F5F7]">
                  Add tax to new invoices by default
                </span>
                <p className="text-[11px] text-[#707B73] dark:text-[#8793A1]">
                  Leave unchecked if you prefer tax-free freelance invoices unless toggled per invoice.
                </p>
              </div>
              <input
                type="checkbox"
                checked={defaultTaxEnabled}
                onChange={(e) => setDefaultTaxEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#5489AA] rounded cursor-pointer"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Default Tax Label</label>
                <input
                  value={defaultTaxLabel}
                  onChange={(e) => setDefaultTaxLabel(e.target.value)}
                  placeholder="GST / VAT / Tax"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Default Tax Rate (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={defaultTaxRate}
                  onChange={(e) => setDefaultTaxRate(e.target.value)}
                  className={`${inputCls} font-mono-num`}
                />
              </div>
              <div>
                <label className={labelCls}>Default Tax Mode</label>
                <select
                  value={taxMode}
                  onChange={(e) => setTaxMode(e.target.value as TaxMode)}
                  className={inputCls}
                >
                  <option value="exclusive">Tax Exclusive</option>
                  <option value="inclusive">Tax Inclusive</option>
                </select>
              </div>
            </div>
          </div>

          {/* Default Invoice Color Theme */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className={labelCls}>Default Invoice Color Theme</span>
                <p className="text-[11px] text-[#707B73] dark:text-[#8793A1]">
                  Active: <strong className="text-[#202722] dark:text-[#F3F5F7]">{defaultColorTheme.name}</strong>
                </p>
              </div>
              {hasCustomDefaultTheme && (
                <button
                  type="button"
                  onClick={() => {
                    setDefaultColorTheme(TEMPLATE_DEFAULT_THEMES[defaultTemplate]);
                    setHasCustomDefaultTheme(false);
                  }}
                  className="text-[11px] text-[#416F8D] dark:text-[#83B8D8] hover:underline inline-flex items-center gap-1"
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
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md border transition-colors ${
                      selected
                        ? 'border-[#5489AA] dark:border-[#83B8D8] bg-[#E1EDF4] dark:bg-[#203B50]'
                        : 'border-[#C9D1CA] dark:border-[#293440] bg-[#F5F6F3] dark:bg-[#0D1218]'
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
                className="w-7 h-7 p-0 border border-[#C9D1CA] dark:border-[#293440] rounded cursor-pointer bg-transparent"
              />
            </div>

            {(settings.customThemes?.length ?? 0) > 0 && (
              <div className="pt-2 space-y-2">
                <span className="block text-[11px] font-medium text-[#515B54] dark:text-[#B7C0CA]">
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
                        className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-xs ${
                          active
                            ? 'border-[#5489AA] dark:border-[#83B8D8] bg-[#E1EDF4] dark:bg-[#203B50]'
                            : 'border-[#C9D1CA] dark:border-[#293440] bg-[#F5F6F3] dark:bg-[#0D1218]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setDefaultColorTheme(saved.theme);
                            setHasCustomDefaultTheme(true);
                          }}
                          className="inline-flex items-center gap-1.5 text-[#202722] dark:text-[#F3F5F7]"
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
                          className="text-[#707B73] hover:text-rose-500"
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

          <button type="submit" className={primaryBtnCls}>
            <Save className="w-4 h-4" /> Save Invoice Defaults
          </button>
        </form>
      )}

      {tab === 'upi' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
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

            await updateSettings({
              upiEnabled,
              upiId: trimmedId,
              upiPayeeName: upiPayeeName.trim() || businessProfile.businessName,
              upiQrMode,
              upiStaticQrDataUrl,
              upiInstructions: upiInstructions.trim(),
            });
          }}
          className={`${cardCls} space-y-5`}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-[#202722] dark:text-[#F3F5F7] flex items-center gap-2">
                <QrCode className="w-4 h-4 text-[#416F8D] dark:text-[#83B8D8]" />
                UPI Payment & QR Code
              </h3>
              <p className="text-xs text-[#707B73] dark:text-[#8793A1] mt-1">
                Generate scannable UPI QR codes on invoices and PDFs. Disabled until you save your UPI details.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0">
              <input
                type="checkbox"
                aria-label="Enable UPI QR on new invoices"
                checked={upiEnabled}
                onChange={(e) => setUpiEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#5489AA] rounded cursor-pointer"
              />
              Enable UPI QR
            </label>
          </div>

          {upiError && (
            <div className="text-xs bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 rounded-md p-3">
              {upiError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="settings-upi-id" className={labelCls}>
                UPI ID (VPA)
              </label>
              <input
                id="settings-upi-id"
                value={upiId}
                onChange={(e) => {
                  setUpiId(e.target.value);
                  setUpiError('');
                }}
                placeholder="e.g. aarav@okicici"
                className={`${inputCls} font-mono-num`}
              />
              {upiId.trim() && (
                <p
                  className={`text-[11px] mt-1 flex items-center gap-1 ${
                    upiIdIsValid
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {upiIdIsValid ? (
                    <>
                      <CheckCircle2 className="w-3 h-3" /> Valid UPI ID format
                    </>
                  ) : (
                    'Invalid UPI ID format (expected handle@bank)'
                  )}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="settings-upi-payee" className={labelCls}>
                Payee Name
              </label>
              <input
                id="settings-upi-payee"
                value={upiPayeeName}
                onChange={(e) => setUpiPayeeName(e.target.value)}
                placeholder={businessProfile.businessName}
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label htmlFor="settings-upi-instructions" className={labelCls}>
              Optional UPI Payment Instructions
            </label>
            <input
              id="settings-upi-instructions"
              value={upiInstructions}
              onChange={(e) => setUpiInstructions(e.target.value)}
              placeholder="e.g. Scan using GPay, PhonePe, or Paytm and share UTR reference"
              className={inputCls}
            />
          </div>

          <div className="space-y-2">
            <span className={labelCls}>QR Code Mode</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setUpiQrMode('dynamic')}
                className={`p-3.5 rounded-md border text-left transition-colors ${
                  upiQrMode === 'dynamic'
                    ? 'border-[#5489AA] dark:border-[#83B8D8] bg-[#D5E5EF] dark:bg-[#203B50]'
                    : 'border-[#C9D1CA] dark:border-[#293440] bg-[#F5F6F3] dark:bg-[#0D1218]'
                }`}
              >
                <p className="text-xs font-semibold text-[#202722] dark:text-[#F3F5F7]">
                  Dynamic QR (Recommended)
                </p>
                <p className="text-[11px] text-[#515B54] dark:text-[#B7C0CA] mt-1">
                  Auto-encodes the exact unpaid invoice balance and invoice number into each QR code.
                </p>
              </button>
              <button
                type="button"
                onClick={() => setUpiQrMode('static')}
                className={`p-3.5 rounded-md border text-left transition-colors ${
                  upiQrMode === 'static'
                    ? 'border-[#5489AA] dark:border-[#83B8D8] bg-[#D5E5EF] dark:bg-[#203B50]'
                    : 'border-[#C9D1CA] dark:border-[#293440] bg-[#F5F6F3] dark:bg-[#0D1218]'
                }`}
              >
                <p className="text-xs font-semibold text-[#202722] dark:text-[#F3F5F7]">
                  Static QR Image
                </p>
                <p className="text-[11px] text-[#515B54] dark:text-[#B7C0CA] mt-1">
                  Upload your fixed UPI QR screenshot from GPay, PhonePe, or Paytm.
                </p>
              </button>
            </div>
          </div>

          {upiQrMode === 'static' && (
            <div className="p-4 rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440] flex flex-wrap items-center gap-4">
              <div className="w-20 h-20 rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white flex items-center justify-center overflow-hidden">
                {uploadingQr ? (
                  <InlineSpinner className="w-5 h-5 text-[#5489AA]" />
                ) : upiStaticQrDataUrl ? (
                  <img
                    src={upiStaticQrDataUrl}
                    alt="Static UPI QR"
                    className="w-full h-full object-contain p-1"
                  />
                ) : (
                  <QrCode className="w-6 h-6 text-[#707B73]" />
                )}
              </div>
              <div className="space-y-1.5">
                <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] bg-white dark:bg-[#17212C] cursor-pointer hover:bg-[#E8ECE8] dark:hover:bg-[#1F2C3B]">
                  {uploadingQr ? (
                    <InlineSpinner className="w-3.5 h-3.5 text-[#416F8D] dark:text-[#83B8D8]" />
                  ) : (
                    <Upload className="w-3.5 h-3.5 text-[#416F8D] dark:text-[#83B8D8]" />
                  )}
                  {uploadingQr ? 'Reading QR...' : 'Upload Static QR (PNG/JPG)'}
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
                    className="block text-[11px] text-rose-500 hover:underline"
                  >
                    Remove QR image
                  </button>
                )}
              </div>
            </div>
          )}

          {upiQrMode === 'dynamic' && sampleUpiUri && (
            <div className="p-3 rounded-md bg-[#F5F6F3] dark:bg-[#0D1218] border border-[#C9D1CA] dark:border-[#293440]">
              <p className="text-[11px] font-medium text-[#707B73] dark:text-[#8793A1]">
                Sample UPI Payload (₹1,000.00):
              </p>
              <p className="font-mono-num text-[11px] text-[#202722] dark:text-[#F3F5F7] break-all mt-1">
                {sampleUpiUri}
              </p>
            </div>
          )}

          <button type="submit" className={primaryBtnCls}>
            <Save className="w-4 h-4" /> Save UPI Settings
          </button>
        </form>
      )}

      {tab === 'appearance' && (
        <div className={`${cardCls} space-y-4`}>
          <h3 className="text-base font-semibold text-[#202722] dark:text-[#F3F5F7]">
            Application Theme
          </h3>
          <p className="text-xs text-[#515B54] dark:text-[#B7C0CA]">
            Switch between crisp Light Mode and Midnight Dark Mode across the workspace. Invoice sheets always keep white paper formatting.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void updateSettings({ theme: 'light' })}
              className={`px-4 py-3 rounded-lg border text-xs font-medium inline-flex items-center gap-2 transition-colors ${
                settings.theme === 'light'
                  ? 'border-[#5489AA] bg-[#D5E5EF] text-[#202722]'
                  : 'border-[#C9D1CA] dark:border-[#293440] text-[#515B54] dark:text-[#B7C0CA]'
              }`}
            >
              <Sun className="w-4 h-4 text-[#416F8D]" /> Light Mode
            </button>
            <button
              type="button"
              onClick={() => void updateSettings({ theme: 'dark' })}
              className={`px-4 py-3 rounded-lg border text-xs font-medium inline-flex items-center gap-2 transition-colors ${
                settings.theme === 'dark'
                  ? 'border-[#83B8D8] bg-[#203B50] text-[#F3F5F7]'
                  : 'border-[#C9D1CA] dark:border-[#293440] text-[#515B54] dark:text-[#B7C0CA]'
              }`}
            >
              <Moon className="w-4 h-4 text-[#83B8D8]" /> Midnight Dark
            </button>
          </div>
        </div>
      )}

      {tab === 'account' && (
        <div className="space-y-6">
          <div className={`${cardCls} space-y-4`}>
            <h3 className="text-base font-semibold text-[#202722] dark:text-[#F3F5F7]">
              Account Profile
            </h3>
            <p className="text-xs text-[#515B54] dark:text-[#B7C0CA]">
              Signed in via{' '}
              {authMode === 'firebase'
                ? 'Firebase Cloud Account'
                : 'Interactive Local Workspace'}{' '}
              ({activeUserEmail})
            </p>
            {authMode === 'firebase' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="space-y-2">
                  <label className={labelCls}>Display Name</label>
                  <div className="flex gap-2">
                    <input
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className={inputCls}
                    />
                    <button
                      type="button"
                      onClick={() => void updateUserDisplayName(displayName)}
                      className="px-3 py-2 text-xs font-medium rounded-md bg-[#5489AA] hover:bg-[#416F8D] text-white"
                    >
                      Save
                    </button>
                  </div>
                </div>
                <div className="space-y-2">
                  <label className={labelCls}>New Password</label>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      className={inputCls}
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
                      className="px-3 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440]"
                    >
                      Update
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className={`${cardCls} space-y-4`}>
            <h3 className="text-base font-semibold text-[#202722] dark:text-[#F3F5F7]">
              Data Backup & Workspace Actions
            </h3>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleBackupJson}
                className="px-4 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] inline-flex items-center gap-2"
              >
                <Download className="w-3.5 h-3.5 text-[#416F8D] dark:text-[#83B8D8]" />{' '}
                Download JSON Backup
              </button>
              {authMode === 'firebase' ? (
                <button
                  type="button"
                  onClick={() => void loadSampleDataIntoFirebase()}
                  className="px-4 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] inline-flex items-center gap-2"
                >
                  <Database className="w-3.5 h-3.5 text-[#416F8D] dark:text-[#83B8D8]" />{' '}
                  Load Starter Studio Data
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void resetSandboxData()}
                  className="px-4 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] inline-flex items-center gap-2"
                >
                  <Database className="w-3.5 h-3.5 text-[#416F8D] dark:text-[#83B8D8]" />{' '}
                  Reset Sandbox Data
                </button>
              )}
              <button
                type="button"
                onClick={() => void logout()}
                className="px-4 py-2 text-xs font-medium rounded-md border border-[#C9D1CA] dark:border-[#293440] hover:bg-[#E8ECE8] dark:hover:bg-[#17212C] inline-flex items-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteAcc(true)}
                className="px-4 py-2 text-xs font-medium rounded-md border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-2"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete Account
              </button>
            </div>
          </div>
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
