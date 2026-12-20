import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  CheckCircle2,
  Clock,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  QrCode,
  Search,
  Settings,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ClientsView } from './components/ClientsView';
import { DispatchesView } from './components/DispatchesView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoanFormModal } from './components/LoanFormModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PaymentModal } from './components/PaymentModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettingsView } from './components/SettingsView';
import { SignInView } from './components/SignInView';
import { WhatsAppConnectionView } from './components/WhatsAppConnectionView';
import { WhatsAppDispatchModal } from './components/WhatsAppDispatchModal';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  buildDefaultUserSettings,
  deleteLoanRecord,
  fetchUserSettings,
  logWhatsAppDispatch,
} from './services/lendingService';
import {
  ackDueLogs,
  getDueScheduleState,
  getWhatsAppStatus,
  runDueRemindersNow,
  sendWhatsAppWebMessage,
  syncDueSchedule,
  type DueScheduleState,
  type DueSentRecord,
  type ScheduledLoanPayload,
  type WaStatusSnapshot,
} from './services/whatsappApi';
import {
  DEFAULT_AUTO_DUE_TEMPLATE,
  type Client,
  type Dispatch,
  type DispatchType,
  type Loan,
  type LoanFilterTab,
  type UserSettings,
} from './types/lending';
import {
  formatBRL,
  formatDateBR,
  formatPhoneDisplay,
  getDaysOverdue,
  getTodayISODate,
  isLoanDueSoon,
  isLoanOverdue,
  renderWhatsAppMessage,
} from './utils/formatters';

type ActiveSection = 'loans' | 'clients' | 'whatsapp' | 'dispatches' | 'settings';

const SECTION_TITLES: Record<ActiveSection, string> = {
  loans: 'Empréstimos',
  clients: 'Clientes',
  whatsapp: 'Conexão WhatsApp',
  dispatches: 'Histórico do WhatsApp',
  settings: 'Configurações',
};

function AppContent() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [activeSection, setActiveSection] = useState<ActiveSection>('loans');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [clients, setClients] = useState<Client[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [dispatches, setDispatches] = useState<Dispatch[]>([]);
  const [dataLoading, setDataLoading] = useState(true);

  const [settings, setSettings] = useState<UserSettings>(() => buildDefaultUserSettings(''));
  const [settingsExist, setSettingsExist] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<LoanFilterTab>('all');

  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [preselectedClientId, setPreselectedClientId] = useState<string | undefined>(undefined);
  const [paymentModalLoan, setPaymentModalLoan] = useState<Loan | null>(null);
  const [whatsAppModalState, setWhatsAppModalState] = useState<{
    loan: Loan;
    initialType: DispatchType;
    autoSentViaWaWeb?: boolean;
    autoSentError?: string;
  } | null>(null);
  const [waStatus, setWaStatus] = useState<WaStatusSnapshot>({
    status: 'disconnected',
    qrDataUrl: null,
    connectedPhone: null,
    error: null,
  });
  const [dueSchedule, setDueSchedule] = useState<DueScheduleState | null>(null);
  const [confirmDeleteLoanId, setConfirmDeleteLoanId] = useState<string | null>(null);
  const syncedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setClients([]);
        setLoans([]);
        setDispatches([]);
        setWaStatus({
          status: 'disconnected',
          qrDataUrl: null,
          connectedPhone: null,
          error: null,
        });
        setDueSchedule(null);
        syncedKeysRef.current.clear();
        setDataLoading(false);
      }
    });
    return unsubscribe;
  }, []);

  const uid = user?.uid || null;

  useEffect(() => {
    if (!authReady || !uid) return;
    setDataLoading(true);

    fetchUserSettings(uid, user?.displayName)
      .then(({ settings: loaded, exists }) => {
        setSettings(loaded);
        setSettingsExist(exists);
      })
      .catch((err) => {
        console.warn('Não foi possível carregar as configurações:', err);
      });

    getWhatsAppStatus()
      .then((snap) => setWaStatus(snap))
      .catch(() => {
        // Ignore initial WA status error when server is restarting
      });

    getDueScheduleState()
      .then((state) => setDueSchedule(state))
      .catch(() => {
        // Ignore initial schedule fetch error
      });

    const clientsQ = query(
      collection(db, 'clients'),
      where('ownerId', '==', uid),
      limit(200),
    );
    const loansQ = query(
      collection(db, 'loans'),
      where('ownerId', '==', uid),
      limit(200),
    );
    const dispatchesQ = query(
      collection(db, 'dispatches'),
      where('ownerId', '==', uid),
      limit(100),
    );

    const sortByCreatedDesc = <T extends { createdAt: { toMillis: () => number } | null }>(
      items: T[],
    ) =>
      [...items].sort(
        (a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now()),
      );

    const safeSnapshotError = (col: string) => (err: unknown) => {
      try {
        handleFirestoreError(err, OperationType.LIST, col);
      } catch {
        // Error already logged by handleFirestoreError; avoid uncaught async throw
      }
      setDataLoading(false);
    };

    const unsubClients = onSnapshot(
      clientsQ,
      (snap) => {
        setClients(
          sortByCreatedDesc(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<Client, 'id'>),
            })),
          ),
        );
      },
      safeSnapshotError('clients'),
    );

    const unsubLoans = onSnapshot(
      loansQ,
      (snap) => {
        setLoans(
          sortByCreatedDesc(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<Loan, 'id'>),
            })),
          ),
        );
        setDataLoading(false);
      },
      safeSnapshotError('loans'),
    );

    const unsubDispatches = onSnapshot(
      dispatchesQ,
      (snap) => {
        setDispatches(
          sortByCreatedDesc(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<Dispatch, 'id'>),
            })),
          ),
        );
      },
      safeSnapshotError('dispatches'),
    );

    return () => {
      unsubClients();
      unsubLoans();
      unsubDispatches();
    };
  }, [authReady, uid, user?.displayName]);

  const clientMap = useMemo(() => {
    const map = new Map<string, Client>();
    for (const c of clients) {
      map.set(c.id, c);
    }
    return map;
  }, [clients]);

  const activeScheduledLoans = useMemo<ScheduledLoanPayload[]>(() => {
    return loans
      .filter((loan) => loan.status === 'active' && loan.totalAmount - loan.paidAmount > 0.01)
      .map((loan) => {
        const resolved = clientMap.get(loan.clientId);
        return {
          loanId: loan.id,
          clientId: loan.clientId,
          clientName: resolved?.name || loan.clientName,
          clientPhone: resolved?.phone || loan.clientPhone,
          principalAmount: loan.principalAmount,
          interestRate: loan.interestRate,
          totalAmount: loan.totalAmount,
          paidAmount: loan.paidAmount,
          installments: loan.installments,
          dueDate: loan.dueDate,
          dueTime: loan.dueTime || '09:00',
          whatsAppSentCount: loan.whatsAppSentCount,
          notes: loan.notes,
        };
      });
  }, [loans, clientMap]);

  const dueTodayCount = useMemo(() => {
    const today = dueSchedule?.brasiliaNow.dateISO || getTodayISODate();
    return activeScheduledLoans.filter((loan) => loan.dueDate === today).length;
  }, [activeScheduledLoans, dueSchedule?.brasiliaNow.dateISO]);

  const syncPendingDueLogs = useCallback(
    async (pendingLogs: DueSentRecord[]) => {
      if (!uid || pendingLogs.length === 0) return;
      const loanIds = new Set(loans.map((l) => l.id));
      const ackKeys: string[] = [];

      for (const item of pendingLogs) {
        if (syncedKeysRef.current.has(item.dispatchKey)) continue;
        syncedKeysRef.current.add(item.dispatchKey);

        if (!loanIds.has(item.loanId)) {
          ackKeys.push(item.dispatchKey);
          continue;
        }

        try {
          const currentLoan = loans.find((l) => l.id === item.loanId);
          await logWhatsAppDispatch({
            ownerId: uid,
            loanId: item.loanId,
            currentSentCount: currentLoan?.whatsAppSentCount ?? item.whatsAppSentCountBefore,
            clientId: item.clientId,
            clientName: item.clientName,
            clientPhone: item.clientPhone,
            type: 'reminder',
            channel: 'whatsapp_web',
            status: item.status,
            messagePreview: item.messagePreview,
          });
          ackKeys.push(item.dispatchKey);
        } catch {
          syncedKeysRef.current.delete(item.dispatchKey);
        }
      }

      if (ackKeys.length > 0) {
        await ackDueLogs(ackKeys).catch(() => undefined);
      }
    },
    [uid, loans],
  );

  useEffect(() => {
    if (!authReady || !uid) return;

    const refreshConnection = () => {
      getWhatsAppStatus()
        .then((snap) => setWaStatus(snap))
        .catch(() => undefined);
    };

    const fastInterval =
      waStatus.status === 'connecting' ? setInterval(refreshConnection, 2500) : null;
    const slowInterval = setInterval(refreshConnection, 30_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshConnection();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (fastInterval) clearInterval(fastInterval);
      clearInterval(slowInterval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [authReady, uid, waStatus.status]);

  useEffect(() => {
    if (!authReady || !uid || dataLoading) return;

    let cancelled = false;
    syncDueSchedule({
      enabled: dueSchedule?.enabled ?? true,
      sendHour: dueSchedule?.sendHour ?? 9,
      lenderName: settings.lenderName,
      pixKey: settings.pixKey,
      customTemplate: dueSchedule?.customTemplate ?? DEFAULT_AUTO_DUE_TEMPLATE,
      activeLoans: activeScheduledLoans,
    })
      .then((nextState) => {
        if (cancelled) return;
        setDueSchedule((prev) => prev ?? nextState);
        if (nextState.pendingSyncLogs.length > 0) {
          void syncPendingDueLogs(nextState.pendingSyncLogs);
        }
      })
      .catch(() => {
        // Ignore transient background sync errors
      });

    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    uid,
    dataLoading,
    dueSchedule?.enabled,
    dueSchedule?.sendHour,
    dueSchedule?.customTemplate,
    settings.lenderName,
    settings.pixKey,
    activeScheduledLoans,
    syncPendingDueLogs,
  ]);

  useEffect(() => {
    if (!authReady || !uid || dataLoading) return;
    const timer = setInterval(() => {
      getDueScheduleState()
        .then((nextState) => {
          setDueSchedule(nextState);
          if (nextState.pendingSyncLogs.length > 0) {
            void syncPendingDueLogs(nextState.pendingSyncLogs);
          }
        })
        .catch(() => undefined);
    }, 30_000);
    return () => clearInterval(timer);
  }, [authReady, uid, dataLoading, syncPendingDueLogs]);

  const kpis = useMemo(() => {
    let totalLentActive = 0;
    let totalReceivable = 0;
    let totalReceived = 0;
    let totalOverdue = 0;
    let overdueCount = 0;

    for (const loan of loans) {
      totalReceived += loan.paidAmount;
      if (loan.status === 'active') {
        const remaining = Math.max(0, loan.totalAmount - loan.paidAmount);
        totalLentActive += loan.principalAmount;
        totalReceivable += remaining;
        if (isLoanOverdue(loan)) {
          totalOverdue += remaining;
          overdueCount += 1;
        }
      }
    }

    return {
      totalLentActive,
      totalReceivable,
      totalReceived,
      totalOverdue,
      overdueCount,
    };
  }, [loans]);

  const filteredLoans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return loans.filter((loan) => {
      const resolvedClient = clientMap.get(loan.clientId);
      const cName = resolvedClient?.name || loan.clientName;
      const cPhone = resolvedClient?.phone || loan.clientPhone;

      if (q) {
        const digits = q.replace(/\D/g, '');
        const matchName = cName.toLowerCase().includes(q);
        const matchPhone = digits ? cPhone.includes(digits) : false;
        if (!matchName && !matchPhone) return false;
      }

      if (filterTab === 'active') return loan.status === 'active';
      if (filterTab === 'overdue') return isLoanOverdue(loan);
      if (filterTab === 'due_soon') return isLoanDueSoon(loan);
      if (filterTab === 'paid') return loan.status === 'paid';
      return true;
    });
  }, [loans, clientMap, searchQuery, filterTab]);

  const openNewLoanModal = (clientId?: string) => {
    setPreselectedClientId(clientId);
    setLoanModalOpen(true);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Carregando...</div>
      </div>
    );
  }

  if (!user) {
    return <SignInView />;
  }

  const waConnected = waStatus.status === 'connected';

  const navItems: { id: ActiveSection; label: string; icon: React.ReactNode; badge?: string }[] = [
    { id: 'loans', label: 'Empréstimos', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
    { id: 'clients', label: 'Clientes', icon: <Users className="w-4 h-4 shrink-0" /> },
    {
      id: 'whatsapp',
      label: 'Conexão WhatsApp',
      icon: <QrCode className="w-4 h-4 shrink-0" />,
      badge: waConnected ? 'Ativo' : undefined,
    },
    { id: 'dispatches', label: 'Envios WhatsApp', icon: <History className="w-4 h-4 shrink-0" /> },
    { id: 'settings', label: 'Configurações', icon: <Settings className="w-4 h-4 shrink-0" /> },
  ];

  const getLoanStatusMeta = (loan: Loan) => {
    if (loan.status === 'paid') {
      return { label: 'Quitado', cls: 'text-slate-600' };
    }
    if (isLoanOverdue(loan)) {
      const days = getDaysOverdue(loan.dueDate);
      return {
        label: `Atrasado (${days}d)`,
        cls: 'text-red-600 font-semibold',
      };
    }
    if (isLoanDueSoon(loan)) {
      return { label: 'Vence em breve', cls: 'text-amber-700 font-medium' };
    }
    return { label: 'Em dia', cls: 'text-emerald-700 font-medium' };
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            CrediZap
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const active = activeSection === item.id;
            return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge && (
                    <span className="text-xs font-semibold text-emerald-700 shrink-0">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-200 space-y-3">
            <div className="px-2">
              <div className="text-xs font-medium text-slate-900 truncate">
                {user.displayName || 'Credor'}
              </div>
              <div className="text-xs text-slate-500 truncate">{user.email}</div>
            </div>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Sair da conta</span>
            </button>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-900/40"
              onClick={() => setMobileMenuOpen(false)}
            />
            <aside className="relative w-72 max-w-[82vw] bg-white h-dvh flex flex-col border-r border-slate-200 z-10">
              <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200">
                <span className="font-display text-lg font-bold text-slate-900">CrediZap</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Fechar menu"
                  className="p-2 text-slate-500 hover:text-slate-900 min-w-[40px] min-h-[40px] flex items-center justify-center"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
                {navItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3.5 py-3 text-sm font-medium rounded-lg whitespace-nowrap ${
                      activeSection === item.id
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      {item.icon}
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge && (
                      <span className="text-xs font-semibold text-emerald-700 shrink-0">
                        {item.badge}
                      </span>
                    )}
                  </button>
                ))}
              </nav>
            <div className="p-4 border-t border-slate-200 space-y-3">
              <div className="px-2">
                <div className="text-xs font-medium text-slate-900 truncate">
                  {user.displayName || 'Credor'}
                </div>
                <div className="text-xs text-slate-500 truncate">{user.email}</div>
              </div>
              <button
                type="button"
                onClick={() => void signOut(auth)}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Sair da conta</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 sm:h-16 bg-white border-b border-slate-200 px-3 sm:px-8 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu"
              className="lg:hidden p-2 -ml-1 text-slate-600 hover:text-slate-900 rounded-lg min-w-[40px] min-h-[40px] flex items-center justify-center shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline">Carteira</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display text-base sm:text-lg font-semibold text-slate-900 truncate">
                {SECTION_TITLES[activeSection]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => openNewLoanModal()}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Novo Empréstimo</span>
              <span className="sm:hidden">Emprestar</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto space-y-6">
          {activeSection === 'loans' && !waConnected && (
            <div className="bg-white border border-slate-200 rounded-xl px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs sm:text-sm text-slate-700">
                <strong>Envio automático:</strong> escaneie o QR Code do WhatsApp Web para enviar as
                mensagens automaticamente ao cadastrar clientes ou baixar pagamentos.
              </p>
              <button
                type="button"
                onClick={() => setActiveSection('whatsapp')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap self-start sm:self-auto"
              >
                <QrCode className="w-4 h-4 shrink-0" />
                <span>Conectar QR Code</span>
              </button>
            </div>
          )}

          {activeSection === 'loans' && dueTodayCount > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm text-slate-700">
                <Clock className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5 sm:mt-0" />
                <span>
                  <strong>
                    {dueTodayCount}{' '}
                    {dueTodayCount === 1 ? 'empréstimo vence hoje' : 'empréstimos vencem hoje'}
                  </strong>{' '}
                  — cobrança automática programada para o horário de cada empréstimo{' '}
                  {waConnected ? '(WhatsApp conectado).' : '(conecte o QR Code para envio automático).'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('whatsapp')}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap self-start sm:self-auto"
              >
                {waConnected ? 'Ver agendamento' : 'Conectar QR Code'}
              </button>
            </div>
          )}

          {!settings.pixKey && activeSection === 'loans' && loans.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs sm:text-sm text-slate-700">
                Cadastre sua <strong>chave Pix</strong> nas configurações para que ela seja incluída
                automaticamente nas mensagens enviadas aos clientes.
              </p>
              <button
                type="button"
                onClick={() => setActiveSection('settings')}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap self-start sm:self-auto"
              >
                Configurar chave Pix
              </button>
            </div>
          )}

          {activeSection === 'loans' && (
            <>
              {/* 4-column KPI strip (2x2 on mobile, 4x1 on desktop) */}
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 space-y-1 min-w-0">
                  <div className="text-xs font-medium text-slate-500 truncate">Emprestado Ativo</div>
                  <div className="text-lg sm:text-2xl font-display font-bold text-slate-900 font-mono-tabular truncate">
                    {formatBRL(kpis.totalLentActive)}
                  </div>
                  <div className="text-xs text-slate-500 hidden sm:block">Valor principal em circulação</div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 space-y-1 min-w-0">
                  <div className="text-xs font-medium text-slate-500 truncate">Saldo a Receber</div>
                  <div className="text-lg sm:text-2xl font-display font-bold text-emerald-700 font-mono-tabular truncate">
                    {formatBRL(kpis.totalReceivable)}
                  </div>
                  <div className="text-xs text-slate-500 hidden sm:block">Inclui juros em aberto</div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 space-y-1 min-w-0">
                  <div className="text-xs font-medium text-slate-500 truncate">Total Recebido</div>
                  <div className="text-lg sm:text-2xl font-display font-bold text-slate-900 font-mono-tabular truncate">
                    {formatBRL(kpis.totalReceived)}
                  </div>
                  <div className="text-xs text-slate-500 hidden sm:block">Pagamentos já baixados</div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 space-y-1 min-w-0">
                  <div className="text-xs font-medium text-slate-500 truncate">Em Atraso</div>
                  <div
                    className={`text-lg sm:text-2xl font-display font-bold font-mono-tabular truncate ${
                      kpis.totalOverdue > 0 ? 'text-red-600' : 'text-slate-900'
                    }`}
                  >
                    {formatBRL(kpis.totalOverdue)}
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    {kpis.overdueCount} {kpis.overdueCount === 1 ? 'vencido' : 'vencidos'}
                  </div>
                </div>
              </div>

              {/* Filter & Search Toolbar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
                  {(
                    [
                      { id: 'all', label: 'Todos' },
                      { id: 'active', label: 'Em aberto' },
                      { id: 'due_soon', label: 'Vencendo' },
                      { id: 'overdue', label: 'Atrasados' },
                      { id: 'paid', label: 'Quitados' },
                    ] as { id: LoanFilterTab; label: string }[]
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterTab(tab.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        filterTab === tab.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full md:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar cliente ou telefone..."
                    className="w-full pl-10 pr-4 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              {/* Loans Table / Empty / Loading States */}
              {dataLoading ? (
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                  {[1, 2, 3].map((row) => (
                    <div key={row} className="h-11 bg-slate-100 rounded-lg animate-pulse" />
                  ))}
                </div>
              ) : loans.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-4">
                  <div className="w-11 h-11 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
                    <MessageSquare className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="font-display text-lg font-semibold text-slate-900">
                      Cadastre seu primeiro cliente e empréstimo
                    </h2>
                    <p className="text-sm text-slate-600 max-w-md mx-auto">
                      Informe o nome, WhatsApp, valor emprestado e juros. O sistema calcula tudo e
                      envia a mensagem pronta para o WhatsApp do cliente na hora.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openNewLoanModal()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Cadastrar Cliente e Emprestar</span>
                  </button>
                </div>
              ) : filteredLoans.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-900">
                    Nenhum empréstimo encontrado para este filtro
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setFilterTab('all');
                      setSearchQuery('');
                    }}
                    className="text-xs font-medium text-emerald-700 hover:text-emerald-800"
                  >
                    Limpar filtros
                  </button>
                </div>
              ) : (
                <>
                  {/* Mobile Cards (< md) */}
                  <div className="md:hidden space-y-3">
                    {filteredLoans.map((loan) => {
                      const client = clientMap.get(loan.clientId);
                      const cName = client?.name || loan.clientName;
                      const cPhone = client?.phone || loan.clientPhone;
                      const remaining = Math.max(0, loan.totalAmount - loan.paidAmount);
                      const statusMeta = getLoanStatusMeta(loan);

                      return (
                        <div
                          key={loan.id}
                          className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 truncate">{cName}</div>
                              <div className="text-xs text-slate-500 font-mono-tabular truncate">
                                {formatPhoneDisplay(cPhone)} · {loan.interestRate}% · {loan.installments}x
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className={`text-xs ${statusMeta.cls}`}>{statusMeta.label}</div>
                              <div className="text-xs text-slate-400">
                                {loan.whatsAppSentCount > 0 ? `${loan.whatsAppSentCount}x Zap` : 'Sem envio'}
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-xs">
                            <div>
                              <div className="text-slate-500">Emprestado</div>
                              <div className="font-mono-tabular font-medium text-slate-900">
                                {formatBRL(loan.principalAmount)}
                              </div>
                            </div>
                            <div>
                              <div className="text-slate-500">
                                {loan.status === 'paid' ? 'Total Pago' : 'Falta'}
                              </div>
                              <div className="font-mono-tabular font-semibold text-slate-900">
                                {formatBRL(loan.status === 'paid' ? loan.totalAmount : remaining)}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-slate-500">Vencimento</div>
                              <div className="font-mono-tabular text-slate-900">
                                {formatDateBR(loan.dueDate)}
                              </div>
                              <div className="text-[11px] font-mono-tabular text-slate-500">
                                Cobrança {loan.dueTime || '09:00'}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() =>
                                setWhatsAppModalState({
                                  loan,
                                  initialType:
                                    loan.status === 'paid'
                                      ? 'receipt'
                                      : isLoanOverdue(loan) || loan.whatsAppSentCount > 0
                                        ? 'reminder'
                                        : 'welcome',
                                })
                              }
                              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors min-h-[40px] whitespace-nowrap"
                            >
                              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                              <span>Enviar Zap</span>
                            </button>

                            {loan.status === 'active' && (
                              <button
                                type="button"
                                onClick={() => setPaymentModalLoan(loan)}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors min-h-[40px] whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Baixar</span>
                              </button>
                            )}

                            {confirmDeleteLoanId === loan.id ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteLoanRecord(loan.id);
                                  setConfirmDeleteLoanId(null);
                                }}
                                className="px-3 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg min-h-[40px] whitespace-nowrap"
                              >
                                Confirmar
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteLoanId(loan.id)}
                                aria-label="Excluir empréstimo"
                                className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center shrink-0"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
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
                            <th className="py-3 px-4">Cliente</th>
                            <th className="py-3 px-4 text-right">Emprestado</th>
                            <th className="py-3 px-4 text-right">Total / Restante</th>
                            <th className="py-3 px-4">Vencimento</th>
                            <th className="py-3 px-4">Status</th>
                            <th className="py-3 px-4 text-right">Ações</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 text-sm">
                          {filteredLoans.map((loan) => {
                            const client = clientMap.get(loan.clientId);
                            const cName = client?.name || loan.clientName;
                            const cPhone = client?.phone || loan.clientPhone;
                            const remaining = Math.max(0, loan.totalAmount - loan.paidAmount);
                            const statusMeta = getLoanStatusMeta(loan);

                            return (
                              <tr key={loan.id} className="hover:bg-slate-50/70 transition-colors">
                                <td className="py-3.5 px-4">
                                  <div className="font-medium text-slate-900">{cName}</div>
                                  <div className="text-xs text-slate-500 font-mono-tabular">
                                    {formatPhoneDisplay(cPhone)} · {loan.interestRate}% juros ·{' '}
                                    {loan.installments}x
                                  </div>
                                </td>
                                <td className="py-3.5 px-4 text-right font-mono-tabular text-slate-700 whitespace-nowrap">
                                  {formatBRL(loan.principalAmount)}
                                </td>
                                <td className="py-3.5 px-4 text-right font-mono-tabular whitespace-nowrap">
                                  <div className="font-semibold text-slate-900">
                                    {formatBRL(loan.totalAmount)}
                                  </div>
                                  <div className="text-xs text-slate-500">
                                    {loan.status === 'paid'
                                      ? 'Pago integralmente'
                                      : `Falta ${formatBRL(remaining)}`}
                                  </div>
                                </td>
                                <td className="py-3.5 px-4 font-mono-tabular text-slate-700 whitespace-nowrap">
                                  <div>{formatDateBR(loan.dueDate)}</div>
                                  <div className="text-xs text-slate-500">
                                    às {loan.dueTime || '09:00'}
                                  </div>
                                </td>
                                <td className="py-3.5 px-4 whitespace-nowrap">
                                  <div className={`text-xs ${statusMeta.cls}`}>
                                    {statusMeta.label}
                                  </div>
                                  <div className="text-xs text-slate-400">
                                    {loan.whatsAppSentCount > 0
                                      ? `${loan.whatsAppSentCount}x no Zap`
                                      : 'Não enviado'}
                                  </div>
                                </td>
                                <td className="py-3.5 px-4 text-right">
                                  <div className="inline-flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setWhatsAppModalState({
                                          loan,
                                          initialType:
                                            loan.status === 'paid'
                                              ? 'receipt'
                                              : isLoanOverdue(loan) || loan.whatsAppSentCount > 0
                                                ? 'reminder'
                                                : 'welcome',
                                        })
                                      }
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors whitespace-nowrap"
                                    >
                                      <MessageSquare className="w-3.5 h-3.5" />
                                      <span>Enviar Zap</span>
                                    </button>

                                    {loan.status === 'active' && (
                                      <button
                                        type="button"
                                        onClick={() => setPaymentModalLoan(loan)}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        <span>Baixar</span>
                                      </button>
                                    )}

                                    {confirmDeleteLoanId === loan.id ? (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          await deleteLoanRecord(loan.id);
                                          setConfirmDeleteLoanId(null);
                                        }}
                                        className="px-2.5 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md whitespace-nowrap"
                                      >
                                        Confirmar
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteLoanId(loan.id)}
                                        title="Excluir empréstimo"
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
            </>
          )}

          {activeSection === 'clients' && (
            <ClientsView
              clients={clients}
              loans={loans}
              onNewLoanForClient={(clientId) => openNewLoanModal(clientId)}
              onNewClientAndLoan={() => openNewLoanModal()}
            />
          )}

          {activeSection === 'whatsapp' && (
            <WhatsAppConnectionView
              waStatus={waStatus}
              onStatusChange={setWaStatus}
              dueSchedule={dueSchedule}
              dueTodayCount={dueTodayCount}
              onSaveDueSchedule={async (next) => {
                const updated = await syncDueSchedule({
                  enabled: next.enabled,
                  sendHour: next.sendHour,
                  lenderName: settings.lenderName,
                  pixKey: settings.pixKey,
                  customTemplate: next.customTemplate,
                  activeLoans: activeScheduledLoans,
                });
                setDueSchedule(updated);
                if (updated.pendingSyncLogs.length > 0) {
                  await syncPendingDueLogs(updated.pendingSyncLogs);
                }
              }}
              onRunDueNow={async () => {
                const res = await runDueRemindersNow();
                setDueSchedule(res.state);
                if (res.state.pendingSyncLogs.length > 0) {
                  await syncPendingDueLogs(res.state.pendingSyncLogs);
                }
                return {
                  sentCount: res.sentCount,
                  failedCount: res.failedCount,
                  skippedCount: res.skippedCount,
                };
              }}
            />
          )}

          {activeSection === 'dispatches' && <DispatchesView dispatches={dispatches} />}

          {activeSection === 'settings' && (
            <SettingsView
              userId={user.uid}
              settings={settings}
              settingsExist={settingsExist}
              onUpdated={(next) => {
                setSettings(next);
                setSettingsExist(true);
              }}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      {loanModalOpen && (
        <LoanFormModal
          ownerId={user.uid}
          clients={clients}
          settings={settings}
          preselectedClientId={preselectedClientId}
          waConnected={waConnected}
          onOpenWaConnect={() => setActiveSection('whatsapp')}
          onClose={() => {
            setLoanModalOpen(false);
            setPreselectedClientId(undefined);
          }}
        />
      )}

      {paymentModalLoan && (
        <PaymentModal
          loan={paymentModalLoan}
          clientName={clientMap.get(paymentModalLoan.clientId)?.name || paymentModalLoan.clientName}
          onClose={() => setPaymentModalLoan(null)}
          onSavedAndSendReceipt={async (updatedLoan) => {
            const cName = clientMap.get(updatedLoan.clientId)?.name || updatedLoan.clientName;
            const cPhone = clientMap.get(updatedLoan.clientId)?.phone || updatedLoan.clientPhone;

            if (waConnected) {
              const receiptMsg = renderWhatsAppMessage(settings.receiptTemplate, {
                clientName: cName,
                principalAmount: updatedLoan.principalAmount,
                interestRate: updatedLoan.interestRate,
                totalAmount: updatedLoan.totalAmount,
                paidAmount: updatedLoan.paidAmount,
                installments: updatedLoan.installments,
                dueDate: updatedLoan.dueDate,
                pixKey: settings.pixKey,
                lenderName: settings.lenderName,
                notes: updatedLoan.notes,
              });
              const res = await sendWhatsAppWebMessage(cPhone, receiptMsg);
              await logWhatsAppDispatch({
                ownerId: user.uid,
                loanId: updatedLoan.id,
                currentSentCount: updatedLoan.whatsAppSentCount,
                clientId: updatedLoan.clientId,
                clientName: cName,
                clientPhone: cPhone,
                type: 'receipt',
                channel: 'whatsapp_web',
                status: res.ok ? 'sent' : 'failed',
                messagePreview: receiptMsg,
              });
              setPaymentModalLoan(null);
              setWhatsAppModalState({
                loan: updatedLoan,
                initialType: 'receipt',
                autoSentViaWaWeb: res.ok,
                autoSentError: res.error,
              });
              return;
            }

            setPaymentModalLoan(null);
            setWhatsAppModalState({ loan: updatedLoan, initialType: 'receipt' });
          }}
        />
      )}

      {whatsAppModalState && (
        <WhatsAppDispatchModal
          loan={whatsAppModalState.loan}
          clientName={
            clientMap.get(whatsAppModalState.loan.clientId)?.name ||
            whatsAppModalState.loan.clientName
          }
          clientPhone={
            clientMap.get(whatsAppModalState.loan.clientId)?.phone ||
            whatsAppModalState.loan.clientPhone
          }
          settings={settings}
          ownerId={user.uid}
          initialType={whatsAppModalState.initialType}
          waConnected={waConnected}
          autoSentViaWaWeb={whatsAppModalState.autoSentViaWaWeb}
          autoSentError={whatsAppModalState.autoSentError}
          onOpenWaConnect={() => setActiveSection('whatsapp')}
          onClose={() => setWhatsAppModalState(null)}
        />
      )}
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
