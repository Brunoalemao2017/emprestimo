import React, { useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { formatFriendlySaveError, recordLoanPayment } from '../services/lendingService';
import type { Loan } from '../types/lending';
import { formatBRL, parseDecimalInput } from '../utils/formatters';

interface PaymentModalProps {
  loan: Loan;
  clientName: string;
  onClose: () => void;
  onSavedAndSendReceipt: (updatedLoan: Loan) => Promise<void> | void;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  loan,
  clientName,
  onClose,
  onSavedAndSendReceipt,
}) => {
  const remaining = Math.max(0, Math.round((loan.totalAmount - loan.paidAmount) * 100) / 100);
  const installmentSuggested =
    loan.installments > 1
      ? Math.min(remaining, Math.round((loan.totalAmount / loan.installments) * 100) / 100)
      : remaining;

  const [amountStr, setAmountStr] = useState(String(installmentSuggested));
  const [sendReceipt, setSendReceipt] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const parsedAmount = Math.max(0, parseDecimalInput(amountStr));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (parsedAmount <= 0 || parsedAmount > remaining + 0.01) {
      setError(`Informe um valor entre R$ 0,01 e ${formatBRL(remaining)}.`);
      return;
    }

    setSubmitting(true);
    try {
      const { newPaidAmount, newStatus } = await recordLoanPayment(loan, parsedAmount);
      const updatedLoan: Loan = {
        ...loan,
        paidAmount: newPaidAmount,
        status: newStatus,
      };
      if (sendReceipt) {
        await onSavedAndSendReceipt(updatedLoan);
      } else {
        onClose();
      }
    } catch (err) {
      setError(formatFriendlySaveError(err, 'Não foi possível registrar o pagamento. Tente novamente.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md my-2 sm:my-8 max-h-[92dvh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 id="payment-modal-title" className="font-display text-lg font-semibold text-slate-900 truncate">
              Registrar Pagamento
            </h2>
            <p className="text-xs text-slate-500 font-mono-tabular truncate">
              {clientName} · Restante: {formatBRL(remaining)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="payment-amount" className="text-xs font-medium text-slate-700">
                Valor recebido (R$)
              </label>
              <button
                type="button"
                onClick={() => setAmountStr(String(remaining))}
                className="text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
              >
                Quitar total ({formatBRL(remaining)})
              </button>
            </div>
            <input
              id="payment-amount"
              type="text"
              inputMode="decimal"
              required
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              className="w-full px-3.5 py-2.5 text-base font-mono-tabular text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 text-xs text-slate-600 flex items-center justify-between font-mono-tabular">
            <span>Novo saldo após baixa:</span>
            <strong className="text-slate-900">
              {formatBRL(Math.max(0, remaining - parsedAmount))}
            </strong>
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={sendReceipt}
              onChange={(e) => setSendReceipt(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
            />
            <span className="text-sm text-slate-700">
              Enviar recibo de confirmação no WhatsApp do cliente
            </span>
          </label>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 sm:gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap min-h-[44px]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap min-h-[44px]"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{submitting ? 'Registrando...' : 'Confirmar Pagamento'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
