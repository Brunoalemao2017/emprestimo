import React, { useMemo, useState } from 'react';
import { ExternalLink, Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react';
import {
  deleteClientRecord,
  formatFriendlySaveError,
  updateClientRecord,
} from '../services/lendingService';
import { LENDING_LIMITS, type Client, type Loan } from '../types/lending';
import {
  buildWhatsAppUrl,
  formatBRL,
  formatPhoneDisplay,
  isValidPhoneDigits,
  maskPhoneInput,
  normalizeBrazilPhone,
} from '../utils/formatters';

interface ClientsViewProps {
  clients: Client[];
  loans: Loan[];
  onNewLoanForClient: (clientId: string) => void;
  onNewClientAndLoan: () => void;
}

export const ClientsView: React.FC<ClientsViewProps> = ({
  clients,
  loans,
  onNewLoanForClient,
  onNewClientAndLoan,
}) => {
  const [search, setSearch] = useState('');
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCpf, setEditCpf] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const clientStats = useMemo(() => {
    const map = new Map<string, { activeCount: number; totalOpen: number }>();
    for (const loan of loans) {
      const current = map.get(loan.clientId) || { activeCount: 0, totalOpen: 0 };
      if (loan.status === 'active') {
        current.activeCount += 1;
        current.totalOpen += Math.max(0, loan.totalAmount - loan.paidAmount);
      }
      map.set(loan.clientId, current);
    }
    return map;
  }, [loans]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.includes(q.replace(/\D/g, '')) ||
        c.cpf.toLowerCase().includes(q),
    );
  }, [clients, search]);

  const startEdit = (client: Client) => {
    setEditingClient(client);
    setEditName(client.name);
    setEditPhone(maskPhoneInput(client.phone));
    setEditCpf(client.cpf);
    setEditNotes(client.notes);
    setFormError('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClient) return;
    setFormError('');

    if (!editName.trim()) {
      setFormError('Informe o nome do cliente.');
      return;
    }
    const normalized = normalizeBrazilPhone(editPhone);
    if (!isValidPhoneDigits(normalized)) {
      setFormError('Informe um WhatsApp válido com DDD.');
      return;
    }

    setSaving(true);
    try {
      await updateClientRecord(editingClient.id, {
        name: editName,
        phone: normalized,
        cpf: editCpf,
        notes: editNotes,
      });
      setEditingClient(null);
    } catch (err) {
      setFormError(formatFriendlySaveError(err, 'Não foi possível atualizar o cliente.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (clientId: string) => {
    await deleteClientRecord(clientId);
    setConfirmDeleteId(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente por nome, WhatsApp ou CPF..."
            className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        <div className="text-xs text-slate-500 font-mono-tabular whitespace-nowrap">
          {filtered.length} {filtered.length === 1 ? 'cliente' : 'clientes'}
        </div>
      </div>

      {clients.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-4">
          <div className="w-11 h-11 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
            <Users className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Nenhum cliente cadastrado
            </h3>
            <p className="text-sm text-slate-600 max-w-sm mx-auto">
              Cadastre seu primeiro cliente junto com um empréstimo para enviar os dados
              diretamente para o WhatsApp dele.
            </p>
          </div>
          <button
            type="button"
            onClick={onNewClientAndLoan}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Cadastrar Primeiro Cliente</span>
          </button>
        </div>
      ) : (
        <>
          {/* Mobile Client Cards (< md) */}
          <div className="md:hidden space-y-3">
            {filtered.map((client) => {
              const stats = clientStats.get(client.id) || { activeCount: 0, totalOpen: 0 };
              const chatUrl = buildWhatsAppUrl(
                client.phone,
                `Olá, ${client.name}! Tudo bem?`,
              );
              return (
                <div
                  key={client.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{client.name}</div>
                      <div className="text-xs font-mono-tabular text-slate-500">
                        {formatPhoneDisplay(client.phone)}
                      </div>
                      {(client.cpf || client.notes) && (
                        <div className="text-xs text-slate-500 mt-0.5 truncate">
                          {client.cpf ? `CPF ${client.cpf}` : ''}
                          {client.cpf && client.notes ? ' · ' : ''}
                          {client.notes}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs text-slate-500">Em aberto</div>
                      <div className="text-sm font-mono-tabular font-semibold text-slate-900">
                        {formatBRL(stats.totalOpen)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => onNewLoanForClient(client.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg min-h-[40px] whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>Emprestar</span>
                    </button>

                    <a
                      href={chatUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Abrir conversa no WhatsApp"
                      className="p-2 text-slate-600 hover:text-emerald-700 bg-slate-100 rounded-lg min-w-[40px] min-h-[40px] flex items-center justify-center"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>

                    <button
                      type="button"
                      onClick={() => startEdit(client)}
                      aria-label="Editar cliente"
                      className="p-2 text-slate-600 hover:text-slate-900 bg-slate-100 rounded-lg min-w-[40px] min-h-[40px] flex items-center justify-center"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>

                    {confirmDeleteId === client.id ? (
                      <button
                        type="button"
                        onClick={() => handleDelete(client.id)}
                        className="px-3 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg min-h-[40px] whitespace-nowrap"
                      >
                        Confirmar
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(client.id)}
                        aria-label="Excluir cliente"
                        className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg min-w-[40px] min-h-[40px] flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Client Table (>= md) */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Cliente</th>
                    <th className="py-3 px-4">WhatsApp</th>
                    <th className="py-3 px-4">Empréstimos Ativos</th>
                    <th className="py-3 px-4 text-right">Saldo em Aberto</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filtered.map((client) => {
                    const stats = clientStats.get(client.id) || { activeCount: 0, totalOpen: 0 };
                    const chatUrl = buildWhatsAppUrl(
                      client.phone,
                      `Olá, ${client.name}! Tudo bem?`,
                    );
                    return (
                      <tr key={client.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{client.name}</div>
                          <div className="text-xs text-slate-500">
                            {client.cpf ? `CPF ${client.cpf}` : 'Sem CPF informado'}
                            {client.notes ? ` · ${client.notes}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono-tabular text-slate-700 whitespace-nowrap">
                          {formatPhoneDisplay(client.phone)}
                        </td>
                        <td className="py-3 px-4 font-mono-tabular text-slate-700">
                          {stats.activeCount} {stats.activeCount === 1 ? 'ativo' : 'ativos'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-medium text-slate-900 whitespace-nowrap">
                          {formatBRL(stats.totalOpen)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onNewLoanForClient(client.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors whitespace-nowrap"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Emprestar</span>
                            </button>

                            <a
                              href={chatUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Abrir conversa no WhatsApp"
                              className="p-2 text-slate-600 hover:text-emerald-700 hover:bg-slate-100 rounded-md transition-colors"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>

                            <button
                              type="button"
                              onClick={() => startEdit(client)}
                              title="Editar cliente"
                              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>

                            {confirmDeleteId === client.id ? (
                              <button
                                type="button"
                                onClick={() => handleDelete(client.id)}
                                className="px-2.5 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md whitespace-nowrap"
                              >
                                Confirmar
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(client.id)}
                                title="Excluir cliente"
                                className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {editingClient && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md my-2 sm:my-8 max-h-[92dvh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900">Editar Cliente</h3>
              <button
                type="button"
                onClick={() => setEditingClient(null)}
                className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Nome *</label>
                <input
                  type="text"
                  required
                  maxLength={LENDING_LIMITS.MAX_NAME_LENGTH}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  WhatsApp (com DDD) *
                </label>
                <input
                  type="tel"
                  required
                  value={editPhone}
                  onChange={(e) => setEditPhone(maskPhoneInput(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">CPF</label>
                <input
                  type="text"
                  maxLength={LENDING_LIMITS.MAX_CPF_LENGTH}
                  value={editCpf}
                  onChange={(e) => setEditCpf(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Observações
                </label>
                <input
                  type="text"
                  maxLength={LENDING_LIMITS.MAX_NOTES_LENGTH}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingClient(null)}
                  className="px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  {saving ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
