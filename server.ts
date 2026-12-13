import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OFFICIAL_ADMIN_EMAIL = 'greenproperties800@gmail.com';
const OFFICIAL_ADMIN_PHONE = '+923008006322';
const SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.trim().length >= 16
    ? process.env.ADMIN_SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

interface OtpRecord {
  hash: string;
  salt: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

const phoneOtpStore = new Map<string, OtpRecord>();
const adminEmailOtpStore = new Map<string, OtpRecord>();
const adminResetOtpStore = new Map<string, OtpRecord>();

let claimedAdminPasswordHash: {salt: string; derivedKey: string} | null = null;

function normalizePkPhone(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\s\-()]/g, '').trim();
  if (/^\+923\d{9}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^923\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^03\d{9}$/.test(cleaned)) {
    return `+92${cleaned.slice(1)}`;
  }
  return null;
}

function hashOtp(code: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
}

function verifyOtpRecord(store: Map<string, OtpRecord>, key: string, code: string): {ok: boolean; error?: string} {
  const record = store.get(key);
  if (!record) {
    return {ok: false, error: 'No active verification code found. Please request a new OTP.'};
  }
  if (Date.now() > record.expiresAt) {
    store.delete(key);
    return {ok: false, error: 'Verification code has expired. Please request a new OTP.'};
  }
  if (record.attempts >= 5) {
    store.delete(key);
    return {ok: false, error: 'Too many invalid attempts. Please request a new OTP.'};
  }
  record.attempts += 1;
  const candidate = hashOtp(code.trim(), record.salt);
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(record.hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return {ok: false, error: 'Invalid 6-digit verification code.'};
  }
  store.delete(key);
  return {ok: true};
}

function issueOtp(store: Map<string, OtpRecord>, key: string): {ok: boolean; code?: string; error?: string} {
  const existing = store.get(key);
  if (existing && Date.now() - existing.lastSentAt < 20000) {
    return {ok: false, error: 'Please wait 20 seconds before requesting another OTP.'};
  }
  const code = String(crypto.randomInt(100000, 999999));
  const salt = crypto.randomBytes(16).toString('hex');
  store.set(key, {
    hash: hashOtp(code, salt),
    salt,
    expiresAt: Date.now() + 5 * 60 * 1000,
    attempts: 0,
    lastSentAt: Date.now(),
  });
  return {ok: true, code};
}

function hashPassword(password: string): {salt: string; derivedKey: string} {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64).toString('hex');
  return {salt, derivedKey};
}

function verifyPassword(password: string): boolean {
  const envPass = process.env.ADMIN_ACCESS_PASSWORD?.trim();
  if (envPass) {
    const a = crypto.createHash('sha256').update(password).digest();
    const b = crypto.createHash('sha256').update(envPass).digest();
    return crypto.timingSafeEqual(a, b);
  }
  if (!claimedAdminPasswordHash) return false;
  const derived = crypto.scryptSync(password, claimedAdminPasswordHash.salt, 64);
  const stored = Buffer.from(claimedAdminPasswordHash.derivedKey, 'hex');
  return derived.length === stored.length && crypto.timingSafeEqual(derived, stored);
}

function signToken(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({limit: '256kb'}));

  // --- +92 Mobile OTP Verification Routes ---
  app.post('/api/auth/phone/send-otp', (req, res) => {
    const normalized = normalizePkPhone(req.body?.phoneNumber);
    if (!normalized) {
      res.status(400).json({error: 'Enter a valid Pakistani mobile number (+923XXXXXXXXX or 03XXXXXXXXX).'});
      return;
    }
    const issued = issueOtp(phoneOtpStore, normalized);
    if (!issued.ok || !issued.code) {
      res.status(429).json({error: issued.error});
      return;
    }
    res.json({
      sent: true,
      phoneNumber: normalized,
      deliveryMode: 'preview',
      previewCode: issued.code,
    });
  });

  app.post('/api/auth/phone/verify-otp', (req, res) => {
    const normalized = normalizePkPhone(req.body?.phoneNumber);
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    if (!normalized) {
      res.status(400).json({error: 'Invalid Pakistani mobile number.'});
      return;
    }
    if (!/^\d{6}$/.test(code.trim())) {
      res.status(400).json({error: 'Enter the 6-digit SMS verification code.'});
      return;
    }
    const check = verifyOtpRecord(phoneOtpStore, normalized, code);
    if (!check.ok) {
      res.status(400).json({error: check.error});
      return;
    }
    const proof = signToken({
      type: 'phone_verified',
      phoneNumber: normalized,
      exp: Date.now() + 15 * 60 * 1000,
    });
    res.json({verified: true, phoneNumber: normalized, proof});
  });

  // --- Strict Admin Gate Routes (Locked to greenproperties800@gmail.com & +923008006322) ---
  app.get('/api/admin/status', (_req, res) => {
    const hasEnvPassword = Boolean(process.env.ADMIN_ACCESS_PASSWORD?.trim());
    const needsBootstrap = !hasEnvPassword && !claimedAdminPasswordHash;
    res.json({
      officialEmail: OFFICIAL_ADMIN_EMAIL,
      resetPhoneMasked: '+92 300 ***6322',
      needsBootstrap,
    });
  });

  app.post('/api/admin/bootstrap', (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (email !== OFFICIAL_ADMIN_EMAIL) {
      res.status(403).json({error: `Admin setup is strictly locked to ${OFFICIAL_ADMIN_EMAIL}.`});
      return;
    }
    if (process.env.ADMIN_ACCESS_PASSWORD?.trim() || claimedAdminPasswordHash) {
      res.status(409).json({error: 'Admin password is already configured. Use Reset Password if needed.'});
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({error: 'Admin password must be between 8 and 128 characters.'});
      return;
    }
    claimedAdminPasswordHash = hashPassword(password);
    res.json({configured: true});
  });

  app.post('/api/admin/send-email-otp', (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (email !== OFFICIAL_ADMIN_EMAIL) {
      res.status(403).json({error: `Access denied. Only ${OFFICIAL_ADMIN_EMAIL} is authorized.`});
      return;
    }
    const issued = issueOtp(adminEmailOtpStore, email);
    if (!issued.ok || !issued.code) {
      res.status(429).json({error: issued.error});
      return;
    }
    res.json({
      sent: true,
      email: OFFICIAL_ADMIN_EMAIL,
      deliveryMode: 'preview',
      previewCode: issued.code,
    });
  });

  app.post('/api/admin/verify-login', (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const otp = typeof req.body?.otp === 'string' ? req.body.otp : '';

    if (email !== OFFICIAL_ADMIN_EMAIL) {
      res.status(403).json({error: `Admin access is strictly locked to ${OFFICIAL_ADMIN_EMAIL}.`});
      return;
    }
    if (!process.env.ADMIN_ACCESS_PASSWORD?.trim() && !claimedAdminPasswordHash) {
      res.status(400).json({error: 'Please configure the initial Admin password first.'});
      return;
    }
    if (!verifyPassword(password)) {
      res.status(401).json({error: 'Incorrect Admin password.'});
      return;
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      res.status(400).json({error: 'Enter the 6-digit Email OTP.'});
      return;
    }
    const check = verifyOtpRecord(adminEmailOtpStore, email, otp);
    if (!check.ok) {
      res.status(401).json({error: check.error});
      return;
    }
    const adminToken = signToken({
      role: 'ADMIN',
      email: OFFICIAL_ADMIN_EMAIL,
      exp: Date.now() + 8 * 60 * 60 * 1000,
    });
    res.json({authenticated: true, email: OFFICIAL_ADMIN_EMAIL, adminToken});
  });

  app.post('/api/admin/verify-token', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const decoded = token ? verifyToken(token) : null;
    if (!decoded || decoded.role !== 'ADMIN' || decoded.email !== OFFICIAL_ADMIN_EMAIL) {
      res.status(401).json({valid: false});
      return;
    }
    res.json({valid: true, email: OFFICIAL_ADMIN_EMAIL});
  });

  app.post('/api/admin/reset-send-otp', (req, res) => {
    const normalized = normalizePkPhone(req.body?.phoneNumber);
    if (normalized !== OFFICIAL_ADMIN_PHONE) {
      res.status(403).json({
        error: `Admin password reset is strictly restricted to ${OFFICIAL_ADMIN_PHONE} (03008006322). Any other number is rejected.`,
      });
      return;
    }
    const issued = issueOtp(adminResetOtpStore, OFFICIAL_ADMIN_PHONE);
    if (!issued.ok || !issued.code) {
      res.status(429).json({error: issued.error});
      return;
    }
    res.json({
      sent: true,
      phoneNumber: OFFICIAL_ADMIN_PHONE,
      deliveryMode: 'preview',
      previewCode: issued.code,
    });
  });

  app.post('/api/admin/reset-confirm', (req, res) => {
    const normalized = normalizePkPhone(req.body?.phoneNumber);
    const otp = typeof req.body?.otp === 'string' ? req.body.otp : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (normalized !== OFFICIAL_ADMIN_PHONE) {
      res.status(403).json({
        error: `Admin password reset is strictly locked to ${OFFICIAL_ADMIN_PHONE}.`,
      });
      return;
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      res.status(400).json({error: 'Enter the 6-digit SMS/WhatsApp OTP.'});
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({error: 'New password must be between 8 and 128 characters.'});
      return;
    }
    const check = verifyOtpRecord(adminResetOtpStore, OFFICIAL_ADMIN_PHONE, otp);
    if (!check.ok) {
      res.status(401).json({error: check.error});
      return;
    }
    claimedAdminPasswordHash = hashPassword(newPassword);
    res.json({reset: true});
  });

  // --- Static / Vite Middleware ---
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist'));
  if (isProd) {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const {createServer: createViteServer} = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : {server: httpServer},
        ws: disableHmr ? false : {server: httpServer},
      },
      appType: 'spa',
    });
    if (disableHmr) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) {
            next();
            return;
          }
          const safeCode = transformed.code.replace(
            /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
            'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
          );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.send(safeCode);
        } catch (err) {
          next(err);
        }
      });
    }
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`GREEN PROPERTIES server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
