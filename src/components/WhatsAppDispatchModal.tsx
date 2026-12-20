import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, QrCode, Send, X } from 'lucide-react';
import { logWhatsAppDispatch, sendWebhookDispatch } from '../services/lendingService';
import { sendWhatsAppWebMessage } from '../services/whatsappApi';
import type { DispatchType, Loan, UserSettings } from '../types/lending';
import {
  buildWhatsAppUrl,
  formatBRL,
  formatDateBR,
  formatPhoneDisplay,
  renderWhatsAppMessage,
} from '../utils/formatters';

interface WhatsAppDispatchModalProps {
  loan: Loan;
  clientPhone: string;
  clientName: string;
  settings: UserSettings;
  ownerId: string;
  initialType?: DispatchType;
  waConnected: boolean;
  autoSentViaWaWeb?: boolean;
  autoSentError?: string;
  onOpenWaConnect?: () => void;
  onClose: () => void;
}

const TYPE_LABELS: Record<DispatchType, string> = {
  welcome: 'Comprovante de Cadastro',
  reminder: 'Lembrete / Cobrança',
  receipt: 'Recibo de Pagamento',
};

export const WhatsAppDispatchModal: React.FC<WhatsAppDispatchModalProps> = ({
  loan,
  clientPhone,
  clientName,
  settings,
  ownerId,
  initialType = 'welcome',
  waConnected,
  autoSentViaWaWeb = false,
  autoSentError,
  onOpenWaConnect,
  onClose,
}) => {
  const [dispatchType, setDispatchType] = useState<DispatchType>(initialType);
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const [sendingWaWeb, setSendingWaWeb] = useState(false);
  const [sendingApi, setSendingApi] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    autoSentViaWaWeb
      ? {
          kind: 'success',
          text: 'Recibo enviado automaticamente pelo seu WhatsApp Web conectado!',
        }
      : autoSentError
        ? {
            kind: 'error',
            text: `Não foi possível enviar automaticamente (${autoSentError}). Você pode tentar novamente ou abrir pelo WhatsApp abaixo.`,
          }
        : null,
  );

  useEffect(() => {
    const template =
      dispatchType === 'welcome'
        ? settings.welcomeTemplate
        : dispatchType === 'reminder'
          ? settings.reminderTemplate
          : settings.receiptTemplate;

    setMessage(
      renderWhatsAppMessage(template, {
        clientName,
        principalAmount: loan.principalAmount,
        interestRate: loan.interestRate,
        totalAmount: loan.totalAmount,
        paidAmount: loan.paidAmount,
        installments: loan.installments,
        dueDate: loan.dueDate,
        pixKey: settings.pixKey,
        lenderName: settings.lenderName,
        notes: loan.notes,
      }),
    );
  }, [dispatchType, loan, clientName, settings]);

  const waUrl = buildWhatsAppUrl(clientPhone, message);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setFeedback({ kind: 'error', text: 'Não foi possível copiar automaticamente.' });
    }
  };

  const handleLinkClick = () => {
    void logWhatsAppDispatch({
      ownerId,
      loanId: loan.id,
      currentSentCount: loan.whatsAppSentCount,
      clientId: loan.clientId,
      clientName,
      clientPhone,
      type: dispatchType,
      channel: 'whatsapp_link',
      status: 'opened',
      messagePreview: message,
    });
  };

  const handleSendWaWeb = async () => {
    setSendingWaWeb(true);
    setFeedback(null);
    const res = await sendWhatsAppWebMessage(clientPhone, message);

    await logWhatsAppDispatch({
      ownerId,
      loanId: loan.id,
      currentSentCount: loan.whatsAppSentCount,
      clientId: loan.clientId,
      clientName,
      clientPhone,
      type: dispatchType,
      channel: 'whatsapp_web',
      status: res.ok ? 'sent' : 'failed',
      messagePreview: message,
    });

    setSendingWaWeb(false);
    if (res.ok) {
      setFeedback({
        kind: 'success',
        text: 'Mensagem enviada automaticamente pelo seu WhatsApp Web!',
      });
    } else {
      setFeedback({
        kind: 'error',
        text: `${res.error || 'Falha ao enviar pelo WhatsApp Web.'} Você pode usar o envio manual abaixo.`,
      });
    }
  };

  const handleSendApi = async () => {
    if (!settings.webhookUrl) return;
    setSendingApi(true);
    setFeedback(null);
    const res = await sendWebhookDispatch(settings.webhookUrl, {
      phone: clientPhone,
      message,
      clientName,
      loanId: loan.id,
      type: dispatchType,
    });

    await logWhatsAppDispatch({
      ownerId,
      loanId: loan.id,
      currentSentCount: loan.whatsAppSentCount,
      clientId: loan.clientId,
      clientName,
      clientPhone,
      type: dispatchType,
      channel: 'webhook_api',
      status: res.ok ? 'sent' : 'failed',
      messagePreview: message,
    });

    setSendingApi(false);
    if (res.ok) {
      setFeedback({ kind: 'success', text: 'Enviado automaticamente via Webhook/API.' });
    } else {
      setFeedback({
        kind: 'error',
        text: `${res.error || 'Falha na API.'} Use o botão abaixo para enviar pelo WhatsApp.`,
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg my-2 sm:my-8 max-h-[92dvh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 id="wa-modal-title" className="font-display text-lg font-semibold text-slate-900 truncate">
              Enviar para o WhatsApp
            </h2>
            <p className="text-xs text-slate-500 font-mono-tabular truncate">
              {clientName} · {formatPhoneDisplay(clientPhone)} · {formatBRL(loan.totalAmount)} · Vence{' '}
              {formatDateBR(loan.dueDate)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div>
            <span className="block text-xs font-medium text-slate-600 mb-2">
              Tipo de mensagem
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
              {(['welcome', 'reminder', 'receipt'] as DispatchType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setDispatchType(type)}
                  className={`px-2.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap truncate ${
                    dispatchType === type
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {TYPE_LABELS[type].split(' ')[0]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="wa-message-box" className="text-xs font-medium text-slate-700">
                Mensagem pronta (pode editar antes de enviar)
              </label>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copiada' : 'Copiar texto'}</span>
              </button>
            </div>
            <textarea
              id="wa-message-box"
              rows={8}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={1500}
              className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white resize-none leading-relaxed"
            />
          </div>

          {!waConnected && onOpenWaConnect && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span>Conecte o QR Code para enviar direto em 1 clique sem abrir outra janela.</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenWaConnect();
                }}
                className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap self-start sm:self-auto"
              >
                <QrCode className="w-3.5 h-3.5 shrink-0" />
                <span>Conectar QR Code</span>
              </button>
            </div>
          )}

          {feedback && (
            <div
              className={`p-3 rounded-lg text-xs border ${
                feedback.kind === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5 sm:gap-3 pt-2">
            {settings.webhookEnabled && settings.webhookUrl && (
              <button
                type="button"
                onClick={handleSendApi}
                disabled={sendingApi || !message.trim()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span>{sendingApi ? 'Enviando API...' : 'Disparar via API'}</span>
              </button>
            )}

            {waConnected ? (
              <>
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleLinkClick}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                >
                  <span>Link Manual</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
                <button
                  type="button"
                  onClick={handleSendWaWeb}
                  disabled={sendingWaWeb || !message.trim()}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  <span>{sendingWaWeb ? 'Enviando...' : 'Enviar Automático Agora'}</span>
                </button>
              </>
            ) : (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleLinkClick}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
              >
                <span>Abrir WhatsApp e Enviar</span>
                <ExternalLink className="w-4 h-4 shrink-0" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
