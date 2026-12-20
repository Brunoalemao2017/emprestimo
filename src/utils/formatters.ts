import { LENDING_LIMITS, type Loan } from '../types/lending';

export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(value) ? value : 0);
}

export function parseDecimalInput(raw: string): number {
  const cleaned = raw.trim().replace(/[^\d.,]/g, '');
  if (!cleaned) return 0;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    return Number(normalized) || 0;
  }
  if (cleaned.includes(',')) {
    return Number(cleaned.replace(',', '.')) || 0;
  }
  return Number(cleaned) || 0;
}

export function normalizeBrazilPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits.slice(0, LENDING_LIMITS.MAX_PHONE_LENGTH);
}

export function isValidPhoneDigits(digits: string): boolean {
  return LENDING_LIMITS.PHONE_REGEX.test(digits);
}

export function formatPhoneDisplay(digits: string): string {
  const clean = digits.replace(/\D/g, '');
  if (clean.length === 13 && clean.startsWith('55')) {
    const ddd = clean.slice(2, 4);
    const p1 = clean.slice(4, 9);
    const p2 = clean.slice(9, 13);
    return `(${ddd}) ${p1}-${p2}`;
  }
  if (clean.length === 12 && clean.startsWith('55')) {
    const ddd = clean.slice(2, 4);
    const p1 = clean.slice(4, 8);
    const p2 = clean.slice(8, 12);
    return `(${ddd}) ${p1}-${p2}`;
  }
  if (clean.length === 11) {
    return `(${clean.slice(0, 2)}) ${clean.slice(2, 7)}-${clean.slice(7, 11)}`;
  }
  if (clean.length === 10) {
    return `(${clean.slice(0, 2)}) ${clean.slice(2, 6)}-${clean.slice(6, 10)}`;
  }
  return clean;
}

export function maskPhoneInput(value: string): string {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('55') && digits.length > 11) {
    digits = digits.slice(2);
  }
  digits = digits.slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
}

export function getTodayISODate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(days: number): string {
  const now = new Date();
  now.setDate(now.getDate() + days);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDateBR(isoDate: string): string {
  if (!LENDING_LIMITS.DATE_REGEX.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function isLoanOverdue(loan: Pick<Loan, 'status' | 'dueDate'>): boolean {
  return loan.status === 'active' && loan.dueDate < getTodayISODate();
}

export function isLoanDueSoon(loan: Pick<Loan, 'status' | 'dueDate'>): boolean {
  const today = getTodayISODate();
  const soon = addDaysISO(3);
  return loan.status === 'active' && loan.dueDate >= today && loan.dueDate <= soon;
}

export function getDaysOverdue(dueDate: string): number {
  const today = new Date(`${getTodayISODate()}T00:00:00`);
  const due = new Date(`${dueDate}T00:00:00`);
  const diff = Math.round((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(0, diff);
}

export interface WhatsAppMessageVars {
  clientName: string;
  principalAmount: number;
  interestRate: number;
  totalAmount: number;
  paidAmount: number;
  installments: number;
  dueDate: string;
  pixKey: string;
  lenderName: string;
  notes?: string;
}

export function renderWhatsAppMessage(template: string, vars: WhatsAppMessageVars): string {
  const remaining = Math.max(0, vars.totalAmount - vars.paidAmount);
  const installmentValue = vars.installments > 0 ? vars.totalAmount / vars.installments : vars.totalAmount;
  const replacements: Record<string, string> = {
    '{cliente}': vars.clientName.trim(),
    '{valor_emprestado}': formatBRL(vars.principalAmount),
    '{juros}': String(vars.interestRate),
    '{total}': formatBRL(vars.totalAmount),
    '{valor_pago}': formatBRL(vars.paidAmount),
    '{valor_restante}': formatBRL(remaining),
    '{parcelas}': String(vars.installments),
    '{valor_parcela}': formatBRL(installmentValue),
    '{vencimento}': formatDateBR(vars.dueDate),
    '{pix}': vars.pixKey.trim() || '(Solicitar chave Pix)',
    '{credor}': vars.lenderName.trim() || '64 soluções',
    '{observacoes}': vars.notes?.trim() || '-',
  };

  let output = template;
  for (const [token, value] of Object.entries(replacements)) {
    output = output.split(token).join(value);
  }
  return output.slice(0, LENDING_LIMITS.MAX_MESSAGE_PREVIEW_LENGTH);
}

export function buildWhatsAppUrl(phoneDigits: string, message: string): string {
  const normalized = normalizeBrazilPhone(phoneDigits);
  if (!isValidPhoneDigits(normalized)) return '#';
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}
