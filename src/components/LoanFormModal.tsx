import React, { useMemo, useState } from 'react';
import { CheckCircle2, ExternalLink, MessageSquare, QrCode, UserPlus, Users, X } from 'lucide-react';
import {
  createClientAndLoan,
  formatFriendlySaveError,
  logWhatsAppDispatch,
  sendWebhookDispatch,
} from '../services/lendingService';
import { sendWhatsAppWebMessage } from '../services/whatsappApi';
import { LENDING_LIMITS, type Client, type UserSettings } from '../types/lending';
import {
  addDaysISO,
  buildWhatsAppUrl,
  formatBRL,
  formatDateBR,
  formatPhoneDisplay,
  isValidPhoneDigits,
  maskPhoneInput,
  normalizeBrazilPhone,
  parseDecimalInput,
  renderWhatsAppMessage,
} from '../utils/formatters';

interface LoanFormModalProps {
  ownerId: string;
  clients: Client[];
  settings: UserSettings;
  preselectedClientId?: string;
  waConnected: boolean;
  onOpenWaConnect: () => void;
  onClose: () => void;
}

export const LoanFormModal: React.FC<LoanFormModalProps> = ({
  ownerId,
  clients,
  settings,
  preselectedClientId,
  waConnected,
  onOpenWaConnect,
  onClose,
}) => {
  const [clientMode, setClientMode] = useState<'new' | 'existing'>(
    preselectedClientId && clients.some((c) => c.id === preselectedClientId) ? 'existing' : 'new',
  );
  const [selectedClientId, setSelectedClientId] = useState(
    preselectedClientId || clients[0]?.id || '',
  );

  const [name, setName] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [cpf, setCpf] = useState('');
  const [clientNotes, setClientNotes] = useState('');

  const [principalStr, setPrincipalStr] = useState('1000');
  const [interestStr, setInterestStr] = useState(String(settings.defaultInterestRate ?? 20));
  const [installmentsStr, setInstallmentsStr] = useState('1');
  const [dueDate, setDueDate] = useState(addDaysISO(30));
  const [dueTime, setDueTime] = useState('09:00');
  const [loanNotes, setLoanNotes] = useState('');
  const [sendWhatsAppOnSave, setSendWhatsAppOnSave] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [createdResult, setCreatedResult] = useState<{
    loanId: string;
    clientId: string;
    clientName: string;
    clientPhone: string;
    message: string;
    waWebSent: boolean;
    apiSent: boolean;
    apiError?: string;
  } | null>(null);

  const principalAmount = Math.max(0, parseDecimalInput(principalStr));
  const interestRate = Math.max(0, parseDecimalInput(interestStr));
  const installments = Math.min(60, Math.max(1, parseInt(installmentsStr, 10) || 1));

  const totalAmount = useMemo(() => {
    return Math.round(principalAmount * (1 + interestRate / 100) * 100) / 100;
  }, [principalAmount, interestRate]);

  const installmentValue = useMemo(() => {
    return Math.round((totalAmount / installments) * 100) / 100;
  }, [totalAmount, installments]);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || null,
    [clients, selectedClientId],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (clientMode === 'new') {
      if (!name.trim()) {
        setError('Informe o nome completo do cliente.');
        return;
      }
      const normalizedPhone = normalizeBrazilPhone(phoneInput);
      if (!isValidPhoneDigits(normalizedPhone)) {
        setError('Informe um número de WhatsApp válido com DDD (ex: 11 99999-9999).');
        return;
      }
    } else if (!selectedClient) {
      setError('Selecione um cliente cadastrado.');
      return;
    }

    if (principalAmount <= 0 || principalAmount > LENDING_LIMITS.MAX_PRINCIPAL) {
      setError('Informe um valor emprestado maior que zero.');
      return;
    }
    if (!LENDING_LIMITS.DATE_REGEX.test(dueDate)) {
      setError('Selecione uma data de vencimento válida.');
      return;
    }
    if (!LENDING_LIMITS.TIME_REGEX.test(dueTime)) {
      setError('Selecione uma hora válida para a cobrança automática.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createClientAndLoan({
        ownerId,
        existingClient: clientMode === 'existing' ? selectedClient : null,
        newClient:
          clientMode === 'new'
            ? {
                name,
                phone: phoneInput,
                cpf,
                notes: clientNotes,
              }
            : undefined,
        principalAmount,
        interestRate,
        totalAmount,
        installments,
        dueDate,
        dueTime,
        notes: loanNotes,
      });

      const generatedMessage = renderWhatsAppMessage(settings.welcomeTemplate, {
        clientName: created.client.name,
        principalAmount,
        interestRate,
        totalAmount,
        paidAmount: 0,
        installments,
        dueDate,
        pixKey: settings.pixKey,
        lenderName: settings.lenderName,
        notes: loanNotes,
      });

      if (!sendWhatsAppOnSave) {
        onClose();
        return;
      }

      let waWebSent = false;
      let apiSent = false;
      let apiError: string | undefined;

      if (waConnected) {
        const res = await sendWhatsAppWebMessage(created.client.phone, generatedMessage);
        waWebSent = res.ok;
        apiError = res.error;

        await logWhatsAppDispatch({
          ownerId,
          loanId: created.loanId,
          currentSentCount: 0,
          clientId: created.client.id,
          clientName: created.client.name,
          clientPhone: created.client.phone,
          type: 'welcome',
          channel: 'whatsapp_web',
          status: res.ok ? 'sent' : 'failed',
          messagePreview: generatedMessage,
        });
      } else if (settings.webhookEnabled && settings.webhookUrl) {
        const res = await sendWebhookDispatch(settings.webhookUrl, {
          phone: created.client.phone,
          message: generatedMessage,
          clientName: created.client.name,
          loanId: created.loanId,
          type: 'welcome',
        });
        apiSent = res.ok;
        apiError = res.error;

        await logWhatsAppDispatch({
          ownerId,
          loanId: created.loanId,
          currentSentCount: 0,
          clientId: created.client.id,
          clientName: created.client.name,
          clientPhone: created.client.phone,
          type: 'welcome',
          channel: 'webhook_api',
          status: res.ok ? 'sent' : 'failed',
          messagePreview: generatedMessage,
        });
      }

      setCreatedResult({
        loanId: created.loanId,
        clientId: created.client.id,
        clientName: created.client.name,
        clientPhone: created.client.phone,
        message: generatedMessage,
        waWebSent,
        apiSent,
        apiError,
      });
    } catch (err) {
      setError(formatFriendlySaveError(err, 'Erro ao salvar empréstimo. Tente novamente.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (createdResult) {
    const waUrl = buildWhatsAppUrl(createdResult.clientPhone, createdResult.message);
    return (
      <div
        className="fixed inset-0 z-50 bg-slate-900/50 flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto"
        role="dialog"
        aria-modal="true"
      >
        <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg my-2 sm:my-8 max-h-[92dvh] overflow-y-auto">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
              <h2 className="font-display text-lg font-semibold text-slate-900">
                {createdResult.waWebSent || createdResult.apiSent
                  ? 'Empréstimo salvo e enviado no WhatsApp!'
                  : 'Empréstimo salvo e pronto para envio'}
              </h2>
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

          <div className="p-6 space-y-4">
            <div className="text-sm text-slate-600 space-y-1">
              <p>
                Cliente: <strong className="text-slate-900">{createdResult.clientName}</strong> ·{' '}
                <span className="font-mono-tabular">
                  {formatPhoneDisplay(createdResult.clientPhone)}
                </span>
              </p>
              <p className="font-mono-tabular">
                Total a receber: <strong className="text-slate-900">{formatBRL(totalAmount)}</strong>{' '}
                · Vencimento: {formatDateBR(dueDate)} às {dueTime}
              </p>
            </div>

            {createdResult.waWebSent && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                Mensagem enviada automaticamente pelo seu WhatsApp Web conectado!
              </div>
            )}

            {createdResult.apiSent && !createdResult.waWebSent && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                Mensagem disparada automaticamente pela sua API de WhatsApp.
              </div>
            )}

            {!createdResult.waWebSent && !createdResult.apiSent && !createdResult.apiError && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span>
                  Quer que o envio seja 100% automático sem precisar clicar? Conecte seu QR Code.
                </span>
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

            {createdResult.apiError && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                Não foi possível enviar automaticamente ({createdResult.apiError}). Use o botão
                abaixo para enviar pelo WhatsApp Web/App.
              </div>
            )}

            <div>
              <label htmlFor="created-wa-msg" className="block text-xs font-medium text-slate-700 mb-1.5">
                Mensagem gerada para o WhatsApp
              </label>
              <textarea
                id="created-wa-msg"
                rows={7}
                value={createdResult.message}
                onChange={(e) =>
                  setCreatedResult((prev) => (prev ? { ...prev, message: e.target.value } : null))
                }
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 resize-none"
              />
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-2">
              {createdResult.waWebSent || createdResult.apiSent ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center justify-center px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap min-h-[44px]"
                >
                  Concluir
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap min-h-[44px]"
                  >
                    Concluir sem abrir
                  </button>
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      void logWhatsAppDispatch({
                        ownerId,
                        loanId: createdResult.loanId,
                        currentSentCount: 0,
                        clientId: createdResult.clientId,
                        clientName: createdResult.clientName,
                        clientPhone: createdResult.clientPhone,
                        type: 'welcome',
                        channel: 'whatsapp_link',
                        status: 'opened',
                        messagePreview: createdResult.message,
                      });
                    }}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap min-h-[44px]"
                  >
                    <MessageSquare className="w-4 h-4 shrink-0" />
                    <span>Enviar no WhatsApp agora</span>
                    <ExternalLink className="w-4 h-4 shrink-0" />
                  </a>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="loan-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl my-2 sm:my-8 max-h-[92dvh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 id="loan-modal-title" className="font-display text-lg font-semibold text-slate-900">
            Cadastrar Cliente e Novo Empréstimo
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {clients.length > 0 && (
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setClientMode('new')}
                className={`inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  clientMode === 'new'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Novo cliente</span>
              </button>
              <button
                type="button"
                onClick={() => setClientMode('existing')}
                className={`inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  clientMode === 'existing'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Cliente cadastrado ({clients.length})</span>
              </button>
            </div>
          )}

          {clientMode === 'new' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="client-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Nome completo do cliente *
                </label>
                <input
                  id="client-name"
                  type="text"
                  required
                  maxLength={LENDING_LIMITS.MAX_NAME_LENGTH}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: João Silva"
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label htmlFor="client-phone" className="block text-xs font-medium text-slate-700 mb-1.5">
                  WhatsApp (com DDD) *
                </label>
                <input
                  id="client-phone"
                  type="tel"
                  required
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(maskPhoneInput(e.target.value))}
                  placeholder="(11) 99999-9999"
                  className="w-full px-3.5 py-2.5 text-sm font-mono-tabular text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label htmlFor="client-cpf" className="block text-xs font-medium text-slate-700 mb-1.5">
                  CPF / Documento (opcional)
                </label>
                <input
                  id="client-cpf"
                  type="text"
                  maxLength={LENDING_LIMITS.MAX_CPF_LENGTH}
                  value={cpf}
                  onChange={(e) => setCpf(e.target.value)}
                  placeholder="000.000.000-00"
                  className="w-full px-3.5 py-2.5 text-sm font-mono-tabular text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label htmlFor="client-notes" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Observação do cliente (opcional)
                </label>
                <input
                  id="client-notes"
                  type="text"
                  maxLength={LENDING_LIMITS.MAX_NOTES_LENGTH}
                  value={clientNotes}
                  onChange={(e) => setClientNotes(e.target.value)}
                  placeholder="Ex: Indicação, endereço..."
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="existing-client" className="block text-xs font-medium text-slate-700 mb-1.5">
                Selecione o cliente *
              </label>
              <select
                id="existing-client"
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {formatPhoneDisplay(c.phone)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 space-y-3 sm:space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
              <div>
                <label htmlFor="loan-principal" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Valor emprestado (R$) *
                </label>
                <input
                  id="loan-principal"
                  type="text"
                  inputMode="decimal"
                  required
                  value={principalStr}
                  onChange={(e) => setPrincipalStr(e.target.value)}
                  placeholder="1000,00"
                  className="w-full px-3.5 py-2.5 text-sm font-mono-tabular text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label htmlFor="loan-interest" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Juros (%) *
                </label>
                <input
                  id="loan-interest"
                  type="text"
                  inputMode="decimal"
                  required
                  value={interestStr}
                  onChange={(e) => setInterestStr(e.target.value)}
                  placeholder="20"
                  className="w-full px-3.5 py-2.5 text-sm font-mono-tabular text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label htmlFor="loan-installments" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Parcelas
                </label>
                <input
                  id="loan-installments"
                  type="number"
                  min="1"
                  max="60"
                  required
                  value={installmentsStr}
                  onChange={(e) => setInstallmentsStr(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono-tabular text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              <div>
                <label htmlFor="loan-due" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Data do vencimento *
                </label>
                <input
                  id="loan-due"
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono-tabular text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label htmlFor="loan-due-time" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Hora da cobrança *
                </label>
                <input
                  id="loan-due-time"
                  type="time"
                  required
                  value={dueTime}
                  onChange={(e) => setDueTime(e.target.value.slice(0, 5))}
                  className="w-full px-3 py-2.5 text-sm font-mono-tabular text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-sm">
            <div>
              <span className="text-slate-500">Total a receber: </span>
              <strong className="font-mono-tabular text-slate-900">{formatBRL(totalAmount)}</strong>
            </div>
            <div className="text-slate-600 font-mono-tabular text-xs">
              {installments}x de {formatBRL(installmentValue)} · Lucro de{' '}
              {formatBRL(Math.max(0, totalAmount - principalAmount))}
            </div>
          </div>

          <div>
            <label htmlFor="loan-notes" className="block text-xs font-medium text-slate-700 mb-1.5">
              Observações do acordo (opcional)
            </label>
            <input
              id="loan-notes"
              type="text"
              maxLength={LENDING_LIMITS.MAX_NOTES_LENGTH}
              value={loanNotes}
              onChange={(e) => setLoanNotes(e.target.value)}
              placeholder="Ex: Pagamento todo dia 10 via Pix"
              className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <label className="flex items-start gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={sendWhatsAppOnSave}
              onChange={(e) => setSendWhatsAppOnSave(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
            />
            <span className="text-sm text-slate-700">
              Enviar mensagem automaticamente para o WhatsApp do cliente após salvar
              {waConnected
                ? ' (WhatsApp Web conectado)'
                : settings.webhookEnabled && settings.webhookUrl
                  ? ' (disparo via API ativo)'
                  : ' (conecte o QR Code para envio em segundo plano)'}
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
              <MessageSquare className="w-4 h-4 shrink-0" />
              <span>
                {submitting
                  ? 'Salvando...'
                  : sendWhatsAppOnSave
                    ? 'Cadastrar e Enviar no Zap'
                    : 'Salvar Empréstimo'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
