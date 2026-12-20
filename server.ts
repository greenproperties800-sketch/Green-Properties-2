import crypto from 'crypto';
import dotenv from 'dotenv';
import express, {NextFunction, Request, Response} from 'express';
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

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_USERNAME_RE = /^[a-zA-Z0-9._-]{4,32}$/;
const VALID_AUTHORITIES = new Set([
  'LDA Approved',
  'RDA Approved',
  'DHA Autonomous',
  'CDA Approved',
  'TMA Approved',
  'FDA Approved',
  'NOC Under Process',
]);
const VALID_REJECTION_TAGS = new Set([
  'WATERMARK_PHONE_DETECTED',
  'UNREALISTIC_PRICE',
  'INVALID_LOCATION',
  'UNCLEAR_MEDIA',
  'DUPLICATE_SUBMISSION',
]);

interface OtpRecord {
  hash: string;
  salt: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

interface ManagerRegistryRecord {
  id: string;
  societyId: string;
  societyName: string;
  fullName: string;
  phoneNumber: string;
  isActive: boolean;
  credentialsSet: boolean;
  tokenVersion: number;
  createdAt: string;
  updatedAt: string;
}

interface ManagerCredentialRecord {
  username: string;
  salt: string;
  derivedKey: string;
  updatedAt: string;
}

interface SocietySnapshotRecord {
  id: string;
  name: string;
  city: string;
  description: string;
  isComingSoon: boolean;
  approvalAuthority: string;
  nocNumber: string;
  transferOffice: string;
  helpline: string;
  developedBlocks: string[];
  underDevelopedBlocks: string[];
  predefinedSizes: string[];
  allowSellFlow: boolean;
  allowRentFlow: boolean;
  allowUnderDeveloped: boolean;
  allowPlotNumber: boolean;
  agentName: string;
  agentPhone: string;
  agentDesignation: string;
  liveCount: number;
  updatedAt?: string;
}

interface ListingSnapshotRecord {
  id: string;
  societyId: string;
  societyName: string;
  city: string;
  purpose: 'SELL' | 'RENT';
  areaStatus: 'DEVELOPED' | 'UNDER_DEVELOPED';
  blockName: string;
  category: 'RESIDENTIAL' | 'COMMERCIAL';
  propertyType: 'PLOT' | 'HOUSE' | 'PLAZA' | 'SHOP';
  sizeLabel: string;
  plotNumber: string;
  pricePkr: number;
  landCostPkr: number;
  developmentChargesPkr: number;
  paidAmountPkr: number;
  description: string;
  photos: string[];
  videoUrl: string;
  mapLat: number;
  mapLng: number;
  mapsUrl: string;
  sellerId: string;
  status: 'PENDING' | 'APPROVED' | 'DISAPPROVED';
  isApproved: boolean;
  isRejected: boolean;
  rejectionTags: string[];
  rejectionReason: string;
  updatedAt?: string;
}

interface AuthenticatedRequest extends Request {
  masterAdmin?: {phoneNumber: string; tokenVersion: number};
  manager?: ManagerRegistryRecord;
}

// --- Authoritative Server State ---
let masterTokenVersion = 1;

const phoneOtpStore = new Map<string, OtpRecord>();
const masterOtpStore = new Map<string, OtpRecord>();
const masterRecoveryOtpStore = new Map<string, OtpRecord>();
const managerOtpStore = new Map<string, OtpRecord>();

// Manager registry (safe metadata) + isolated credential vault (never exposed to Master Admin)
const managerRegistry = new Map<string, ManagerRegistryRecord>();
const managerPhoneIndex = new Map<string, string>();
const managerCredentials = new Map<string, ManagerCredentialRecord>();
const managerUsernameIndex = new Map<string, string>();

// Server-side society & listing workspace state (supports real-time Manager operations & public sync)
const societyStore = new Map<string, SocietySnapshotRecord>();
const listingStore = new Map<string, ListingSnapshotRecord>();
const deletedListingIds = new Set<string>();
const pendingMasterSyncSocieties = new Set<string>();
const pendingMasterSyncListings = new Set<string>();

function normalizePkPhone(raw: unknown): string | null {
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

function clampString(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

function sanitizeSafeUrl(val: unknown, max = 2000): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim().slice(0, max);
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    return '';
  }
  return '';
}

function sanitizePhotoList(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  const out: string[] = [];
  for (const item of val.slice(0, 5)) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (
      trimmed.startsWith('https://') ||
      trimmed.startsWith('http://') ||
      trimmed.startsWith('/') ||
      trimmed.startsWith('data:image/')
    ) {
      out.push(trimmed.slice(0, 200_000));
    }
  }
  return out;
}

function sanitizeStringArray(val: unknown, maxItems = 40, maxLen = 80): string[] {
  if (!Array.isArray(val)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of val) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, maxLen);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

function hashOtp(code: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
}

function verifyOtpRecord(
  store: Map<string, OtpRecord>,
  key: string,
  code: string
): {ok: boolean; error?: string} {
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

function issueOtp(
  store: Map<string, OtpRecord>,
  key: string
): {ok: boolean; code?: string; error?: string} {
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

function isSafeWebhookUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.local') ||
      host === '::1'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function deliverSmsOtp(
  phoneNumber: string,
  code: string,
  purposeLabel: string
): Promise<{deliveryMode: 'sms' | 'preview'; previewCode?: string}> {
  const webhookUrl = process.env.SMS_WEBHOOK_URL?.trim() || '';
  const apiKey = process.env.SMS_API_KEY?.trim() || '';
  if (webhookUrl && isSafeWebhookUrl(webhookUrl)) {
    try {
      const headers: Record<string, string> = {'Content-Type': 'application/json'};
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          to: phoneNumber,
          message: `GREEN PROPERTIES ${purposeLabel} OTP: ${code}. Valid for 5 minutes. Never share this code.`,
        }),
      });
      if (resp.ok) {
        return {deliveryMode: 'sms'};
      }
    } catch {
      // Fall through to preview mode if gateway unavailable
    }
  }
  return {deliveryMode: 'preview', previewCode: code};
}

function hashPassword(password: string): {salt: string; derivedKey: string} {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64).toString('hex');
  return {salt, derivedKey};
}

function verifyScryptPassword(password: string, salt: string, derivedKeyHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(derivedKeyHex, 'hex');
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
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function getBearerToken(req: Request): string {
  const authHeader = req.headers.authorization || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

function requireMasterAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = getBearerToken(req);
  const decoded = token ? verifyToken(token) : null;
  if (
    !decoded ||
    decoded.role !== 'MASTER_ADMIN' ||
    decoded.phoneNumber !== OFFICIAL_ADMIN_PHONE ||
    decoded.v !== masterTokenVersion
  ) {
    res.status(401).json({
      error: `Master Admin SMS OTP session expired or revoked. Verify via ${OFFICIAL_ADMIN_PHONE} to continue.`,
    });
    return;
  }
  req.masterAdmin = {
    phoneNumber: OFFICIAL_ADMIN_PHONE,
    tokenVersion: masterTokenVersion,
  };
  next();
}

function requireSocietyManager(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = getBearerToken(req);
  const decoded = token ? verifyToken(token) : null;
  if (!decoded || decoded.role !== 'MANAGER' || typeof decoded.managerId !== 'string') {
    res.status(401).json({error: 'Manager authentication required.'});
    return;
  }
  const manager = managerRegistry.get(decoded.managerId);
  if (!manager || !manager.isActive) {
    res.status(403).json({
      error: 'Your manager access has been revoked or deactivated by the Master Admin.',
    });
    return;
  }
  if (decoded.v !== manager.tokenVersion || decoded.societyId !== manager.societyId) {
    res.status(401).json({
      error: 'Your manager session has expired or your assignment changed. Please sign in again.',
    });
    return;
  }
  req.manager = manager;
  next();
}

// Strict zero-knowledge projection: NEVER exposes username, salt, or password hash!
function toPublicAdminManager(m: ManagerRegistryRecord) {
  return {
    id: m.id,
    societyId: m.societyId,
    societyName: m.societyName,
    fullName: m.fullName,
    phoneNumber: m.phoneNumber,
    isActive: m.isActive,
    credentialsSet: m.credentialsSet,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  };
}

function computeSocietyAnalytics(societyId: string) {
  const items = Array.from(listingStore.values()).filter((l) => l.societyId === societyId);
  const total = items.length;
  const approved = items.filter((l) => l.isApproved).length;
  const pending = items.filter((l) => l.status === 'PENDING').length;
  const disapproved = items.filter((l) => l.status === 'DISAPPROVED').length;
  const sellCount = items.filter((l) => l.purpose === 'SELL').length;
  const rentCount = items.filter((l) => l.purpose === 'RENT').length;
  const residentialCount = items.filter((l) => l.category === 'RESIDENTIAL').length;
  const commercialCount = items.filter((l) => l.category === 'COMMERCIAL').length;
  const developedCount = items.filter((l) => l.areaStatus === 'DEVELOPED').length;
  const underDevCount = items.filter((l) => l.areaStatus === 'UNDER_DEVELOPED').length;
  const withVideoCount = items.filter((l) => Boolean(l.videoUrl)).length;

  const sellItems = items.filter((l) => l.purpose === 'SELL' && l.pricePkr > 0);
  const totalSellValuePkr = sellItems.reduce((sum, l) => sum + l.pricePkr, 0);
  const avgSellPricePkr = sellItems.length > 0 ? Math.round(totalSellValuePkr / sellItems.length) : 0;

  const rentItems = items.filter((l) => l.purpose === 'RENT' && l.pricePkr > 0);
  const avgMonthlyRentPkr =
    rentItems.length > 0
      ? Math.round(rentItems.reduce((sum, l) => sum + l.pricePkr, 0) / rentItems.length)
      : 0;

  const byBlock: Record<string, number> = {};
  const bySize: Record<string, number> = {};
  const byType: Record<string, number> = {};
  for (const item of items) {
    byBlock[item.blockName] = (byBlock[item.blockName] || 0) + 1;
    bySize[item.sizeLabel] = (bySize[item.sizeLabel] || 0) + 1;
    byType[item.propertyType] = (byType[item.propertyType] || 0) + 1;
  }

  return {
    total,
    approved,
    pending,
    disapproved,
    sellCount,
    rentCount,
    residentialCount,
    commercialCount,
    developedCount,
    underDevCount,
    withVideoCount,
    totalSellValuePkr,
    avgSellPricePkr,
    avgMonthlyRentPkr,
    byBlock,
    bySize,
    byType,
  };
}

function sanitizeIncomingSociety(
  raw: Record<string, unknown>,
  fallbackId?: string
): SocietySnapshotRecord | null {
  const id = fallbackId || clampString(raw.id, 128);
  const name = clampString(raw.name, 120);
  const city = clampString(raw.city, 60);
  const transferOffice = clampString(raw.transferOffice, 200);
  if (!VALID_ID_RE.test(id) || name.length < 2 || city.length < 2) return null;

  const rawAuthority = clampString(raw.approvalAuthority, 40);
  const approvalAuthority = VALID_AUTHORITIES.has(rawAuthority) ? rawAuthority : 'LDA Approved';
  const predefinedSizes = sanitizeStringArray(raw.predefinedSizes, 40, 40).filter(
    (s) => s.length >= 2 && s.toUpperCase() !== 'OTHERS'
  );

  return {
    id,
    name,
    city,
    description: clampString(raw.description, 600),
    isComingSoon: Boolean(raw.isComingSoon),
    approvalAuthority,
    nocNumber: clampString(raw.nocNumber, 80),
    transferOffice: transferOffice || 'Site Office',
    helpline: clampString(raw.helpline, 30),
    developedBlocks: sanitizeStringArray(raw.developedBlocks, 40, 80),
    underDevelopedBlocks: sanitizeStringArray(raw.underDevelopedBlocks, 40, 80),
    predefinedSizes,
    allowSellFlow: raw.allowSellFlow !== false,
    allowRentFlow: raw.allowRentFlow !== false,
    allowUnderDeveloped: raw.allowUnderDeveloped !== false,
    allowPlotNumber: raw.allowPlotNumber !== false,
    agentName: clampString(raw.agentName, 80) || 'Society Director',
    agentPhone: clampString(raw.agentPhone, 25) || OFFICIAL_ADMIN_PHONE,
    agentDesignation: clampString(raw.agentDesignation, 80) || 'Society Manager',
    liveCount: Math.max(0, Number(raw.liveCount) || 0),
    updatedAt: new Date().toISOString(),
  };
}

function sanitizeIncomingListing(
  raw: Record<string, unknown>,
  enforcedSociety: {id: string; name: string; city: string},
  existingId?: string
): ListingSnapshotRecord | null {
  const id =
    existingId && VALID_ID_RE.test(existingId)
      ? existingId
      : typeof raw.id === 'string' && VALID_ID_RE.test(raw.id)
      ? raw.id
      : `prop-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

  const purpose = raw.purpose === 'RENT' ? 'RENT' : 'SELL';
  const areaStatus = raw.areaStatus === 'UNDER_DEVELOPED' ? 'UNDER_DEVELOPED' : 'DEVELOPED';
  const category = raw.category === 'COMMERCIAL' ? 'COMMERCIAL' : 'RESIDENTIAL';
  const allowedTypes = new Set(['PLOT', 'HOUSE', 'PLAZA', 'SHOP']);
  const pt = typeof raw.propertyType === 'string' ? raw.propertyType : 'PLOT';
  const propertyType = (allowedTypes.has(pt) ? pt : 'PLOT') as ListingSnapshotRecord['propertyType'];

  const sizeLabel = clampString(raw.sizeLabel, 40);
  if (sizeLabel.length < 2) return null;

  const statusVal =
    raw.status === 'PENDING' || raw.status === 'DISAPPROVED' || raw.status === 'APPROVED'
      ? raw.status
      : 'APPROVED';

  const rejectionTags = Array.isArray(raw.rejectionTags)
    ? raw.rejectionTags
        .filter((t): t is string => typeof t === 'string' && VALID_REJECTION_TAGS.has(t))
        .slice(0, 10)
    : [];

  return {
    id,
    societyId: enforcedSociety.id,
    societyName: enforcedSociety.name,
    city: enforcedSociety.city,
    purpose,
    areaStatus,
    blockName: clampString(raw.blockName, 80) || 'Main Block',
    category,
    propertyType,
    sizeLabel,
    plotNumber: clampString(raw.plotNumber, 40),
    pricePkr: Math.max(0, Number(raw.pricePkr) || 0),
    landCostPkr: Math.max(0, Number(raw.landCostPkr) || 0),
    developmentChargesPkr: Math.max(0, Number(raw.developmentChargesPkr) || 0),
    paidAmountPkr: Math.max(0, Number(raw.paidAmountPkr) || 0),
    description: clampString(raw.description, 1500),
    photos: sanitizePhotoList(raw.photos),
    videoUrl: sanitizeSafeUrl(raw.videoUrl, 2000),
    mapLat: Number.isFinite(Number(raw.mapLat)) ? Number(raw.mapLat) : 31.4697,
    mapLng: Number.isFinite(Number(raw.mapLng)) ? Number(raw.mapLng) : 74.4094,
    mapsUrl: sanitizeSafeUrl(raw.mapsUrl, 300) || 'https://maps.google.com/?q=31.469700,74.409400',
    sellerId: clampString(raw.sellerId, 128) || 'society_manager_desk',
    status: statusVal,
    isApproved: statusVal === 'APPROVED',
    isRejected: statusVal === 'DISAPPROVED',
    rejectionTags: statusVal === 'DISAPPROVED' ? rejectionTags : [],
    rejectionReason: statusVal === 'DISAPPROVED' ? clampString(raw.rejectionReason, 500) : '',
    updatedAt: new Date().toISOString(),
  };
}

function removeManagerFromMemory(managerId: string): boolean {
  const existing = managerRegistry.get(managerId);
  if (!existing) return false;
  managerPhoneIndex.delete(existing.phoneNumber);
  const creds = managerCredentials.get(managerId);
  if (creds) {
    managerUsernameIndex.delete(creds.username);
    managerCredentials.delete(managerId);
  }
  managerRegistry.delete(managerId);
  return true;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({limit: '4mb'}));

  // --- +92 Mobile OTP Verification Routes (Public Users) ---
  app.post('/api/auth/phone/send-otp', async (req, res) => {
    const normalized = normalizePkPhone(req.body?.phoneNumber);
    if (!normalized) {
      res
        .status(400)
        .json({error: 'Enter a valid Pakistani mobile number (+923XXXXXXXXX or 03XXXXXXXXX).'});
      return;
    }
    const issued = issueOtp(phoneOtpStore, normalized);
    if (!issued.ok || !issued.code) {
      res.status(429).json({error: issued.error});
      return;
    }
    const delivery = await deliverSmsOtp(normalized, issued.code, 'Verification');
    res.json({
      sent: true,
      phoneNumber: normalized,
      ...delivery,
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

  // --- Master Admin Status & Strictly SMS-OTP-Only Access (+923008006322) ---
  app.get('/api/admin/status', (_req, res) => {
    res.json({
      officialEmail: OFFICIAL_ADMIN_EMAIL,
      masterPhoneMasked: '+92 300 ***6322',
      otpOnly: true,
      smsGatewayConfigured: Boolean(process.env.SMS_WEBHOOK_URL?.trim()),
    });
  });

  app.post('/api/admin/master/send-otp', async (req, res) => {
    const normalized = normalizePkPhone(req.body?.phoneNumber);
    if (normalized !== OFFICIAL_ADMIN_PHONE) {
      res.status(403).json({
        error: `Master Admin access is strictly restricted to SMS OTP on ${OFFICIAL_ADMIN_PHONE} (03008006322). All other numbers are rejected.`,
      });
      return;
    }
    const issued = issueOtp(masterOtpStore, OFFICIAL_ADMIN_PHONE);
    if (!issued.ok || !issued.code) {
      res.status(429).json({error: issued.error});
      return;
    }
    const delivery = await deliverSmsOtp(OFFICIAL_ADMIN_PHONE, issued.code, 'Master Admin Login');
    res.json({
      sent: true,
      phoneMasked: '+92 300 ***6322',
      ...delivery,
    });
  });

  app.post('/api/admin/master/verify-otp', (req, res) => {
    const normalized = normalizePkPhone(req.body?.phoneNumber);
    const otp = typeof req.body?.otp === 'string' ? req.body.otp : '';
    if (normalized !== OFFICIAL_ADMIN_PHONE) {
      res.status(403).json({
        error: `Master Admin access is strictly locked to ${OFFICIAL_ADMIN_PHONE}.`,
      });
      return;
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      res.status(400).json({error: 'Enter the 6-digit SMS OTP.'});
      return;
    }
    const check = verifyOtpRecord(masterOtpStore, OFFICIAL_ADMIN_PHONE, otp);
    if (!check.ok) {
      res.status(401).json({error: check.error});
      return;
    }
    const adminToken = signToken({
      role: 'MASTER_ADMIN',
      phoneNumber: OFFICIAL_ADMIN_PHONE,
      v: masterTokenVersion,
      exp: Date.now() + 8 * 60 * 60 * 1000,
    });
    res.json({
      authenticated: true,
      role: 'MASTER_ADMIN',
      phoneNumber: OFFICIAL_ADMIN_PHONE,
      adminToken,
    });
  });

  // --- Emergency Takeover / Hack Recovery (Strictly +923008006322 SMS OTP) ---
  app.post('/api/admin/master/recover-send-otp', async (req, res) => {
    const normalized = normalizePkPhone(req.body?.phoneNumber);
    if (normalized !== OFFICIAL_ADMIN_PHONE) {
      res.status(403).json({
        error: `Emergency takeover recovery is strictly restricted to ${OFFICIAL_ADMIN_PHONE} (03008006322).`,
      });
      return;
    }
    const issued = issueOtp(masterRecoveryOtpStore, OFFICIAL_ADMIN_PHONE);
    if (!issued.ok || !issued.code) {
      res.status(429).json({error: issued.error});
      return;
    }
    const delivery = await deliverSmsOtp(OFFICIAL_ADMIN_PHONE, issued.code, 'Emergency Recovery');
    res.json({
      sent: true,
      phoneMasked: '+92 300 ***6322',
      ...delivery,
    });
  });

  app.post('/api/admin/master/recover-confirm', (req, res) => {
    const normalized = normalizePkPhone(req.body?.phoneNumber);
    const otp = typeof req.body?.otp === 'string' ? req.body.otp : '';
    const revokeAllManagers = Boolean(req.body?.revokeAllManagers);

    if (normalized !== OFFICIAL_ADMIN_PHONE) {
      res.status(403).json({
        error: `Emergency recovery is strictly locked to ${OFFICIAL_ADMIN_PHONE}.`,
      });
      return;
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      res.status(400).json({error: 'Enter the 6-digit emergency recovery OTP.'});
      return;
    }
    const check = verifyOtpRecord(masterRecoveryOtpStore, OFFICIAL_ADMIN_PHONE, otp);
    if (!check.ok) {
      res.status(401).json({error: check.error});
      return;
    }

    // Immediately invalidate EVERY previously issued Master Admin token
    masterTokenVersion += 1;

    let revokedManagerSessions = 0;
    if (revokeAllManagers) {
      for (const m of managerRegistry.values()) {
        m.tokenVersion += 1;
        m.updatedAt = new Date().toISOString();
        revokedManagerSessions += 1;
      }
    }

    const adminToken = signToken({
      role: 'MASTER_ADMIN',
      phoneNumber: OFFICIAL_ADMIN_PHONE,
      v: masterTokenVersion,
      exp: Date.now() + 8 * 60 * 60 * 1000,
    });
    res.json({
      recovered: true,
      revokedAllPreviousMasterSessions: true,
      revokedManagerSessions,
      adminToken,
    });
  });

  app.post('/api/admin/verify-token', (req, res) => {
    const token = getBearerToken(req);
    const decoded = token ? verifyToken(token) : null;
    if (
      !decoded ||
      decoded.role !== 'MASTER_ADMIN' ||
      decoded.phoneNumber !== OFFICIAL_ADMIN_PHONE ||
      decoded.v !== masterTokenVersion
    ) {
      res.status(401).json({valid: false});
      return;
    }
    res.json({valid: true, role: 'MASTER_ADMIN', phoneNumber: OFFICIAL_ADMIN_PHONE});
  });

  // Disabled legacy password/email bypass endpoints
  const masterOtpOnlyError = (_req: Request, res: Response) => {
    res.status(410).json({
      error: `Master Admin panel access is strictly via SMS OTP on ${OFFICIAL_ADMIN_PHONE}.`,
    });
  };
  app.post('/api/admin/bootstrap', masterOtpOnlyError);
  app.post('/api/admin/send-email-otp', masterOtpOnlyError);
  app.post('/api/admin/verify-login', masterOtpOnlyError);
  app.post('/api/admin/reset-send-otp', masterOtpOnlyError);
  app.post('/api/admin/reset-confirm', masterOtpOnlyError);

  // --- Master Admin: Zero-Knowledge Manager Management ---
  app.get('/api/admin/managers', requireMasterAdmin, (_req, res) => {
    const list = Array.from(managerRegistry.values())
      .map(toPublicAdminManager)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    res.json({managers: list});
  });

  app.post('/api/admin/managers/sync', requireMasterAdmin, (req, res) => {
    const incoming = Array.isArray(req.body?.managers) ? req.body.managers : [];
    let synced = 0;
    for (const raw of incoming.slice(0, 100)) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const id = clampString(r.id, 128);
      const societyId = clampString(r.societyId, 128);
      const societyName = clampString(r.societyName, 120);
      const fullName = clampString(r.fullName, 100);
      const phone = normalizePkPhone(r.phoneNumber);
      if (!VALID_ID_RE.test(id) || !VALID_ID_RE.test(societyId) || fullName.length < 2 || !phone) {
        continue;
      }
      const existing = managerRegistry.get(id);
      if (existing) {
        if (existing.phoneNumber !== phone) {
          managerPhoneIndex.delete(existing.phoneNumber);
          existing.tokenVersion += 1;
        }
        if (existing.societyId !== societyId || existing.isActive !== (r.isActive !== false)) {
          existing.tokenVersion += 1;
        }
        existing.societyId = societyId;
        existing.societyName = societyName || existing.societyName;
        existing.fullName = fullName;
        existing.phoneNumber = phone;
        existing.isActive = r.isActive !== false;
        existing.updatedAt = new Date().toISOString();
        managerPhoneIndex.set(phone, id);
      } else {
        const now = new Date().toISOString();
        // Avoid conflicting duplicate phone assignment
        const phoneOwner = managerPhoneIndex.get(phone);
        if (phoneOwner && phoneOwner !== id) continue;
        managerRegistry.set(id, {
          id,
          societyId,
          societyName,
          fullName,
          phoneNumber: phone,
          isActive: r.isActive !== false,
          credentialsSet: Boolean(managerCredentials.has(id)),
          tokenVersion: 1,
          createdAt: now,
          updatedAt: now,
        });
        managerPhoneIndex.set(phone, id);
      }
      synced += 1;
    }
    res.json({
      synced,
      managers: Array.from(managerRegistry.values()).map(toPublicAdminManager),
    });
  });

  app.post('/api/admin/managers', requireMasterAdmin, (req, res) => {
    const fullName = clampString(req.body?.fullName, 100);
    const phone = normalizePkPhone(req.body?.phoneNumber);
    const societyId = clampString(req.body?.societyId, 128);
    const societyName = clampString(req.body?.societyName, 120);
    const rawId = typeof req.body?.id === 'string' && VALID_ID_RE.test(req.body.id) ? req.body.id : '';

    if (fullName.length < 2) {
      res.status(400).json({error: 'Manager full name must be at least 2 characters.'});
      return;
    }
    if (!phone) {
      res.status(400).json({error: 'Enter a valid Pakistani mobile number (+923XXXXXXXXX or 03XXXXXXXXX).'});
      return;
    }
    if (phone === OFFICIAL_ADMIN_PHONE) {
      res.status(400).json({error: 'Master Admin phone number cannot be assigned as a society manager.'});
      return;
    }
    if (!VALID_ID_RE.test(societyId) || societyName.length < 2) {
      res.status(400).json({error: 'Select a valid housing society to assign to this manager.'});
      return;
    }
    const existingByPhone = managerPhoneIndex.get(phone);
    if (existingByPhone) {
      res.status(409).json({error: 'This mobile number is already registered to another manager.'});
      return;
    }

    const id = rawId || `mgr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();
    const record: ManagerRegistryRecord = {
      id,
      societyId,
      societyName,
      fullName,
      phoneNumber: phone,
      isActive: true,
      credentialsSet: false,
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now,
    };
    managerRegistry.set(id, record);
    managerPhoneIndex.set(phone, id);
    res.status(201).json({manager: toPublicAdminManager(record)});
  });

  app.patch('/api/admin/managers/:id', requireMasterAdmin, (req, res) => {
    const id = clampString(req.params.id, 128);
    const existing = managerRegistry.get(id);
    if (!existing) {
      res.status(404).json({error: 'Manager not found.'});
      return;
    }

    if (typeof req.body?.fullName === 'string' && req.body.fullName.trim().length >= 2) {
      existing.fullName = clampString(req.body.fullName, 100);
    }

    if (typeof req.body?.phoneNumber === 'string') {
      const nextPhone = normalizePkPhone(req.body.phoneNumber);
      if (!nextPhone) {
        res.status(400).json({error: 'Invalid Pakistani mobile number.'});
        return;
      }
      if (nextPhone === OFFICIAL_ADMIN_PHONE) {
        res.status(400).json({error: 'Master Admin phone number cannot be assigned to a manager.'});
        return;
      }
      const conflictId = managerPhoneIndex.get(nextPhone);
      if (conflictId && conflictId !== id) {
        res.status(409).json({error: 'Another manager is already registered with this phone number.'});
        return;
      }
      if (nextPhone !== existing.phoneNumber) {
        managerPhoneIndex.delete(existing.phoneNumber);
        existing.phoneNumber = nextPhone;
        managerPhoneIndex.set(nextPhone, id);
        existing.tokenVersion += 1;
      }
    }

    if (typeof req.body?.societyId === 'string' && VALID_ID_RE.test(req.body.societyId)) {
      if (req.body.societyId !== existing.societyId) {
        existing.societyId = req.body.societyId;
        existing.tokenVersion += 1;
      }
    }
    if (typeof req.body?.societyName === 'string' && req.body.societyName.trim().length >= 2) {
      existing.societyName = clampString(req.body.societyName, 120);
    }
    if (typeof req.body?.isActive === 'boolean' && req.body.isActive !== existing.isActive) {
      existing.isActive = req.body.isActive;
      existing.tokenVersion += 1;
    }
    existing.updatedAt = new Date().toISOString();
    res.json({manager: toPublicAdminManager(existing)});
  });

  app.delete('/api/admin/managers/:id', requireMasterAdmin, (req, res) => {
    const id = clampString(req.params.id, 128);
    const removed = removeManagerFromMemory(id);
    if (!removed) {
      res.status(404).json({error: 'Manager not found.'});
      return;
    }
    res.json({deleted: true, id});
  });

  app.post('/api/admin/managers/revoke-sessions', requireMasterAdmin, (_req, res) => {
    let count = 0;
    for (const m of managerRegistry.values()) {
      m.tokenVersion += 1;
      m.updatedAt = new Date().toISOString();
      count += 1;
    }
    res.json({revokedCount: count});
  });

  // --- Master Admin: Sync Marketplace Snapshot with Server Workspace ---
  app.post('/api/admin/marketplace/seed-snapshot', requireMasterAdmin, (req, res) => {
    const societies = Array.isArray(req.body?.societies) ? req.body.societies : [];
    const listings = Array.isArray(req.body?.listings) ? req.body.listings : [];
    for (const rawSoc of societies.slice(0, 100)) {
      if (!rawSoc || typeof rawSoc !== 'object') continue;
      const clean = sanitizeIncomingSociety(rawSoc as Record<string, unknown>);
      if (!clean) continue;
      if (!pendingMasterSyncSocieties.has(clean.id)) {
        societyStore.set(clean.id, clean);
      }
    }
    for (const rawListing of listings.slice(0, 300)) {
      if (!rawListing || typeof rawListing !== 'object') continue;
      const rl = rawListing as Record<string, unknown>;
      const sid = clampString(rl.societyId, 128);
      if (!VALID_ID_RE.test(sid)) continue;
      const lid = clampString(rl.id, 128);
      if (deletedListingIds.has(lid) || pendingMasterSyncListings.has(lid)) continue;
      const clean = sanitizeIncomingListing(rl, {
        id: sid,
        name: clampString(rl.societyName, 120) || societyStore.get(sid)?.name || 'Housing Society',
        city: clampString(rl.city, 60) || societyStore.get(sid)?.city || 'Pakistan',
      });
      if (clean) {
        listingStore.set(clean.id, clean);
      }
    }
    res.json({
      societiesCount: societyStore.size,
      listingsCount: listingStore.size,
      pendingSyncSocieties: Array.from(pendingMasterSyncSocieties),
      pendingSyncListings: Array.from(pendingMasterSyncListings),
    });
  });

  app.get('/api/admin/marketplace/pending-sync', requireMasterAdmin, (_req, res) => {
    const societies = Array.from(pendingMasterSyncSocieties)
      .map((id) => societyStore.get(id))
      .filter((s): s is SocietySnapshotRecord => Boolean(s));
    const listings = Array.from(pendingMasterSyncListings)
      .map((id) => listingStore.get(id))
      .filter((l): l is ListingSnapshotRecord => Boolean(l));
    res.json({
      societies,
      listings,
      deletedListingIds: Array.from(deletedListingIds),
    });
  });

  app.post('/api/admin/marketplace/mark-synced', requireMasterAdmin, (req, res) => {
    const socIds = Array.isArray(req.body?.societyIds) ? req.body.societyIds : [];
    const listIds = Array.isArray(req.body?.listingIds) ? req.body.listingIds : [];
    for (const id of socIds) {
      if (typeof id === 'string') pendingMasterSyncSocieties.delete(id);
    }
    for (const id of listIds) {
      if (typeof id === 'string') pendingMasterSyncListings.delete(id);
    }
    res.json({ok: true});
  });

  // --- Public Read-Only Marketplace Snapshot (Manager-Applied Live Updates) ---
  app.get('/api/marketplace/snapshot', (_req, res) => {
    const updatedSocieties = Array.from(pendingMasterSyncSocieties)
      .map((id) => societyStore.get(id))
      .filter((s): s is SocietySnapshotRecord => Boolean(s));
    const updatedListings = Array.from(pendingMasterSyncListings)
      .map((id) => listingStore.get(id))
      .filter((l): l is ListingSnapshotRecord => Boolean(l));
    res.json({
      updatedSocieties,
      updatedListings,
      deletedListingIds: Array.from(deletedListingIds),
    });
  });

  // --- Manager Authentication (Self-Created Username/Password via SMS OTP + Direct OTP) ---
  app.post('/api/manager/setup/send-otp', async (req, res) => {
    const phone = normalizePkPhone(req.body?.phoneNumber);
    if (!phone) {
      res.status(400).json({error: 'Enter a valid Pakistani mobile number (+923XXXXXXXXX or 03XXXXXXXXX).'});
      return;
    }
    const managerId = managerPhoneIndex.get(phone);
    const manager = managerId ? managerRegistry.get(managerId) : null;
    if (!manager || !manager.isActive) {
      res.status(403).json({
        error: 'This phone number is not registered as an active Housing Society Manager. Contact the Master Admin.',
      });
      return;
    }
    const issued = issueOtp(managerOtpStore, `setup:${phone}`);
    if (!issued.ok || !issued.code) {
      res.status(429).json({error: issued.error});
      return;
    }
    const delivery = await deliverSmsOtp(phone, issued.code, 'Manager Account Setup');
    res.json({
      sent: true,
      societyName: manager.societyName,
      fullName: manager.fullName,
      ...delivery,
    });
  });

  app.post('/api/manager/setup/confirm', (req, res) => {
    const phone = normalizePkPhone(req.body?.phoneNumber);
    const otp = typeof req.body?.otp === 'string' ? req.body.otp : '';
    const usernameRaw = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!phone) {
      res.status(400).json({error: 'Invalid Pakistani mobile number.'});
      return;
    }
    const managerId = managerPhoneIndex.get(phone);
    const manager = managerId ? managerRegistry.get(managerId) : null;
    if (!manager || !manager.isActive) {
      res.status(403).json({error: 'Manager phone number is not registered or has been removed.'});
      return;
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      res.status(400).json({error: 'Enter the 6-digit SMS OTP.'});
      return;
    }
    if (!VALID_USERNAME_RE.test(usernameRaw)) {
      res.status(400).json({
        error: 'Username must be 4–32 characters using only letters, numbers, dots, underscores, or hyphens.',
      });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({error: 'Password must be between 8 and 128 characters.'});
      return;
    }
    const existingUsernameOwner = managerUsernameIndex.get(usernameRaw);
    if (existingUsernameOwner && existingUsernameOwner !== manager.id) {
      res.status(409).json({error: 'That username is already taken. Choose a different username.'});
      return;
    }

    const check = verifyOtpRecord(managerOtpStore, `setup:${phone}`, otp);
    if (!check.ok) {
      res.status(401).json({error: check.error});
      return;
    }

    // Remove previous username index if manager is resetting their credentials
    const prevCred = managerCredentials.get(manager.id);
    if (prevCred && prevCred.username !== usernameRaw) {
      managerUsernameIndex.delete(prevCred.username);
    }

    const {salt, derivedKey} = hashPassword(password);
    managerCredentials.set(manager.id, {
      username: usernameRaw,
      salt,
      derivedKey,
      updatedAt: new Date().toISOString(),
    });
    managerUsernameIndex.set(usernameRaw, manager.id);
    manager.credentialsSet = true;
    manager.tokenVersion += 1;
    manager.updatedAt = new Date().toISOString();

    const managerToken = signToken({
      role: 'MANAGER',
      managerId: manager.id,
      societyId: manager.societyId,
      v: manager.tokenVersion,
      exp: Date.now() + 8 * 60 * 60 * 1000,
    });

    res.json({
      configured: true,
      managerToken,
      manager: toPublicAdminManager(manager),
    });
  });

  app.post('/api/manager/login-password', (req, res) => {
    const usernameRaw = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!usernameRaw || !password) {
      res.status(400).json({error: 'Enter both your manager username and password.'});
      return;
    }
    const managerId = managerUsernameIndex.get(usernameRaw);
    const manager = managerId ? managerRegistry.get(managerId) : null;
    const creds = managerId ? managerCredentials.get(managerId) : null;

    if (!manager || !creds || !verifyScryptPassword(password, creds.salt, creds.derivedKey)) {
      res.status(401).json({error: 'Invalid username or password.'});
      return;
    }
    if (!manager.isActive) {
      res.status(403).json({
        error: 'Your manager account has been disabled or removed by the Master Admin.',
      });
      return;
    }

    const managerToken = signToken({
      role: 'MANAGER',
      managerId: manager.id,
      societyId: manager.societyId,
      v: manager.tokenVersion,
      exp: Date.now() + 8 * 60 * 60 * 1000,
    });

    res.json({
      authenticated: true,
      managerToken,
      manager: toPublicAdminManager(manager),
    });
  });

  app.post('/api/manager/login/send-otp', async (req, res) => {
    const phone = normalizePkPhone(req.body?.phoneNumber);
    if (!phone) {
      res.status(400).json({error: 'Enter a valid Pakistani mobile number (+923XXXXXXXXX or 03XXXXXXXXX).'});
      return;
    }
    const managerId = managerPhoneIndex.get(phone);
    const manager = managerId ? managerRegistry.get(managerId) : null;
    if (!manager || !manager.isActive) {
      res.status(403).json({
        error: 'This phone number is not registered as an active Housing Society Manager.',
      });
      return;
    }
    const issued = issueOtp(managerOtpStore, `login:${phone}`);
    if (!issued.ok || !issued.code) {
      res.status(429).json({error: issued.error});
      return;
    }
    const delivery = await deliverSmsOtp(phone, issued.code, 'Manager Login');
    res.json({
      sent: true,
      societyName: manager.societyName,
      fullName: manager.fullName,
      ...delivery,
    });
  });

  app.post('/api/manager/login/verify-otp', (req, res) => {
    const phone = normalizePkPhone(req.body?.phoneNumber);
    const otp = typeof req.body?.otp === 'string' ? req.body.otp : '';
    if (!phone) {
      res.status(400).json({error: 'Invalid Pakistani mobile number.'});
      return;
    }
    const managerId = managerPhoneIndex.get(phone);
    const manager = managerId ? managerRegistry.get(managerId) : null;
    if (!manager || !manager.isActive) {
      res.status(403).json({error: 'This phone number is not registered or has been deactivated.'});
      return;
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      res.status(400).json({error: 'Enter the 6-digit SMS OTP.'});
      return;
    }
    const check = verifyOtpRecord(managerOtpStore, `login:${phone}`, otp);
    if (!check.ok) {
      res.status(401).json({error: check.error});
      return;
    }
    const managerToken = signToken({
      role: 'MANAGER',
      managerId: manager.id,
      societyId: manager.societyId,
      v: manager.tokenVersion,
      exp: Date.now() + 8 * 60 * 60 * 1000,
    });
    res.json({
      authenticated: true,
      managerToken,
      manager: toPublicAdminManager(manager),
    });
  });

  app.get('/api/manager/me', requireSocietyManager, (req: AuthenticatedRequest, res) => {
    res.json({manager: toPublicAdminManager(req.manager!)});
  });

  // --- Society-Scoped Manager Workspace Routes (Strict Server-Side societyId Isolation) ---
  app.get('/api/manager/workspace', requireSocietyManager, (req: AuthenticatedRequest, res) => {
    const manager = req.manager!;
    const society = societyStore.get(manager.societyId) || null;
    const listings = Array.from(listingStore.values()).filter(
      (l) => l.societyId === manager.societyId
    );
    const analytics = computeSocietyAnalytics(manager.societyId);
    res.json({
      manager: toPublicAdminManager(manager),
      society,
      listings,
      analytics,
    });
  });

  app.put('/api/manager/society', requireSocietyManager, (req: AuthenticatedRequest, res) => {
    const manager = req.manager!;
    if (req.body?.id && req.body.id !== manager.societyId) {
      res.status(403).json({error: 'Forbidden: you can only manage your assigned housing society.'});
      return;
    }
    const clean = sanitizeIncomingSociety(req.body || {}, manager.societyId);
    if (!clean) {
      res.status(400).json({error: 'Provide valid society details (name & city min 2 characters).'});
      return;
    }
    societyStore.set(manager.societyId, clean);
    pendingMasterSyncSocieties.add(manager.societyId);
    manager.societyName = clean.name;
    manager.updatedAt = new Date().toISOString();
    res.json({society: clean});
  });

  app.post('/api/manager/listings', requireSocietyManager, (req: AuthenticatedRequest, res) => {
    const manager = req.manager!;
    const society = societyStore.get(manager.societyId);
    const enforced = {
      id: manager.societyId,
      name: society?.name || manager.societyName,
      city: society?.city || 'Pakistan',
    };
    const clean = sanitizeIncomingListing(req.body || {}, enforced);
    if (!clean) {
      res.status(400).json({error: 'Provide a valid property size (at least 2 characters) and details.'});
      return;
    }
    clean.sellerId = manager.id;
    listingStore.set(clean.id, clean);
    deletedListingIds.delete(clean.id);
    pendingMasterSyncListings.add(clean.id);
    res.status(201).json({
      listing: clean,
      analytics: computeSocietyAnalytics(manager.societyId),
    });
  });

  app.put('/api/manager/listings/:id', requireSocietyManager, (req: AuthenticatedRequest, res) => {
    const manager = req.manager!;
    const listingId = clampString(req.params.id, 128);
    if (!VALID_ID_RE.test(listingId)) {
      res.status(400).json({error: 'Invalid listing ID.'});
      return;
    }
    const existing = listingStore.get(listingId);
    if (existing && existing.societyId !== manager.societyId) {
      res.status(403).json({
        error: 'Forbidden: this property belongs to a different housing society.',
      });
      return;
    }
    const society = societyStore.get(manager.societyId);
    const clean = sanitizeIncomingListing(
      req.body || {},
      {
        id: manager.societyId,
        name: society?.name || manager.societyName,
        city: society?.city || 'Pakistan',
      },
      listingId
    );
    if (!clean) {
      res.status(400).json({error: 'Invalid listing fields.'});
      return;
    }
    clean.sellerId = existing?.sellerId || manager.id;
    listingStore.set(listingId, clean);
    deletedListingIds.delete(listingId);
    pendingMasterSyncListings.add(listingId);
    res.json({
      listing: clean,
      analytics: computeSocietyAnalytics(manager.societyId),
    });
  });

  app.post(
    '/api/manager/listings/:id/moderate',
    requireSocietyManager,
    (req: AuthenticatedRequest, res) => {
      const manager = req.manager!;
      const listingId = clampString(req.params.id, 128);
      if (!VALID_ID_RE.test(listingId)) {
        res.status(400).json({error: 'Invalid listing ID.'});
        return;
      }
      const existing = listingStore.get(listingId);
      if (!existing) {
        res.status(404).json({error: 'Listing not found in workspace.'});
        return;
      }
      if (existing.societyId !== manager.societyId) {
        res.status(403).json({
          error: 'Forbidden: you can only approve or disapprove listings in your assigned society.',
        });
        return;
      }
      const status =
        req.body?.status === 'APPROVED' ||
        req.body?.status === 'DISAPPROVED' ||
        req.body?.status === 'PENDING'
          ? req.body.status
          : null;
      if (!status) {
        res.status(400).json({error: 'Invalid moderation status.'});
        return;
      }
      existing.status = status;
      existing.isApproved = status === 'APPROVED';
      existing.isRejected = status === 'DISAPPROVED';
      existing.rejectionTags =
        status === 'DISAPPROVED' && Array.isArray(req.body?.rejectionTags)
          ? req.body.rejectionTags
              .filter((t: unknown): t is string => typeof t === 'string' && VALID_REJECTION_TAGS.has(t))
              .slice(0, 10)
          : [];
      existing.rejectionReason =
        status === 'DISAPPROVED' ? clampString(req.body?.rejectionReason, 500) : '';
      existing.updatedAt = new Date().toISOString();
      listingStore.set(listingId, existing);
      pendingMasterSyncListings.add(listingId);
      res.json({
        listing: existing,
        analytics: computeSocietyAnalytics(manager.societyId),
      });
    }
  );

  app.delete('/api/manager/listings/:id', requireSocietyManager, (req: AuthenticatedRequest, res) => {
    const manager = req.manager!;
    const listingId = clampString(req.params.id, 128);
    if (!VALID_ID_RE.test(listingId)) {
      res.status(400).json({error: 'Invalid listing ID.'});
      return;
    }
    const existing = listingStore.get(listingId);
    if (existing && existing.societyId !== manager.societyId) {
      res.status(403).json({
        error: 'Forbidden: you can only delete listings from your assigned housing society.',
      });
      return;
    }
    listingStore.delete(listingId);
    pendingMasterSyncListings.delete(listingId);
    deletedListingIds.add(listingId);
    res.json({
      deleted: true,
      id: listingId,
      analytics: computeSocietyAnalytics(manager.societyId),
    });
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
