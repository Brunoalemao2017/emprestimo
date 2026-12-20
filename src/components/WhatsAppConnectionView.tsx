import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  LogOut,
  QrCode,
  RefreshCw,
  Send,
  Smartphone,
} from 'lucide-react';
import {
  connectWhatsAppWeb,
  disconnectWhatsAppWeb,
  getWhatsAppStatus,
  type DueScheduleState,
  type WaStatusSnapshot,
} from '../services/whatsappApi';
import { DEFAULT_AUTO_DUE_TEMPLATE } from '../types/lending';
import { formatPhoneDisplay } from '../utils/formatters';

interface WhatsAppConnectionViewProps {
  waStatus: WaStatusSnapshot;
  onStatusChange: (next: WaStatusSnapshot) => void;
  dueSchedule: DueScheduleState | null;
  dueTodayCount: number;
  onSaveDueSchedule: (next: {
    enabled: boolean;
    sendHour: number;
    customTemplate: string;
  }) => Promise<void>;
  onRunDueNow: () => Promise<{ sentCount: number; failedCount: number; skippedCount: number }>;
}

export const WhatsAppConnectionView: React.FC<WhatsAppConnectionViewProps> = ({
  waStatus,
  onStatusChange,
  dueSchedule,
  dueTodayCount,
  onSaveDueSchedule,
  onRunDueNow,
}) => {
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');

  const [autoEnabled, setAutoEnabled] = useState(dueSchedule?.enabled ?? true);
  const [sendHour, setSendHour] = useState(dueSchedule?.sendHour ?? 9);
  const [customTemplate, setCustomTemplate] = useState(
    dueSchedule?.customTemplate || DEFAULT_AUTO_DUE_TEMPLATE,
  );
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [runningNow, setRunningNow] = useState(false);
  const [scheduleFeedback, setScheduleFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!dueSchedule) return;
    setAutoEnabled(dueSchedule.enabled);
    setSendHour(dueSchedule.sendHour);
    setCustomTemplate(dueSchedule.customTemplate || DEFAULT_AUTO_DUE_TEMPLATE);
  }, [dueSchedule]);

  const refreshStatus = useCallback(async () => {
    try {
      const snap = await getWhatsAppStatus();
      onStatusChange(snap);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Falha ao verificar conexão.');
    }
  }, [onStatusChange]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (waStatus.status !== 'qr' && waStatus.status !== 'connecting') {
      return;
    }
    const timer = setInterval(() => {
      void refreshStatus();
    }, 2200);
    return () => clearInterval(timer);
  }, [waStatus.status, refreshStatus]);

  const handleConnect = async (forceFresh = false) => {
    setBusy(true);
    setLocalError('');
    try {
      const snap = await connectWhatsAppWeb(forceFresh);
      onStatusChange(snap);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Não foi possível gerar o QR Code.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setLocalError('');
    try {
      const snap = await disconnectWhatsAppWeb();
      onStatusChange(snap);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Erro ao desconectar WhatsApp Web.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSchedule(true);
    setScheduleFeedback(null);
    try {
      await onSaveDueSchedule({
        enabled: autoEnabled,
        sendHour,
        customTemplate: customTemplate.trim() || DEFAULT_AUTO_DUE_TEMPLATE,
      });
      setScheduleFeedback({
        kind: 'success',
        text: `Agendamento salvo! Envios automáticos programados para ${String(sendHour).padStart(2, '0')}:00 (horário de Brasília).`,
      });
    } catch (err) {
      setScheduleFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível salvar o agendamento.',
      });
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleRunNow = async () => {
    setRunningNow(true);
    setScheduleFeedback(null);
    try {
      const res = await onRunDueNow();
      if (res.sentCount === 0 && res.failedCount === 0 && res.skippedCount === 0) {
        setScheduleFeedback({
          kind: 'success',
          text: 'Nenhum empréstimo em aberto vence hoje.',
        });
      } else if (res.sentCount > 0) {
        setScheduleFeedback({
          kind: 'success',
          text: `${res.sentCount} cobrança(s) de vencimento enviada(s) automaticamente agora.${res.skippedCount > 0 ? ` (${res.skippedCount} já enviada(s) hoje.)` : ''}`,
        });
      } else if (res.skippedCount > 0 && res.failedCount === 0) {
        setScheduleFeedback({
          kind: 'success',
          text: 'Todos os clientes com vencimento hoje já receberam a notificação.',
        });
      } else {
        setScheduleFeedback({
          kind: 'error',
          text: `Falha ao enviar ${res.failedCount} cobrança(s). Verifique se o número possui WhatsApp.`,
        });
      }
    } catch (err) {
      setScheduleFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Erro ao disparar cobranças de hoje.',
      });
    } finally {
      setRunningNow(false);
    }
  };

  const displayError = localError || waStatus.error;
  const sentTodayCount = dueSchedule?.sentToday.filter((r) => r.status === 'sent').length ?? 0;

  return (
    <div className="max-w-3xl space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
                WhatsApp Web (Envio Automático)
              </h2>
              <p className="text-xs sm:text-sm text-slate-600">
                Conecte seu WhatsApp lendo o QR Code para enviar mensagens automaticamente ao
                cadastrar clientes ou baixar pagamentos.
              </p>
            </div>
          </div>

          <div className="shrink-0">
            {waStatus.status === 'connected' ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Conectado</span>
              </span>
            ) : waStatus.status === 'connecting' || waStatus.status === 'qr' ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{waStatus.status === 'qr' ? 'Aguardando leitura' : 'Conectando...'}</span>
              </span>
            ) : (
              <span className="text-xs font-medium text-slate-500">Desconectado</span>
            )}
          </div>
        </div>

        {waStatus.status === 'connected' ? (
          <div className="space-y-5">
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-white border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-emerald-950">
                    WhatsApp conectado e pronto para envio automático
                  </div>
                  <div className="text-xs text-emerald-800 font-mono-tabular truncate">
                    {waStatus.connectedPhone
                      ? `Número conectado: ${formatPhoneDisplay(waStatus.connectedPhone)}`
                      : 'Sessão ativa no WhatsApp Web'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleDisconnect}
                disabled={busy}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap min-h-[44px]"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>{busy ? 'Desconectando...' : 'Desconectar'}</span>
              </button>
            </div>

            <div className="text-xs sm:text-sm text-slate-600 space-y-1.5">
              <p className="font-medium text-slate-900">Como funciona agora:</p>
              <p>
                • Ao clicar em <strong>Cadastrar e Enviar no Zap</strong>, a mensagem é enviada
                automaticamente em segundos para o WhatsApp do cliente.
              </p>
              <p>
                • No dia do vencimento, cada cliente recebe a cobrança automática no horário
                escolhido no cadastro (padrão <strong>09:00</strong>).
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div className="flex flex-col items-center justify-center bg-slate-50 border border-slate-200 rounded-xl p-6 min-h-[290px]">
              {waStatus.qrDataUrl ? (
                <div className="space-y-3 text-center">
                  <img
                    src={waStatus.qrDataUrl}
                    alt="QR Code WhatsApp Web"
                    className="w-56 h-56 sm:w-64 sm:h-64 rounded-lg bg-white p-2 border border-slate-200 mx-auto"
                  />
                  <p className="text-xs text-slate-500">
                    Escaneie com o WhatsApp do seu celular. Atualiza automaticamente.
                  </p>
                </div>
              ) : waStatus.status === 'connecting' || busy ? (
                <div className="text-center space-y-3">
                  <Loader2 className="w-8 h-8 text-emerald-700 animate-spin mx-auto" />
                  <p className="text-sm font-medium text-slate-700">Gerando QR Code...</p>
                  <p className="text-xs text-slate-500 max-w-xs">
                    Aguarde alguns segundos enquanto conectamos ao WhatsApp Web.
                  </p>
                </div>
              ) : (
                <div className="text-center space-y-4">
                  <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 text-slate-500 flex items-center justify-center mx-auto">
                    <QrCode className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-slate-900">QR Code ainda não gerado</p>
                    <p className="text-xs text-slate-500 max-w-xs">
                      Clique no botão ao lado para gerar o QR Code e parear seu número.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-5">
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">Passo a passo para conectar:</h3>
                <ol className="space-y-2.5 text-xs sm:text-sm text-slate-600">
                  <li className="flex gap-2.5">
                    <span className="font-mono-tabular font-semibold text-emerald-700">1.</span>
                    <span>Clique em <strong>Gerar QR Code</strong> abaixo.</span>
                  </li>
                  <li className="flex gap-2.5">
                    <span className="font-mono-tabular font-semibold text-emerald-700">2.</span>
                    <span>
                      No celular, abra o <strong>WhatsApp</strong>, toque em{' '}
                      <strong>Dispositivos conectados</strong> e depois em{' '}
                      <strong>Conectar dispositivo</strong>.
                    </span>
                  </li>
                  <li className="flex gap-2.5">
                    <span className="font-mono-tabular font-semibold text-emerald-700">3.</span>
                    <span>Aponte a câmera para o QR Code exibido ao lado.</span>
                  </li>
                </ol>
              </div>

              {displayError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {displayError}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleConnect(waStatus.status === 'qr' || waStatus.status === 'error')}
                  disabled={busy}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap min-h-[44px]"
                >
                  {waStatus.status === 'qr' ? (
                    <>
                      <RefreshCw className="w-4 h-4 shrink-0" />
                      <span>Atualizar QR Code</span>
                    </>
                  ) : (
                    <>
                      <QrCode className="w-4 h-4 shrink-0" />
                      <span>{busy ? 'Conectando...' : 'Gerar QR Code'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Scheduled 9:00 AM Due-Date Notification Card */}
      <form
        onSubmit={handleSaveSchedule}
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Cobrança Automática no Vencimento
              </h3>
              <p className="text-xs sm:text-sm text-slate-600">
                Dispara automaticamente no horário escolhido em cada empréstimo (ou no horário padrão
                abaixo), avisando que é uma mensagem automática e para desconsiderar se já pagou.
              </p>
            </div>
          </div>

          <div className="text-xs font-mono-tabular text-slate-600 shrink-0">
            {dueTodayCount} vencendo hoje · {sentTodayCount} enviado(s)
          </div>
        </div>

        <label className="flex items-start gap-3 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoEnabled}
            onChange={(e) => setAutoEnabled(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
          />
          <span className="text-sm text-slate-800 font-medium">
            Ativar envio automático no dia do vencimento
          </span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="due-hour" className="block text-xs font-medium text-slate-700 mb-1.5">
              Horário padrão (para empréstimos sem hora)
            </label>
            <select
              id="due-hour"
              value={sendHour}
              onChange={(e) => setSendHour(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 text-sm font-mono-tabular text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {[7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20].map((h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, '0')}:00 {h === 9 ? '(Recomendado)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={handleRunNow}
              disabled={runningNow || waStatus.status !== 'connected'}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap min-h-[44px]"
            >
              <Send className="w-4 h-4 shrink-0" />
              <span>
                {runningNow
                  ? 'Enviando vencimentos...'
                  : 'Enviar vencimentos de hoje agora'}
              </span>
            </button>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label htmlFor="due-template" className="text-xs font-medium text-slate-700">
              Texto da notificação automática do vencimento
            </label>
            <button
              type="button"
              onClick={() => setCustomTemplate(DEFAULT_AUTO_DUE_TEMPLATE)}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              Restaurar padrão
            </button>
          </div>
          <textarea
            id="due-template"
            rows={6}
            value={customTemplate}
            onChange={(e) => setCustomTemplate(e.target.value)}
            maxLength={1200}
            className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white resize-none leading-relaxed"
          />
        </div>

        {scheduleFeedback && (
          <div
            className={`p-3 rounded-lg text-xs border flex items-center gap-2 ${
              scheduleFeedback.kind === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {scheduleFeedback.kind === 'success' && <Check className="w-4 h-4 shrink-0" />}
            <span>{scheduleFeedback.text}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingSchedule}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap min-h-[44px]"
          >
            <span>{savingSchedule ? 'Salvando...' : 'Salvar Agendamento'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

