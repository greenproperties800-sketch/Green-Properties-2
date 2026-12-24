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

// Load public Firebase Web API key from firebase-applet-config.json to verify Google/Firebase ID tokens
let firebaseWebApiKey = '';
try {
  const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {apiKey?: string};
    if (typeof parsed.apiKey === 'string') {
      firebaseWebApiKey = parsed.apiKey.trim();
    }
  }
} catch {
  firebaseWebApiKey = '';
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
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

interface ManagerRegistryRecord {
  id: string;
  societyId: string;
  societyName: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  isActive: boolean;
  createdAt: string;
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

interface VerifiedGoogleUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
}

interface AuthenticatedRequest extends Request {
  googleUser?: VerifiedGoogleUser;
  manager?: ManagerRegistryRecord;
}

// --- Authoritative Server State ---
const managerRegistry = new Map<string, ManagerRegistryRecord>();
const managerEmailIndex = new Map<string, string>();

const societyStore = new Map<string, SocietySnapshotRecord>();
const listingStore = new Map<string, ListingSnapshotRecord>();
const deletedListingIds = new Set<string>();
const pendingMasterSyncSocieties = new Set<string>();
const pendingMasterSyncListings = new Set<string>();

function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || cleaned.length > 160 || !VALID_EMAIL_RE.test(cleaned)) return null;
  return cleaned;
}

function normalizePkPhone(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[\s\-()]/g, '').trim();
  if (/^\+923\d{9}$/.test(cleaned)) return cleaned;
  if (/^923\d{9}$/.test(cleaned)) return `+${cleaned}`;
  if (/^03\d{9}$/.test(cleaned)) return `+92${cleaned.slice(1)}`;
  return cleaned.slice(0, 20);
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

function getBearerToken(req: Request): string {
  const authHeader = req.headers.authorization || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

/**
 * Authoritatively verifies a Firebase Google ID token via Google Identity Toolkit
 * (works on all Firebase tiers with zero IAM / service account keys needed).
 */
async function verifyFirebaseGoogleToken(req: Request): Promise<VerifiedGoogleUser | null> {
  const idToken = getBearerToken(req);
  if (!idToken || !firebaseWebApiKey) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken}),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
        disabled?: boolean;
        providerUserInfo?: Array<{providerId?: string}>;
      }>;
    };
    const user = data.users?.[0];
    if (!user || user.disabled || !user.localId || !user.email) return null;
    const email = user.email.trim().toLowerCase();
    const isGoogleProvider = Boolean(
      user.providerUserInfo?.some((p) => p.providerId === 'google.com')
    );
    if (!isGoogleProvider || !user.emailVerified) return null;
    return {
      uid: user.localId,
      email,
      emailVerified: true,
      displayName: user.displayName || email.split('@')[0],
    };
  } catch {
    return null;
  }
}

async function requireMasterAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const googleUser = await verifyFirebaseGoogleToken(req);
  if (!googleUser) {
    res.status(401).json({
      error: `Google/Gmail Sign-In required. Sign in with ${OFFICIAL_ADMIN_EMAIL}.`,
    });
    return;
  }
  if (googleUser.email !== OFFICIAL_ADMIN_EMAIL || !googleUser.emailVerified) {
    res.status(403).json({
      error: `Access denied. Admin Panel is strictly locked to ${OFFICIAL_ADMIN_EMAIL}.`,
    });
    return;
  }
  req.googleUser = googleUser;
  next();
}

async function requireSocietyManager(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const googleUser = await verifyFirebaseGoogleToken(req);
  if (!googleUser) {
    res.status(401).json({
      error: 'Please sign in with your registered Google / Gmail account.',
    });
    return;
  }
  const managerId = managerEmailIndex.get(googleUser.email);
  const manager = managerId ? managerRegistry.get(managerId) : null;
  if (!manager || !manager.isActive) {
    res.status(403).json({
      error:
        'This Gmail account is not registered as an active Housing Society Manager. Ask the Master Admin to add your Gmail under Managers.',
    });
    return;
  }
  req.googleUser = googleUser;
  req.manager = manager;
  next();
}

function toPublicManager(m: ManagerRegistryRecord) {
  return {
    id: m.id,
    societyId: m.societyId,
    societyName: m.societyName,
    fullName: m.fullName,
    email: m.email,
    phoneNumber: m.phoneNumber,
    isActive: m.isActive,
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
  managerEmailIndex.delete(existing.email);
  managerRegistry.delete(managerId);
  return true;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({limit: '4mb'}));

  // --- Admin Auth Status (Google / Gmail Sign-In ONLY) ---
  app.get('/api/admin/status', (_req, res) => {
    res.json({
      officialEmail: OFFICIAL_ADMIN_EMAIL,
      googleOnly: true,
    });
  });

  // Explicitly disable all non-Google login routes
  const googleOnlyGone = (_req: Request, res: Response) => {
    res.status(410).json({
      error: 'Only Google / Gmail Sign-In is enabled for GREEN Properties.',
    });
  };
  app.all('/api/auth/phone/*', googleOnlyGone);
  app.all('/api/admin/master/*', googleOnlyGone);
  app.post('/api/admin/bootstrap', googleOnlyGone);
  app.post('/api/admin/send-email-otp', googleOnlyGone);
  app.post('/api/admin/verify-login', googleOnlyGone);
  app.post('/api/admin/reset-send-otp', googleOnlyGone);
  app.post('/api/admin/reset-confirm', googleOnlyGone);
  app.all('/api/manager/setup/*', googleOnlyGone);
  app.all('/api/manager/login/*', googleOnlyGone);
  app.post('/api/manager/login-password', googleOnlyGone);

  // --- Master Admin: Manager Registry (Registered by Gmail Address) ---
  app.get('/api/admin/managers', requireMasterAdmin, (_req, res) => {
    const list = Array.from(managerRegistry.values())
      .map(toPublicManager)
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
      const email = normalizeEmail(r.email);
      const phoneNumber = normalizePkPhone(r.phoneNumber);
      if (!VALID_ID_RE.test(id) || !VALID_ID_RE.test(societyId) || fullName.length < 2 || !email) {
        continue;
      }
      const existing = managerRegistry.get(id);
      if (existing) {
        if (existing.email !== email) {
          managerEmailIndex.delete(existing.email);
        }
        existing.societyId = societyId;
        existing.societyName = societyName || existing.societyName;
        existing.fullName = fullName;
        existing.email = email;
        existing.phoneNumber = phoneNumber;
        existing.isActive = r.isActive !== false;
        existing.updatedAt = new Date().toISOString();
        managerEmailIndex.set(email, id);
      } else {
        const emailOwner = managerEmailIndex.get(email);
        if (emailOwner && emailOwner !== id) continue;
        const now = new Date().toISOString();
        managerRegistry.set(id, {
          id,
          societyId,
          societyName,
          fullName,
          email,
          phoneNumber,
          isActive: r.isActive !== false,
          createdAt: now,
          updatedAt: now,
        });
        managerEmailIndex.set(email, id);
      }
      synced += 1;
    }
    res.json({
      synced,
      managers: Array.from(managerRegistry.values()).map(toPublicManager),
    });
  });

  app.post('/api/admin/managers', requireMasterAdmin, (req, res) => {
    const fullName = clampString(req.body?.fullName, 100);
    const email = normalizeEmail(req.body?.email);
    const phoneNumber = normalizePkPhone(req.body?.phoneNumber);
    const societyId = clampString(req.body?.societyId, 128);
    const societyName = clampString(req.body?.societyName, 120);
    const rawId = typeof req.body?.id === 'string' && VALID_ID_RE.test(req.body.id) ? req.body.id : '';

    if (fullName.length < 2) {
      res.status(400).json({error: 'Manager full name must be at least 2 characters.'});
      return;
    }
    if (!email) {
      res.status(400).json({error: 'Enter a valid Gmail / Google email address.'});
      return;
    }
    if (email === OFFICIAL_ADMIN_EMAIL) {
      res.status(400).json({error: 'The Master Admin Gmail cannot be assigned as a society manager.'});
      return;
    }
    if (!VALID_ID_RE.test(societyId) || societyName.length < 2) {
      res.status(400).json({error: 'Select a valid housing society to assign to this manager.'});
      return;
    }
    if (managerEmailIndex.get(email)) {
      res.status(409).json({error: 'This Gmail address is already registered to another manager.'});
      return;
    }

    const id = rawId || `mgr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();
    const record: ManagerRegistryRecord = {
      id,
      societyId,
      societyName,
      fullName,
      email,
      phoneNumber,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    managerRegistry.set(id, record);
    managerEmailIndex.set(email, id);
    res.status(201).json({manager: toPublicManager(record)});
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
    if (typeof req.body?.email === 'string') {
      const nextEmail = normalizeEmail(req.body.email);
      if (!nextEmail) {
        res.status(400).json({error: 'Invalid Gmail / Google email address.'});
        return;
      }
      if (nextEmail === OFFICIAL_ADMIN_EMAIL) {
        res.status(400).json({error: 'The Master Admin Gmail cannot be assigned to a manager.'});
        return;
      }
      const conflictId = managerEmailIndex.get(nextEmail);
      if (conflictId && conflictId !== id) {
        res.status(409).json({error: 'Another manager is already registered with this Gmail.'});
        return;
      }
      if (nextEmail !== existing.email) {
        managerEmailIndex.delete(existing.email);
        existing.email = nextEmail;
        managerEmailIndex.set(nextEmail, id);
      }
    }
    if (typeof req.body?.phoneNumber === 'string') {
      existing.phoneNumber = normalizePkPhone(req.body.phoneNumber);
    }
    if (typeof req.body?.societyId === 'string' && VALID_ID_RE.test(req.body.societyId)) {
      existing.societyId = req.body.societyId;
    }
    if (typeof req.body?.societyName === 'string' && req.body.societyName.trim().length >= 2) {
      existing.societyName = clampString(req.body.societyName, 120);
    }
    if (typeof req.body?.isActive === 'boolean') {
      existing.isActive = req.body.isActive;
    }
    existing.updatedAt = new Date().toISOString();
    res.json({manager: toPublicManager(existing)});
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

  // --- Manager Access Check (Google / Gmail Sign-In ONLY) ---
  app.post('/api/manager/verify-access', requireSocietyManager, (req: AuthenticatedRequest, res) => {
    res.json({
      authorized: true,
      manager: toPublicManager(req.manager!),
    });
  });

  app.get('/api/manager/me', requireSocietyManager, (req: AuthenticatedRequest, res) => {
    res.json({manager: toPublicManager(req.manager!)});
  });

  // --- Society-Scoped Manager Workspace Routes ---
  app.get('/api/manager/workspace', requireSocietyManager, (req: AuthenticatedRequest, res) => {
    const manager = req.manager!;
    const society = societyStore.get(manager.societyId) || null;
    const listings = Array.from(listingStore.values()).filter(
      (l) => l.societyId === manager.societyId
    );
    const analytics = computeSocietyAnalytics(manager.societyId);
    res.json({
      manager: toPublicManager(manager),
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
