import fs from 'node:fs';
import path from 'node:path';
import {
  Browsers,
  DisconnectReason,
  fetchLatestWaWebVersion,
  makeWASocket,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';

export type WaConnectionStatus = 'disconnected' | 'connecting' | 'qr' | 'connected' | 'error';

export interface WaStatusSnapshot {
  status: WaConnectionStatus;
  qrDataUrl: string | null;
  connectedPhone: string | null;
  error: string | null;
}

interface UserSession {
  uid: string;
  sock: WASocket | null;
  status: WaConnectionStatus;
  qrDataUrl: string | null;
  connectedPhone: string | null;
  error: string | null;
  reconnectAttempts: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  socketGen: number;
  lastErrorAt: number;
  manualDisconnect: boolean;
  connectPromise: Promise<void> | null;
}

const SESSIONS_ROOT = path.resolve(process.cwd(), '.wa_sessions');
const SAFE_UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function ensureSessionsRoot(): void {
  if (!fs.existsSync(SESSIONS_ROOT)) {
    fs.mkdirSync(SESSIONS_ROOT, { recursive: true });
  }
}

function getSafeSessionDir(uid: string): string {
  if (!SAFE_UID_RE.test(uid)) {
    throw new Error('Identificador de usuário inválido.');
  }
  ensureSessionsRoot();
  const resolved = path.resolve(SESSIONS_ROOT, uid);
  if (!resolved.startsWith(SESSIONS_ROOT + path.sep)) {
    throw new Error('Caminho de sessão inválido.');
  }
  return resolved;
}

function extractPhoneFromJid(jid?: string | null): string | null {
  if (!jid) return null;
  const base = jid.split('@')[0]?.split(':')[0] || '';
  const digits = base.replace(/\D/g, '');
  return digits || null;
}

function normalizePhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

class WhatsAppManager {
  private sessions = new Map<string, UserSession>();

  private getOrCreateSession(uid: string): UserSession {
    let session = this.sessions.get(uid);
    if (!session) {
      session = {
        uid,
        sock: null,
        status: 'disconnected',
        qrDataUrl: null,
        connectedPhone: null,
        error: null,
        reconnectAttempts: 0,
        reconnectTimer: null,
        socketGen: 0,
        lastErrorAt: 0,
        manualDisconnect: false,
        connectPromise: null,
      };
      this.sessions.set(uid, session);
    }
    return session;
  }

  private snapshot(session: UserSession): WaStatusSnapshot {
    return {
      status: session.status,
      qrDataUrl: session.qrDataUrl,
      connectedPhone: session.connectedPhone,
      error: session.error,
    };
  }

  private removeSessionFiles(uid: string): void {
    try {
      const dir = getSafeSessionDir(uid);
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    } catch {
      // Ignore cleanup failures
    }
  }

  private hasSavedCreds(uid: string): boolean {
    try {
      const dir = getSafeSessionDir(uid);
      return fs.existsSync(path.join(dir, 'creds.json'));
    } catch {
      return false;
    }
  }

  public restoreSavedSessions(): void {
    try {
      if (!fs.existsSync(SESSIONS_ROOT)) return;
      const entries = fs.readdirSync(SESSIONS_ROOT, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || !SAFE_UID_RE.test(entry.name)) continue;
        if (this.hasSavedCreds(entry.name)) {
          void this.connectUser(entry.name, false);
        }
      }
    } catch {
      // Ignore startup restore failures
    }
  }

  public getStatus(uid: string): WaStatusSnapshot {
    const session = this.getOrCreateSession(uid);
    const canRetryError =
      session.status === 'error' &&
      !session.manualDisconnect &&
      !session.reconnectTimer &&
      this.hasSavedCreds(uid) &&
      Date.now() - session.lastErrorAt > 15_000;

    if (
      (session.status === 'disconnected' || canRetryError) &&
      !session.manualDisconnect &&
      !session.reconnectTimer &&
      this.hasSavedCreds(uid)
    ) {
      session.reconnectAttempts = 0;
      void this.connectUser(uid, false);
      return {
        status: 'connecting',
        qrDataUrl: null,
        connectedPhone: session.connectedPhone,
        error: null,
      };
    }
    return this.snapshot(session);
  }

  public async connectUser(uid: string, forceFresh = false): Promise<WaStatusSnapshot> {
    const session = this.getOrCreateSession(uid);

    if (!forceFresh) {
      if (session.status === 'connected' && session.sock) {
        return this.snapshot(session);
      }
      if ((session.status === 'connecting' || session.status === 'qr') && session.connectPromise) {
        await session.connectPromise;
        return this.snapshot(session);
      }
      if ((session.status === 'connecting' || session.status === 'qr') && session.sock) {
        return this.snapshot(session);
      }
    } else {
      await this.teardownSocket(session);
      this.removeSessionFiles(uid);
    }

    session.manualDisconnect = false;
    session.error = null;
    session.qrDataUrl = null;
    session.status = 'connecting';

    const startPromise = this.startSocket(session);
    session.connectPromise = startPromise;

    try {
      await startPromise;
    } finally {
      if (session.connectPromise === startPromise) {
        session.connectPromise = null;
      }
    }

    return this.snapshot(session);
  }

  private clearReconnectTimer(session: UserSession): void {
    if (session.reconnectTimer) {
      clearTimeout(session.reconnectTimer);
      session.reconnectTimer = null;
    }
  }

  private scheduleReconnect(session: UserSession, delayMs: number): void {
    this.clearReconnectTimer(session);
    session.reconnectTimer = setTimeout(() => {
      session.reconnectTimer = null;
      if (session.manualDisconnect || !this.hasSavedCreds(session.uid)) {
        return;
      }
      void this.startSocket(session);
    }, delayMs);
  }

  private getReconnectDelayMs(attempts: number): number {
    const delays = [2_000, 4_000, 8_000, 15_000, 30_000, 60_000];
    const index = Math.min(Math.max(0, attempts - 1), delays.length - 1);
    return delays[index];
  }

  private async teardownSocket(session: UserSession): Promise<void> {
    this.clearReconnectTimer(session);
    session.socketGen += 1;
    if (session.sock) {
      const oldSock = session.sock;
      session.sock = null;
      try {
        oldSock.ev.removeAllListeners('connection.update');
        oldSock.ev.removeAllListeners('creds.update');
        oldSock.end(undefined);
      } catch {
        // Ignore teardown errors
      }
    }
  }

  private async startSocket(session: UserSession): Promise<void> {
    await this.teardownSocket(session);
    const currentGen = session.socketGen;
    const sessionDir = getSafeSessionDir(session.uid);
    if (!fs.existsSync(sessionDir)) {
      fs.mkdirSync(sessionDir, { recursive: true });
    }

    const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
    if (session.manualDisconnect || session.socketGen !== currentGen) {
      return;
    }

    let version: [number, number, number] | undefined;
    try {
      const latest = await fetchLatestWaWebVersion();
      if (latest?.version) {
        version = latest.version;
      }
    } catch {
      version = undefined;
    }

    if (session.manualDisconnect || session.socketGen !== currentGen) {
      return;
    }

    const sock = makeWASocket({
      auth: state,
      version,
      logger: pino({ level: 'silent' }),
      browser: Browsers.ubuntu('Chrome'),
      syncFullHistory: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
      keepAliveIntervalMs: 25_000,
      connectTimeoutMs: 60_000,
      retryRequestDelayMs: 500,
    });

    session.sock = sock;
    sock.ev.on('creds.update', () => {
      void saveCreds().catch(() => {
        // Avoid unhandled rejection during transient disk locks (e.g. OneDrive sync)
      });
    });

    await new Promise<void>((resolve) => {
      let settled = false;
      const settle = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      const timeout = setTimeout(settle, 12000);

      sock.ev.on('connection.update', async (update) => {
        // Ignore events from superseded sockets
        if (session.socketGen !== currentGen) {
          clearTimeout(timeout);
          settle();
          return;
        }

        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            session.qrDataUrl = await QRCode.toDataURL(qr, { margin: 2, width: 280 });
            session.status = 'qr';
            session.error = null;
          } catch {
            session.error = 'Falha ao gerar imagem do QR Code.';
            session.status = 'error';
          }
          clearTimeout(timeout);
          settle();
        }

        if (connection === 'open') {
          this.clearReconnectTimer(session);
          session.status = 'connected';
          session.qrDataUrl = null;
          session.error = null;
          session.reconnectAttempts = 0;
          session.connectedPhone = extractPhoneFromJid(sock.user?.id);
          clearTimeout(timeout);
          settle();
        }

        if (connection === 'close') {
          const statusCode = (
            lastDisconnect?.error as { output?: { statusCode?: number } } | undefined
          )?.output?.statusCode;
          // Only treat explicit device unlink (401 loggedOut) as permanent logout.
          // Transient errors (including 403/408/428/440/500/503/515) must NOT delete session credentials.
          const isExplicitLogout =
            statusCode === DisconnectReason.loggedOut || statusCode === 401;
          const isRestartRequired = statusCode === DisconnectReason.restartRequired || statusCode === 515;

          if (session.manualDisconnect) {
            this.clearReconnectTimer(session);
            session.sock = null;
            session.status = 'disconnected';
            session.qrDataUrl = null;
            session.connectedPhone = null;
            clearTimeout(timeout);
            settle();
            return;
          }

          if (isExplicitLogout) {
            this.clearReconnectTimer(session);
            this.removeSessionFiles(session.uid);
            session.sock = null;
            session.status = 'disconnected';
            session.qrDataUrl = null;
            session.connectedPhone = null;
            session.error = 'Sessão removida no celular. Escaneie um novo QR Code para reconectar.';
            clearTimeout(timeout);
            settle();
            return;
          }

          session.sock = null;
          session.status = 'connecting';
          session.qrDataUrl = null;
          session.error = null;

          if (isRestartRequired) {
            this.scheduleReconnect(session, 500);
          } else {
            session.reconnectAttempts += 1;
            const delayMs = this.getReconnectDelayMs(session.reconnectAttempts);
            this.scheduleReconnect(session, delayMs);
          }
          clearTimeout(timeout);
          settle();
        }
      });
    });
  }

  public async disconnectUser(uid: string): Promise<WaStatusSnapshot> {
    const session = this.getOrCreateSession(uid);
    session.manualDisconnect = true;
    this.clearReconnectTimer(session);
    if (session.sock) {
      try {
        await session.sock.logout();
      } catch {
        // Ignore logout socket errors
      }
    }
    await this.teardownSocket(session);
    this.removeSessionFiles(uid);
    session.status = 'disconnected';
    session.qrDataUrl = null;
    session.connectedPhone = null;
    session.error = null;
    session.reconnectAttempts = 0;
    return this.snapshot(session);
  }

  public async sendMessage(
    uid: string,
    rawPhone: string,
    message: string,
  ): Promise<{ ok: boolean; jid?: string; messageId?: string; error?: string }> {
    const session = this.getOrCreateSession(uid);

    if (session.status !== 'connected' && !session.manualDisconnect && this.hasSavedCreds(uid)) {
      if (session.status === 'disconnected' || session.status === 'error') {
        session.reconnectAttempts = 0;
        void this.connectUser(uid, false);
      }
      if (session.connectPromise) {
        await Promise.race([
          session.connectPromise,
          new Promise<void>((resolve) => setTimeout(resolve, 8000)),
        ]);
      }
    }

    if (session.status !== 'connected' || !session.sock) {
      return {
        ok: false,
        error: 'WhatsApp Web não está conectado. Escaneie o QR Code na aba Conexão WhatsApp.',
      };
    }

    const normalized = normalizePhoneDigits(rawPhone);
    if (!/^[0-9]{10,15}$/.test(normalized)) {
      return { ok: false, error: 'Número de WhatsApp inválido.' };
    }

    const cleanMessage = message.trim();
    if (!cleanMessage) {
      return { ok: false, error: 'Mensagem vazia.' };
    }

    try {
      let targetJid = `${normalized}@s.whatsapp.net`;

      const candidates = [normalized];
      // Brazilian mobile JID compatibility: also check without the 9th digit if 13 digits (55 + DDD + 9 + 8 digits)
      if (normalized.length === 13 && normalized.startsWith('55') && normalized[4] === '9') {
        candidates.push(`${normalized.slice(0, 4)}${normalized.slice(5)}`);
      }

      for (const candidate of candidates) {
        const results = await session.sock.onWhatsApp(candidate);
        const found = results?.find((item) => item.exists);
        if (found?.jid) {
          targetJid = found.jid;
          break;
        }
      }

      const sent = await session.sock.sendMessage(targetJid, { text: cleanMessage });
      return {
        ok: true,
        jid: targetJid,
        messageId: sent?.key?.id ?? undefined,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao enviar mensagem pelo WhatsApp Web.',
      };
    }
  }
}

export const whatsappManager = new WhatsAppManager();
