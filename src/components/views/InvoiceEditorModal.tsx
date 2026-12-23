import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  Download,
  Palette,
  Plus,
  Printer,
  RotateCcw,
  Save,
  ScanLine,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { CURRENCY_LIST, formatMoney } from '../../lib/currencies';
import {
  convertMoney,
  fetchExchangeRates,
  formatRateAttribution,
  type ExchangeRatesResponse,
} from '../../lib/exchangeRates';
import { generateId } from '../../lib/ids';
import {
  addLocalDaysIso,
  calculateInvoiceTotals,
  calculateLineItem,
  computeNextAvailableDocNumber,
  isInvoiceTaxEnabled,
  isQuoteDocument,
  toLocalIsoDate,
} from '../../lib/finance';
import { extractReadableError } from '../../lib/firebase';
import {
  INVOICE_THEME_PRESETS,
  TEMPLATE_DEFAULT_THEMES,
  buildThemeFromPrimary,
  cleanColorThemeForStorage,
  getContrastTextHex,
  isDefaultThemeForTemplate,
  mixWithWhite,
  normalizeHexColor,
  normalizeTemplateId,
  resolveInvoiceTheme,
} from '../../lib/invoiceColors';
import { generateInvoicePdf } from '../../lib/pdfGenerator';
import {
  CLIENT_SALUTATIONS,
  DEFAULT_CLIENT_SALUTATION,
  extractLeadingSalutation,
  formatClientPrimaryLabel,
  formatClientSelectLabel,
  normalizeSalutation,
} from '../../lib/salutation';
import { validateUpiId } from '../../lib/upi';
import { type OcrReviewedDraft } from '../invoices/DocumentScannerModal';
import { InvoiceTemplateRenderer, TEMPLATE_CATALOG } from '../invoices/InvoiceTemplateRenderer';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, ModalPortal } from '../ui/SharedUi';
import type {
  Client,
  ClientSalutation,
  CurrencyCode,
  DiscountType,
  DocumentType,
  Invoice,
  InvoiceColorTheme,
  InvoiceCustomField,
  InvoiceItem,
  InvoiceStatus,
  InvoiceTemplateId,
  TaxMode,
  UpiSnapshot,
} from '../../types/models';

interface Props {
  open: boolean;
  editingInvoice?: Invoice | null;
  initialDocumentType?: DocumentType;
  prefillClientId?: string;
  ocrDraft?: OcrReviewedDraft | null;
  onClose: () => void;
  onSaved?: (inv: Invoice) => void;
}

export const InvoiceEditorModal: React.FC<Props> = ({
  open,
  editingInvoice,
  initialDocumentType = 'invoice',
  prefillClientId,
  ocrDraft,
  onClose,
  onSaved,
}) => {
  const {
    businessProfile,
    settings,
    clients,
    invoices,
    saveClient,
    saveInvoice,
    updateSettings,
    pushToast,
  } = useAppData();

  const matchedOcrClient = useMemo(() => {
    if (editingInvoice || !ocrDraft) return undefined;
    const emailQ = ocrDraft.clientEmail.trim().toLowerCase();
    const companyQ = ocrDraft.clientCompany.trim().toLowerCase();
    const nameQ = ocrDraft.clientName.trim().toLowerCase();
    return clients.find((c) => {
      if (emailQ && c.email && c.email.toLowerCase() === emailQ) return true;
      if (companyQ && c.company && c.company.toLowerCase() === companyQ) return true;
      if (nameQ && c.name && c.name.toLowerCase() === nameQ) return true;
      return false;
    });
  }, [editingInvoice, ocrDraft, clients]);

  const hasUnmatchedOcrClientInfo = Boolean(
    !editingInvoice &&
      ocrDraft &&
      !matchedOcrClient &&
      (ocrDraft.clientName.trim() || ocrDraft.clientCompany.trim() || ocrDraft.clientEmail.trim())
  );

  const initialClient = useMemo(() => {
    if (editingInvoice) {
      return clients.find((c) => c.id === editingInvoice.clientId);
    }
    if (ocrDraft) {
      return matchedOcrClient;
    }
    const firstActive = clients.find((c) => !c.archived) || clients[0];
    const cid = prefillClientId || firstActive?.id || '';
    return clients.find((c) => c.id === cid);
  }, [editingInvoice, ocrDraft, matchedOcrClient, prefillClientId, clients]);

  const [documentType, setDocumentType] = useState<DocumentType>(() => {
    if (editingInvoice) return isQuoteDocument(editingInvoice) ? 'quote' : 'invoice';
    if (ocrDraft) return ocrDraft.documentType;
    return initialDocumentType;
  });
  const isQuote = documentType === 'quote';
  const [numberTouched, setNumberTouched] = useState(
    Boolean(editingInvoice || ocrDraft?.invoiceNumber?.trim())
  );

  const getDefaultNumber = (docType: DocumentType) =>
    computeNextAvailableDocNumber(
      docType === 'quote' ? settings.quotePrefix || 'QT' : settings.invoicePrefix,
      docType === 'quote' ? settings.nextQuoteNumber ?? 1001 : settings.nextInvoiceNumber,
      invoices.map((i) => i.invoiceNumber),
      docType === 'quote' ? 'QT' : 'INV'
    ).number;

  const [invoiceNumber, setInvoiceNumber] = useState(
    () =>
      editingInvoice?.invoiceNumber ||
      ocrDraft?.invoiceNumber?.trim() ||
      getDefaultNumber(documentType)
  );
  const [templateId, setTemplateId] = useState<InvoiceTemplateId>(
    normalizeTemplateId(editingInvoice?.templateId || settings.defaultTemplate)
  );
  const [colorTheme, setColorTheme] = useState<InvoiceColorTheme>(() => {
    if (editingInvoice) {
      return resolveInvoiceTheme(
        editingInvoice.templateId,
        editingInvoice.colorTheme,
        editingInvoice.accentColor
      );
    }
    if (settings.defaultColorTheme?.primary) {
      return resolveInvoiceTheme(settings.defaultTemplate, settings.defaultColorTheme);
    }
    return resolveInvoiceTheme(
      settings.defaultTemplate,
      undefined,
      settings.defaultAccentColor
    );
  });
  const [hasCustomThemeOverride, setHasCustomThemeOverride] = useState<boolean>(() => {
    if (editingInvoice) {
      return !isDefaultThemeForTemplate(
        editingInvoice.templateId,
        editingInvoice.colorTheme,
        editingInvoice.accentColor
      );
    }
    return !isDefaultThemeForTemplate(
      settings.defaultTemplate,
      settings.defaultColorTheme,
      settings.defaultAccentColor
    );
  });
  const [showThemeStudio, setShowThemeStudio] = useState(false);
  const [customThemeName, setCustomThemeName] = useState('Studio Custom');
  const [savingTheme, setSavingTheme] = useState(false);
  const [status] = useState<InvoiceStatus>(editingInvoice?.status || 'Draft');
  const formScrollRef = useRef<HTMLDivElement>(null);
  const [clientId, setClientId] = useState(initialClient?.id || '');
  const [issueDate, setIssueDate] = useState(
    editingInvoice?.issueDate || ocrDraft?.issueDate || toLocalIsoDate()
  );
  const [dueDate, setDueDate] = useState(
    editingInvoice?.dueDate || ocrDraft?.dueDate || addLocalDaysIso(15)
  );
  const [currency, setCurrency] = useState<CurrencyCode>(
    editingInvoice?.currency || ocrDraft?.currency || settings.defaultCurrency
  );
  const [paymentTerms, setPaymentTerms] = useState(
    editingInvoice?.paymentTerms || ocrDraft?.paymentTerms || settings.defaultPaymentTerms
  );
  const [referenceNumber, setReferenceNumber] = useState(
    editingInvoice?.referenceNumber || ocrDraft?.referenceNumber || ''
  );

  // Optional Tax toggle (default OFF unless enabled on invoice or in settings)
  const [taxEnabled, setTaxEnabled] = useState<boolean>(() => {
    if (editingInvoice) return isInvoiceTaxEnabled(editingInvoice);
    if (ocrDraft) return Boolean(ocrDraft.taxEnabled);
    return Boolean(settings.defaultTaxEnabled);
  });
  const [taxLabel, setTaxLabel] = useState<string>(
    editingInvoice?.taxLabel || ocrDraft?.taxLabel || settings.defaultTaxLabel || 'GST'
  );
  const [taxMode, setTaxMode] = useState<TaxMode>(editingInvoice?.taxMode || settings.taxMode);
  const [invoiceTaxRate, setInvoiceTaxRate] = useState(() => {
    if (editingInvoice?.invoiceTaxRate !== undefined) return String(editingInvoice.invoiceTaxRate);
    if (ocrDraft) return String(ocrDraft.taxRate ?? (settings.defaultTaxRate || 18));
    return String(settings.defaultTaxRate || 18);
  });

  const [discountType, setDiscountType] = useState<DiscountType>(
    editingInvoice?.discountType || ocrDraft?.discountType || 'percentage'
  );
  const [discountValue, setDiscountValue] = useState(
    String(editingInvoice?.discountValue ?? ocrDraft?.discountValue ?? 0)
  );
  const [additionalCharges, setAdditionalCharges] = useState(
    String(editingInvoice?.additionalCharges ?? ocrDraft?.additionalCharges ?? 0)
  );

  // Essential business & client fields + Additional Details
  const [bizName, setBizName] = useState(
    editingInvoice?.businessSnapshot.businessName || businessProfile.businessName
  );
  const [bizEmail, setBizEmail] = useState(
    editingInvoice?.businessSnapshot.email || businessProfile.email || ''
  );
  const [bizAddress, setBizAddress] = useState(
    editingInvoice?.businessSnapshot.address || businessProfile.address || ''
  );
  const [bizTax, setBizTax] = useState(
    editingInvoice?.businessSnapshot.taxNumber || businessProfile.taxNumber || ''
  );
  const [clientAddressOverride, setClientAddressOverride] = useState(
    editingInvoice?.clientSnapshot.billingAddress ||
      ocrDraft?.clientAddress ||
      initialClient?.billingAddress ||
      ''
  );

  const [paymentInstructions, setPaymentInstructions] = useState(
    editingInvoice?.paymentInstructions ||
      [
        settings.defaultPaymentInstructions,
        settings.bankDetails,
        settings.paymentLink ? `Pay Online: ${settings.paymentLink}` : '',
      ]
        .filter(Boolean)
        .join('\n')
  );
  const [notes, setNotes] = useState(
    editingInvoice?.notes || ocrDraft?.notes || settings.defaultNotes
  );
  const [terms, setTerms] = useState(
    editingInvoice?.terms || 'Payment is due by the specified due date.'
  );
  const [signatureName, setSignatureName] = useState(
    editingInvoice?.signatureName || businessProfile.businessName
  );
  const [customFields, setCustomFields] = useState<InvoiceCustomField[]>(
    () => editingInvoice?.customFields?.map((cf) => ({ ...cf })) ?? []
  );

  // UPI QR state
  const settingsHasUpi = Boolean(
    validateUpiId(settings.upiId) ||
      (settings.upiQrMode === 'static' && settings.upiStaticQrDataUrl)
  );
  const [includeUpiQr, setIncludeUpiQr] = useState<boolean>(() => {
    if (editingInvoice?.upiSnapshot) return Boolean(editingInvoice.upiSnapshot.enabled);
    return Boolean(settings.upiEnabled && settingsHasUpi);
  });

  // Inline Quick Client Create
  const [justCreatedClient, setJustCreatedClient] = useState<Client | null>(null);
  const [newClientOpen, setNewClientOpen] = useState(hasUnmatchedOcrClientInfo);
  const [newClientSalutation, setNewClientSalutation] = useState<ClientSalutation>(() =>
    hasUnmatchedOcrClientInfo
      ? extractLeadingSalutation(ocrDraft?.clientName || '') ?? DEFAULT_CLIENT_SALUTATION
      : DEFAULT_CLIENT_SALUTATION
  );
  const [newClientName, setNewClientName] = useState(
    hasUnmatchedOcrClientInfo
      ? ocrDraft?.clientName || ocrDraft?.clientCompany || ''
      : ''
  );
  const [newClientCompany, setNewClientCompany] = useState(
    hasUnmatchedOcrClientInfo ? ocrDraft?.clientCompany || '' : ''
  );
  const [newClientEmail, setNewClientEmail] = useState(
    hasUnmatchedOcrClientInfo ? ocrDraft?.clientEmail || '' : ''
  );
  const [newClientAddress, setNewClientAddress] = useState(
    hasUnmatchedOcrClientInfo ? ocrDraft?.clientAddress || '' : ''
  );
  const [creatingClient, setCreatingClient] = useState(false);

  // Accordion for secondary fields (collapsed by default)
  const [showAdditional, setShowAdditional] = useState(Boolean(ocrDraft?.referenceNumber));

  const [items, setItems] = useState<Omit<InvoiceItem, 'ownerId' | 'invoiceId'>[]>(() => {
    if (editingInvoice?.items && editingInvoice.items.length > 0) {
      return editingInvoice.items.map((it) => ({ ...it }));
    }
    if (ocrDraft?.items && ocrDraft.items.length > 0) {
      return ocrDraft.items.map((it, idx) => ({
        id: it.id || generateId('item'),
        sortOrder: idx,
        description: it.description,
        quantity: it.quantity || 1,
        unit: it.unit || 'Item',
        unitPrice: it.unitPrice || 0,
        discountType: 'fixed',
        discountValue: 0,
        taxRate: ocrDraft.taxEnabled ? Number(it.taxRate ?? ocrDraft.taxRate ?? 0) : 0,
        lineTotal: (it.quantity || 1) * (it.unitPrice || 0),
      }));
    }
    return [
      {
        id: generateId('item'),
        sortOrder: 0,
        description: '',
        quantity: 1,
        unit: 'Item',
        unitPrice: 0,
        discountType: 'fixed',
        discountValue: 0,
        taxRate: settings.defaultTaxEnabled ? settings.defaultTaxRate : 0,
        lineTotal: 0,
      },
    ];
  });

  const [saving, setSaving] = useState(false);
  const saveInFlightRef = useRef(false);
  const quickCreateInFlightRef = useRef(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [error, setError] = useState('');
  const [mobileTab, setMobileTab] = useState<'edit' | 'preview'>('edit');
  const [fxRates, setFxRates] = useState<ExchangeRatesResponse | null>(null);

  useEffect(() => {
    if (!open || currency === settings.defaultCurrency) {
      setFxRates(null);
      return;
    }
    let cancelled = false;
    void fetchExchangeRates(currency)
      .then((payload) => {
        if (!cancelled) setFxRates(payload);
      })
      .catch(() => {
        if (!cancelled) setFxRates(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, currency, settings.defaultCurrency]);

  useEffect(() => {
    if (open && !editingInvoice && !ocrDraft && !clientId && initialClient?.id) {
      setClientId(initialClient.id);
      if (!clientAddressOverride && initialClient.billingAddress) {
        setClientAddressOverride(initialClient.billingAddress);
      }
    }
  }, [open, editingInvoice, ocrDraft, clientId, initialClient, clientAddressOverride]);

  const selectableClients = useMemo(() => {
    const active = clients.filter((c) => !c.archived || c.id === clientId);
    if (justCreatedClient && !active.some((c) => c.id === justCreatedClient.id)) {
      return [justCreatedClient, ...active];
    }
    return active;
  }, [clients, clientId, justCreatedClient]);

  const selectedClient =
    selectableClients.find((c) => c.id === clientId) ||
    clients.find((c) => c.id === clientId) ||
    (justCreatedClient?.id === clientId ? justCreatedClient : undefined);

  const effectiveTaxRate = taxEnabled ? Number(invoiceTaxRate) || 0 : 0;

  const liveTotals = useMemo(
    () =>
      calculateInvoiceTotals({
        items,
        currency,
        taxEnabled,
        taxMode,
        discountType,
        discountValue: Number(discountValue) || 0,
        invoiceTaxRate: effectiveTaxRate,
        additionalCharges: Number(additionalCharges) || 0,
        amountPaid: isQuote ? 0 : (editingInvoice?.amountPaid ?? 0),
      }),
    [
      items,
      currency,
      taxEnabled,
      taxMode,
      discountType,
      discountValue,
      effectiveTaxRate,
      additionalCharges,
      editingInvoice,
      isQuote,
    ]
  );

  const resolvedUpiSnapshot: UpiSnapshot | undefined = useMemo(() => {
    const base = editingInvoice?.upiSnapshot;
    const upiId = (base?.upiId || settings.upiId || '').trim();
    const qrMode = base?.qrMode || settings.upiQrMode || 'dynamic';
    const staticQrDataUrl = base?.staticQrDataUrl || settings.upiStaticQrDataUrl || '';
    const payeeName =
      base?.payeeName || settings.upiPayeeName || bizName || businessProfile.businessName;
    const instructions = (
      base?.instructions !== undefined ? base.instructions : settings.upiInstructions || ''
    ).trim();

    if (!includeUpiQr || (!upiId && !staticQrDataUrl)) {
      return undefined;
    }

    return {
      enabled: true,
      upiId,
      payeeName,
      qrMode,
      ...(staticQrDataUrl ? { staticQrDataUrl } : {}),
      ...(instructions ? { instructions } : {}),
    };
  }, [editingInvoice, settings, bizName, businessProfile.businessName, includeUpiQr]);

  const previewInvoice: Invoice = useMemo(() => {
    const usingEditedOriginalClient =
      editingInvoice && clientId === editingInvoice.clientId;

    return {
      id: editingInvoice?.id || 'preview',
      ownerId: 'preview',
      clientId: clientId || 'preview_client',
      documentType,
      invoiceNumber: invoiceNumber || (isQuote ? 'QT-1001' : 'INV-0001'),
      templateId,
      accentColor: colorTheme.primary,
      colorTheme,
      status,
      issueDate,
      dueDate,
      currency,
      paymentTerms,
      referenceNumber,
      taxEnabled,
      taxLabel: taxEnabled ? taxLabel.trim() || 'Tax' : '',
      taxMode,
      discountType,
      discountValue: Number(discountValue) || 0,
      invoiceTaxRate: effectiveTaxRate,
      additionalCharges: Number(additionalCharges) || 0,
      subtotal: liveTotals.subtotal,
      totalDiscounts: liveTotals.totalDiscounts,
      totalTaxes: liveTotals.totalTaxes,
      grandTotal: liveTotals.grandTotal,
      amountPaid: isQuote ? 0 : liveTotals.amountPaid,
      outstandingBalance: isQuote ? liveTotals.grandTotal : liveTotals.outstandingBalance,
      paymentInstructions,
      notes,
      terms,
      signatureName,
      customFields: customFields.filter((cf) => cf.label.trim() || cf.value.trim()),
      upiSnapshot: isQuote ? undefined : resolvedUpiSnapshot,
      businessSnapshot: {
        businessName: bizName || businessProfile.businessName,
        logoDataUrl:
          editingInvoice?.businessSnapshot.logoDataUrl || businessProfile.logoDataUrl,
        email: bizEmail,
        phone: businessProfile.phone,
        address: bizAddress,
        website: businessProfile.website,
        country: businessProfile.country,
        taxNumber: bizTax,
      },
      clientSnapshot: usingEditedOriginalClient
        ? {
            ...editingInvoice.clientSnapshot,
            salutation: normalizeSalutation(editingInvoice.clientSnapshot.salutation),
            billingAddress: clientAddressOverride,
          }
        : {
            salutation: normalizeSalutation(selectedClient?.salutation),
            name: selectedClient?.name || 'Client Contact',
            company: selectedClient?.company || '',
            email: selectedClient?.email || '',
            phone: selectedClient?.phone || '',
            billingAddress: clientAddressOverride || selectedClient?.billingAddress || '',
            country: selectedClient?.country || '',
            taxNumber: selectedClient?.taxNumber || '',
          },
      items: items.map((it, idx) => ({
        ...it,
        ownerId: 'preview',
        invoiceId: 'preview',
        sortOrder: idx,
        taxRate: taxEnabled ? it.taxRate : 0,
        lineTotal: calculateLineItem(
          it,
          currency,
          effectiveTaxRate,
          taxMode,
          taxEnabled
        ).lineTotal,
      })),
    };
  }, [
    editingInvoice,
    clientId,
    documentType,
    isQuote,
    invoiceNumber,
    templateId,
    colorTheme,
    status,
    issueDate,
    dueDate,
    currency,
    paymentTerms,
    referenceNumber,
    taxEnabled,
    taxLabel,
    taxMode,
    discountType,
    discountValue,
    effectiveTaxRate,
    additionalCharges,
    liveTotals,
    paymentInstructions,
    notes,
    terms,
    signatureName,
    customFields,
    resolvedUpiSnapshot,
    bizName,
    bizEmail,
    bizAddress,
    bizTax,
    clientAddressOverride,
    businessProfile,
    selectedClient,
    items,
  ]);

  if (!open) return null;

  const safeTemplateId = normalizeTemplateId(templateId);
  const templateDefaultTheme = TEMPLATE_DEFAULT_THEMES[safeTemplateId];
  const isDefaultThemeActive =
    colorTheme.primary === templateDefaultTheme.primary &&
    colorTheme.tableHeader === templateDefaultTheme.tableHeader &&
    colorTheme.totalHighlight === templateDefaultTheme.totalHighlight &&
    colorTheme.lightBg === templateDefaultTheme.lightBg;

  const handlePrimaryColorPick = (hex: string) => {
    const clean = normalizeHexColor(hex, colorTheme.primary);
    setColorTheme(buildThemeFromPrimary(clean, customThemeName || 'Custom Theme'));
    setHasCustomThemeOverride(true);
  };

  const handleTokenColorPick = (
    token: 'secondary' | 'lightBg' | 'tableHeader' | 'totalHighlight',
    hex: string
  ) => {
    const clean = normalizeHexColor(hex, colorTheme[token]);
    const patch: Partial<InvoiceColorTheme> = {
      ...colorTheme,
      presetId: undefined,
      name: customThemeName.trim() || 'Custom Theme',
      [token]: clean,
    };
    if (token === 'lightBg') {
      patch.surface = mixWithWhite(clean, 0.5);
    }
    if (token === 'totalHighlight') {
      patch.darkPrimary = clean;
      patch.textInverse = getContrastTextHex(clean);
    }
    setColorTheme(buildThemeFromPrimary(colorTheme.primary, patch.name, patch));
    setHasCustomThemeOverride(true);
  };

  const handleSaveCustomTheme = async () => {
    const existing = settings.customThemes ?? [];
    if (existing.length >= 12) {
      pushToast({
        title: 'Custom theme limit reached',
        description: 'Delete one saved theme in Settings → Invoice Defaults first (max 12).',
        variant: 'error',
      });
      return;
    }
    const cleanTheme = cleanColorThemeForStorage({
      ...colorTheme,
      presetId: undefined,
      name: customThemeName.trim() || 'Custom Theme',
    });
    if (!cleanTheme) return;
    setSavingTheme(true);
    try {
      const next = [...existing, { id: generateId('thm'), theme: cleanTheme }];
      await updateSettings({ customThemes: next });
      setColorTheme(cleanTheme);
      setHasCustomThemeOverride(true);
    } catch (err) {
      pushToast({
        title: 'Unable to save custom theme',
        description: extractReadableError(err, 'Could not persist custom theme.'),
        variant: 'error',
      });
    } finally {
      setSavingTheme(false);
    }
  };

  const handleResetTheme = () => {
    setColorTheme(TEMPLATE_DEFAULT_THEMES[normalizeTemplateId(templateId)]);
    setHasCustomThemeOverride(false);
  };

  const handleSelectClient = (nextId: string) => {
    setClientId(nextId);
    const found =
      clients.find((c) => c.id === nextId) ||
      (justCreatedClient?.id === nextId ? justCreatedClient : undefined);
    setClientAddressOverride(found?.billingAddress || '');
  };

  const handleQuickCreateClient = async () => {
    if (creatingClient || quickCreateInFlightRef.current) return;
    const trimmedName = newClientName.trim();
    const trimmedCompany = newClientCompany.trim();
    const trimmedEmail = newClientEmail.trim();
    if (!trimmedName) {
      setError('New client contact name is required.');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('New client email address is invalid.');
      return;
    }
    const existingMatch = clients.find((c) => {
      if (trimmedEmail && (c.email || '').trim().toLowerCase() === trimmedEmail.toLowerCase()) {
        return true;
      }
      return (
        `${(c.company || '').trim().toLowerCase()}::${c.name.trim().toLowerCase()}` ===
        `${trimmedCompany.toLowerCase()}::${trimmedName.toLowerCase()}`
      );
    });
    if (existingMatch) {
      setClientId(existingMatch.id);
      setClientAddressOverride(existingMatch.billingAddress || '');
      setNewClientOpen(false);
      setError('');
      pushToast({
        title: 'Existing client selected',
        description: `Matched "${formatClientPrimaryLabel(existingMatch)}" without creating a duplicate.`,
        variant: 'info',
      });
      return;
    }
    setError('');
    quickCreateInFlightRef.current = true;
    setCreatingClient(true);
    try {
      const created = await saveClient({
        salutation: normalizeSalutation(newClientSalutation),
        name: trimmedName,
        company: trimmedCompany,
        email: trimmedEmail,
        billingAddress: newClientAddress.trim(),
        country: businessProfile.country || '',
        archived: false,
      });
      setJustCreatedClient(created);
      setClientId(created.id);
      setClientAddressOverride(created.billingAddress || '');
      setNewClientSalutation(DEFAULT_CLIENT_SALUTATION);
      setNewClientName('');
      setNewClientCompany('');
      setNewClientEmail('');
      setNewClientAddress('');
      setNewClientOpen(false);
    } catch (err) {
      setError(extractReadableError(err, 'Unable to create client.'));
    } finally {
      quickCreateInFlightRef.current = false;
      setCreatingClient(false);
    }
  };

  const addItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: generateId('item'),
        sortOrder: prev.length,
        description: '',
        quantity: 1,
        unit: 'Item',
        unitPrice: 0,
        discountType: 'fixed',
        discountValue: 0,
        taxRate: taxEnabled ? Number(invoiceTaxRate) || 0 : 0,
        lineTotal: 0,
      },
    ]);
  };

  const updateItem = (
    idx: number,
    patch: Partial<Omit<InvoiceItem, 'ownerId' | 'invoiceId'>>
  ) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const moveItem = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= items.length) return;
    setItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const removeItem = (idx: number) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const addCustomField = () => {
    setCustomFields((prev) => {
      if (prev.length >= 10) return prev;
      return [...prev, { id: generateId('cf'), label: '', value: '' }];
    });
  };

  const handleDownloadPdf = async () => {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      await generateInvoicePdf(previewInvoice, previewInvoice.items);
    } catch (err) {
      pushToast({
        title: 'Unable to export PDF',
        description: extractReadableError(err, 'Unexpected PDF error.'),
        variant: 'error',
      });
    } finally {
      setPdfBusy(false);
    }
  };

  const handleDocumentTypeSwitch = (nextType: DocumentType) => {
    setDocumentType(nextType);
    if (!editingInvoice && !numberTouched) {
      setInvoiceNumber(getDefaultNumber(nextType));
    }
  };

  const showValidationError = (message: string) => {
    setError(message);
    setMobileTab('edit');
    requestAnimationFrame(() => {
      formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };

  const handlePersist = async (targetStatus: InvoiceStatus) => {
    if (saving || saveInFlightRef.current) return;
    setError('');
    if (!clientId || !selectedClient) {
      showValidationError('Please select or create an active client.');
      return;
    }
    if (!invoiceNumber.trim()) {
      showValidationError(isQuote ? 'Quote number is required.' : 'Invoice number is required.');
      return;
    }
    if (issueDate && dueDate && dueDate < issueDate) {
      showValidationError(
        isQuote
          ? 'Valid-until date cannot be earlier than the issue date.'
          : 'Due date cannot be earlier than the issue date.'
      );
      return;
    }
    if (items.some((it) => !it.description.trim())) {
      showValidationError('All line items must have a description.');
      return;
    }
    if (items.some((it) => !(Number(it.quantity) > 0))) {
      showValidationError('All line item quantities must be greater than zero.');
      return;
    }
    if (
      items.some(
        (it) =>
          Number(it.unitPrice) < 0 ||
          Number(it.discountValue ?? 0) < 0 ||
          Number(it.taxRate ?? 0) < 0
      )
    ) {
      showValidationError('Line item prices, discounts, and tax rates cannot be negative.');
      return;
    }
    if (items.some((it) => Number(it.taxRate ?? 0) > 100)) {
      showValidationError('Line item tax rates cannot exceed 100%.');
      return;
    }
    if (taxEnabled && (Number(invoiceTaxRate) < 0 || Number(invoiceTaxRate) > 100)) {
      showValidationError('Tax rate must be between 0% and 100%.');
      return;
    }
    if (Number(discountValue) < 0 || Number(additionalCharges) < 0) {
      showValidationError('Discount and additional charges cannot be negative.');
      return;
    }
    if (discountType === 'percentage' && Number(discountValue) > 100) {
      showValidationError('Percentage discount cannot exceed 100%.');
      return;
    }
    if (
      items.some((it) => {
        const dv = Number(it.discountValue ?? 0);
        if (it.discountType === 'percentage') return dv > 100;
        return dv > (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0) + 0.009;
      })
    ) {
      showValidationError(
        'Each line item discount cannot exceed 100% (or the line subtotal for fixed discounts).'
      );
      return;
    }
    if (
      editingInvoice &&
      !isQuote &&
      editingInvoice.amountPaid > 0 &&
      liveTotals.grandTotal + 0.009 < editingInvoice.amountPaid
    ) {
      showValidationError(
        `Invoice total (${formatMoney(liveTotals.grandTotal, currency)}) cannot be less than the amount already paid (${formatMoney(editingInvoice.amountPaid, currency)}).`
      );
      return;
    }
    saveInFlightRef.current = true;
    setSaving(true);
    try {
      const saved = await saveInvoice(
        {
          ...previewInvoice,
          id: editingInvoice?.id,
          documentType,
          status: targetStatus,
        },
        previewInvoice.items ?? []
      );
      onSaved?.(saved);
      onClose();
    } catch (err) {
      showValidationError(
        extractReadableError(err, `Failed to save ${isQuote ? 'quote' : 'invoice'}.`)
      );
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  };

  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const currentDraftSignature = useMemo(
    () =>
      JSON.stringify({
        documentType,
        invoiceNumber,
        clientId,
        issueDate,
        dueDate,
        currency,
        paymentTerms,
        referenceNumber,
        taxEnabled,
        taxLabel,
        taxMode,
        invoiceTaxRate,
        discountType,
        discountValue,
        additionalCharges,
        paymentInstructions,
        notes,
        terms,
        signatureName,
        includeUpiQr,
        templateId,
        colorTheme: {
          p: colorTheme.primary,
          s: colorTheme.secondary,
          l: colorTheme.lightBg,
          th: colorTheme.tableHeader,
          tot: colorTheme.totalHighlight,
          n: colorTheme.name,
        },
        bizName,
        bizEmail,
        bizAddress,
        bizTax,
        clientAddressOverride,
        customFields: customFields.map((c) => ({ l: c.label, v: c.value })),
        items: items.map((it) => ({
          d: it.description,
          q: it.quantity,
          u: it.unit,
          p: it.unitPrice,
          dt: it.discountType,
          dv: it.discountValue,
          t: it.taxRate,
        })),
      }),
    [
      documentType,
      invoiceNumber,
      clientId,
      issueDate,
      dueDate,
      currency,
      paymentTerms,
      referenceNumber,
      taxEnabled,
      taxLabel,
      taxMode,
      invoiceTaxRate,
      discountType,
      discountValue,
      additionalCharges,
      paymentInstructions,
      notes,
      terms,
      signatureName,
      includeUpiQr,
      templateId,
      colorTheme,
      bizName,
      bizEmail,
      bizAddress,
      bizTax,
      clientAddressOverride,
      customFields,
      items,
    ]
  );
  const initialDraftSignatureRef = useRef<string | null>(null);
  if (initialDraftSignatureRef.current === null) {
    initialDraftSignatureRef.current = currentDraftSignature;
  }
  const isDirty = currentDraftSignature !== initialDraftSignatureRef.current;

  const requestClose = () => {
    if (saving || creatingClient) return;
    if (isDirty) {
      setConfirmDiscardOpen(true);
    } else {
      onClose();
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDiscardOpen) return;
        e.stopPropagation();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const inputCls =
    'w-full px-3.5 py-2 text-sm rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors';
  const labelCls = 'block text-xs font-medium text-[var(--mute)] mb-1.5';
  const hasUpiConfigured = settingsHasUpi || Boolean(editingInvoice?.upiSnapshot?.upiId);

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 bg-[var(--bg)] text-[var(--ink)] flex flex-col overflow-hidden print-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label={isQuote ? 'Quote Editor' : 'Invoice Editor'}
      >
      {/* Top Bar */}
      <div className="no-print px-3.5 sm:px-6 py-2.5 sm:py-3.5 bg-[var(--card)] border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 sm:flex-initial">
          <button
            type="button"
            aria-label="Close document editor"
            onClick={requestClose}
            className="w-10 h-10 sm:w-8 sm:h-8 grid place-items-center rounded-full text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-semibold tracking-[-0.015em] text-[var(--ink)] truncate">
              {editingInvoice
                ? `Edit ${editingInvoice.invoiceNumber}`
                : isQuote
                  ? 'New quote'
                  : 'New invoice'}
            </h2>
            <p className="text-[11px] sm:text-xs text-[var(--mute)] font-inter-num truncate">
              {invoiceNumber || (isQuote ? 'QT-1001' : 'INV-0001')} · {status}
            </p>
          </div>

          {!editingInvoice && (
            <div
              className="inline-flex items-center p-0.5 rounded-full bg-[var(--c2)] border border-[var(--line)] ml-auto sm:ml-2 shrink-0"
              role="group"
              aria-label="Document type"
            >
              <button
                type="button"
                onClick={() => handleDocumentTypeSwitch('invoice')}
                className={`px-3 py-1 text-xs font-medium rounded-full transition-colors ${
                  !isQuote
                    ? 'bg-[var(--card)] text-[var(--ink)] shadow-2xs'
                    : 'text-[var(--mute)] hover:text-[var(--ink)]'
                }`}
              >
                Invoice
              </button>
              <button
                type="button"
                onClick={() => handleDocumentTypeSwitch('quote')}
                className={`px-3 py-1 text-xs font-medium rounded-full transition-colors ${
                  isQuote
                    ? 'bg-[var(--card)] text-[var(--ink)] shadow-2xs'
                    : 'text-[var(--mute)] hover:text-[var(--ink)]'
                }`}
              >
                Quote
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
          <button
            type="button"
            disabled={pdfBusy}
            onClick={() => void handleDownloadPdf()}
            className="min-h-[38px] sm:min-h-0 px-3 sm:px-3.5 py-1.5 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center justify-center gap-1.5 disabled:opacity-60 transition-colors"
          >
            {pdfBusy ? (
              <InlineSpinner className="w-3.5 h-3.5 text-[var(--pri)]" />
            ) : (
              <Download className="w-3.5 h-3.5 text-[var(--pri)]" />
            )}
            {pdfBusy ? 'Exporting...' : 'PDF'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[38px] sm:min-h-0 px-3 sm:px-3.5 py-1.5 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] hover:border-[var(--pri)] inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Printer className="w-3.5 h-3.5 text-[var(--mute)]" /> Print
          </button>
          {(!editingInvoice ||
            (editingInvoice.amountPaid <= 0 &&
              editingInvoice.status !== 'Paid' &&
              editingInvoice.status !== 'Partially Paid' &&
              editingInvoice.status !== 'Cancelled')) && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handlePersist('Draft')}
              className="flex-1 sm:flex-initial min-h-[38px] sm:min-h-0 px-3.5 sm:px-4 py-1.5 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--card)] text-[var(--ink)] hover:border-[var(--pri)] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              Save draft
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void handlePersist(status === 'Draft' ? 'Sent' : status)}
            className="flex-1 sm:flex-initial min-h-[38px] sm:min-h-0 px-4 sm:px-5 py-1.5 text-xs font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center justify-center gap-1.5 disabled:opacity-60 transition-all duration-200 hover:-translate-y-0.5 whitespace-nowrap"
          >
            {saving ? <InlineSpinner className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
            {saving ? 'Saving...' : editingInvoice ? 'Save changes' : isQuote ? 'Send quote' : 'Send'}
          </button>
        </div>
      </div>

      {/* Mobile / Tablet Details vs Live Preview Switcher */}
      <div className="no-print xl:hidden px-3.5 py-2 bg-[var(--card)] border-b border-[var(--line)] shrink-0">
        <div
          className="grid grid-cols-2 p-1 rounded-full bg-[var(--c2)] border border-[var(--line)]"
          role="tablist"
          aria-label="Editor view"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'edit'}
            onClick={() => setMobileTab('edit')}
            className={`min-h-[40px] py-1.5 px-3 text-xs font-medium rounded-full transition-colors ${
              mobileTab === 'edit'
                ? 'bg-[var(--card)] text-[var(--ink)] shadow-2xs'
                : 'text-[var(--mute)] hover:text-[var(--ink)]'
            }`}
          >
            Edit Details
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'preview'}
            onClick={() => setMobileTab('preview')}
            className={`min-h-[40px] py-1.5 px-3 text-xs font-medium rounded-full transition-colors font-inter-num truncate ${
              mobileTab === 'preview'
                ? 'bg-[var(--card)] text-[var(--ink)] shadow-2xs'
                : 'text-[var(--mute)] hover:text-[var(--ink)]'
            }`}
          >
            Preview · {formatMoney(liveTotals.grandTotal, currency)}
          </button>
        </div>
      </div>

      {/* Split Editor + Live Preview */}
      <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 overflow-hidden">
        {/* Left Form Controls */}
        <div
          ref={formScrollRef}
          className={`no-print xl:col-span-6 h-full min-h-0 overflow-y-auto p-3.5 sm:p-6 space-y-4 border-b xl:border-b-0 xl:border-r border-[var(--line)] bg-[var(--bg)] ${
            mobileTab === 'edit' ? 'block' : 'hidden xl:block'
          }`}
        >
          {error && (
            <div className="text-xs bg-[color-mix(in_srgb,var(--bad)_10%,transparent)] border border-[color-mix(in_srgb,var(--bad)_25%,transparent)] text-[var(--bad)] rounded-[12px] p-3">
              {error}
            </div>
          )}

          {!editingInvoice && ocrDraft && (
            <div className="text-xs bg-[color-mix(in_srgb,var(--pri)_10%,transparent)] border border-[color-mix(in_srgb,var(--pri)_30%,transparent)] text-[var(--ink)] rounded-[12px] p-3 flex items-start gap-2.5">
              <ScanLine className="w-4 h-4 text-[var(--pri)] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium">
                  Scanned draft loaded — review details before saving.
                </p>
                {ocrDraft.uncertainFields.length > 0 && (
                  <p className="text-[11px] text-[var(--warn)] inline-flex items-center gap-1 flex-wrap">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    Double-check: {ocrDraft.uncertainFields.map((u) => u.field).join(', ')}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Primary Metadata Card (Bill to, Currency, Dates, Sender) */}
          <div className="ig-card p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="inv-client" className="text-xs font-medium text-[var(--mute)]">
                    {isQuote ? 'Prepared for *' : 'Bill to *'}
                  </label>
                  <button
                    type="button"
                    onClick={() => setNewClientOpen((v) => !v)}
                    className="text-xs font-medium text-[var(--pri)] hover:underline inline-flex items-center gap-1"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {newClientOpen ? 'Cancel' : 'New client'}
                  </button>
                </div>
                <select
                  id="inv-client"
                  value={clientId}
                  onChange={(e) => handleSelectClient(e.target.value)}
                  className={inputCls}
                >
                  <option value="">Select client...</option>
                  {selectableClients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {formatClientSelectLabel(c)}
                    </option>
                  ))}
                </select>
                {editingInvoice && clientId && !selectedClient && (
                  <p className="mt-1.5 text-[11px] text-[var(--warn)]">
                    The original client record was deleted. Select or create a client before saving changes.
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="inv-currency" className={labelCls}>
                  Currency
                </label>
                <select
                  id="inv-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className={inputCls}
                >
                  {CURRENCY_LIST.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.symbol})
                    </option>
                  ))}
                </select>
              </div>

              {/* Inline New Client Quick Form */}
              {newClientOpen && (
                <div className="sm:col-span-2 p-3.5 rounded-[14px] bg-[var(--c2)] border border-[color-mix(in_srgb,var(--pri)_35%,var(--line))] space-y-2.5">
                  <p className="font-display text-xs font-semibold text-[var(--ink)]">
                    Quick create client
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="sm:col-span-2 grid grid-cols-[100px_1fr] gap-2">
                      <select
                        aria-label="New client salutation"
                        value={newClientSalutation}
                        onChange={(e) => setNewClientSalutation(e.target.value as ClientSalutation)}
                        className="w-full px-2.5 py-2 text-sm rounded-[12px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                      >
                        {CLIENT_SALUTATIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label="New client contact name"
                        placeholder="Client name *"
                        value={newClientName}
                        onChange={(e) => setNewClientName(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm rounded-[12px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                      />
                    </div>
                    <input
                      aria-label="New client company"
                      placeholder="Company (optional)"
                      value={newClientCompany}
                      onChange={(e) => setNewClientCompany(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm rounded-[12px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                    />
                    <input
                      aria-label="New client email"
                      type="email"
                      placeholder="Email (optional)"
                      value={newClientEmail}
                      onChange={(e) => setNewClientEmail(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm rounded-[12px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                    />
                    <input
                      aria-label="New client billing address"
                      placeholder="Address / City (optional)"
                      value={newClientAddress}
                      onChange={(e) => setNewClientAddress(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm rounded-[12px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setNewClientOpen(false)}
                      className="px-3.5 py-1.5 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--card)] text-[var(--mute)] hover:text-[var(--ink)] hover:border-[var(--pri)] transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={creatingClient}
                      onClick={() => void handleQuickCreateClient()}
                      className="px-4 py-1.5 text-xs font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] disabled:opacity-60 transition-colors"
                    >
                      {creatingClient ? 'Creating...' : 'Save & select'}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="inv-issue" className={labelCls}>
                  Issue date
                </label>
                <input
                  id="inv-issue"
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className={`${inputCls} font-inter-num`}
                />
              </div>
              <div>
                <label htmlFor="inv-due" className={labelCls}>
                  {isQuote ? 'Valid until' : 'Due date'}
                </label>
                <input
                  id="inv-due"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className={`${inputCls} font-inter-num`}
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="inv-number" className={labelCls}>
                  {isQuote ? 'Quote number *' : 'Invoice number *'}
                </label>
                <input
                  id="inv-number"
                  value={invoiceNumber}
                  onChange={(e) => {
                    setNumberTouched(true);
                    setInvoiceNumber(e.target.value);
                  }}
                  className={`${inputCls} font-inter-num`}
                />
              </div>

              <div>
                <label htmlFor="inv-biz-name" className={labelCls}>
                  From (Your Name / Studio)
                </label>
                <input
                  id="inv-biz-name"
                  value={bizName}
                  onChange={(e) => setBizName(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="inv-biz-email" className={labelCls}>
                  Your Email
                </label>
                <input
                  id="inv-biz-email"
                  type="email"
                  value={bizEmail}
                  onChange={(e) => setBizEmail(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>
          </div>

          {/* Line Items Card */}
          <div className="ig-card p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm sm:text-base font-semibold tracking-[-0.01em] text-[var(--ink)]">
                Line items
              </h3>
              <span className="text-xs text-[var(--mute)] font-inter-num">
                {items.length} {items.length === 1 ? 'item' : 'items'}
              </span>
            </div>

            <div className="space-y-2.5">
              {items.map((item, idx) => {
                const lineCalc = calculateLineItem(
                  item,
                  currency,
                  effectiveTaxRate,
                  taxMode,
                  taxEnabled
                );
                return (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-[14px] bg-[var(--c2)] border border-[var(--line)] space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-inter-num text-[var(--mute)]">
                        Item #{idx + 1} · {formatMoney(lineCalc.lineTotal, currency)}
                      </span>
                      <div className="flex items-center gap-0.5 sm:gap-1">
                        <button
                          type="button"
                          aria-label={`Move item ${idx + 1} up`}
                          disabled={idx === 0}
                          onClick={() => moveItem(idx, -1)}
                          className="p-2 sm:p-1.5 rounded-[8px] text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--card)] disabled:opacity-30 disabled:pointer-events-none transition-colors"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Move item ${idx + 1} down`}
                          disabled={idx === items.length - 1}
                          onClick={() => moveItem(idx, 1)}
                          className="p-2 sm:p-1.5 rounded-[8px] text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--card)] disabled:opacity-30 disabled:pointer-events-none transition-colors"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove item ${idx + 1}`}
                          onClick={() => removeItem(idx)}
                          disabled={items.length <= 1}
                          className="p-2 sm:p-1.5 rounded-[8px] text-[var(--mute)] hover:text-[var(--bad)] hover:bg-[var(--card)] disabled:opacity-30 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <input
                      aria-label={`Description for item ${idx + 1}`}
                      value={item.description}
                      onChange={(e) => updateItem(idx, { description: e.target.value })}
                      placeholder="Service or deliverable description"
                      className="w-full px-3.5 py-2 text-sm rounded-[12px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                    />

                    <div
                      className={`grid grid-cols-2 ${
                        taxEnabled ? 'min-[480px]:grid-cols-5' : 'min-[480px]:grid-cols-4'
                      } gap-2`}
                    >
                      <div>
                        <label className="block text-[10px] text-[var(--mute)] mb-0.5">
                          Qty
                        </label>
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          aria-label={`Quantity for item ${idx + 1}`}
                          value={item.quantity}
                          onChange={(e) =>
                            updateItem(idx, { quantity: Number(e.target.value) || 0 })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-inter-num rounded-[10px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[var(--mute)] mb-0.5">
                          Unit
                        </label>
                        <input
                          aria-label={`Unit for item ${idx + 1}`}
                          value={item.unit || ''}
                          onChange={(e) => updateItem(idx, { unit: e.target.value })}
                          placeholder="Item"
                          className="w-full px-2.5 py-1.5 text-xs rounded-[10px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[var(--mute)] mb-0.5">
                          Unit Price
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label={`Unit price for item ${idx + 1}`}
                          value={item.unitPrice}
                          onChange={(e) =>
                            updateItem(idx, { unitPrice: Number(e.target.value) || 0 })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-inter-num rounded-[10px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between gap-1 mb-0.5">
                          <label className="text-[10px] text-[var(--mute)]">
                            Disc.
                          </label>
                          <select
                            aria-label={`Discount type for item ${idx + 1}`}
                            value={item.discountType || 'fixed'}
                            onChange={(e) =>
                              updateItem(idx, {
                                discountType: e.target.value as DiscountType,
                              })
                            }
                            className="text-[10px] font-medium text-[var(--pri)] bg-transparent focus:outline-none cursor-pointer"
                          >
                            <option value="fixed">{currency}</option>
                            <option value="percentage">%</option>
                          </select>
                        </div>
                        <input
                          type="number"
                          min="0"
                          max={item.discountType === 'percentage' ? 100 : undefined}
                          step="0.01"
                          aria-label={`Discount for item ${idx + 1}`}
                          value={item.discountValue ?? 0}
                          onChange={(e) =>
                            updateItem(idx, { discountValue: Number(e.target.value) || 0 })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-inter-num rounded-[10px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                        />
                      </div>
                      {taxEnabled && (
                        <div>
                          <label className="block text-[10px] text-[var(--mute)] mb-0.5">
                            {taxLabel || 'Tax'} %
                          </label>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.1"
                            aria-label={`Tax rate for item ${idx + 1}`}
                            value={item.taxRate ?? 0}
                            onChange={(e) =>
                              updateItem(idx, { taxRate: Number(e.target.value) || 0 })
                            }
                            className="w-full px-2.5 py-1.5 text-xs font-inter-num rounded-[10px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={addItem}
                className="px-4 py-1.5 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)] text-[var(--ink)] inline-flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> Add item
              </button>
            </div>
          </div>

          {/* Tax, Discount & Summary Card */}
          <div className="ig-card p-4 sm:p-5 space-y-3.5">
            {/* Tax Row with Off / On pill switch */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <span className="font-display text-sm font-semibold text-[var(--ink)]">
                  Tax ({taxLabel || 'GST'})
                </span>
                <p className="text-[11px] text-[var(--mute)]">
                  Apply GST, VAT, or custom tax rates
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={taxEnabled}
                aria-label="Add tax to this invoice"
                onClick={() => {
                  const next = !taxEnabled;
                  setTaxEnabled(next);
                  if (next) {
                    const rate = Number(invoiceTaxRate) || settings.defaultTaxRate || 18;
                    if (!Number(invoiceTaxRate)) setInvoiceTaxRate(String(rate));
                    setItems((prev) =>
                      prev.map((it) => ({
                        ...it,
                        taxRate: it.taxRate && it.taxRate > 0 ? it.taxRate : rate,
                      }))
                    );
                  }
                }}
                className={`px-3.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                  taxEnabled
                    ? 'bg-[color-mix(in_srgb,var(--pri)_14%,transparent)] border-[color-mix(in_srgb,var(--pri)_45%,transparent)] text-[var(--pri)]'
                    : 'bg-[var(--c2)] border-[var(--line)] text-[var(--mute)] hover:text-[var(--ink)]'
                }`}
              >
                {taxEnabled ? 'On' : 'Off'}
              </button>
            </div>

            {taxEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label htmlFor="inv-tax-label" className={labelCls}>
                    Tax Label
                  </label>
                  <input
                    id="inv-tax-label"
                    value={taxLabel}
                    onChange={(e) => setTaxLabel(e.target.value)}
                    placeholder="GST / VAT / Tax"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="inv-tax-mode" className={labelCls}>
                    Tax Pricing
                  </label>
                  <select
                    id="inv-tax-mode"
                    value={taxMode}
                    onChange={(e) => setTaxMode(e.target.value as TaxMode)}
                    className={inputCls}
                  >
                    <option value="exclusive">Tax Exclusive</option>
                    <option value="inclusive">Tax Inclusive</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="inv-tax-rate" className={labelCls}>
                    Default Tax %
                  </label>
                  <input
                    id="inv-tax-rate"
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={invoiceTaxRate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setInvoiceTaxRate(val);
                      const num = Number(val) || 0;
                      setItems((prev) => prev.map((it) => ({ ...it, taxRate: num })));
                    }}
                    className={`${inputCls} font-inter-num`}
                  />
                </div>
              </div>
            )}

            {/* Discount & Additional Charges */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--line)]">
              <div>
                <label className={labelCls}>Discount</label>
                <div className="flex gap-1.5">
                  <select
                    aria-label="Invoice discount type"
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                    className="px-2.5 py-2 text-xs rounded-[12px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                  >
                    <option value="percentage">%</option>
                    <option value="fixed">Flat</option>
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    aria-label="Invoice discount value"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    className={`${inputCls} font-inter-num`}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="inv-extra-charges" className={labelCls}>
                  Additional charges
                </label>
                <input
                  id="inv-extra-charges"
                  type="number"
                  min="0"
                  step="0.01"
                  value={additionalCharges}
                  onChange={(e) => setAdditionalCharges(e.target.value)}
                  className={`${inputCls} font-inter-num`}
                />
              </div>
            </div>

            {/* Clean Total Summary */}
            <div className="pt-3 border-t border-[var(--line)] space-y-1.5">
              {(liveTotals.totalDiscounts > 0 || liveTotals.totalTaxes > 0 || Number(additionalCharges) > 0) && (
                <div className="flex items-center justify-between text-xs text-[var(--mute)]">
                  <span>Subtotal</span>
                  <span className="font-inter-num">{formatMoney(liveTotals.subtotal, currency)}</span>
                </div>
              )}
              {liveTotals.totalTaxes > 0 && (
                <div className="flex items-center justify-between text-xs text-[var(--mute)]">
                  <span>{taxLabel || 'Tax'}</span>
                  <span className="font-inter-num">{formatMoney(liveTotals.totalTaxes, currency)}</span>
                </div>
              )}
              <div className="flex items-baseline justify-between pt-0.5">
                <span className="font-display text-sm font-semibold text-[var(--ink)]">
                  Total ({currency})
                </span>
                <span className="font-inter-num text-xl font-bold text-[var(--ink)]">
                  {formatMoney(liveTotals.grandTotal, currency)}
                </span>
              </div>
              {currency !== settings.defaultCurrency && fxRates && liveTotals.grandTotal > 0 && (() => {
                const converted = convertMoney(
                  liveTotals.grandTotal,
                  currency,
                  settings.defaultCurrency,
                  fxRates
                );
                if (converted === null) return null;
                return (
                  <div className="flex items-center justify-between text-[11px] text-[var(--mute)] pt-0.5">
                    <span>
                      {formatRateAttribution(currency, settings.defaultCurrency, fxRates)}
                    </span>
                    <span className="font-inter-num font-medium text-[var(--ink)]">
                      ≈ {formatMoney(converted, settings.defaultCurrency)}
                    </span>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* UPI QR Card (Invoices only) */}
          {!isQuote && (
            <div className="ig-card p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm sm:text-base font-semibold tracking-[-0.01em] text-[var(--ink)]">
                  UPI QR
                </h3>
                <span className="text-[11px] text-[var(--mute)]">
                  {includeUpiQr && hasUpiConfigured ? 'Active on sheet' : 'Optional'}
                </span>
              </div>

              <label
                className={`block w-full rounded-[14px] border border-dashed p-4 text-center transition-colors ${
                  hasUpiConfigured ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
                } ${
                  includeUpiQr && hasUpiConfigured
                    ? 'border-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_12%,transparent)]'
                    : 'border-[color-mix(in_srgb,var(--pri)_40%,var(--line))] bg-[var(--c2)] hover:border-[var(--pri)]'
                }`}
              >
                <input
                  type="checkbox"
                  aria-label="Include UPI payment QR code"
                  disabled={!hasUpiConfigured}
                  checked={includeUpiQr}
                  onChange={(e) => setIncludeUpiQr(e.target.checked)}
                  className="sr-only"
                />
                <span className="block text-xs font-medium text-[var(--pri)]">
                  {hasUpiConfigured
                    ? includeUpiQr
                      ? `UPI QR included · ${resolvedUpiSnapshot?.upiId || settings.upiId} (${
                          resolvedUpiSnapshot?.qrMode === 'static' ? 'Static QR' : 'bottom-right balance QR'
                        }) — Click to disable`
                      : `Include UPI QR · bottom-right (${resolvedUpiSnapshot?.upiId || settings.upiId})`
                    : 'Configure UPI ID or static QR in Settings → UPI QR code'}
                </span>
              </label>
            </div>
          )}

          {/* Active Template Summary & Multi-Token Color Theme */}
          <div className="ig-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="block text-[11px] font-semibold tracking-wider text-[var(--mute)]">
                  TEMPLATE
                </span>
                <span className="text-sm font-semibold text-[var(--ink)]">
                  {TEMPLATE_CATALOG.find((t) => t.id === safeTemplateId)?.name || 'Modern Card'}
                </span>
              </div>
              <span className="text-[11px] text-[var(--mute)]">
                Switch default layout in Settings → Templates &amp; Details
              </span>
            </div>

            {/* Coordinated Color Theme Selector */}
            <div className="pt-3 border-t border-[var(--line)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold tracking-wider text-[var(--mute)]">
                    COLOR THEME
                  </span>
                  <span className="ml-2 text-xs font-medium text-[var(--ink)]">
                    {colorTheme.name}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowThemeStudio((v) => !v)}
                    className="text-[11px] font-medium text-[var(--pri)] hover:underline inline-flex items-center gap-1"
                  >
                    <Palette className="w-3.5 h-3.5" />
                    {showThemeStudio ? 'Hide Customizer' : 'Customize Colors'}
                  </button>
                  {!isDefaultThemeActive && (
                    <button
                      type="button"
                      onClick={handleResetTheme}
                      className="text-[11px] font-medium text-[var(--mute)] hover:text-[var(--ink)] inline-flex items-center gap-1 transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset
                    </button>
                  )}
                </div>
              </div>

              {/* 10 Curated Presets */}
              <div className="flex flex-wrap items-center gap-2">
                {INVOICE_THEME_PRESETS.map((preset) => {
                  const selected =
                    colorTheme.presetId === preset.presetId ||
                    (colorTheme.primary === preset.primary &&
                      colorTheme.tableHeader === preset.tableHeader &&
                      colorTheme.totalHighlight === preset.totalHighlight);
                  return (
                    <button
                      key={preset.presetId}
                      type="button"
                      title={preset.name}
                      aria-label={`Color theme ${preset.name}`}
                      onClick={() => {
                        setColorTheme(preset);
                        setCustomThemeName(`${preset.name} Custom`);
                        setHasCustomThemeOverride(true);
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] border transition-colors ${
                        selected
                          ? 'border-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_12%,transparent)]'
                          : 'border-[var(--line)] bg-[var(--c2)] hover:border-[var(--pri)]'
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
              </div>

              {/* Saved Custom Themes (if any) */}
              {(settings.customThemes?.length ?? 0) > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] text-[var(--mute)]">
                    Saved:
                  </span>
                  {settings.customThemes!.map((saved) => {
                    const active =
                      colorTheme.name === saved.theme.name &&
                      colorTheme.primary === saved.theme.primary &&
                      colorTheme.totalHighlight === saved.theme.totalHighlight;
                    return (
                      <button
                        key={saved.id}
                        type="button"
                        onClick={() => {
                          setColorTheme(saved.theme);
                          setHasCustomThemeOverride(true);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors ${
                          active
                            ? 'border-[var(--pri)] bg-[color-mix(in_srgb,var(--pri)_12%,transparent)] text-[var(--ink)]'
                            : 'border-[var(--line)] bg-[var(--c2)] text-[var(--mute)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/10"
                          style={{ backgroundColor: saved.theme.primary }}
                        />
                        {saved.theme.name}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Custom 5-Token Theme Studio */}
              {showThemeStudio && (
                <div className="p-3.5 rounded-[14px] bg-[var(--c2)] border border-[var(--line)] space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                    <label className="block space-y-1 cursor-pointer">
                      <span className="block text-[10px] font-medium text-[var(--mute)]">
                        Main Color
                      </span>
                      <div className="flex items-center gap-1.5 px-2 py-1 rounded-[10px] bg-[var(--card)] border border-[var(--line)]">
                        <input
                          type="color"
                          aria-label="Theme main color"
                          value={colorTheme.primary}
                          onChange={(e) => handlePrimaryColorPick(e.target.value)}
                          className="w-5 h-5 p-0 border-0 rounded cursor-pointer bg-transparent"
                        />
                        <span className="text-[10px] font-inter-num text-[var(--mute)]">
                          {colorTheme.primary}
                        </span>
                      </div>
                    </label>
                    <label className="block space-y-1 cursor-pointer">
                      <span className="block text-[10px] font-medium text-[var(--mute)]">
                        Secondary
                      </span>
                      <div className="flex items-center gap-1.5 px-2 py-1 rounded-[10px] bg-[var(--card)] border border-[var(--line)]">
                        <input
                          type="color"
                          aria-label="Theme secondary color"
                          value={colorTheme.secondary}
                          onChange={(e) => handleTokenColorPick('secondary', e.target.value)}
                          className="w-5 h-5 p-0 border-0 rounded cursor-pointer bg-transparent"
                        />
                        <span className="text-[10px] font-inter-num text-[var(--mute)]">
                          {colorTheme.secondary}
                        </span>
                      </div>
                    </label>
                    <label className="block space-y-1 cursor-pointer">
                      <span className="block text-[10px] font-medium text-[var(--mute)]">
                        Light Tint
                      </span>
                      <div className="flex items-center gap-1.5 px-2 py-1 rounded-[10px] bg-[var(--card)] border border-[var(--line)]">
                        <input
                          type="color"
                          aria-label="Theme light background"
                          value={colorTheme.lightBg}
                          onChange={(e) => handleTokenColorPick('lightBg', e.target.value)}
                          className="w-5 h-5 p-0 border-0 rounded cursor-pointer bg-transparent"
                        />
                        <span className="text-[10px] font-inter-num text-[var(--mute)]">
                          {colorTheme.lightBg}
                        </span>
                      </div>
                    </label>
                    <label className="block space-y-1 cursor-pointer">
                      <span className="block text-[10px] font-medium text-[var(--mute)]">
                        Table Header
                      </span>
                      <div className="flex items-center gap-1.5 px-2 py-1 rounded-[10px] bg-[var(--card)] border border-[var(--line)]">
                        <input
                          type="color"
                          aria-label="Theme table header color"
                          value={colorTheme.tableHeader}
                          onChange={(e) => handleTokenColorPick('tableHeader', e.target.value)}
                          className="w-5 h-5 p-0 border-0 rounded cursor-pointer bg-transparent"
                        />
                        <span className="text-[10px] font-inter-num text-[var(--mute)]">
                          {colorTheme.tableHeader}
                        </span>
                      </div>
                    </label>
                    <label className="block space-y-1 cursor-pointer">
                      <span className="block text-[10px] font-medium text-[var(--mute)]">
                        Total Highlight
                      </span>
                      <div className="flex items-center gap-1.5 px-2 py-1 rounded-[10px] bg-[var(--card)] border border-[var(--line)]">
                        <input
                          type="color"
                          aria-label="Theme total highlight color"
                          value={colorTheme.totalHighlight}
                          onChange={(e) =>
                            handleTokenColorPick('totalHighlight', e.target.value)
                          }
                          className="w-5 h-5 p-0 border-0 rounded cursor-pointer bg-transparent"
                        />
                        <span className="text-[10px] font-inter-num text-[var(--mute)]">
                          {colorTheme.totalHighlight}
                        </span>
                      </div>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      aria-label="Custom theme name"
                      value={customThemeName}
                      onChange={(e) => setCustomThemeName(e.target.value)}
                      placeholder="Custom theme name"
                      className="flex-1 min-w-[160px] px-3 py-1.5 text-xs rounded-[12px] bg-[var(--card)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                    />
                    <button
                      type="button"
                      disabled={savingTheme}
                      onClick={() => void handleSaveCustomTheme()}
                      className="px-3.5 py-1.5 text-xs font-medium rounded-full bg-[var(--pri)] hover:bg-[var(--pri-h)] text-[var(--on)] inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      {savingTheme ? 'Saving...' : 'Save Custom Theme'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Collapsed Additional Details Accordion */}
          <div className="ig-card overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdditional((v) => !v)}
              aria-expanded={showAdditional}
              className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between text-left hover:bg-[var(--c2)]/60 transition-colors"
            >
              <div>
                <span className="font-display text-sm font-semibold text-[var(--ink)]">
                  Additional details
                </span>
                <p className="text-[11px] text-[var(--mute)]">
                  Addresses, tax IDs, payment instructions, notes, signature & custom fields
                </p>
              </div>
              {showAdditional ? (
                <ChevronDown className="w-4 h-4 text-[var(--mute)]" />
              ) : (
                <ChevronRight className="w-4 h-4 text-[var(--mute)]" />
              )}
            </button>

            {showAdditional && (
              <div className="p-4 sm:p-5 pt-3 border-t border-[var(--line)] space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="inv-terms" className={labelCls}>
                      Payment Terms
                    </label>
                    <input
                      id="inv-terms"
                      value={paymentTerms}
                      onChange={(e) => setPaymentTerms(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="inv-ref" className={labelCls}>
                      PO / Reference Number
                    </label>
                    <input
                      id="inv-ref"
                      value={referenceNumber}
                      onChange={(e) => setReferenceNumber(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="inv-biz-tax" className={labelCls}>
                      Business Tax / GSTIN
                    </label>
                    <input
                      id="inv-biz-tax"
                      value={bizTax}
                      onChange={(e) => setBizTax(e.target.value)}
                      placeholder="Tax ID"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="inv-sig" className={labelCls}>
                      Authorized Signature Name
                    </label>
                    <input
                      id="inv-sig"
                      value={signatureName}
                      onChange={(e) => setSignatureName(e.target.value)}
                      placeholder="Signature name"
                      className={inputCls}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="inv-biz-addr" className={labelCls}>
                    Business Address
                  </label>
                  <textarea
                    id="inv-biz-addr"
                    rows={2}
                    value={bizAddress}
                    onChange={(e) => setBizAddress(e.target.value)}
                    placeholder="Business address"
                    className={inputCls}
                  />
                </div>

                <div>
                  <label htmlFor="inv-cli-addr" className={labelCls}>
                    Client Billing Address
                  </label>
                  <textarea
                    id="inv-cli-addr"
                    rows={2}
                    value={clientAddressOverride}
                    onChange={(e) => setClientAddressOverride(e.target.value)}
                    placeholder="Client billing address"
                    className={inputCls}
                  />
                </div>

                <div>
                  <label htmlFor="inv-pay-inst" className={labelCls}>
                    Payment Instructions
                  </label>
                  <textarea
                    id="inv-pay-inst"
                    rows={2}
                    value={paymentInstructions}
                    onChange={(e) => setPaymentInstructions(e.target.value)}
                    placeholder="Bank details or transfer instructions"
                    className={inputCls}
                  />
                </div>

                <div>
                  <label htmlFor="inv-notes" className={labelCls}>
                    Notes to Client
                  </label>
                  <textarea
                    id="inv-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Thank you note"
                    className={inputCls}
                  />
                </div>

                <div>
                  <label htmlFor="inv-legal-terms" className={labelCls}>
                    Terms & Conditions
                  </label>
                  <textarea
                    id="inv-legal-terms"
                    rows={2}
                    value={terms}
                    onChange={(e) => setTerms(e.target.value)}
                    placeholder="Terms & conditions"
                    className={inputCls}
                  />
                </div>

                {/* Custom Fields */}
                <div className="pt-2 border-t border-[var(--line)] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[var(--mute)]">
                      Custom Fields
                    </span>
                    <button
                      type="button"
                      onClick={addCustomField}
                      className="text-xs font-medium text-[var(--pri)] hover:underline inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" /> Add Field
                    </button>
                  </div>
                  {customFields.length === 0 ? (
                    <p className="text-[11px] text-[var(--mute)]">
                      Optional key-value metadata (e.g., SAC Code, Project Code).
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {customFields.map((cf, i) => (
                        <div key={cf.id} className="flex items-center gap-2">
                          <input
                            aria-label={`Custom field ${i + 1} label`}
                            placeholder="Label"
                            value={cf.label}
                            onChange={(e) =>
                              setCustomFields((prev) =>
                                prev.map((row) =>
                                  row.id === cf.id ? { ...row, label: e.target.value } : row
                                )
                              )
                            }
                            className="w-1/3 px-3 py-1.5 text-xs rounded-[10px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                          />
                          <input
                            aria-label={`Custom field ${i + 1} value`}
                            placeholder="Value"
                            value={cf.value}
                            onChange={(e) =>
                              setCustomFields((prev) =>
                                prev.map((row) =>
                                  row.id === cf.id ? { ...row, value: e.target.value } : row
                                )
                              )
                            }
                            className="flex-1 px-3 py-1.5 text-xs rounded-[10px] bg-[var(--c2)] border border-[var(--line)] text-[var(--ink)] placeholder-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors"
                          />
                          <button
                            type="button"
                            aria-label={`Remove custom field ${i + 1}`}
                            onClick={() =>
                              setCustomFields((prev) => prev.filter((row) => row.id !== cf.id))
                            }
                            className="p-1.5 rounded-[8px] text-[var(--mute)] hover:text-[var(--bad)] transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Live A4 White-Paper Preview */}
        <div
          className={`xl:col-span-6 h-full min-h-0 overflow-y-auto p-2.5 sm:p-6 bg-[var(--bg)] print-modal-scroll ${
            mobileTab === 'preview' ? 'block' : 'hidden xl:block'
          }`}
        >
          <div className="max-w-[780px] mx-auto overflow-x-auto">
            <InvoiceTemplateRenderer
              invoice={previewInvoice}
              itemsOverride={previewInvoice.items}
            />
          </div>
        </div>
      </div>
    </div>
    <ConfirmDialog
      open={confirmDiscardOpen}
      title="Discard unsaved changes?"
      description={`You have unsaved edits in this ${isQuote ? 'quote' : 'invoice'}. Closing now will discard them.`}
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
