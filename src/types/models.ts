export type CurrencyCode =
  | 'INR'
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'AED'
  | 'SAR'
  | 'CAD'
  | 'AUD'
  | 'SGD'
  | 'JPY'
  | 'CHF'
  | 'NZD';

export type InvoiceTemplateId =
  | 'bold-statement'
  | 'minimal-editorial'
  | 'modern-card'
  | 'editorial-split'
  | 'gradient-studio'
  | 'framed-qr';

export type DocumentType = 'invoice' | 'quote';

export type ClientSalutation =
  | 'Mr.'
  | 'Mrs.'
  | 'Ms.'
  | 'Miss'
  | 'Dr.'
  | 'Prof.'
  | 'Mx.'
  | 'None';

export type InvoiceStatus =
  | 'Draft'
  | 'Sent'
  | 'Viewed'
  | 'Partially Paid'
  | 'Paid'
  | 'Overdue'
  | 'Cancelled'
  | 'Accepted'
  | 'Declined'
  | 'Expired';

export type PaymentMethod =
  | 'Bank Transfer'
  | 'UPI'
  | 'Cash'
  | 'PayPal'
  | 'Stripe'
  | 'Wise'
  | 'Other';

export type TransactionType = 'Income' | 'Refund' | 'Adjustment' | 'Manual Entry';

export type DiscountType = 'percentage' | 'fixed';
export type TaxMode = 'exclusive' | 'inclusive';
export type UpiQrMode = 'dynamic' | 'static';

export interface InvoiceCustomField {
  id: string;
  label: string;
  value: string;
}

export interface UpiSnapshot {
  enabled: boolean;
  upiId: string;
  payeeName: string;
  qrMode: UpiQrMode;
  staticQrDataUrl?: string;
  instructions?: string;
}

export interface InvoiceColorTheme {
  presetId?: string;
  name: string;
  primary: string;
  darkPrimary: string;
  secondary: string;
  lightBg: string;
  surface: string;
  tableHeader: string;
  totalHighlight: string;
  border: string;
  textPrimary: string;
  textInverse: string;
}

export interface SavedInvoiceTheme {
  id: string;
  theme: InvoiceColorTheme;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoUrl?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface BusinessProfile {
  ownerId: string;
  businessName: string;
  logoDataUrl?: string;
  email?: string;
  phone?: string;
  address?: string;
  website?: string;
  country?: string;
  taxNumber?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Client {
  id: string;
  ownerId: string;
  salutation?: ClientSalutation;
  name: string;
  company?: string;
  email?: string;
  phone?: string;
  billingAddress?: string;
  country?: string;
  taxNumber?: string;
  notes?: string;
  archived: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface BusinessSnapshot {
  businessName: string;
  logoDataUrl?: string;
  email?: string;
  phone?: string;
  address?: string;
  website?: string;
  country?: string;
  taxNumber?: string;
}

export interface ClientSnapshot {
  salutation?: ClientSalutation;
  name: string;
  company?: string;
  email?: string;
  phone?: string;
  billingAddress?: string;
  country?: string;
  taxNumber?: string;
}

export interface InvoiceItem {
  id: string;
  ownerId: string;
  invoiceId: string;
  sortOrder: number;
  description: string;
  quantity: number;
  unit?: string;
  unitPrice: number;
  discountType?: DiscountType;
  discountValue?: number;
  taxRate?: number;
  lineTotal: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Invoice {
  id: string;
  ownerId: string;
  clientId: string;
  documentType?: DocumentType;
  invoiceNumber: string;
  templateId: InvoiceTemplateId;
  accentColor?: string;
  colorTheme?: InvoiceColorTheme;
  status: InvoiceStatus;
  issueDate: string;
  dueDate: string;
  currency: CurrencyCode;
  paymentTerms?: string;
  referenceNumber?: string;
  taxEnabled?: boolean;
  taxLabel?: string;
  taxMode: TaxMode;
  discountType: DiscountType;
  discountValue: number;
  invoiceTaxRate: number;
  additionalCharges: number;
  subtotal: number;
  totalDiscounts: number;
  totalTaxes: number;
  grandTotal: number;
  amountPaid: number;
  outstandingBalance: number;
  paymentInstructions?: string;
  notes?: string;
  terms?: string;
  signatureName?: string;
  customFields?: InvoiceCustomField[];
  upiSnapshot?: UpiSnapshot;
  businessSnapshot: BusinessSnapshot;
  clientSnapshot: ClientSnapshot;
  items?: InvoiceItem[];
  createdAt?: string;
  updatedAt?: string;
}

export interface Payment {
  id: string;
  ownerId: string;
  receiptNumber?: string;
  invoiceId?: string;
  invoiceNumber?: string;
  clientId: string;
  clientName?: string;
  amount: number;
  currency: CurrencyCode;
  paymentDate: string;
  method: PaymentMethod;
  referenceNumber?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type UpiPaymentStatus = 'Awaiting payment' | 'Paid' | 'Cancelled';

export type UpiQrPresetId =
  | 'minimal-white'
  | 'premium-dark'
  | 'modern-business'
  | 'brand-custom';

export type UpiQrLogoPosition = 'top-center' | 'top-left' | 'above-qr';

export interface UpiQrCardConfig {
  presetId: UpiQrPresetId;
  cardBgColor: string;
  accentColor: string;
  textColor: string;
  qrFgColor: string;
  qrBgColor: string;
  borderRadius: number;
  logoPosition: UpiQrLogoPosition;
  qrSize: number;
  showBusinessLogo: boolean;
  showBusinessName: boolean;
  showUpiId: boolean;
  showInvoiceNumber: boolean;
  showDescription: boolean;
  showInstructions: boolean;
  showUpiLogo: boolean;
  showAppLogos: boolean;
  instructionsHeading: string;
  instructionsText: string;
  footerText: string;
}

export interface UpiPaymentRequest {
  paymentId: string;
  userId: string;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  upiId: string;
  payeeName: string;
  amount: number;
  currency: 'INR';
  paymentDescription: string;
  paymentStatus: UpiPaymentStatus;
  transactionReference: string;
  linkedPaymentId: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Transaction {
  id: string;
  ownerId: string;
  date: string;
  description: string;
  clientId?: string;
  clientName?: string;
  invoiceId?: string;
  invoiceNumber?: string;
  paymentId?: string;
  type: TransactionType;
  amount: number;
  currency: CurrencyCode;
  method: PaymentMethod;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface NotificationItem {
  id: string;
  ownerId: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  read: boolean;
  createdAt?: string;
}

export interface ActivityLog {
  id: string;
  ownerId: string;
  action: string;
  entityType: 'client' | 'project' | 'invoice' | 'payment' | 'transaction' | 'settings';
  entityId: string;
  entityLabel?: string;
  summary: string;
  createdAt?: string;
}

export interface ApplicationSettings {
  ownerId: string;
  invoicePrefix: string;
  nextInvoiceNumber: number;
  quotePrefix?: string;
  nextQuoteNumber?: number;
  defaultCurrency: CurrencyCode;
  defaultTaxEnabled?: boolean;
  defaultTaxLabel?: string;
  defaultTaxRate: number;
  taxMode: TaxMode;
  defaultPaymentTerms: string;
  defaultNotes: string;
  defaultPaymentInstructions: string;
  bankDetails: string;
  upiEnabled?: boolean;
  upiId: string;
  upiPayeeName?: string;
  upiQrMode?: UpiQrMode;
  upiStaticQrDataUrl?: string;
  upiInstructions?: string;
  upiQrDesign?: UpiQrCardConfig;
  paymentLink: string;
  defaultTemplate: InvoiceTemplateId;
  defaultAccentColor?: string;
  defaultColorTheme?: InvoiceColorTheme;
  customThemes?: SavedInvoiceTheme[];
  theme: 'dark' | 'light';
  createdAt?: string;
  updatedAt?: string;
}
