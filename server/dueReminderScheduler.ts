import fs from 'node:fs';
import path from 'node:path';
import { whatsappManager } from './whatsappManager.ts';

export interface ScheduledLoanItem {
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

export interface DueScheduleConfig {
  enabled: boolean;
  sendHour: number;
  lenderName: string;
  pixKey: string;
  customTemplate: string;
  activeLoans: ScheduledLoanItem[];
  updatedAt: string;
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

export const DEFAULT_AUTO_DUE_TEMPLATE =
  'Olá, {cliente}! Aqui é da {credor}.\n\nPassando para lembrar que seu empréstimo vence *hoje ({vencimento})*.\n• Valor em aberto: {valor_restante}\n\nChave Pix para pagamento:\n{pix}\n\n_Mensagem automática: caso o pagamento já tenha sido realizado, por favor desconsidere._';

const SESSIONS_ROOT = path.resolve(process.cwd(), '.wa_sessions');
const SAFE_UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function getSafeUserDir(uid: string): string {
  if (!SAFE_UID_RE.test(uid)) {
    throw new Error('Identificador de usuário inválido.');
  }
  if (!fs.existsSync(SESSIONS_ROOT)) {
    fs.mkdirSync(SESSIONS_ROOT, { recursive: true });
  }
  const resolved = path.resolve(SESSIONS_ROOT, uid);
  if (!resolved.startsWith(SESSIONS_ROOT + path.sep)) {
    throw new Error('Caminho de usuário inválido.');
  }
  if (!fs.existsSync(resolved)) {
    fs.mkdirSync(resolved, { recursive: true });
  }
  return resolved;
}

export function getBrasiliaNow(now = new Date()): {
  dateISO: string;
  hour: number;
  minute: number;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = p.value;
    }
  }
  return {
    dateISO: `${map.year}-${map.month}-${map.day}`,
    hour: Number(map.hour ?? 0),
    minute: Number(map.minute ?? 0),
  };
}

function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(value) ? value : 0);
}

function formatDateBR(isoDate: string): string {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function renderDueNotificationMessage(
  loan: ScheduledLoanItem,
  config: Pick<DueScheduleConfig, 'lenderName' | 'pixKey' | 'customTemplate'>,
): string {
  const remaining = Math.max(0, loan.totalAmount - loan.paidAmount);
  const installmentValue =
    loan.installments > 0 ? loan.totalAmount / loan.installments : loan.totalAmount;
  const template = config.customTemplate.trim() || DEFAULT_AUTO_DUE_TEMPLATE;

  const replacements: Record<string, string> = {
    '{cliente}': loan.clientName.trim(),
    '{valor_emprestado}': formatBRL(loan.principalAmount),
    '{juros}': String(loan.interestRate),
    '{total}': formatBRL(loan.totalAmount),
    '{valor_pago}': formatBRL(loan.paidAmount),
    '{valor_restante}': formatBRL(remaining),
    '{parcelas}': String(loan.installments),
    '{valor_parcela}': formatBRL(installmentValue),
    '{vencimento}': formatDateBR(loan.dueDate),
    '{pix}': config.pixKey.trim() || '(Solicitar chave Pix)',
    '{credor}': config.lenderName.trim() || '64 soluções',
    '{observacoes}': loan.notes.trim() || '-',
  };

  let output = template;
  for (const [token, value] of Object.entries(replacements)) {
    output = output.split(token).join(value);
  }
  return output.slice(0, 1500);
}

function readScheduleFile(uid: string): DueScheduleConfig | null {
  try {
    const dir = getSafeUserDir(uid);
    const file = path.join(dir, 'due_schedule.json');
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8')) as DueScheduleConfig;
  } catch {
    return null;
  }
}

function writeScheduleFile(uid: string, schedule: DueScheduleConfig): void {
  const dir = getSafeUserDir(uid);
  const file = path.join(dir, 'due_schedule.json');
  fs.writeFileSync(file, JSON.stringify(schedule, null, 2), 'utf8');
}

function readSentRecords(uid: string): Record<string, DueSentRecord> {
  try {
    const dir = getSafeUserDir(uid);
    const file = path.join(dir, 'due_sent.json');
    if (!fs.existsSync(file)) return {};
    return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, DueSentRecord>;
  } catch {
    return {};
  }
}

function writeSentRecords(uid: string, records: Record<string, DueSentRecord>): void {
  const dir = getSafeUserDir(uid);
  const file = path.join(dir, 'due_sent.json');
  fs.writeFileSync(file, JSON.stringify(records, null, 2), 'utf8');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getLoanTargetMinutes(loan: ScheduledLoanItem, fallbackHour: number): number {
  if (loan.dueTime && /^([01][0-9]|2[0-3]):([0-5][0-9])$/.test(loan.dueTime)) {
    const [hStr, mStr] = loan.dueTime.split(':');
    return Number(hStr) * 60 + Number(mStr);
  }
  return Math.min(23, Math.max(0, fallbackHour)) * 60;
}

class DueReminderScheduler {
  private running = false;
  private processingUsers = new Set<string>();
  private intervalId: ReturnType<typeof setInterval> | null = null;

  public start(): void {
    if (this.intervalId) return;
    this.intervalId = setInterval(() => {
      void this.tick();
    }, 20_000);
    setTimeout(() => {
      void this.tick();
    }, 5_000);
  }

  public saveUserSchedule(
    uid: string,
    input: {
      enabled: boolean;
      sendHour: number;
      lenderName: string;
      pixKey: string;
      customTemplate: string;
      activeLoans: ScheduledLoanItem[];
    },
  ): DueScheduleConfig {
    const existing = readScheduleFile(uid);
    const config: DueScheduleConfig = {
      enabled: Boolean(input.enabled),
      sendHour: Math.min(23, Math.max(0, Math.floor(Number(input.sendHour ?? 9)))),
      lenderName: input.lenderName.trim().slice(0, 80) || '64 soluções',
      pixKey: input.pixKey.trim().slice(0, 120),
      customTemplate:
        input.customTemplate.trim().slice(0, 1200) ||
        existing?.customTemplate ||
        DEFAULT_AUTO_DUE_TEMPLATE,
      activeLoans: input.activeLoans.slice(0, 500),
      updatedAt: new Date().toISOString(),
    };
    writeScheduleFile(uid, config);
    return config;
  }

  public getUserState(uid: string): {
    enabled: boolean;
    sendHour: number;
    customTemplate: string;
    brasiliaNow: { dateISO: string; hour: number; minute: number };
    sentToday: DueSentRecord[];
    pendingSyncLogs: DueSentRecord[];
  } {
    const schedule = readScheduleFile(uid);
    const records = readSentRecords(uid);
    const brasiliaNow = getBrasiliaNow();
    const allRecords = Object.values(records);

    return {
      enabled: schedule ? schedule.enabled : true,
      sendHour: schedule ? schedule.sendHour : 9,
      customTemplate: schedule?.customTemplate || DEFAULT_AUTO_DUE_TEMPLATE,
      brasiliaNow,
      sentToday: allRecords.filter((r) => r.dueDate === brasiliaNow.dateISO),
      pendingSyncLogs: allRecords.filter((r) => !r.syncedToFirestore),
    };
  }

  public ackSyncedLogs(uid: string, dispatchKeys: string[]): void {
    if (dispatchKeys.length === 0) return;
    const records = readSentRecords(uid);
    let changed = false;
    for (const key of dispatchKeys) {
      if (records[key] && !records[key].syncedToFirestore) {
        records[key].syncedToFirestore = true;
        changed = true;
      }
    }
    if (changed) {
      writeSentRecords(uid, records);
    }
  }

  public async processUser(
    uid: string,
    options: { ignoreHourWindow: boolean },
  ): Promise<{ sentCount: number; failedCount: number; skippedCount: number }> {
    if (this.processingUsers.has(uid)) {
      return { sentCount: 0, failedCount: 0, skippedCount: 0 };
    }
    this.processingUsers.add(uid);

    let sentCount = 0;
    let failedCount = 0;
    let skippedCount = 0;

    try {
      const schedule = readScheduleFile(uid);
      if (!schedule || (!options.ignoreHourWindow && !schedule.enabled)) {
        return { sentCount, failedCount, skippedCount };
      }

      const brasiliaNow = getBrasiliaNow();
      const nowTotalMinutes = brasiliaNow.hour * 60 + brasiliaNow.minute;

      const dueTodayLoans = schedule.activeLoans.filter(
        (loan) => loan.dueDate === brasiliaNow.dateISO && loan.totalAmount - loan.paidAmount > 0.01,
      );
      if (dueTodayLoans.length === 0) {
        return { sentCount, failedCount, skippedCount };
      }

      const eligibleLoans = options.ignoreHourWindow
        ? dueTodayLoans
        : dueTodayLoans.filter((loan) => {
            const targetMinutes = getLoanTargetMinutes(loan, schedule.sendHour);
            return nowTotalMinutes >= targetMinutes && nowTotalMinutes < targetMinutes + 60;
          });

      if (eligibleLoans.length === 0) {
        return { sentCount, failedCount, skippedCount };
      }

      const waStatus = whatsappManager.getStatus(uid);
      if (waStatus.status !== 'connected') {
        return { sentCount, failedCount, skippedCount };
      }

      const records = readSentRecords(uid);

      for (const loan of eligibleLoans) {
        const dispatchKey = `${loan.loanId}_${brasiliaNow.dateISO}`;
        const existingRecord = records[dispatchKey];
        if (existingRecord && (existingRecord.status === 'sent' || !options.ignoreHourWindow)) {
          skippedCount += 1;
          continue;
        }

        const message = renderDueNotificationMessage(loan, schedule);
        const result = await whatsappManager.sendMessage(uid, loan.clientPhone, message);

        records[dispatchKey] = {
          dispatchKey,
          loanId: loan.loanId,
          clientId: loan.clientId,
          clientName: loan.clientName,
          clientPhone: loan.clientPhone,
          dueDate: brasiliaNow.dateISO,
          status: result.ok ? 'sent' : 'failed',
          error: result.error,
          messagePreview: message,
          whatsAppSentCountBefore: loan.whatsAppSentCount,
          sentAt: new Date().toISOString(),
          syncedToFirestore: false,
        };
        writeSentRecords(uid, records);

        if (result.ok) {
          sentCount += 1;
        } else {
          failedCount += 1;
        }

        await sleep(1200);
      }

      return { sentCount, failedCount, skippedCount };
    } finally {
      this.processingUsers.delete(uid);
    }
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      if (!fs.existsSync(SESSIONS_ROOT)) return;
      const entries = fs.readdirSync(SESSIONS_ROOT, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || !SAFE_UID_RE.test(entry.name)) continue;
        await this.processUser(entry.name, { ignoreHourWindow: false });
      }
    } catch {
      // Ignore transient tick errors
    } finally {
      this.running = false;
    }
  }
}

export const dueReminderScheduler = new DueReminderScheduler();
