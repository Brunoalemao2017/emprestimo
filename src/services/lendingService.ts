import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DEFAULT_TEMPLATES,
  LENDING_LIMITS,
  type Client,
  type DispatchChannel,
  type DispatchStatus,
  type DispatchType,
  type Loan,
  type UserSettings,
  type WhatsAppStatus,
} from '../types/lending';
import { normalizeBrazilPhone } from '../utils/formatters';

export interface CreateLoanInput {
  ownerId: string;
  existingClient?: Client | null;
  newClient?: {
    name: string;
    phone: string;
    cpf: string;
    notes: string;
  };
  principalAmount: number;
  interestRate: number;
  totalAmount: number;
  installments: number;
  dueDate: string;
  dueTime: string;
  notes: string;
}

export async function createClientAndLoan(input: CreateLoanInput): Promise<{
  client: { id: string; name: string; phone: string };
  loanId: string;
}> {
  const loanRef = doc(collection(db, 'loans'));

  let clientId: string;
  let clientName: string;
  let clientPhone: string;

  if (input.existingClient) {
    clientId = input.existingClient.id;
    clientName = input.existingClient.name.trim().slice(0, LENDING_LIMITS.MAX_NAME_LENGTH);
    clientPhone = normalizeBrazilPhone(input.existingClient.phone);
  } else if (input.newClient) {
    const clientRef = doc(collection(db, 'clients'));
    clientId = clientRef.id;
    clientName = input.newClient.name.trim().slice(0, LENDING_LIMITS.MAX_NAME_LENGTH);
    clientPhone = normalizeBrazilPhone(input.newClient.phone);

    try {
      await setDoc(clientRef, {
        ownerId: input.ownerId,
        name: clientName,
        phone: clientPhone,
        cpf: input.newClient.cpf.trim().slice(0, LENDING_LIMITS.MAX_CPF_LENGTH),
        notes: input.newClient.notes.trim().slice(0, LENDING_LIMITS.MAX_NOTES_LENGTH),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `clients/${clientId}`);
    }
  } else {
    throw new Error('Selecione um cliente ou informe os dados do novo cliente.');
  }

  const principalAmount = Math.round(input.principalAmount * 100) / 100;
  const interestRate = Math.round(input.interestRate * 100) / 100;
  const totalAmount = Math.round(input.totalAmount * 100) / 100;
  const installments = Math.min(
    LENDING_LIMITS.MAX_INSTALLMENTS,
    Math.max(1, Math.round(input.installments)),
  );

  const cleanDueTime = LENDING_LIMITS.TIME_REGEX.test(input.dueTime) ? input.dueTime : '09:00';

  try {
    await setDoc(loanRef, {
      ownerId: input.ownerId,
      clientId,
      clientName,
      clientPhone,
      principalAmount,
      interestRate,
      totalAmount,
      paidAmount: 0,
      installments,
      dueDate: input.dueDate,
      dueTime: cleanDueTime,
      status: 'active',
      lastWhatsAppStatus: 'pending',
      whatsAppSentCount: 0,
      notes: input.notes.trim().slice(0, LENDING_LIMITS.MAX_NOTES_LENGTH),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `loans/${loanRef.id}`);
  }

  return {
    client: { id: clientId, name: clientName, phone: clientPhone },
    loanId: loanRef.id,
  };
}

export async function updateClientRecord(
  clientId: string,
  data: { name: string; phone: string; cpf: string; notes: string },
): Promise<void> {
  const path = `clients/${clientId}`;
  try {
    await updateDoc(doc(db, 'clients', clientId), {
      name: data.name.trim().slice(0, LENDING_LIMITS.MAX_NAME_LENGTH),
      phone: normalizeBrazilPhone(data.phone),
      cpf: data.cpf.trim().slice(0, LENDING_LIMITS.MAX_CPF_LENGTH),
      notes: data.notes.trim().slice(0, LENDING_LIMITS.MAX_NOTES_LENGTH),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteClientRecord(clientId: string): Promise<void> {
  const path = `clients/${clientId}`;
  try {
    await deleteDoc(doc(db, 'clients', clientId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordLoanPayment(
  loan: Loan,
  paymentAmount: number,
): Promise<{ newPaidAmount: number; newStatus: 'active' | 'paid' }> {
  const newPaidAmount = Math.min(
    loan.totalAmount,
    Math.round((loan.paidAmount + paymentAmount) * 100) / 100,
  );
  const newStatus = newPaidAmount >= loan.totalAmount - 0.01 ? 'paid' : 'active';
  const finalPaid = newStatus === 'paid' ? loan.totalAmount : newPaidAmount;
  const path = `loans/${loan.id}`;

  try {
    await updateDoc(doc(db, 'loans', loan.id), {
      paidAmount: finalPaid,
      status: newStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  return { newPaidAmount: finalPaid, newStatus };
}

export async function deleteLoanRecord(loanId: string): Promise<void> {
  const path = `loans/${loanId}`;
  try {
    await deleteDoc(doc(db, 'loans', loanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function logWhatsAppDispatch(params: {
  ownerId: string;
  loanId: string;
  currentSentCount: number;
  clientId: string;
  clientName: string;
  clientPhone: string;
  type: DispatchType;
  channel: DispatchChannel;
  status: DispatchStatus;
  messagePreview: string;
}): Promise<void> {
  const batch = writeBatch(db);
  const dispatchRef = doc(collection(db, 'dispatches'));
  const loanRef = doc(db, 'loans', params.loanId);

  const loanWhatsAppStatus: WhatsAppStatus =
    params.status === 'failed'
      ? 'failed'
      : params.channel === 'webhook_api' || params.channel === 'whatsapp_web'
        ? 'sent_api'
        : 'opened';

  batch.set(dispatchRef, {
    ownerId: params.ownerId,
    loanId: params.loanId,
    clientId: params.clientId,
    clientName: params.clientName.trim().slice(0, LENDING_LIMITS.MAX_NAME_LENGTH),
    clientPhone: normalizeBrazilPhone(params.clientPhone),
    type: params.type,
    channel: params.channel,
    status: params.status,
    messagePreview: params.messagePreview.trim().slice(0, LENDING_LIMITS.MAX_MESSAGE_PREVIEW_LENGTH),
    createdAt: serverTimestamp(),
  });

  batch.update(loanRef, {
    lastWhatsAppStatus: loanWhatsAppStatus,
    whatsAppSentCount: params.currentSentCount + 1,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'dispatches');
  }
}

export async function sendWebhookDispatch(
  webhookUrl: string,
  payload: {
    phone: string;
    message: string;
    clientName: string;
    loanId: string;
    type: DispatchType;
  },
): Promise<{ ok: boolean; error?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(webhookUrl);
  } catch {
    return { ok: false, error: 'URL de webhook inválida.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'O webhook precisa usar HTTPS.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.')
  ) {
    return { ok: false, error: 'Endereço de rede local não permitido para webhook.' };
  }

  try {
    const response = await fetch(parsed.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        phone: payload.phone,
        number: payload.phone,
        message: payload.message,
        text: payload.message,
        clientName: payload.clientName,
        loanId: payload.loanId,
        type: payload.type,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      return { ok: false, error: `Servidor retornou HTTP ${response.status}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Falha de conexão com a API do WhatsApp.',
    };
  }
}

export function buildDefaultUserSettings(ownerId: string, _displayName?: string | null): UserSettings {
  return {
    ownerId,
    lenderName: '64 soluções',
    pixKey: '',
    defaultInterestRate: 20,
    autoOpenWhatsApp: true,
    webhookEnabled: false,
    webhookUrl: '',
    welcomeTemplate: DEFAULT_TEMPLATES.welcome,
    reminderTemplate: DEFAULT_TEMPLATES.reminder,
    receiptTemplate: DEFAULT_TEMPLATES.receipt,
  };
}

export async function fetchUserSettings(
  userId: string,
  displayName?: string | null,
): Promise<{ settings: UserSettings; exists: boolean }> {
  const path = `userSettings/${userId}`;
  try {
    const snap = await getDoc(doc(db, 'userSettings', userId));
    if (!snap.exists()) {
      return { settings: buildDefaultUserSettings(userId, displayName), exists: false };
    }
    const data = snap.data() as UserSettings;
    const isPersonalOrEmpty =
      !data.lenderName?.trim() ||
      (displayName ? data.lenderName.trim() === displayName.trim() : false);
    return {
      settings: {
        ...data,
        lenderName: isPersonalOrEmpty ? '64 soluções' : data.lenderName,
      },
      exists: true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function formatFriendlySaveError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    return 'Sem permissão para salvar. Verifique se você está conectado com uma conta Google verificada.';
  }
  if (raw.includes('offline') || raw.includes('unavailable')) {
    return 'Sem conexão com o banco de dados no momento. Verifique sua internet e tente novamente.';
  }
  if (raw.includes('Quota exceeded')) {
    return 'Limite diário do banco de dados atingido.';
  }
  if (err instanceof Error && !raw.startsWith('{')) {
    return raw;
  }
  return fallback;
}

export async function saveUserSettings(
  userId: string,
  settings: UserSettings,
  _alreadyExists?: boolean,
): Promise<void> {
  const path = `userSettings/${userId}`;
  const mutableFields = {
    lenderName: settings.lenderName.trim().slice(0, LENDING_LIMITS.MAX_LENDER_NAME_LENGTH),
    pixKey: settings.pixKey.trim().slice(0, LENDING_LIMITS.MAX_PIX_KEY_LENGTH),
    defaultInterestRate: Math.min(
      LENDING_LIMITS.MAX_INTEREST_RATE,
      Math.max(0, Number(settings.defaultInterestRate) || 0),
    ),
    autoOpenWhatsApp: Boolean(settings.autoOpenWhatsApp),
    webhookEnabled: Boolean(settings.webhookEnabled),
    webhookUrl: settings.webhookUrl.trim().slice(0, LENDING_LIMITS.MAX_WEBHOOK_URL_LENGTH),
    welcomeTemplate:
      settings.welcomeTemplate.trim().slice(0, LENDING_LIMITS.MAX_TEMPLATE_LENGTH) ||
      DEFAULT_TEMPLATES.welcome,
    reminderTemplate:
      settings.reminderTemplate.trim().slice(0, LENDING_LIMITS.MAX_TEMPLATE_LENGTH) ||
      DEFAULT_TEMPLATES.reminder,
    receiptTemplate:
      settings.receiptTemplate.trim().slice(0, LENDING_LIMITS.MAX_TEMPLATE_LENGTH) ||
      DEFAULT_TEMPLATES.receipt,
    updatedAt: serverTimestamp(),
  };

  try {
    const docRef = doc(db, 'userSettings', userId);
    const existingSnap = await getDoc(docRef);
    if (!existingSnap.exists()) {
      await setDoc(docRef, {
        ownerId: userId,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, mutableFields);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
