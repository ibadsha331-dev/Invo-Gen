import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { resolveAssetToDataUrl, resolveStorageAssetUrl } from './storage';
import type { CurrencyCode, Invoice, UpiSnapshot } from '../types/models';

const UPI_VPA_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;

export function validateUpiId(upiId: string): boolean {
  const clean = (upiId || '').trim();
  if (!clean) return false;
  return UPI_VPA_REGEX.test(clean);
}

export function buildUpiUri(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  invoiceNumber: string;
  currency?: CurrencyCode;
}): string {
  const upiId = params.upiId.trim();
  if (!validateUpiId(upiId)) return '';
  if (!Number.isFinite(params.amount) || params.amount <= 0) return '';

  const pn = (params.payeeName || 'Freelancer').trim();
  const tn = (params.invoiceNumber || 'Invoice').trim();
  const am = params.amount.toFixed(2);
  const cu = params.currency === 'INR' || !params.currency ? 'INR' : 'INR';

  return `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(pn)}&am=${encodeURIComponent(
    am
  )}&cu=${cu}&tn=${encodeURIComponent(tn)}`;
}

export async function generateUpiQrDataUrl(upiUri: string): Promise<string | null> {
  if (!upiUri) return null;
  try {
    return await QRCode.toDataURL(upiUri, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#171918',
        light: '#FFFFFF',
      },
    });
  } catch {
    return null;
  }
}

export interface ResolvedInvoiceUpi {
  state: 'hidden' | 'paid' | 'qr';
  upiId: string;
  payeeName: string;
  qrMode: 'dynamic' | 'static';
  upiUri: string;
  staticQrDataUrl?: string;
  instructions?: string;
  payableAmount: number;
}

export function resolveInvoiceUpi(
  invoice: Pick<Invoice, 'status' | 'outstandingBalance' | 'invoiceNumber' | 'currency' | 'businessSnapshot' | 'upiSnapshot'>,
  fallbackSnapshot?: UpiSnapshot
): ResolvedInvoiceUpi {
  const snap = invoice.upiSnapshot ?? fallbackSnapshot;
  if (!snap || !snap.enabled) {
    return {
      state: 'hidden',
      upiId: '',
      payeeName: '',
      qrMode: 'dynamic',
      upiUri: '',
      payableAmount: 0,
    };
  }

  const hasValidVpa = validateUpiId(snap.upiId);
  const hasStaticQr = snap.qrMode === 'static' && Boolean(snap.staticQrDataUrl);
  if (!hasValidVpa && !hasStaticQr) {
    return {
      state: 'hidden',
      upiId: '',
      payeeName: '',
      qrMode: snap.qrMode,
      upiUri: '',
      payableAmount: 0,
    };
  }

  if (invoice.status === 'Paid' || invoice.outstandingBalance <= 0) {
    return {
      state: 'paid',
      upiId: snap.upiId.trim(),
      payeeName: snap.payeeName.trim() || invoice.businessSnapshot.businessName,
      qrMode: snap.qrMode,
      upiUri: '',
      staticQrDataUrl: snap.staticQrDataUrl,
      instructions: snap.instructions,
      payableAmount: 0,
    };
  }

  const payeeName = snap.payeeName.trim() || invoice.businessSnapshot.businessName;
  const upiUri =
    snap.qrMode === 'dynamic' && hasValidVpa
      ? buildUpiUri({
          upiId: snap.upiId,
          payeeName,
          amount: invoice.outstandingBalance,
          invoiceNumber: invoice.invoiceNumber,
          currency: invoice.currency,
        })
      : '';

  if (snap.qrMode === 'dynamic' && !upiUri) {
    return {
      state: 'hidden',
      upiId: snap.upiId,
      payeeName,
      qrMode: snap.qrMode,
      upiUri: '',
      payableAmount: invoice.outstandingBalance,
    };
  }

  return {
    state: 'qr',
    upiId: snap.upiId.trim(),
    payeeName,
    qrMode: snap.qrMode,
    upiUri,
    staticQrDataUrl: snap.staticQrDataUrl,
    instructions: snap.instructions,
    payableAmount: invoice.outstandingBalance,
  };
}

export async function getInvoiceQrImageDataUrl(resolved: ResolvedInvoiceUpi): Promise<string | null> {
  if (resolved.state !== 'qr') return null;
  if (resolved.qrMode === 'static' && resolved.staticQrDataUrl) {
    return (await resolveAssetToDataUrl(resolved.staticQrDataUrl)) || resolved.staticQrDataUrl;
  }
  if (resolved.upiUri) {
    return generateUpiQrDataUrl(resolved.upiUri);
  }
  return null;
}

export function useUpiQrDataUrl(resolved: ResolvedInvoiceUpi): string | null {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (resolved.state !== 'qr') {
      setDataUrl(null);
      return;
    }
    if (resolved.qrMode === 'static' && resolved.staticQrDataUrl) {
      const staticVal = resolved.staticQrDataUrl;
      if (staticVal.startsWith('sb-storage://')) {
        void resolveStorageAssetUrl(staticVal).then((signed) => {
          if (!cancelled) setDataUrl(signed || null);
        });
      } else {
        setDataUrl(staticVal);
      }
      return () => {
        cancelled = true;
      };
    }
    if (!resolved.upiUri) {
      setDataUrl(null);
      return;
    }
    void generateUpiQrDataUrl(resolved.upiUri).then((url) => {
      if (!cancelled) setDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [resolved.state, resolved.qrMode, resolved.staticQrDataUrl, resolved.upiUri]);

  return dataUrl;
}
