import {GoogleGenAI} from '@google/genai';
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

// Supabase Authentication configuration (read strictly from env; never hardcode secret keys)
const SUPABASE_URL = (
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  'https://axqhmfyjcmmzndlraprx.supabase.co'
)
  .trim()
  .replace(/\/+$/, '');
const SUPABASE_PUBLISHABLE_KEY = (
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  ''
).trim();

interface ServerUserProfile {
  uid: string;
  displayName: string;
  email: string;
  phoneNumber: string;
  phoneVerified: boolean;
  role: 'BUYER' | 'SELLER' | 'ADMIN';
  authProvider: 'google';
  createdAt: string;
  updatedAt: string;
}
const userProfileStore = new Map<string, ServerUserProfile>();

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
  officeAddress: string;
  photoUrl: string;
  description: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface SocietySnapshotRecord {
  id: string;
  name: string;
  city: string;
  logoUrl: string;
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

interface LeadSnapshotRecord {
  id: string;
  listingId: string;
  listingSummary: string;
  societyId: string;
  societyName: string;
  buyerId: string;
  buyerName: string;
  buyerPhone: string;
  message: string;
  status: 'NEW' | 'CONTACTED' | 'VIEWING_SCHEDULED' | 'DEAL_IN_PROGRESS' | 'CLOSED';
  adminNotes: string;
  pricePkr: number;
  closedDealValuePkr: number;
  handledByManagerId: string;
  handledByManagerName: string;
  closedAt: string;
  managerRead: boolean;
  createdAt: string;
  updatedAt: string;
}

interface InterestClickRecord {
  id: string;
  societyId: string;
  societyName: string;
  listingId: string;
  listingSummary: string;
  userName: string;
  createdAt: string;
  isReadByManager: boolean;
}

const VALID_LEAD_STATUSES = new Set([
  'NEW',
  'CONTACTED',
  'VIEWING_SCHEDULED',
  'DEAL_IN_PROGRESS',
  'CLOSED',
]);

// --- Authoritative Server State ---
const managerRegistry = new Map<string, ManagerRegistryRecord>();
const managerEmailIndex = new Map<string, string>();

const societyStore = new Map<string, SocietySnapshotRecord>();
const listingStore = new Map<string, ListingSnapshotRecord>();
const leadStore = new Map<string, LeadSnapshotRecord>();
const interestClickStore: InterestClickRecord[] = [];
const clickRateLimits = new Map<string, {count: number; resetAt: number}>();
const deletedListingIds = new Set<string>();
const pendingMasterSyncSocieties = new Set<string>();
const pendingMasterSyncListings = new Set<string>();
const pendingMasterSyncLeads = new Set<string>();

function toIsoStringSafe(raw: unknown, fallback?: string): string {
  if (typeof raw === 'string' && raw.trim()) {
    const d = new Date(raw.trim());
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as {seconds?: unknown; _seconds?: unknown; toDate?: () => Date};
    if (typeof obj.toDate === 'function') {
      try {
        const d = obj.toDate();
        if (d instanceof Date && !Number.isNaN(d.getTime())) return d.toISOString();
      } catch {
        // ignore
      }
    }
    const secs = Number(obj.seconds ?? obj._seconds);
    if (Number.isFinite(secs) && secs > 0) {
      return new Date(secs * 1000).toISOString();
    }
  }
  return fallback || new Date().toISOString();
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function buildMonthlySeriesForSociety(
  societyLeads: LeadSnapshotRecord[],
  societyClicks: InterestClickRecord[],
  year: number
) {
  const buckets = MONTH_LABELS.map((mLabel, idx) => ({
    key: `${year}-${String(idx + 1).padStart(2, '0')}`,
    label: `${mLabel} ${year}`,
    leads: 0,
    interestClicks: 0,
    closedDeals: 0,
    closedValuePkr: 0,
  }));

  for (const lead of societyLeads) {
    const createdDate = new Date(lead.createdAt);
    if (!Number.isNaN(createdDate.getTime()) && createdDate.getFullYear() === year) {
      buckets[createdDate.getMonth()].leads += 1;
    }
    if (lead.status === 'CLOSED') {
      const closedDate = new Date(lead.closedAt || lead.updatedAt || lead.createdAt);
      if (!Number.isNaN(closedDate.getTime()) && closedDate.getFullYear() === year) {
        const b = buckets[closedDate.getMonth()];
        b.closedDeals += 1;
        b.closedValuePkr += Math.max(0, lead.closedDealValuePkr || lead.pricePkr || 0);
      }
    }
  }

  for (const click of societyClicks) {
    const d = new Date(click.createdAt);
    if (!Number.isNaN(d.getTime()) && d.getFullYear() === year) {
      buckets[d.getMonth()].interestClicks += 1;
    }
  }

  return buckets;
}

function computeSocietyInterestSummary(societyId: string, year?: number, month?: number) {
  const now = new Date();
  const targetYear = Number.isInteger(year) && (year as number) >= 2020 ? (year as number) : now.getFullYear();
  const targetMonth =
    Number.isInteger(month) && (month as number) >= 1 && (month as number) <= 12
      ? (month as number) - 1
      : now.getMonth();

  const societyLeads = Array.from(leadStore.values()).filter((l) => l.societyId === societyId);
  const societyClicks = interestClickStore.filter((c) => c.societyId === societyId);

  const byListingClicks: Record<string, number> = {};
  for (const c of societyClicks) {
    byListingClicks[c.listingId] = (byListingClicks[c.listingId] || 0) + 1;
  }

  const newLeads = societyLeads.filter((l) => l.status === 'NEW').length;
  const contactedLeads = societyLeads.filter((l) => l.status === 'CONTACTED').length;
  const viewingScheduledLeads = societyLeads.filter((l) => l.status === 'VIEWING_SCHEDULED').length;
  const inProgressLeads = societyLeads.filter(
    (l) => l.status === 'CONTACTED' || l.status === 'VIEWING_SCHEDULED' || l.status === 'DEAL_IN_PROGRESS'
  ).length;
  const closedList = societyLeads.filter((l) => l.status === 'CLOSED');
  const closedValuePkr = closedList.reduce(
    (sum, l) => sum + Math.max(0, l.closedDealValuePkr || l.pricePkr || 0),
    0
  );

  const monthlySeries = buildMonthlySeriesForSociety(societyLeads, societyClicks, targetYear);
  const curMonthBucket = monthlySeries[targetMonth] || {
    leads: 0,
    interestClicks: 0,
    closedDeals: 0,
    closedValuePkr: 0,
  };
  const yearlyClicks = monthlySeries.reduce((s, b) => s + b.interestClicks, 0);
  const yearlyLeads = monthlySeries.reduce((s, b) => s + b.leads, 0);
  const yearlyClosedDeals = monthlySeries.reduce((s, b) => s + b.closedDeals, 0);
  const yearlyClosedValuePkr = monthlySeries.reduce((s, b) => s + b.closedValuePkr, 0);

  return {
    totalClicks: societyClicks.length,
    unreadClicks: societyClicks.filter((c) => !c.isReadByManager).length,
    totalLeads: societyLeads.length,
    newLeads,
    contactedLeads,
    viewingScheduledLeads,
    inProgressLeads,
    closedDeals: closedList.length,
    closedValuePkr,
    conversionRate:
      societyLeads.length > 0 ? Math.round((closedList.length / societyLeads.length) * 100) : 0,
    monthlyClicks: curMonthBucket.interestClicks,
    monthlyLeads: curMonthBucket.leads,
    monthlyClosedDeals: curMonthBucket.closedDeals,
    monthlyClosedValuePkr: curMonthBucket.closedValuePkr,
    yearlyClicks,
    yearlyLeads,
    yearlyClosedDeals,
    yearlyClosedValuePkr,
    monthlySeries,
    byListingClicks,
  };
}

function sanitizeIncomingLead(raw: Record<string, unknown>, markReadDefault = false): LeadSnapshotRecord | null {
  const id = clampString(raw.id, 128);
  const listingId = clampString(raw.listingId, 128);
  const societyId = clampString(raw.societyId, 128);
  const buyerId = clampString(raw.buyerId, 128);
  if (!VALID_ID_RE.test(id) || !VALID_ID_RE.test(listingId) || !VALID_ID_RE.test(societyId)) {
    return null;
  }
  const statusStr = clampString(raw.status, 40);
  const status = (
    VALID_LEAD_STATUSES.has(statusStr) ? statusStr : 'NEW'
  ) as LeadSnapshotRecord['status'];
  const listingRef = listingStore.get(listingId);
  const priceFallback = listingRef?.pricePkr || 0;
  const createdAt = toIsoStringSafe(raw.createdAt);
  const updatedAt = toIsoStringSafe(raw.updatedAt, createdAt);
  const closedAtRaw = raw.closedAt ? toIsoStringSafe(raw.closedAt, '') : '';
  const pricePkr = Number.isFinite(Number(raw.pricePkr)) && Number(raw.pricePkr) >= 0
    ? Number(raw.pricePkr)
    : priceFallback;
  const closedDealValuePkr =
    Number.isFinite(Number(raw.closedDealValuePkr)) && Number(raw.closedDealValuePkr) >= 0
      ? Number(raw.closedDealValuePkr)
      : 0;

  return {
    id,
    listingId,
    listingSummary: clampString(raw.listingSummary, 200) || 'Property Inquiry',
    societyId,
    societyName: clampString(raw.societyName, 120) || societyStore.get(societyId)?.name || 'Housing Society',
    buyerId: VALID_ID_RE.test(buyerId) ? buyerId : 'buyer',
    buyerName: clampString(raw.buyerName, 100) || 'Verified Buyer',
    buyerPhone: clampString(raw.buyerPhone, 20),
    message: clampString(raw.message, 600),
    status,
    adminNotes: clampString(raw.adminNotes, 1000),
    pricePkr,
    closedDealValuePkr,
    handledByManagerId: clampString(raw.handledByManagerId, 128),
    handledByManagerName: clampString(raw.handledByManagerName, 100),
    closedAt: status === 'CLOSED' ? closedAtRaw || updatedAt : closedAtRaw,
    managerRead: typeof raw.managerRead === 'boolean' ? raw.managerRead : markReadDefault,
    createdAt,
    updatedAt,
  };
}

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

function sanitizeManagerPhoto(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  ) {
    return trimmed.slice(0, 200_000);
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
 * Authoritatively verifies a Supabase Google OAuth access token against
 * Supabase Auth (/auth/v1/user) using the project's publishable key.
 */
async function verifySupabaseGoogleToken(req: Request): Promise<VerifiedGoogleUser | null> {
  const accessToken = getBearerToken(req);
  if (
    !accessToken ||
    !SUPABASE_URL ||
    !SUPABASE_PUBLISHABLE_KEY ||
    SUPABASE_PUBLISHABLE_KEY.includes('[paste your')
  ) {
    return null;
  }
  try {
    const resp = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!resp.ok) return null;
    const user = (await resp.json()) as {
      id?: string;
      email?: string;
      email_confirmed_at?: string | null;
      confirmed_at?: string | null;
      banned_until?: string | null;
      app_metadata?: {provider?: string; providers?: string[]};
      user_metadata?: {full_name?: string; name?: string};
      identities?: Array<{provider?: string}>;
    };
    if (!user || !user.id || !user.email) return null;
    if (user.banned_until && new Date(user.banned_until).getTime() > Date.now()) return null;
    const email = user.email.trim().toLowerCase();
    const emailVerified = Boolean(user.email_confirmed_at || user.confirmed_at);
    const provider = String(user.app_metadata?.provider || '').toLowerCase();
    const providers = Array.isArray(user.app_metadata?.providers)
      ? user.app_metadata.providers.map((p) => String(p).toLowerCase())
      : [];
    const hasGoogleIdentity = Array.isArray(user.identities)
      ? user.identities.some((id) => String(id.provider || '').toLowerCase() === 'google')
      : false;
    const isGoogleProvider =
      provider === 'google' || providers.includes('google') || hasGoogleIdentity;
    if (!isGoogleProvider || !emailVerified) return null;
    return {
      uid: user.id,
      email,
      emailVerified: true,
      displayName:
        user.user_metadata?.full_name || user.user_metadata?.name || email.split('@')[0],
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
  const googleUser = await verifySupabaseGoogleToken(req);
  if (!googleUser) {
    res.status(401).json({
      error: `Google/Gmail Sign-In via Supabase required. Sign in with ${OFFICIAL_ADMIN_EMAIL}.`,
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
  const googleUser = await verifySupabaseGoogleToken(req);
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
    officeAddress: m.officeAddress,
    photoUrl: m.photoUrl,
    description: m.description,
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
    logoUrl: sanitizeManagerPhoto(raw.logoUrl),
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

  // --- Public Supabase Auth Config (browser-safe publishable key only) ---
  app.get('/api/auth/config', (_req, res) => {
    const validKey =
      SUPABASE_PUBLISHABLE_KEY && !SUPABASE_PUBLISHABLE_KEY.includes('[paste your')
        ? SUPABASE_PUBLISHABLE_KEY
        : '';
    res.json({
      supabaseUrl: SUPABASE_URL,
      supabasePublishableKey: validKey,
      configured: Boolean(SUPABASE_URL && validKey),
    });
  });

  // --- Authenticated User Profile & +92 Escrow Phone Capture ---
  app.get('/api/profile/me', async (req, res) => {
    const googleUser = await verifySupabaseGoogleToken(req);
    if (!googleUser) {
      res.status(401).json({error: 'Google / Gmail Sign-In via Supabase required.'});
      return;
    }
    const existing = userProfileStore.get(googleUser.uid);
    if (existing) {
      res.json({profile: existing});
      return;
    }
    const now = new Date().toISOString();
    const isAdmin = googleUser.email === OFFICIAL_ADMIN_EMAIL && googleUser.emailVerified;
    const created: ServerUserProfile = {
      uid: googleUser.uid,
      displayName: clampString(googleUser.displayName, 100) || googleUser.email.split('@')[0],
      email: googleUser.email.slice(0, 160),
      phoneNumber: '',
      phoneVerified: false,
      role: isAdmin ? 'ADMIN' : 'BUYER',
      authProvider: 'google',
      createdAt: now,
      updatedAt: now,
    };
    userProfileStore.set(googleUser.uid, created);
    res.json({profile: created});
  });

  app.post('/api/profile/phone', async (req, res) => {
    const googleUser = await verifySupabaseGoogleToken(req);
    if (!googleUser) {
      res.status(401).json({error: 'Google / Gmail Sign-In via Supabase required.'});
      return;
    }
    const rawPhone = clampString(req.body?.phoneNumber, 20).replace(/[\s\-()]/g, '');
    const normalized = /^\+923\d{9}$/.test(rawPhone)
      ? rawPhone
      : /^923\d{9}$/.test(rawPhone)
      ? `+${rawPhone}`
      : /^03\d{9}$/.test(rawPhone)
      ? `+92${rawPhone.slice(1)}`
      : '';
    if (!normalized) {
      res.status(400).json({error: 'Enter a valid Pakistani mobile number (+923XXXXXXXXX or 03XXXXXXXXX).'});
      return;
    }
    const roleRaw = clampString(req.body?.role, 16).toUpperCase();
    const isAdmin = googleUser.email === OFFICIAL_ADMIN_EMAIL && googleUser.emailVerified;
    const now = new Date().toISOString();
    const existing = userProfileStore.get(googleUser.uid);
    const updated: ServerUserProfile = {
      uid: googleUser.uid,
      displayName:
        existing?.displayName ||
        clampString(googleUser.displayName, 100) ||
        googleUser.email.split('@')[0],
      email: googleUser.email.slice(0, 160),
      phoneNumber: normalized,
      phoneVerified: true,
      role: isAdmin ? 'ADMIN' : roleRaw === 'SELLER' ? 'SELLER' : existing?.role || 'BUYER',
      authProvider: 'google',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    userProfileStore.set(googleUser.uid, updated);
    res.json({profile: updated});
  });

  // --- Admin Auth Status (Google / Gmail Sign-In ONLY via Supabase) ---
  app.get('/api/admin/status', (_req, res) => {
    res.json({
      officialEmail: OFFICIAL_ADMIN_EMAIL,
      googleOnly: true,
      provider: 'supabase',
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
      const officeAddress = clampString(r.officeAddress, 300);
      const photoUrl = sanitizeManagerPhoto(r.photoUrl);
      const description = clampString(r.description, 800);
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
        existing.officeAddress = officeAddress;
        existing.photoUrl = photoUrl;
        existing.description = description;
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
          officeAddress,
          photoUrl,
          description,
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
    const officeAddress = clampString(req.body?.officeAddress, 300);
    const photoUrl = sanitizeManagerPhoto(req.body?.photoUrl);
    const description = clampString(req.body?.description, 800);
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
      officeAddress,
      photoUrl,
      description,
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
    if (typeof req.body?.officeAddress === 'string') {
      existing.officeAddress = clampString(req.body.officeAddress, 300);
    }
    if (typeof req.body?.photoUrl === 'string') {
      existing.photoUrl = sanitizeManagerPhoto(req.body.photoUrl);
    }
    if (typeof req.body?.description === 'string') {
      existing.description = clampString(req.body.description, 800);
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
    const leads = Array.isArray(req.body?.leads) ? req.body.leads : [];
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
    for (const rawLead of leads.slice(0, 500)) {
      if (!rawLead || typeof rawLead !== 'object') continue;
      const rl = rawLead as Record<string, unknown>;
      const leadId = clampString(rl.id, 128);
      if (!leadId || pendingMasterSyncLeads.has(leadId)) continue;
      const existing = leadStore.get(leadId);
      const clean = sanitizeIncomingLead(rl, existing?.managerRead ?? (rl.status !== 'NEW'));
      if (clean) {
        if (existing) {
          clean.managerRead = existing.managerRead;
        }
        leadStore.set(clean.id, clean);
      }
    }
    res.json({
      societiesCount: societyStore.size,
      listingsCount: listingStore.size,
      leadsCount: leadStore.size,
      pendingSyncSocieties: Array.from(pendingMasterSyncSocieties),
      pendingSyncListings: Array.from(pendingMasterSyncListings),
      pendingSyncLeads: Array.from(pendingMasterSyncLeads),
    });
  });

  app.get('/api/admin/marketplace/pending-sync', requireMasterAdmin, (_req, res) => {
    const societies = Array.from(pendingMasterSyncSocieties)
      .map((id) => societyStore.get(id))
      .filter((s): s is SocietySnapshotRecord => Boolean(s));
    const listings = Array.from(pendingMasterSyncListings)
      .map((id) => listingStore.get(id))
      .filter((l): l is ListingSnapshotRecord => Boolean(l));
    const leads = Array.from(pendingMasterSyncLeads)
      .map((id) => leadStore.get(id))
      .filter((ld): ld is LeadSnapshotRecord => Boolean(ld));
    res.json({
      societies,
      listings,
      leads,
      deletedListingIds: Array.from(deletedListingIds),
    });
  });

  app.post('/api/admin/marketplace/mark-synced', requireMasterAdmin, (req, res) => {
    const socIds = Array.isArray(req.body?.societyIds) ? req.body.societyIds : [];
    const listIds = Array.isArray(req.body?.listingIds) ? req.body.listingIds : [];
    const leadIds = Array.isArray(req.body?.leadIds) ? req.body.leadIds : [];
    for (const id of socIds) {
      if (typeof id === 'string') pendingMasterSyncSocieties.delete(id);
    }
    for (const id of listIds) {
      if (typeof id === 'string') pendingMasterSyncListings.delete(id);
    }
    for (const id of leadIds) {
      if (typeof id === 'string') pendingMasterSyncLeads.delete(id);
    }
    res.json({ok: true});
  });

  app.post('/api/admin/leads/upsert', requireMasterAdmin, (req, res) => {
    const clean = sanitizeIncomingLead((req.body || {}) as Record<string, unknown>, true);
    if (!clean) {
      res.status(400).json({error: 'Invalid lead payload.'});
      return;
    }
    const existing = leadStore.get(clean.id);
    if (existing) {
      clean.createdAt = existing.createdAt;
      clean.managerRead = existing.managerRead;
    }
    leadStore.set(clean.id, clean);
    pendingMasterSyncLeads.delete(clean.id);
    res.json({lead: clean});
  });

  // --- Master Admin: Manager Performance & User Interest Analytics (Monthly / Yearly / All-Time) ---
  app.get('/api/admin/performance', requireMasterAdmin, (req, res) => {
    const now = new Date();
    const rawYear = Number(req.query.year);
    const rawMonth = Number(req.query.month);
    const year = Number.isInteger(rawYear) && rawYear >= 2020 && rawYear <= 2100 ? rawYear : now.getFullYear();
    const month = Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12 ? rawMonth : now.getMonth() + 1;

    const yearSet = new Set<number>([now.getFullYear()]);
    for (const l of leadStore.values()) {
      const cd = new Date(l.createdAt);
      if (!Number.isNaN(cd.getTime())) yearSet.add(cd.getFullYear());
      if (l.closedAt) {
        const cld = new Date(l.closedAt);
        if (!Number.isNaN(cld.getTime())) yearSet.add(cld.getFullYear());
      }
    }
    for (const c of interestClickStore) {
      const cd = new Date(c.createdAt);
      if (!Number.isNaN(cd.getTime())) yearSet.add(cd.getFullYear());
    }

    const managersPerf = Array.from(managerRegistry.values())
      .map((m) => {
        const summary = computeSocietyInterestSummary(m.societyId, year, month);
        // Include leads attributed to this manager specifically OR unassigned leads in their dedicated society
        const attributedLeads = Array.from(leadStore.values()).filter(
          (l) =>
            l.handledByManagerId === m.id ||
            (l.societyId === m.societyId && !l.handledByManagerId)
        );
        const closedAttributed = attributedLeads.filter((l) => l.status === 'CLOSED');
        const totalClosedValue = closedAttributed.reduce(
          (sum, l) => sum + Math.max(0, l.closedDealValuePkr || l.pricePkr || 0),
          0
        );
        const mgrSeries = buildMonthlySeriesForSociety(
          attributedLeads,
          interestClickStore.filter((c) => c.societyId === m.societyId),
          year
        );
        const curMonth = mgrSeries[month - 1];
        return {
          managerId: m.id,
          managerName: m.fullName,
          managerEmail: m.email,
          managerPhotoUrl: m.photoUrl,
          societyId: m.societyId,
          societyName: m.societyName,
          isActive: m.isActive,
          totalClicks: summary.totalClicks,
          totalLeads: attributedLeads.length,
          newLeads: attributedLeads.filter((l) => l.status === 'NEW').length,
          inProgressLeads: attributedLeads.filter(
            (l) =>
              l.status === 'CONTACTED' ||
              l.status === 'VIEWING_SCHEDULED' ||
              l.status === 'DEAL_IN_PROGRESS'
          ).length,
          closedDeals: closedAttributed.length,
          closedValuePkr: totalClosedValue,
          conversionRate:
            attributedLeads.length > 0
              ? Math.round((closedAttributed.length / attributedLeads.length) * 100)
              : 0,
          monthlyLeads: curMonth.leads,
          monthlyClicks: curMonth.interestClicks,
          monthlyClosedDeals: curMonth.closedDeals,
          monthlyClosedValuePkr: curMonth.closedValuePkr,
          yearlyLeads: mgrSeries.reduce((s, b) => s + b.leads, 0),
          yearlyClicks: mgrSeries.reduce((s, b) => s + b.interestClicks, 0),
          yearlyClosedDeals: mgrSeries.reduce((s, b) => s + b.closedDeals, 0),
          yearlyClosedValuePkr: mgrSeries.reduce((s, b) => s + b.closedValuePkr, 0),
          monthlySeries: mgrSeries,
        };
      })
      .sort((a, b) => b.closedDeals - a.closedDeals || b.totalLeads - a.totalLeads);

    const allLeads = Array.from(leadStore.values());
    const allClosed = allLeads.filter((l) => l.status === 'CLOSED');
    const overallSeries = buildMonthlySeriesForSociety(allLeads, interestClickStore, year);
    const bySocietyClicks: Record<string, number> = {};
    for (const c of interestClickStore) {
      bySocietyClicks[c.societyId] = (bySocietyClicks[c.societyId] || 0) + 1;
    }

    res.json({
      year,
      month,
      availableYears: Array.from(yearSet).sort((a, b) => b - a),
      totals: {
        totalClicks: interestClickStore.length,
        totalLeads: allLeads.length,
        newLeads: allLeads.filter((l) => l.status === 'NEW').length,
        closedDeals: allClosed.length,
        closedValuePkr: allClosed.reduce(
          (sum, l) => sum + Math.max(0, l.closedDealValuePkr || l.pricePkr || 0),
          0
        ),
        conversionRate:
          allLeads.length > 0 ? Math.round((allClosed.length / allLeads.length) * 100) : 0,
        monthlyClicks: overallSeries[month - 1].interestClicks,
        monthlyLeads: overallSeries[month - 1].leads,
        monthlyClosedDeals: overallSeries[month - 1].closedDeals,
        yearlyClicks: overallSeries.reduce((s, b) => s + b.interestClicks, 0),
        yearlyLeads: overallSeries.reduce((s, b) => s + b.leads, 0),
        yearlyClosedDeals: overallSeries.reduce((s, b) => s + b.closedDeals, 0),
      },
      overallMonthlySeries: overallSeries,
      bySocietyClicks,
      managers: managersPerf,
    });
  });

  // --- Public User Interest Click Counter (No PII stored, rate-limited) ---
  app.post('/api/interest/click', (req, res) => {
    const ip = req.ip || 'unknown';
    const nowMs = Date.now();
    const rl = clickRateLimits.get(ip);
    if (!rl || nowMs > rl.resetAt) {
      clickRateLimits.set(ip, {count: 1, resetAt: nowMs + 60_000});
    } else if (rl.count >= 40) {
      res.status(429).json({error: 'Too many interest clicks. Please wait a moment.'});
      return;
    } else {
      rl.count += 1;
    }

    const societyId = clampString(req.body?.societyId, 128);
    const listingId = clampString(req.body?.listingId, 128);
    if (!VALID_ID_RE.test(societyId) || !VALID_ID_RE.test(listingId)) {
      res.status(400).json({error: 'Invalid society or listing ID.'});
      return;
    }

    const event: InterestClickRecord = {
      id: `clk-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      societyId,
      societyName:
        clampString(req.body?.societyName, 120) ||
        societyStore.get(societyId)?.name ||
        'Housing Society',
      listingId,
      listingSummary: clampString(req.body?.listingSummary, 200) || 'Property Listing',
      userName: clampString(req.body?.userName, 80) || 'Marketplace Visitor',
      createdAt: new Date().toISOString(),
      isReadByManager: false,
    };

    interestClickStore.unshift(event);
    if (interestClickStore.length > 5000) {
      interestClickStore.length = 5000;
    }
    res.status(201).json({ok: true, eventId: event.id});
  });

  // --- Authenticated Buyer Lead Notification (Routes instantly to Dedicated Society Manager) ---
  app.post('/api/leads/notify', async (req, res) => {
    const googleUser = await verifySupabaseGoogleToken(req);
    if (!googleUser) {
      res.status(401).json({error: 'Google Sign-In required to notify society manager.'});
      return;
    }
    const clean = sanitizeIncomingLead(
      {
        ...(req.body || {}),
        buyerId: googleUser.uid,
        status: 'NEW',
        adminNotes: '',
        managerRead: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      false
    );
    if (!clean) {
      res.status(400).json({error: 'Invalid buyer interest payload.'});
      return;
    }
    // Never let buyer spoof closed deals or manager attribution
    clean.status = 'NEW';
    clean.adminNotes = '';
    clean.closedDealValuePkr = 0;
    clean.handledByManagerId = '';
    clean.handledByManagerName = '';
    clean.closedAt = '';
    clean.managerRead = false;
    leadStore.set(clean.id, clean);
    res.status(201).json({ok: true, leadId: clean.id});
  });

  // --- Public Read-Only Marketplace Snapshot (Manager-Applied Live Updates) ---
  app.get('/api/marketplace/snapshot', (_req, res) => {
    const updatedSocieties = Array.from(pendingMasterSyncSocieties)
      .map((id) => societyStore.get(id))
      .filter((s): s is SocietySnapshotRecord => Boolean(s));
    const updatedListings = Array.from(pendingMasterSyncListings)
      .map((id) => listingStore.get(id))
      .filter((l): l is ListingSnapshotRecord => Boolean(l));
    const activeManagers = Array.from(managerRegistry.values())
      .filter((m) => m.isActive)
      .map(toPublicManager)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    res.json({
      updatedSocieties,
      updatedListings,
      deletedListingIds: Array.from(deletedListingIds),
      activeManagers,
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
    const leads = Array.from(leadStore.values())
      .filter((l) => l.societyId === manager.societyId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const recentInterestClicks = interestClickStore
      .filter((c) => c.societyId === manager.societyId)
      .slice(0, 40);
    const interestSummary = computeSocietyInterestSummary(manager.societyId);
    res.json({
      manager: toPublicManager(manager),
      society,
      listings,
      analytics,
      leads,
      recentInterestClicks,
      interestSummary,
    });
  });

  app.get('/api/manager/leads', requireSocietyManager, (req: AuthenticatedRequest, res) => {
    const manager = req.manager!;
    const leads = Array.from(leadStore.values())
      .filter((l) => l.societyId === manager.societyId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const recentInterestClicks = interestClickStore
      .filter((c) => c.societyId === manager.societyId)
      .slice(0, 40);
    const rawYear = Number(req.query.year);
    const rawMonth = Number(req.query.month);
    const interestSummary = computeSocietyInterestSummary(
      manager.societyId,
      Number.isInteger(rawYear) ? rawYear : undefined,
      Number.isInteger(rawMonth) ? rawMonth : undefined
    );
    res.json({leads, recentInterestClicks, interestSummary});
  });

  app.post(
    '/api/manager/notifications/mark-read',
    requireSocietyManager,
    (req: AuthenticatedRequest, res) => {
      const manager = req.manager!;
      for (const lead of leadStore.values()) {
        if (lead.societyId === manager.societyId && !lead.managerRead) {
          lead.managerRead = true;
        }
      }
      for (const clk of interestClickStore) {
        if (clk.societyId === manager.societyId && !clk.isReadByManager) {
          clk.isReadByManager = true;
        }
      }
      res.json({ok: true, interestSummary: computeSocietyInterestSummary(manager.societyId)});
    }
  );

  app.patch('/api/manager/leads/:id', requireSocietyManager, (req: AuthenticatedRequest, res) => {
    const manager = req.manager!;
    const leadId = clampString(req.params.id, 128);
    if (!VALID_ID_RE.test(leadId)) {
      res.status(400).json({error: 'Invalid lead ID.'});
      return;
    }
    const existing = leadStore.get(leadId);
    if (!existing) {
      res.status(404).json({error: 'Lead not found.'});
      return;
    }
    if (existing.societyId !== manager.societyId) {
      res.status(403).json({
        error: 'Forbidden: you can only manage buyer interest leads for your assigned housing society.',
      });
      return;
    }

    const nextStatusStr =
      typeof req.body?.status === 'string' ? req.body.status : existing.status;
    if (!VALID_LEAD_STATUSES.has(nextStatusStr)) {
      res.status(400).json({error: 'Invalid lead stage.'});
      return;
    }
    const nextStatus = nextStatusStr as LeadSnapshotRecord['status'];
    existing.status = nextStatus;
    if (typeof req.body?.adminNotes === 'string') {
      existing.adminNotes = clampString(req.body.adminNotes, 1000);
    }
    if (
      req.body?.closedDealValuePkr !== undefined &&
      Number.isFinite(Number(req.body.closedDealValuePkr)) &&
      Number(req.body.closedDealValuePkr) >= 0
    ) {
      existing.closedDealValuePkr = Number(req.body.closedDealValuePkr);
    }
    existing.handledByManagerId = manager.id;
    existing.handledByManagerName = manager.fullName;
    existing.managerRead = true;
    existing.updatedAt = new Date().toISOString();
    if (nextStatus === 'CLOSED' && !existing.closedAt) {
      existing.closedAt = existing.updatedAt;
      if (!existing.closedDealValuePkr && existing.pricePkr > 0) {
        existing.closedDealValuePkr = existing.pricePkr;
      }
    }
    leadStore.set(leadId, existing);
    pendingMasterSyncLeads.add(leadId);

    res.json({
      lead: existing,
      interestSummary: computeSocietyInterestSummary(manager.societyId),
    });
  });

  // Explicitly block Managers from adding or deleting housing societies
  app.post('/api/manager/society', requireSocietyManager, (_req, res) => {
    res.status(403).json({
      error: 'Forbidden: Society Managers cannot add new housing societies. Only the Master Admin can add or remove societies.',
    });
  });

  app.delete('/api/manager/society', requireSocietyManager, (_req, res) => {
    res.status(403).json({
      error: 'Forbidden: Society Managers cannot remove housing societies. Only the Master Admin can add or remove societies.',
    });
  });

  app.delete('/api/manager/society/:id', requireSocietyManager, (_req, res) => {
    res.status(403).json({
      error: 'Forbidden: Society Managers cannot remove housing societies. Only the Master Admin can add or remove societies.',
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

  // --- AI Real Estate Consultant (Gemini Helium + Google Search + Live Marketplace Search) ---
  interface PublicAiSociety {
    id: string;
    name: string;
    city: string;
    description: string;
    approvalAuthority: string;
    nocNumber: string;
    transferOffice: string;
    helpline: string;
    isComingSoon: boolean;
    developedBlocks: string[];
    underDevelopedBlocks: string[];
    predefinedSizes: string[];
  }

  interface PublicAiListing {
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
    mapsUrl: string;
  }

  interface PublicAiManager {
    id: string;
    societyId: string;
    societyName: string;
    fullName: string;
    phoneNumber: string;
    officeAddress: string;
  }

  const normalizeSizeToken = (raw: string): string =>
    raw.toLowerCase().replace(/\s+/g, ' ').replace(/[^a-z0-9. ]/g, '').trim();

  const formatCompactPkr = (amount: number, purpose: 'SELL' | 'RENT'): string => {
    if (!Number.isFinite(amount) || amount <= 0) return 'Price on call';
    const suffix = purpose === 'RENT' ? '/mo' : '';
    if (amount >= 10_000_000) {
      const val = (amount / 10_000_000).toFixed(amount % 10_000_000 === 0 ? 0 : 2);
      return `PKR ${val} Crore${suffix}`;
    }
    if (amount >= 100_000) {
      const val = (amount / 100_000).toFixed(amount % 100_000 === 0 ? 0 : 2);
      return `PKR ${val} Lac${suffix}`;
    }
    return `PKR ${amount.toLocaleString('en-PK')}${suffix}`;
  };

  let cachedAiClient: GoogleGenAI | null = null;
  let cachedAiKey = '';
  const getGeminiClient = (): GoogleGenAI | null => {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) return null;
    if (!cachedAiClient || cachedAiKey !== apiKey) {
      cachedAiClient = new GoogleGenAI({
        apiKey,
        httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
      });
      cachedAiKey = apiKey;
    }
    return cachedAiClient;
  };

  const AI_CONSULTANT_SYSTEM_INSTRUCTION = `You are the official AI Real Estate Consultant for GREEN Properties (greenproperties.pk), Pakistan's trusted 100% agency-escrow property marketplace.

Your job is to help buyers, sellers, and investors with:
1. Searching live APPROVED properties available on GREEN Properties using the \`searchMarketplaceListings\` tool.
2. Checking live society statistics, average prices, average monthly rents, blocks, sizes, NOC/approval authority, transfer office, and active society managers using \`getSocietyMarketStats\`.
3. Answering broader Pakistan real estate market questions using live Google Search grounding — e.g., current average market rates, rental yields, west/east/south Lahore, Islamabad, Rawalpindi, Karachi housing societies, block comparisons, file vs plot investment advice, construction/development trends, and investment guidance for any budget (e.g., PKR 20 Lac, 80 Lac, 2 Crore).

Rules you MUST strictly follow:
- Understand Pakistani currency units accurately: 1 Lac (Lakh) = 100,000 PKR; 1 Crore = 10,000,000 PKR (100 Lac). Convert user budgets properly before calling \`searchMarketplaceListings\`.
- Whenever a user asks about buying, renting, investing with a budget, a specific city/area/society/block, or available listings, ALWAYS call \`searchMarketplaceListings\` and/or \`getSocietyMarketStats\` first to check our live website database!
- Combine our live database results with Google Search when discussing market rates, rental yields, neighborhoods (like "West Lahore" — e.g., Bahria Town, DHA Rahbar, Lake City, Valencia, Johar Town, Park View City, Al-Kabir, Etihad Town, Wapda Town, etc.), or investment comparisons.
- Clearly distinguish between **Available on GREEN Properties** (exact verified listings returned by our tools) and **Pakistan Market Insight** (current web-grounded trends & average market rates).
- If no exact match exists in our live database (for example, nothing in West Lahore under 80 Lac right now), honestly say so, mention the closest available listings from our tool if relevant, and use Google Search to suggest real Pakistani market options that fit their budget!
- NEVER invent listing IDs, fake prices, fake URLs, or seller contact numbers. Always remind users that seller phone numbers and emails are strictly protected by GREEN Properties' 100% Agency Escrow policy — buyers click **Inquire / Escrow** to coordinate a verified viewing or offer.
- Keep responses concise, structured, practical, and easy to scan using crisp headings, bullet points, and **bold** PKR figures.`;

  app.post('/api/ai/consultant', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'AI Consultant is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets and restart the server.',
      });
      return;
    }

    const message = clampString(req.body?.message, 1000);
    if (message.length < 2) {
      res.status(400).json({error: 'Please enter a real estate question (at least 2 characters).'});
      return;
    }

    // Sanitize short conversation history (zero server-side storage)
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const historyLines: string[] = [];
    for (const entry of rawHistory.slice(-8)) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const role = e.role === 'assistant' ? 'Consultant' : e.role === 'user' ? 'User' : null;
      const text = clampString(e.text, 700);
      if (role && text) {
        historyLines.push(`${role}: ${text}`);
      }
    }

    // Merge sanitized public context from client with authoritative in-memory server stores
    // ZERO seller PII (no sellerId, sellerPhone, sellerEmail, users, or leads).
    const socMap = new Map<string, PublicAiSociety>();
    for (const s of societyStore.values()) {
      socMap.set(s.id, {
        id: s.id,
        name: s.name,
        city: s.city,
        description: s.description,
        approvalAuthority: s.approvalAuthority,
        nocNumber: s.nocNumber,
        transferOffice: s.transferOffice,
        helpline: s.helpline,
        isComingSoon: s.isComingSoon,
        developedBlocks: s.developedBlocks,
        underDevelopedBlocks: s.underDevelopedBlocks,
        predefinedSizes: s.predefinedSizes,
      });
    }

    const rawSocieties = Array.isArray(req.body?.context?.societies)
      ? req.body.context.societies
      : [];
    for (const item of rawSocieties.slice(0, 60)) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const id = clampString(r.id, 128);
      const name = clampString(r.name, 120);
      const city = clampString(r.city, 60);
      if (!VALID_ID_RE.test(id) || !name || !city || socMap.has(id)) continue;
      socMap.set(id, {
        id,
        name,
        city,
        description: clampString(r.description, 400),
        approvalAuthority: clampString(r.approvalAuthority, 40),
        nocNumber: clampString(r.nocNumber, 80),
        transferOffice: clampString(r.transferOffice, 200),
        helpline: clampString(r.helpline, 30),
        isComingSoon: Boolean(r.isComingSoon),
        developedBlocks: sanitizeStringArray(r.developedBlocks, 40, 80),
        underDevelopedBlocks: sanitizeStringArray(r.underDevelopedBlocks, 40, 80),
        predefinedSizes: sanitizeStringArray(r.predefinedSizes, 40, 40),
      });
    }

    const listMap = new Map<string, PublicAiListing>();
    const rawListings = Array.isArray(req.body?.context?.listings)
      ? req.body.context.listings
      : [];
    for (const item of rawListings.slice(0, 150)) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      if (r.isApproved !== true && r.status !== 'APPROVED') continue;
      const id = clampString(r.id, 128);
      const societyId = clampString(r.societyId, 128);
      const societyName = clampString(r.societyName, 120);
      const city = clampString(r.city, 60);
      const sizeLabel = clampString(r.sizeLabel, 40);
      if (!VALID_ID_RE.test(id) || !societyId || !societyName || !sizeLabel) continue;
      if (deletedListingIds.has(id)) continue;
      const allowedTypes = new Set(['PLOT', 'HOUSE', 'PLAZA', 'SHOP']);
      const pt = typeof r.propertyType === 'string' && allowedTypes.has(r.propertyType)
        ? (r.propertyType as PublicAiListing['propertyType'])
        : 'PLOT';
      const photos = Array.isArray(r.photos)
        ? r.photos
            .filter((p): p is string => typeof p === 'string')
            .map((p) => p.trim())
            .filter((p) => p.startsWith('https://') || p.startsWith('http://') || p.startsWith('/'))
            .slice(0, 1)
        : [];
      listMap.set(id, {
        id,
        societyId,
        societyName,
        city: city || socMap.get(societyId)?.city || 'Pakistan',
        purpose: r.purpose === 'RENT' ? 'RENT' : 'SELL',
        areaStatus: r.areaStatus === 'UNDER_DEVELOPED' ? 'UNDER_DEVELOPED' : 'DEVELOPED',
        blockName: clampString(r.blockName, 80) || 'Main Block',
        category: r.category === 'COMMERCIAL' ? 'COMMERCIAL' : 'RESIDENTIAL',
        propertyType: pt,
        sizeLabel,
        plotNumber: clampString(r.plotNumber, 40),
        pricePkr: Math.max(0, Number(r.pricePkr) || 0),
        landCostPkr: Math.max(0, Number(r.landCostPkr) || 0),
        developmentChargesPkr: Math.max(0, Number(r.developmentChargesPkr) || 0),
        paidAmountPkr: Math.max(0, Number(r.paidAmountPkr) || 0),
        description: clampString(r.description, 500),
        photos,
        videoUrl: sanitizeSafeUrl(r.videoUrl, 600),
        mapsUrl: sanitizeSafeUrl(r.mapsUrl, 300),
      });
    }

    // Overlay authoritative approved server listings (if any were modified by managers)
    for (const l of listingStore.values()) {
      if (deletedListingIds.has(l.id)) continue;
      if (!l.isApproved) {
        listMap.delete(l.id);
        continue;
      }
      const safePhotos = l.photos
        .filter((p) => p.startsWith('https://') || p.startsWith('http://') || p.startsWith('/'))
        .slice(0, 1);
      listMap.set(l.id, {
        id: l.id,
        societyId: l.societyId,
        societyName: l.societyName,
        city: l.city,
        purpose: l.purpose,
        areaStatus: l.areaStatus,
        blockName: l.blockName,
        category: l.category,
        propertyType: l.propertyType,
        sizeLabel: l.sizeLabel,
        plotNumber: l.plotNumber,
        pricePkr: l.pricePkr,
        landCostPkr: l.landCostPkr,
        developmentChargesPkr: l.developmentChargesPkr,
        paidAmountPkr: l.paidAmountPkr,
        description: l.description.slice(0, 500),
        photos: safePhotos,
        videoUrl: l.videoUrl,
        mapsUrl: l.mapsUrl,
      });
    }

    const mgrMap = new Map<string, PublicAiManager>();
    for (const m of managerRegistry.values()) {
      if (!m.isActive) continue;
      mgrMap.set(m.id, {
        id: m.id,
        societyId: m.societyId,
        societyName: m.societyName,
        fullName: m.fullName,
        phoneNumber: m.phoneNumber,
        officeAddress: m.officeAddress,
      });
    }
    const rawManagers = Array.isArray(req.body?.context?.managers)
      ? req.body.context.managers
      : [];
    for (const item of rawManagers.slice(0, 50)) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      if (r.isActive === false) continue;
      const id = clampString(r.id, 128);
      const societyId = clampString(r.societyId, 128);
      const fullName = clampString(r.fullName, 100);
      if (!id || !societyId || !fullName || mgrMap.has(id)) continue;
      mgrMap.set(id, {
        id,
        societyId,
        societyName: clampString(r.societyName, 120),
        fullName,
        phoneNumber: clampString(r.phoneNumber, 25),
        officeAddress: clampString(r.officeAddress, 240),
      });
    }

    const publicSocieties = Array.from(socMap.values());
    const publicListings = Array.from(listMap.values());
    const publicManagers = Array.from(mgrMap.values());

    // Track matched listing cards returned to the frontend UI
    const matchedListingIds: string[] = [];
    const rememberListing = (id: string) => {
      if (!matchedListingIds.includes(id) && listMap.has(id)) {
        matchedListingIds.push(id);
      }
    };

    const runSearchMarketplaceListings = (args: Record<string, unknown>) => {
      const city = clampString(args.city, 60).toLowerCase();
      const societyName = clampString(args.societyName, 120).toLowerCase();
      const blockName = clampString(args.blockName, 80).toLowerCase();
      const purpose = args.purpose === 'SELL' || args.purpose === 'RENT' ? args.purpose : '';
      const category =
        args.category === 'RESIDENTIAL' || args.category === 'COMMERCIAL' ? args.category : '';
      const allowedTypes = new Set(['PLOT', 'HOUSE', 'PLAZA', 'SHOP']);
      const propertyType =
        typeof args.propertyType === 'string' && allowedTypes.has(args.propertyType)
          ? args.propertyType
          : '';
      const areaStatus =
        args.areaStatus === 'DEVELOPED' || args.areaStatus === 'UNDER_DEVELOPED'
          ? args.areaStatus
          : '';
      const sizeQuery = normalizeSizeToken(clampString(args.sizeQuery, 40));
      const keyword = clampString(args.keyword, 120).toLowerCase();
      const minPricePkr = Number.isFinite(Number(args.minPricePkr)) ? Number(args.minPricePkr) : 0;
      const maxPricePkr = Number.isFinite(Number(args.maxPricePkr)) ? Number(args.maxPricePkr) : 0;

      const filtered = publicListings.filter((l) => {
        if (city && !l.city.toLowerCase().includes(city)) return false;
        if (societyName) {
          const sNorm = l.societyName.toLowerCase();
          const idNorm = l.societyId.toLowerCase();
          if (!sNorm.includes(societyName) && !idNorm.includes(societyName)) return false;
        }
        if (blockName && !l.blockName.toLowerCase().includes(blockName)) return false;
        if (purpose && l.purpose !== purpose) return false;
        if (category && l.category !== category) return false;
        if (propertyType && l.propertyType !== propertyType) return false;
        if (areaStatus && l.areaStatus !== areaStatus) return false;
        if (sizeQuery && !normalizeSizeToken(l.sizeLabel).includes(sizeQuery)) return false;
        if (minPricePkr > 0 && l.pricePkr < minPricePkr) return false;
        if (maxPricePkr > 0 && l.pricePkr > maxPricePkr) return false;
        if (keyword) {
          const hay =
            `${l.societyName} ${l.city} ${l.blockName} ${l.category} ${l.propertyType} ${l.sizeLabel} ${l.description}`.toLowerCase();
          const tokens = keyword.split(/\s+/).filter((t) => t.length >= 2);
          if (!tokens.some((t) => hay.includes(t))) return false;
        }
        return true;
      });

      const sorted = filtered.sort((a, b) => a.pricePkr - b.pricePkr);
      const top = sorted.slice(0, 8);
      for (const item of top.slice(0, 6)) {
        rememberListing(item.id);
      }

      return {
        totalMatches: filtered.length,
        totalApprovedListingsOnSite: publicListings.length,
        listings: top.map((l) => ({
          id: l.id,
          societyName: l.societyName,
          city: l.city,
          purpose: l.purpose,
          areaStatus: l.areaStatus,
          blockName: l.blockName,
          category: l.category,
          propertyType: l.propertyType,
          sizeLabel: l.sizeLabel,
          pricePkr: l.pricePkr,
          priceDisplay: formatCompactPkr(l.pricePkr, l.purpose),
          description: l.description.slice(0, 180),
          hasVideoTour: Boolean(l.videoUrl),
          escrowNote: 'Seller contact protected — coordinate viewing via Escrow Inquiry.',
        })),
      };
    };

    const runGetSocietyMarketStats = (args: Record<string, unknown>) => {
      const societyQuery = clampString(args.societyName, 120).toLowerCase();
      const cityQuery = clampString(args.city, 60).toLowerCase();

      const matchingSocieties = publicSocieties.filter((s) => {
        if (societyQuery && !s.name.toLowerCase().includes(societyQuery) && !s.id.toLowerCase().includes(societyQuery)) {
          return false;
        }
        if (cityQuery && !s.city.toLowerCase().includes(cityQuery)) {
          return false;
        }
        return true;
      });

      return {
        societiesCount: matchingSocieties.length,
        societies: matchingSocieties.slice(0, 15).map((s) => {
          const items = publicListings.filter((l) => l.societyId === s.id);
          const sellItems = items.filter((l) => l.purpose === 'SELL' && l.pricePkr > 0);
          const rentItems = items.filter((l) => l.purpose === 'RENT' && l.pricePkr > 0);
          const avgSell =
            sellItems.length > 0
              ? Math.round(sellItems.reduce((sum, x) => sum + x.pricePkr, 0) / sellItems.length)
              : 0;
          const minSell =
            sellItems.length > 0 ? Math.min(...sellItems.map((x) => x.pricePkr)) : 0;
          const maxSell =
            sellItems.length > 0 ? Math.max(...sellItems.map((x) => x.pricePkr)) : 0;
          const avgRent =
            rentItems.length > 0
              ? Math.round(rentItems.reduce((sum, x) => sum + x.pricePkr, 0) / rentItems.length)
              : 0;
          const mgr = publicManagers.find((m) => m.societyId === s.id);
          return {
            id: s.id,
            name: s.name,
            city: s.city,
            approvalAuthority: s.approvalAuthority,
            nocNumber: s.nocNumber,
            transferOffice: s.transferOffice,
            helpline: s.helpline,
            isComingSoon: s.isComingSoon,
            developedBlocks: s.developedBlocks,
            underDevelopedBlocks: s.underDevelopedBlocks,
            predefinedSizes: s.predefinedSizes,
            approvedListings: items.length,
            forSaleCount: sellItems.length,
            forRentCount: rentItems.length,
            avgSellPriceDisplay: formatCompactPkr(avgSell, 'SELL'),
            minSellPriceDisplay: formatCompactPkr(minSell, 'SELL'),
            maxSellPriceDisplay: formatCompactPkr(maxSell, 'SELL'),
            avgMonthlyRentDisplay: formatCompactPkr(avgRent, 'RENT'),
            assignedManager: mgr
              ? {fullName: mgr.fullName, phoneNumber: mgr.phoneNumber, officeAddress: mgr.officeAddress}
              : null,
          };
        }),
      };
    };

    const tools = [
      {type: 'google_search' as const},
      {
        type: 'function' as const,
        name: 'searchMarketplaceListings',
        description:
          'Search live APPROVED property listings currently posted on GREEN Properties (greenproperties.pk). Convert Pakistani currency first (1 Lac = 100000, 1 Crore = 10000000). Call with empty object to browse all available listings.',
        parameters: {
          type: 'object',
          properties: {
            city: {type: 'string', description: 'City name filter, e.g. Lahore, Islamabad, Karachi'},
            societyName: {type: 'string', description: 'Housing society name or partial name, e.g. DHA, Bahria Town, Capital Smart City, Gulberg Greens'},
            blockName: {type: 'string', description: 'Block, sector, or phase name'},
            purpose: {type: 'string', enum: ['SELL', 'RENT'], description: 'Filter by sale or rental listing'},
            category: {type: 'string', enum: ['RESIDENTIAL', 'COMMERCIAL'], description: 'Filter by residential or commercial'},
            propertyType: {type: 'string', enum: ['PLOT', 'HOUSE', 'PLAZA', 'SHOP'], description: 'Filter by property type'},
            areaStatus: {type: 'string', enum: ['DEVELOPED', 'UNDER_DEVELOPED'], description: 'Filter by developed or under-developed/file status'},
            sizeQuery: {type: 'string', description: 'Size filter, e.g. 5 Marla, 10 Marla, 1 Kanal'},
            minPricePkr: {type: 'number', description: 'Minimum price in PKR (numeric)'},
            maxPricePkr: {type: 'number', description: 'Maximum price in PKR (numeric, e.g. 80 Lac = 8000000)'},
            keyword: {type: 'string', description: 'Optional keyword to search inside society, block, or description'},
          },
        },
      },
      {
        type: 'function' as const,
        name: 'getSocietyMarketStats',
        description:
          'Get live GREEN Properties statistics, blocks, predefined sizes, NOC/authority, average sale prices, average monthly rent, and assigned society manager for housing societies listed on our website.',
        parameters: {
          type: 'object',
          properties: {
            societyName: {type: 'string', description: 'Optional society name filter'},
            city: {type: 'string', description: 'Optional city filter'},
          },
        },
      },
    ];

    const societyOverview = publicSocieties
      .slice(0, 20)
      .map((s) => `${s.name} (${s.city})`)
      .join(', ');

    const userPrompt = [
      `Live GREEN Properties context: ${publicSocieties.length} housing societies (${societyOverview || 'loading'}), ${publicListings.length} approved listings currently active.`,
      historyLines.length > 0 ? `Recent conversation:\n${historyLines.join('\n')}` : '',
      `Current user question:\n${message}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let transcript: any[] = [
        {type: 'user_input', content: [{type: 'text', text: userPrompt}]},
      ];

      let finalInteraction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: AI_CONSULTANT_SYSTEM_INSTRUCTION,
        input: transcript,
        tools,
        generation_config: {thinking_level: 'low'},
        store: false,
      });

      let round = 0;
      while (round < 3) {
        const steps = Array.isArray(finalInteraction.steps) ? finalInteraction.steps : [];
        const functionCalls = steps.filter(
          (step): step is Extract<typeof step, {type: 'function_call'}> =>
            Boolean(step && typeof step === 'object' && step.type === 'function_call')
        );
        if (functionCalls.length === 0) break;

        const resultSteps = functionCalls.map((call) => {
          const rawArgs =
            call.arguments && typeof call.arguments === 'object'
              ? (call.arguments as Record<string, unknown>)
              : {};
          let output: unknown;
          if (call.name === 'searchMarketplaceListings') {
            output = runSearchMarketplaceListings(rawArgs);
          } else if (call.name === 'getSocietyMarketStats') {
            output = runGetSocietyMarketStats(rawArgs);
          } else {
            output = {error: `Unknown tool: ${call.name || 'unnamed'}`};
          }
          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify(output),
          };
        });

        transcript = [...transcript, ...steps, ...resultSteps];
        finalInteraction = await ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: AI_CONSULTANT_SYSTEM_INSTRUCTION,
          input: transcript,
          tools,
          generation_config: {thinking_level: 'low'},
          store: false,
        });
        round += 1;
      }

      const replyText = (finalInteraction.output_text || '').trim();
      if (!replyText) {
        res.status(502).json({
          error: 'The AI Consultant returned an empty response. Please try rephrasing your question.',
        });
        return;
      }

      // Extract grounded web citations from model_output annotations
      const sourcesByUrl = new Map<string, {url: string; title: string}>();
      const allSteps = Array.isArray(finalInteraction.steps) ? finalInteraction.steps : [];
      for (const step of allSteps) {
        if (step && typeof step === 'object' && step.type === 'model_output') {
          const contentBlocks = Array.isArray((step as {content?: unknown}).content)
            ? ((step as {content: unknown[]}).content)
            : [];
          for (const block of contentBlocks) {
            if (block && typeof block === 'object' && (block as {type?: string}).type === 'text') {
              const annotations = Array.isArray((block as {annotations?: unknown}).annotations)
                ? ((block as {annotations: unknown[]}).annotations)
                : [];
              for (const ann of annotations) {
                if (ann && typeof ann === 'object') {
                  const a = ann as {type?: string; url?: string; title?: string};
                  if (a.type === 'url_citation' && typeof a.url === 'string') {
                    const safe = sanitizeSafeUrl(a.url, 500);
                    if (safe && !sourcesByUrl.has(safe)) {
                      let label = (a.title || '').trim();
                      if (!label) {
                        try {
                          label = new URL(safe).hostname.replace(/^www\./, '');
                        } catch {
                          label = 'Web Source';
                        }
                      }
                      sourcesByUrl.set(safe, {url: safe, title: label.slice(0, 80)});
                    }
                  }
                }
              }
            }
          }
        }
      }

      const matchedListings = matchedListingIds
        .slice(0, 6)
        .map((id) => listMap.get(id))
        .filter((item): item is PublicAiListing => Boolean(item));

      res.json({
        reply: replyText,
        matchedListings,
        sources: Array.from(sourcesByUrl.values()).slice(0, 6),
      });
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string; code?: string | number};
      const status = typeof e?.status === 'number' ? e.status : 500;
      const rawMsg = typeof e?.message === 'string' ? e.message : 'Unexpected AI service error.';
      console.error('AI Consultant error:', status, rawMsg);

      if (status === 401 || status === 403 || /api key/i.test(rawMsg)) {
        res.status(502).json({
          error:
            'Gemini API key is missing or invalid. Please check GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error: 'AI Consultant is busy right now (rate limit reached). Please try again in a moment.',
        });
        return;
      }
      res.status(502).json({
        error: `AI Consultant could not complete the request: ${rawMsg.slice(0, 180)}`,
      });
    }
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
