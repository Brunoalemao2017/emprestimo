import React, { useEffect, useState } from 'react';
import { Check, Save } from 'lucide-react';
import { formatFriendlySaveError, saveUserSettings } from '../services/lendingService';
import { DEFAULT_TEMPLATES, LENDING_LIMITS, type UserSettings } from '../types/lending';

interface SettingsViewProps {
  userId: string;
  settings: UserSettings;
  settingsExist: boolean;
  onUpdated: (next: UserSettings) => void;
}

const TEMPLATE_TOKENS = [
  '{cliente}',
  '{valor_emprestado}',
  '{juros}',
  '{total}',
  '{valor_restante}',
  '{parcelas}',
  '{valor_parcela}',
  '{vencimento}',
  '{pix}',
  '{credor}',
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  userId,
  settings,
  settingsExist,
  onUpdated,
}) => {
  const [form, setForm] = useState<UserSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSavedBanner(false);

    const cleanWebhook = form.webhookUrl.trim();
    if (form.webhookEnabled) {
      if (!cleanWebhook.startsWith('https://')) {
        setError('A URL da API / Webhook deve começar com https://');
        return;
      }
    }

    setSaving(true);
    try {
      await saveUserSettings(userId, form, settingsExist);
      onUpdated(form);
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 3000);
    } catch (err) {
      setError(formatFriendlySaveError(err, 'Erro ao salvar configurações. Tente novamente.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="max-w-3xl space-y-8">
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Dados do Credor e Pix
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Essas informações são inseridas automaticamente nas mensagens enviadas aos clientes.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="s-lender" className="block text-xs font-medium text-slate-700 mb-1.5">
              Nome exibido para os clientes
            </label>
            <input
              id="s-lender"
              type="text"
              maxLength={LENDING_LIMITS.MAX_LENDER_NAME_LENGTH}
              value={form.lenderName}
              onChange={(e) => setForm({ ...form, lenderName: e.target.value })}
              placeholder="64 soluções"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div>
            <label htmlFor="s-pix" className="block text-xs font-medium text-slate-700 mb-1.5">
              Sua Chave Pix para recebimento
            </label>
            <input
              id="s-pix"
              type="text"
              maxLength={LENDING_LIMITS.MAX_PIX_KEY_LENGTH}
              value={form.pixKey}
              onChange={(e) => setForm({ ...form, pixKey: e.target.value })}
              placeholder="CPF, celular, e-mail ou chave aleatória"
              className="w-full px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div>
            <label htmlFor="s-rate" className="block text-xs font-medium text-slate-700 mb-1.5">
              Juros padrão (%)
            </label>
            <input
              id="s-rate"
              type="number"
              min="0"
              max={LENDING_LIMITS.MAX_INTEREST_RATE}
              step="0.5"
              value={form.defaultInterestRate}
              onChange={(e) =>
                setForm({ ...form, defaultInterestRate: Number(e.target.value) || 0 })
              }
              className="w-full px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Automação de Envio no WhatsApp
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Por padrão, o envio usa o WhatsApp oficial do seu aparelho/navegador em 1 clique.
            Opcionalmente, conecte um Webhook (Evolution API, Z-API, Make ou n8n) para disparo
            silencioso em segundo plano.
          </p>
        </div>

        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={form.webhookEnabled}
            onChange={(e) => setForm({ ...form, webhookEnabled: e.target.checked })}
            className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
          />
          <span className="text-sm text-slate-700">
            Ativar envio automático em segundo plano via API / Webhook HTTPS
          </span>
        </label>

        {form.webhookEnabled && (
          <div>
            <label htmlFor="s-webhook" className="block text-xs font-medium text-slate-700 mb-1.5">
              URL do Webhook / Endpoint WhatsApp (HTTPS)
            </label>
            <input
              id="s-webhook"
              type="url"
              maxLength={LENDING_LIMITS.MAX_WEBHOOK_URL_LENGTH}
              value={form.webhookUrl}
              onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })}
              placeholder="https://seu-servidor.com/webhook/whatsapp"
              className="w-full px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <p className="text-xs text-slate-500 mt-1.5">
              O sistema enviará um POST JSON com{' '}
              <span className="font-mono-tabular">
                {'{ phone, message, clientName, loanId, type }'}
              </span>
              .
            </p>
          </div>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Modelos de Mensagem
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Personalize os textos enviados aos clientes usando as variáveis disponíveis.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setForm({
                ...form,
                welcomeTemplate: DEFAULT_TEMPLATES.welcome,
                reminderTemplate: DEFAULT_TEMPLATES.reminder,
                receiptTemplate: DEFAULT_TEMPLATES.receipt,
              })
            }
            className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap self-start"
          >
            Restaurar padrão
          </button>
        </div>

        <div className="text-xs text-slate-500 leading-relaxed">
          Variáveis disponíveis:{' '}
          <span className="font-mono-tabular text-slate-700">
            {TEMPLATE_TOKENS.join(' · ')}
          </span>
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="t-welcome" className="block text-xs font-medium text-slate-700 mb-1.5">
              Mensagem ao cadastrar empréstimo
            </label>
            <textarea
              id="t-welcome"
              rows={6}
              required
              maxLength={LENDING_LIMITS.MAX_TEMPLATE_LENGTH}
              value={form.welcomeTemplate}
              onChange={(e) => setForm({ ...form, welcomeTemplate: e.target.value })}
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white"
            />
          </div>

          <div>
            <label htmlFor="t-reminder" className="block text-xs font-medium text-slate-700 mb-1.5">
              Mensagem de cobrança / lembrete
            </label>
            <textarea
              id="t-reminder"
              rows={5}
              required
              maxLength={LENDING_LIMITS.MAX_TEMPLATE_LENGTH}
              value={form.reminderTemplate}
              onChange={(e) => setForm({ ...form, reminderTemplate: e.target.value })}
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white"
            />
          </div>

          <div>
            <label htmlFor="t-receipt" className="block text-xs font-medium text-slate-700 mb-1.5">
              Mensagem de recibo de pagamento
            </label>
            <textarea
              id="t-receipt"
              rows={4}
              required
              maxLength={LENDING_LIMITS.MAX_TEMPLATE_LENGTH}
              value={form.receiptTemplate}
              onChange={(e) => setForm({ ...form, receiptTemplate: e.target.value })}
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white"
            />
          </div>
        </div>
      </section>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
          {error}
        </div>
      )}

      {savedBanner && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>Configurações salvas com sucesso.</span>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap min-h-[44px]"
        >
          <Save className="w-4 h-4 shrink-0" />
          <span>{saving ? 'Salvando...' : 'Salvar Configurações'}</span>
        </button>
      </div>
    </form>
  );
};
