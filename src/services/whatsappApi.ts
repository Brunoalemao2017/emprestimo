import { auth } from '../firebase';

export type WaConnectionStatus = 'disconnected' | 'connecting' | 'qr' | 'connected' | 'error';

export interface WaStatusSnapshot {
  status: WaConnectionStatus;
  qrDataUrl: string | null;
  connectedPhone: string | null;
  error: string | null;
}

export interface WaSendResult {
  ok: boolean;
  jid?: string;
  messageId?: string;
  error?: string;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Faça login para conectar o WhatsApp Web.');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

export async function getWhatsAppStatus(): Promise<WaStatusSnapshot> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/whatsapp/status', {
    method: 'GET',
    headers,
  });
  const data = (await res.json()) as WaStatusSnapshot & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Erro ao consultar status do WhatsApp Web.');
  }
  return data;
}

export async function connectWhatsAppWeb(forceFresh = false): Promise<WaStatusSnapshot> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/whatsapp/connect', {
    method: 'POST',
    headers,
    body: JSON.stringify({ forceFresh }),
  });
  const data = (await res.json()) as WaStatusSnapshot & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Não foi possível gerar o QR Code do WhatsApp Web.');
  }
  return data;
}

export async function disconnectWhatsAppWeb(): Promise<WaStatusSnapshot> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/whatsapp/disconnect', {
    method: 'POST',
    headers,
    body: JSON.stringify({}),
  });
  const data = (await res.json()) as WaStatusSnapshot & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Falha ao desconectar o WhatsApp Web.');
  }
  return data;
}

export async function sendWhatsAppWebMessage(
  phone: string,
  message: string,
): Promise<WaSendResult> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/whatsapp/send', {
      method: 'POST',
      headers,
      body: JSON.stringify({ phone, message }),
    });
    const data = (await res.json()) as WaSendResult;
    if (!res.ok) {
      return {
        ok: false,
        error: data.error || 'Não foi possível enviar pelo WhatsApp Web.',
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro de comunicação com o servidor WhatsApp.',
    };
  }
}

export interface ScheduledLoanPayload {
  loanId: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  principalAmount: number;
  interestRate: number;
  totalAmount: number;
  paidAmount: number;
  installments: number;
  dueDate: string;
  dueTime?: string;
  whatsAppSentCount: number;
  notes: string;
}

export interface DueSentRecord {
  dispatchKey: string;
  loanId: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  dueDate: string;
  status: 'sent' | 'failed';
  error?: string;
  messagePreview: string;
  whatsAppSentCountBefore: number;
  sentAt: string;
  syncedToFirestore: boolean;
}

export interface DueScheduleState {
  enabled: boolean;
  sendHour: number;
  customTemplate: string;
  brasiliaNow: { dateISO: string; hour: number; minute: number };
  sentToday: DueSentRecord[];
  pendingSyncLogs: DueSentRecord[];
}

export async function getDueScheduleState(): Promise<DueScheduleState> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/whatsapp/due-schedule', {
    method: 'GET',
    headers,
  });
  const data = (await res.json()) as DueScheduleState & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Erro ao carregar agendamento das 09:00.');
  }
  return data;
}

export async function syncDueSchedule(payload: {
  enabled: boolean;
  sendHour: number;
  lenderName: string;
  pixKey: string;
  customTemplate: string;
  activeLoans: ScheduledLoanPayload[];
}): Promise<DueScheduleState> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/whatsapp/due-schedule', {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as DueScheduleState & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Erro ao sincronizar agendamento das 09:00.');
  }
  return data;
}

export async function runDueRemindersNow(): Promise<{
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  state: DueScheduleState;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/whatsapp/due-schedule/run-now', {
    method: 'POST',
    headers,
    body: JSON.stringify({}),
  });
  const data = (await res.json()) as {
    sentCount: number;
    failedCount: number;
    skippedCount: number;
    state: DueScheduleState;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Não foi possível disparar os vencimentos de hoje.');
  }
  return data;
}

export async function ackDueLogs(dispatchKeys: string[]): Promise<void> {
  if (dispatchKeys.length === 0) return;
  const headers = await getAuthHeaders();
  await fetch('/api/whatsapp/due-schedule/ack', {
    method: 'POST',
    headers,
    body: JSON.stringify({ dispatchKeys }),
  });
}
