import type { Timestamp } from 'firebase/firestore';

export const LENDING_LIMITS = {
  MAX_ID_LENGTH: 128,
  MAX_NAME_LENGTH: 100,
  MIN_PHONE_LENGTH: 10,
  MAX_PHONE_LENGTH: 15,
  MAX_CPF_LENGTH: 18,
  MAX_NOTES_LENGTH: 500,
  MAX_LENDER_NAME_LENGTH: 80,
  MAX_PIX_KEY_LENGTH: 120,
  MAX_WEBHOOK_URL_LENGTH: 300,
  MAX_TEMPLATE_LENGTH: 1200,
  MAX_MESSAGE_PREVIEW_LENGTH: 1500,
  MAX_PRINCIPAL: 10000000,
  MAX_INTEREST_RATE: 1000,
  MAX_INSTALLMENTS: 60,
  PHONE_REGEX: /^[0-9]{10,15}$/,
  DATE_REGEX: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  TIME_REGEX: /^([01][0-9]|2[0-3]):[0-5][0-9]$/,
} as const;

export type LoanStatus = 'active' | 'paid';
export type WhatsAppStatus = 'pending' | 'opened' | 'sent_api' | 'failed';
export type DispatchType = 'welcome' | 'reminder' | 'receipt';
export type DispatchChannel = 'whatsapp_link' | 'webhook_api' | 'whatsapp_web';
export type DispatchStatus = 'opened' | 'sent' | 'failed';
export type LoanFilterTab = 'all' | 'active' | 'due_soon' | 'overdue' | 'paid';

export interface Client {
  id: string;
  ownerId: string;
  name: string;
  phone: string;
  cpf: string;
  notes: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Loan {
  id: string;
  ownerId: string;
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
  status: LoanStatus;
  lastWhatsAppStatus: WhatsAppStatus;
  whatsAppSentCount: number;
  notes: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Dispatch {
  id: string;
  ownerId: string;
  loanId: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  type: DispatchType;
  channel: DispatchChannel;
  status: DispatchStatus;
  messagePreview: string;
  createdAt: Timestamp | null;
}

export interface UserSettings {
  ownerId: string;
  lenderName: string;
  pixKey: string;
  defaultInterestRate: number;
  autoOpenWhatsApp: boolean;
  webhookEnabled: boolean;
  webhookUrl: string;
  welcomeTemplate: string;
  reminderTemplate: string;
  receiptTemplate: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export const DEFAULT_AUTO_DUE_TEMPLATE =
  'Olá, {cliente}! Aqui é da {credor}.\n\nPassando para lembrar que seu empréstimo vence *hoje ({vencimento})*.\n• Valor em aberto: {valor_restante}\n\nChave Pix para pagamento:\n{pix}\n\n_Mensagem automática: caso o pagamento já tenha sido realizado, por favor desconsidere._';

export const DEFAULT_TEMPLATES = {
  welcome:
    'Olá, {cliente}! Aqui é {credor}.\n\nSeu empréstimo foi registrado com sucesso:\n• Valor emprestado: {valor_emprestado}\n• Total a pagar ({juros}%): {total}\n• Parcelas: {parcelas}x de {valor_parcela}\n• Vencimento: {vencimento}\n\nChave Pix para pagamento:\n{pix}\n\nQualquer dúvida, estou à disposição!',
  reminder:
    'Olá, {cliente}! Aqui é da {credor}.\n\nPassando para lembrar do seu empréstimo com vencimento em {vencimento}.\n• Saldo restante: {valor_restante}\n\nChave Pix para pagamento:\n{pix}\n\n_Mensagem automática: caso o pagamento já tenha sido realizado, por favor desconsidere._',
  receipt:
    'Olá, {cliente}! Pagamento confirmado com sucesso.\n\n• Valor total do contrato: {total}\n• Valor restante em aberto: {valor_restante}\n\nObrigado pela pontualidade!\n— {credor}',
} as const;
