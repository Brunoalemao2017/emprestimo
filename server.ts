import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { createServer as createViteServer } from 'vite';
import {
  dueReminderScheduler,
  type ScheduledLoanItem,
} from './server/dueReminderScheduler.ts';
import { whatsappManager } from './server/whatsappManager.ts';

interface FirebaseAppletConfig {
  projectId: string;
}

const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

interface AuthenticatedRequest extends Request {
  uid?: string;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token de autenticação ausente.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Token inválido.' });
    return;
  }

  try {
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
      audience: FIREBASE_PROJECT_ID,
    });

    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
      res.status(401).json({ error: 'Identificador de usuário inválido.' });
      return;
    }

    if (payload.email_verified !== true) {
      res.status(403).json({ error: 'E-mail da conta não verificado.' });
      return;
    }

    req.uid = uid;
    next();
  } catch {
    res.status(401).json({ error: 'Sessão expirada ou inválida. Faça login novamente.' });
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/whatsapp/status', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const status = whatsappManager.getStatus(req.uid!);
    res.json(status);
  });

  app.post('/api/whatsapp/connect', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const forceFresh = Boolean(req.body?.forceFresh);
    try {
      const status = await whatsappManager.connectUser(req.uid!, forceFresh);
      res.json(status);
    } catch {
      res.status(500).json({ error: 'Não foi possível iniciar a conexão com o WhatsApp Web.' });
    }
  });

  app.post('/api/whatsapp/disconnect', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const status = await whatsappManager.disconnectUser(req.uid!);
      res.json(status);
    } catch {
      res.status(500).json({ error: 'Falha ao desconectar WhatsApp Web.' });
    }
  });

  app.post('/api/whatsapp/send', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const phone = typeof req.body?.phone === 'string' ? req.body.phone : '';
    const message = typeof req.body?.message === 'string' ? req.body.message : '';

    if (!phone || !message.trim()) {
      res.status(400).json({ error: 'Telefone e mensagem são obrigatórios.' });
      return;
    }

    if (message.length > 2000) {
      res.status(400).json({ error: 'Mensagem excede o limite máximo permitido.' });
      return;
    }

    const result = await whatsappManager.sendMessage(req.uid!, phone, message);
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.get('/api/whatsapp/due-schedule', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    res.json(dueReminderScheduler.getUserState(req.uid!));
  });

  app.put('/api/whatsapp/due-schedule', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Dados de agendamento inválidos.' });
      return;
    }

    const rawLoans = Array.isArray(body.activeLoans) ? body.activeLoans : [];
    const sanitizedLoans: ScheduledLoanItem[] = [];

    for (const item of rawLoans.slice(0, 500)) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const loanId = typeof row.loanId === 'string' ? row.loanId.trim() : '';
      const clientId = typeof row.clientId === 'string' ? row.clientId.trim() : '';
      const clientName = typeof row.clientName === 'string' ? row.clientName.trim().slice(0, 100) : '';
      const clientPhone =
        typeof row.clientPhone === 'string' ? row.clientPhone.replace(/\D/g, '') : '';
      const dueDate = typeof row.dueDate === 'string' ? row.dueDate.trim() : '';

      if (
        !/^[a-zA-Z0-9_-]{1,128}$/.test(loanId) ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(clientId) ||
        !clientName ||
        !/^[0-9]{10,15}$/.test(clientPhone) ||
        !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dueDate)
      ) {
        continue;
      }

      const principalAmount = Number(row.principalAmount);
      const interestRate = Number(row.interestRate);
      const totalAmount = Number(row.totalAmount);
      const paidAmount = Number(row.paidAmount);
      const installments = Number(row.installments);
      const whatsAppSentCount = Number(row.whatsAppSentCount);

      if (
        !Number.isFinite(principalAmount) ||
        !Number.isFinite(totalAmount) ||
        !Number.isFinite(paidAmount)
      ) {
        continue;
      }

      const rawDueTime = typeof row.dueTime === 'string' ? row.dueTime.trim() : '';
      const dueTime = /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(rawDueTime) ? rawDueTime : '09:00';

      sanitizedLoans.push({
        loanId,
        clientId,
        clientName,
        clientPhone,
        principalAmount: Math.max(0, principalAmount),
        interestRate: Number.isFinite(interestRate) ? Math.max(0, interestRate) : 0,
        totalAmount: Math.max(0, totalAmount),
        paidAmount: Math.max(0, paidAmount),
        installments: Number.isFinite(installments) ? Math.max(1, Math.min(60, Math.round(installments))) : 1,
        dueDate,
        dueTime,
        whatsAppSentCount: Number.isFinite(whatsAppSentCount) ? Math.max(0, Math.round(whatsAppSentCount)) : 0,
        notes: typeof row.notes === 'string' ? row.notes.trim().slice(0, 500) : '',
      });
    }

    dueReminderScheduler.saveUserSchedule(req.uid!, {
      enabled: body.enabled !== false,
      sendHour: typeof body.sendHour === 'number' ? body.sendHour : 9,
      lenderName: typeof body.lenderName === 'string' ? body.lenderName : '64 soluções',
      pixKey: typeof body.pixKey === 'string' ? body.pixKey : '',
      customTemplate: typeof body.customTemplate === 'string' ? body.customTemplate : '',
      activeLoans: sanitizedLoans,
    });

    void dueReminderScheduler.processUser(req.uid!, { ignoreHourWindow: false });
    res.json(dueReminderScheduler.getUserState(req.uid!));
  });

  app.post(
    '/api/whatsapp/due-schedule/run-now',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      const waStatus = whatsappManager.getStatus(req.uid!);
      if (waStatus.status !== 'connected') {
        res.status(400).json({
          error: 'Conecte o WhatsApp Web por QR Code antes de disparar os vencimentos de hoje.',
        });
        return;
      }

      const result = await dueReminderScheduler.processUser(req.uid!, {
        ignoreHourWindow: true,
      });
      res.json({
        ...result,
        state: dueReminderScheduler.getUserState(req.uid!),
      });
    },
  );

  app.post('/api/whatsapp/due-schedule/ack', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const rawKeys = Array.isArray(req.body?.dispatchKeys) ? req.body.dispatchKeys : [];
    const validKeys = rawKeys
      .filter((k: unknown): k is string => typeof k === 'string' && k.length > 0 && k.length <= 200)
      .slice(0, 200);
    dueReminderScheduler.ackSyncedLogs(req.uid!, validKeys);
    res.json({ ok: true });
  });

  const isProduction =
    process.env.NODE_ENV === 'production' || process.env.npm_lifecycle_event === 'start';

  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Vite 8 still attempts a WebSocket connection to port 24678 inside /@vite/client
    // even when hmr: false in middlewareMode, which throws an uncaught WebSocket error
    // behind the single-port preview proxy. Serve a no-op HMR client that preserves CSS
    // injection and module helper exports without opening any WebSocket.
    app.get('/@vite/client', (_req, res) => {
      res.status(200);
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.end(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();

if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    const id = el.getAttribute('data-vite-dev-id');
    if (id) sheetsMap.set(id, el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    const id = el.getAttribute('data-vite-dev-id');
    if (id) linkSheetsMap.set(id, el);
  });
}

let lastInsertedStyle;
function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => {
        lastInsertedStyle = undefined;
      }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}

function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document
      .querySelectorAll(\`link[rel="stylesheet"][data-vite-dev-id="\${CSS.escape(id)}"]\`)
      .forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    prune: noop,
    dispose: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}

function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}

class ErrorOverlay {}

export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`.trim());
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${port}`);
    whatsappManager.restoreSavedSessions();
    dueReminderScheduler.start();
  });
}

void startServer();
