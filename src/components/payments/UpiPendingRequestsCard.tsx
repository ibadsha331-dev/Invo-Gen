import React, { useEffect, useRef, useState } from 'react';
import { Ban, QrCode, Trash2, X } from 'lucide-react';
import { useAppData } from '../../context/AppDataContext';
import { toLocalIsoDate } from '../../lib/finance';
import { extractReadableError } from '../../lib/firebase';
import { formatInrAmount } from '../../lib/upi';
import { InlineSpinner } from '../ui/MotionPrimitives';
import { ConfirmDialog, ModalPortal } from '../ui/SharedUi';
import type { UpiPaymentRequest, UpiPaymentStatus } from '../../types/models';

const STATUS_STYLES: Record<UpiPaymentStatus, string> = {
  'Awaiting payment':
    'bg-[color-mix(in_srgb,var(--warn)_15%,transparent)] text-[var(--warn)] border-[color-mix(in_srgb,var(--warn)_30%,transparent)]',
  Paid:
    'bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)] border-[color-mix(in_srgb,var(--ok)_30%,transparent)]',
  Cancelled:
    'bg-[color-mix(in_srgb,var(--mute)_14%,transparent)] text-[var(--mute)] border-[var(--line)]',
};

/**
 * Displays tracked UPI QR payment requests only when at least one exists.
 * Preserves the manual UTR verification workflow without permanently rendering the QR generator.
 */
export const UpiPendingRequestsCard: React.FC<{
  onOpenRequestInGenerator: (req: UpiPaymentRequest) => void;
}> = ({ onOpenRequestInGenerator }) => {
  const {
    upiPaymentRequests,
    verifyAndRecordUpiPaymentRequest,
    cancelUpiPaymentRequest,
    deleteUpiPaymentRequest,
    pushToast,
  } = useAppData();

  const [verifyTarget, setVerifyTarget] = useState<UpiPaymentRequest | null>(null);
  const [utrRef, setUtrRef] = useState('');
  const [verifyDate, setVerifyDate] = useState(() => toLocalIsoDate());
  const [verifyNotes, setVerifyNotes] = useState('');
  const [verifyConfirmed, setVerifyConfirmed] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<UpiPaymentRequest | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [cancelBusyId, setCancelBusyId] = useState<string | null>(null);

  const [confirmDiscardVerify, setConfirmDiscardVerify] = useState(false);
  const verifySnapshotRef = useRef<string | null>(null);

  const currentVerifySig = JSON.stringify({
    utrRef,
    verifyDate,
    verifyNotes,
    verifyConfirmed,
  });
  const isVerifyDirty =
    Boolean(verifyTarget) &&
    verifySnapshotRef.current !== null &&
    currentVerifySig !== verifySnapshotRef.current;

  const requestCloseVerify = () => {
    if (verifyBusy) return;
    if (isVerifyDirty) {
      setConfirmDiscardVerify(true);
    } else {
      setVerifyTarget(null);
    }
  };

  useEffect(() => {
    if (!verifyTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDiscardVerify) return;
        e.stopPropagation();
        requestCloseVerify();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (upiPaymentRequests.length === 0) return null;

  const openVerifyModal = (req: UpiPaymentRequest) => {
    const nextRef = req.transactionReference || '';
    const nextDate = toLocalIsoDate();
    setVerifyTarget(req);
    setUtrRef(nextRef);
    setVerifyDate(nextDate);
    setVerifyNotes('');
    setVerifyConfirmed(false);
    setVerifyError('');
    verifySnapshotRef.current = JSON.stringify({
      utrRef: nextRef,
      verifyDate: nextDate,
      verifyNotes: '',
      verifyConfirmed: false,
    });
  };

  const handleConfirmVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyTarget || verifyBusy) return;
    const cleanUtr = utrRef.trim();
    if (cleanUtr.length < 4) {
      setVerifyError('Enter a valid UTR or UPI transaction reference (at least 4 characters).');
      return;
    }
    if (!verifyConfirmed) {
      setVerifyError('Please confirm that you verified the payment credit in your bank or UPI app.');
      return;
    }
    setVerifyBusy(true);
    setVerifyError('');
    try {
      await verifyAndRecordUpiPaymentRequest(verifyTarget.paymentId, {
        transactionReference: cleanUtr,
        paymentDate: verifyDate,
        notes: verifyNotes.trim() || undefined,
      });
      setVerifyTarget(null);
    } catch (err) {
      setVerifyError(extractReadableError(err, 'Could not verify payment. Please try again.'));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleCancelRequest = async (req: UpiPaymentRequest) => {
    if (cancelBusyId) return;
    setCancelBusyId(req.paymentId);
    try {
      await cancelUpiPaymentRequest(req.paymentId);
    } catch (err) {
      pushToast({
        title: 'Could not cancel request',
        description: extractReadableError(err, 'Please try again.'),
        variant: 'error',
      });
    } finally {
      setCancelBusyId(null);
    }
  };

  const inputCls =
    'w-full px-3 py-2 text-xs rounded-[10px] border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)] placeholder:text-[var(--mute)] focus:outline-none focus:border-[var(--pri)] transition-colors';
  const labelCls = 'block text-xs font-medium text-[var(--mute)] mb-1.5';

  return (
    <section className="ig-card p-4 sm:p-[22px] min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
        <div>
          <h3 className="font-display text-[16px] font-semibold tracking-[-0.015em] text-[var(--ink)]">
            Tracked UPI QR Requests
          </h3>
          <p className="text-[11.5px] text-[var(--mute)] mt-0.5">
            Verify received payments with the UTR reference before marking an invoice paid.
          </p>
        </div>
        <span className="text-xs text-[var(--mute)] font-inter-num">
          {upiPaymentRequests.filter((r) => r.paymentStatus === 'Awaiting payment').length} awaiting
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--line)] text-[11px] uppercase tracking-[0.04em] text-[var(--mute)]">
              <th className="py-2 pr-3 font-medium">Reference / Client</th>
              <th className="py-2 px-3 font-medium">Amount</th>
              <th className="py-2 px-3 font-medium">Status</th>
              <th className="py-2 px-3 font-medium">UTR</th>
              <th className="py-2 pl-3 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {upiPaymentRequests.map((req) => (
              <tr key={req.paymentId} className="hover:bg-[var(--c2)]/35 transition-colors">
                <td className="py-2.5 pr-3">
                  <div className="font-medium text-[var(--ink)]">
                    {req.invoiceNumber || req.paymentDescription || 'UPI Request'}
                  </div>
                  <div className="text-[11px] text-[var(--mute)] truncate max-w-[220px]">
                    {req.customerName || req.upiId}
                  </div>
                </td>
                <td className="py-2.5 px-3 font-inter-num font-semibold text-[var(--ink)] whitespace-nowrap">
                  {formatInrAmount(req.amount)}
                </td>
                <td className="py-2.5 px-3 whitespace-nowrap">
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                      STATUS_STYLES[req.paymentStatus]
                    }`}
                  >
                    {req.paymentStatus}
                  </span>
                </td>
                <td className="py-2.5 px-3 font-inter-num text-[11px] text-[var(--mute)] whitespace-nowrap">
                  {req.transactionReference || '—'}
                </td>
                <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    {req.paymentStatus === 'Awaiting payment' && (
                      <>
                        <button
                          type="button"
                          onClick={() => openVerifyModal(req)}
                          className="px-2.5 py-1 text-[11px] font-medium rounded-full bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] text-[var(--ok)] hover:bg-[color-mix(in_srgb,var(--ok)_24%,transparent)] transition-colors"
                        >
                          Verify &amp; Record
                        </button>
                        <button
                          type="button"
                          title="Open in UPI QR generator"
                          onClick={() => onOpenRequestInGenerator(req)}
                          className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--pri)] hover:bg-[var(--c2)] transition-colors"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={cancelBusyId === req.paymentId}
                          title="Cancel request"
                          onClick={() => void handleCancelRequest(req)}
                          className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--warn)] hover:bg-[var(--c2)] disabled:opacity-45 transition-colors"
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      title="Delete request"
                      onClick={() => setDeleteTarget(req)}
                      className="p-1.5 rounded-full text-[var(--mute)] hover:text-[var(--bad)] hover:bg-[var(--c2)] transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Verification Modal */}
      {verifyTarget && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-4 font-sans"
            role="dialog"
            aria-modal="true"
            aria-labelledby="verify-upi-title"
          >
            <form
              onSubmit={handleConfirmVerify}
              className="my-auto w-full max-w-md bg-[var(--card)] border border-[var(--line)] rounded-[20px] p-5 sm:p-6 shadow-[var(--sh)] space-y-4 text-[var(--ink)]"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 id="verify-upi-title" className="font-display text-lg font-semibold">
                  Verify &amp; Record UPI Payment
                </h2>
                <button
                  type="button"
                  disabled={verifyBusy}
                  aria-label="Close verification dialog"
                  onClick={requestCloseVerify}
                  className="w-8 h-8 grid place-items-center rounded-full text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--c2)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3.5 rounded-[12px] bg-[var(--c2)]/65 border border-[var(--line)] text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--mute)]">Amount</span>
                  <strong className="font-inter-num text-[var(--ink)]">
                    {formatInrAmount(verifyTarget.amount)} INR
                  </strong>
                </div>
                {verifyTarget.invoiceNumber && (
                  <div className="flex justify-between">
                    <span className="text-[var(--mute)]">Invoice</span>
                    <span className="font-inter-num">{verifyTarget.invoiceNumber}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[var(--mute)]">UPI ID</span>
                  <span className="font-inter-num">{verifyTarget.upiId}</span>
                </div>
              </div>

              <p className="text-[11.5px] text-[var(--mute)] leading-relaxed">
                Check your bank statement or UPI app to confirm the funds were credited before recording this payment.
              </p>

              {verifyError && (() => {
                const isStatusOnlyFailure =
                  verifyError.toLowerCase().includes('already recorded') ||
                  verifyError.toLowerCase().includes('status failed');
                return (
                  <p
                    role="alert"
                    className={`text-xs rounded-[10px] border px-3 py-2 ${
                      isStatusOnlyFailure
                        ? 'border-[var(--warn)]/40 bg-[var(--warn)]/12 text-[var(--warn)]'
                        : 'border-[var(--bad)]/35 bg-[var(--bad)]/10 text-[var(--bad)]'
                    }`}
                  >
                    {isStatusOnlyFailure && (
                      <strong className="block font-semibold mb-0.5">
                        Payment saved — status update needs retry
                      </strong>
                    )}
                    {verifyError}
                  </p>
                );
              })()}

              <div>
                <label htmlFor="upi-utr-input" className={labelCls}>
                  UPI Transaction Reference (UTR / RRN) *
                </label>
                <input
                  id="upi-utr-input"
                  type="text"
                  required
                  minLength={4}
                  maxLength={120}
                  value={utrRef}
                  onChange={(e) => setUtrRef(e.target.value)}
                  placeholder="Enter 12-digit UTR or transaction reference"
                  className={`${inputCls} font-inter-num`}
                />
              </div>

              <div>
                <label htmlFor="upi-verify-date" className={labelCls}>
                  Payment Date *
                </label>
                <input
                  id="upi-verify-date"
                  type="date"
                  required
                  value={verifyDate}
                  onChange={(e) => setVerifyDate(e.target.value)}
                  className={`${inputCls} font-inter-num`}
                />
              </div>

              <div>
                <label htmlFor="upi-verify-notes" className={labelCls}>
                  Notes (optional)
                </label>
                <input
                  id="upi-verify-notes"
                  type="text"
                  value={verifyNotes}
                  onChange={(e) => setVerifyNotes(e.target.value)}
                  placeholder="Optional verification note"
                  className={inputCls}
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[var(--ink)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={verifyConfirmed}
                  onChange={(e) => setVerifyConfirmed(e.target.checked)}
                  className="mt-0.5 rounded accent-[var(--pri)]"
                />
                <span>
                  I verified in my bank or UPI app that{' '}
                  <strong className="font-inter-num">
                    {formatInrAmount(verifyTarget.amount)}
                  </strong>{' '}
                  was actually received.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={requestCloseVerify}
                  className="px-4 py-2 text-xs font-medium rounded-full border border-[var(--line)] bg-[var(--c2)] text-[var(--ink)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={verifyBusy}
                  className="px-4 py-2 text-xs font-medium rounded-full bg-[var(--ok)] text-white inline-flex items-center gap-1.5 disabled:opacity-55"
                >
                  {verifyBusy && <InlineSpinner className="w-3.5 h-3.5" />}
                  {verifyBusy ? 'Recording...' : 'Confirm & Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete QR payment request?"
        description="This removes the tracked QR request record. It does not delete any already-recorded payment or receipt."
        confirmLabel="Delete Request"
        destructive
        busy={deleteBusy}
        onCancel={() => {
          if (!deleteBusy) setDeleteTarget(null);
        }}
        onConfirm={async () => {
          if (!deleteTarget || deleteBusy) return;
          setDeleteBusy(true);
          try {
            await deleteUpiPaymentRequest(deleteTarget.paymentId);
            setDeleteTarget(null);
          } catch (err) {
            pushToast({
              title: 'Could not delete request',
              description: extractReadableError(err, 'Please try again.'),
              variant: 'error',
            });
          } finally {
            setDeleteBusy(false);
          }
        }}
      />
      <ConfirmDialog
        open={confirmDiscardVerify}
        title="Discard verification details?"
        description="You have unsaved UTR or verification notes. Closing now will discard them."
        confirmLabel="Discard"
        cancelLabel="Keep Editing"
        destructive
        onCancel={() => setConfirmDiscardVerify(false)}
        onConfirm={() => {
          setConfirmDiscardVerify(false);
          setVerifyTarget(null);
        }}
      />
    </section>
  );
};
