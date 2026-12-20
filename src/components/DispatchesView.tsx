import React from 'react';
import { MessageSquare } from 'lucide-react';
import type { Dispatch } from '../types/lending';
import { formatPhoneDisplay } from '../utils/formatters';

interface DispatchesViewProps {
  dispatches: Dispatch[];
}

const TYPE_LABEL: Record<Dispatch['type'], string> = {
  welcome: 'Comprovante',
  reminder: 'Cobrança',
  receipt: 'Recibo',
};

const CHANNEL_LABEL: Record<Dispatch['channel'], string> = {
  whatsapp_link: 'WhatsApp Direto',
  webhook_api: 'API / Webhook',
  whatsapp_web: 'WhatsApp Web (Automático)',
};

const STATUS_LABEL: Record<Dispatch['status'], { label: string; cls: string }> = {
  opened: { label: 'Aberto no Zap', cls: 'text-emerald-700' },
  sent: { label: 'Enviado Automático', cls: 'text-emerald-700' },
  failed: { label: 'Falha no Envio', cls: 'text-red-600' },
};

export const DispatchesView: React.FC<DispatchesViewProps> = ({ dispatches }) => {
  if (dispatches.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
        <div className="w-11 h-11 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
          <MessageSquare className="w-5 h-5" />
        </div>
        <h3 className="font-display text-base font-semibold text-slate-900">
          Nenhum envio registrado ainda
        </h3>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Sempre que você enviar um comprovante, cobrança ou recibo para o WhatsApp de um cliente, o
          registro ficará salvo aqui.
        </p>
      </div>
    );
  }

  return (
    <>
      {/* Mobile Dispatch Cards (< md) */}
      <div className="md:hidden space-y-3">
        {dispatches.map((item) => {
          const dateText = item.createdAt
            ? item.createdAt.toDate().toLocaleString('pt-BR', {
                day: '2-digit',
                month: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              })
            : 'Agora';
          const statusMeta = STATUS_LABEL[item.status];
          return (
            <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 truncate">{item.clientName}</div>
                  <div className="text-xs font-mono-tabular text-slate-500">
                    {formatPhoneDisplay(item.clientPhone)} · {dateText}
                  </div>
                </div>
                <span className={`text-xs font-medium shrink-0 ${statusMeta.cls}`}>
                  {statusMeta.label}
                </span>
              </div>
              <div className="text-xs text-slate-500">
                {TYPE_LABEL[item.type]} · {CHANNEL_LABEL[item.channel]}
              </div>
              <p className="text-xs text-slate-700 bg-slate-50 border border-slate-100 rounded-lg p-2.5 line-clamp-3 whitespace-pre-line">
                {item.messagePreview}
              </p>
            </div>
          );
        })}
      </div>

      {/* Desktop Table (>= md) */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Data / Hora</th>
                <th className="py-3 px-4">Cliente</th>
                <th className="py-3 px-4">Tipo · Canal</th>
                <th className="py-3 px-4">Mensagem</th>
                <th className="py-3 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {dispatches.map((item) => {
                const dateText = item.createdAt
                  ? item.createdAt.toDate().toLocaleString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Agora';
                const statusMeta = STATUS_LABEL[item.status];
                return (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors align-top">
                    <td className="py-3 px-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                      {dateText}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{item.clientName}</div>
                      <div className="text-xs font-mono-tabular text-slate-500">
                        {formatPhoneDisplay(item.clientPhone)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {TYPE_LABEL[item.type]} · {CHANNEL_LABEL[item.channel]}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 max-w-md">
                      <p className="line-clamp-2 whitespace-pre-line">{item.messagePreview}</p>
                    </td>
                    <td className={`py-3 px-4 text-right text-xs font-medium whitespace-nowrap ${statusMeta.cls}`}>
                      {statusMeta.label}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
};
