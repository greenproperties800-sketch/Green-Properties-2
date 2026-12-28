import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Edit3,
  Eye,
  ImagePlus,
  LayoutDashboard,
  MapPin,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TrendingUp,
  UserCog,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {formatAuthError, useAuth} from '../contexts/AuthContext';
import {OFFICIAL_ADMIN_EMAIL} from '../lib/firebase';
import {
  buildGoogleMapsUrl,
  extractYouTubeVideoId,
  formatAppError,
  formatCompactPkr,
  formatPkrPrice,
  normalizePkPhone,
  normalizeYouTubeUrl,
  parseCoordsFromMapsUrl,
  sanitizeId,
  uploadCompressedPhoto,
  uploadManagerPhoto,
  uploadSocietyLogo,
} from '../lib/formatters';
import {ManagerAvatar} from './ManagersSection';
import {SocietyLogo} from './SocietyLogo';
import {
  adminDeleteListing,
  adminDeleteManager,
  adminDeleteSociety,
  adminModerateListing,
  adminSaveListing,
  adminSaveManager,
  adminSaveSociety,
  adminUpdateLeadStatus,
  adminUpsertSyncedLead,
  fetchAdminAllListings,
  fetchAdminLeads,
  fetchAdminManagers,
  fetchAdminSellerContacts,
  seedInitialMarketplaceData,
} from '../services/marketplaceService';
import {
  ApprovalAuthority,
  AreaStatus,
  BuyerLead,
  DEFAULT_PREDEFINED_SIZES,
  HousingSociety,
  LeadStatus,
  ListingPurpose,
  ListingSellerContact,
  ListingStatus,
  ManagerPerformanceSummary,
  MonthlyPerformanceBucket,
  PropertyCategory,
  PropertyListing,
  PropertyType,
  RejectionTag,
  SocietyManager,
  VALIDATION_LIMITS,
} from '../types/realestate';

type AdminTab =
  | 'overview'
  | 'audits'
  | 'inventory'
  | 'societies'
  | 'managers'
  | 'performance'
  | 'leads';
type AuditFilterTab = 'PENDING' | 'DISAPPROVED' | 'APPROVED' | 'ALL';
type PerfPeriod = 'monthly' | 'yearly' | 'all';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

async function parseApiJson(res: Response): Promise<Record<string, unknown> | null> {
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return null;
  return (await res.json()) as Record<string, unknown>;
}

const COMMON_PAKISTAN_SIZES = [
  '3 Marla',
  '3.5 Marla',
  '5 Marla',
  '7 Marla',
  '8 Marla',
  '10 Marla',
  '12 Marla',
  '1 Kanal',
  '2 Kanal',
  '4 Kanal',
  '125 Sq. Yds',
  '250 Sq. Yds',
  '500 Sq. Yds',
];

const REJECTION_TAGS: RejectionTag[] = [
  'WATERMARK_PHONE_DETECTED',
  'UNREALISTIC_PRICE',
  'INVALID_LOCATION',
  'UNCLEAR_MEDIA',
  'DUPLICATE_SUBMISSION',
];

const APPROVAL_AUTHORITIES: ApprovalAuthority[] = [
  'LDA Approved',
  'RDA Approved',
  'DHA Autonomous',
  'CDA Approved',
  'TMA Approved',
  'FDA Approved',
  'NOC Under Process',
];

const LEAD_STAGES: LeadStatus[] = [
  'NEW',
  'CONTACTED',
  'VIEWING_SCHEDULED',
  'DEAL_IN_PROGRESS',
  'CLOSED',
];

interface AdminDashboardProps {
  societies: HousingSociety[];
  usingSeedFallback?: boolean;
  onCloseAdmin: () => void;
  onRefreshPublic: () => Promise<void>;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  societies,
  usingSeedFallback = false,
  onCloseAdmin,
  onRefreshPublic,
}) => {
  const {firebaseUser, isAdminFirebase, getIdToken, signInWithGoogle} = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [listings, setListings] = useState<PropertyListing[]>([]);
  const [sellerContacts, setSellerContacts] = useState<Record<string, ListingSellerContact>>({});
  const [leads, setLeads] = useState<BuyerLead[]>([]);
  const [managers, setManagers] = useState<SocietyManager[]>([]);
  const [loading, setLoading] = useState(false);
  const [bannerMsg, setBannerMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Pending manager workspace sync state
  const [pendingSyncSocieties, setPendingSyncSocieties] = useState<HousingSociety[]>([]);
  const [pendingSyncListings, setPendingSyncListings] = useState<PropertyListing[]>([]);
  const [pendingSyncLeads, setPendingSyncLeads] = useState<BuyerLead[]>([]);
  const [pendingDeletedIds, setPendingDeletedIds] = useState<string[]>([]);
  const [syncingPending, setSyncingPending] = useState(false);

  // Manager Performance & User Interest state
  const nowDate = new Date();
  const [perfPeriod, setPerfPeriod] = useState<PerfPeriod>('monthly');
  const [perfYear, setPerfYear] = useState<number>(nowDate.getFullYear());
  const [perfMonth, setPerfMonth] = useState<number>(nowDate.getMonth() + 1);
  const [perfManagerFilter, setPerfManagerFilter] = useState<string>('ALL');
  const [perfYears, setPerfYears] = useState<number[]>([nowDate.getFullYear()]);
  const [perfTotals, setPerfTotals] = useState<{
    totalClicks: number;
    totalLeads: number;
    newLeads: number;
    closedDeals: number;
    closedValuePkr: number;
    conversionRate: number;
    monthlyClicks: number;
    monthlyLeads: number;
    monthlyClosedDeals: number;
    yearlyClicks: number;
    yearlyLeads: number;
    yearlyClosedDeals: number;
  } | null>(null);
  const [perfSeries, setPerfSeries] = useState<MonthlyPerformanceBucket[]>([]);
  const [perfManagers, setPerfManagers] = useState<ManagerPerformanceSummary[]>([]);
  const [bySocietyClicks, setBySocietyClicks] = useState<Record<string, number>>({});

  // Manager management modal state
  const [creatingManager, setCreatingManager] = useState(false);
  const [editingManager, setEditingManager] = useState<SocietyManager | null>(null);
  const [deleteMgrTarget, setDeleteMgrTarget] = useState<SocietyManager | null>(null);
  const [deletingMgr, setDeletingMgr] = useState(false);

  // Audits state
  const [auditFilter, setAuditFilter] = useState<AuditFilterTab>('PENDING');
  const [auditSearch, setAuditSearch] = useState('');
  const [inspectListing, setInspectListing] = useState<PropertyListing | null>(null);
  const [disapproveTarget, setDisapproveTarget] = useState<PropertyListing | null>(null);
  const [selectedTags, setSelectedTags] = useState<RejectionTag[]>([]);
  const [rejectionReason, setRejectionReason] = useState('');

  // Inventory filter & Editor state
  const [invSearch, setInvSearch] = useState('');
  const [invStatus, setInvStatus] = useState<'ALL' | ListingStatus>('ALL');
  const [invSociety, setInvSociety] = useState('ALL');
  const [invCategory, setInvCategory] = useState<'ALL' | PropertyCategory>('ALL');
  const [editingListing, setEditingListing] = useState<PropertyListing | null>(null);
  const [creatingListing, setCreatingListing] = useState(false);
  const [preselectedSocietyId, setPreselectedSocietyId] = useState<string>('');

  // Society Editor & Removal state
  const [editingSociety, setEditingSociety] = useState<HousingSociety | null>(null);
  const [creatingSociety, setCreatingSociety] = useState(false);
  const [deleteSocietyTarget, setDeleteSocietyTarget] = useState<HousingSociety | null>(null);
  const [deletingSociety, setDeletingSociety] = useState(false);

  // Leads CRM state
  const [leadStageFilter, setLeadStageFilter] = useState<'ALL' | LeadStatus>('ALL');
  const [leadSocietyFilter, setLeadSocietyFilter] = useState<string>('ALL');
  const [leadNotesDraft, setLeadNotesDraft] = useState<Record<string, string>>({});
  const [leadValueDraft, setLeadValueDraft] = useState<Record<string, string>>({});

  const fetchPerformanceReport = useCallback(
    async (targetYear: number, targetMonth: number) => {
      if (!isAdminFirebase) return;
      const token = await getIdToken();
      if (!token) return;
      try {
        const res = await fetch(
          `/api/admin/performance?year=${encodeURIComponent(String(targetYear))}&month=${encodeURIComponent(String(targetMonth))}`,
          {headers: {Authorization: `Bearer ${token}`}}
        );
        const data = await parseApiJson(res);
        if (res.ok && data) {
          if (Array.isArray(data.availableYears) && data.availableYears.length > 0) {
            setPerfYears(data.availableYears as number[]);
          }
          if (data.totals) {
            setPerfTotals(data.totals as NonNullable<typeof perfTotals>);
          }
          if (Array.isArray(data.overallMonthlySeries)) {
            setPerfSeries(data.overallMonthlySeries as MonthlyPerformanceBucket[]);
          }
          if (Array.isArray(data.managers)) {
            setPerfManagers(data.managers as ManagerPerformanceSummary[]);
          }
          if (data.bySocietyClicks && typeof data.bySocietyClicks === 'object') {
            setBySocietyClicks(data.bySocietyClicks as Record<string, number>);
          }
        }
      } catch {
        // ignore in static-only mode
      }
    },
    [isAdminFirebase, getIdToken]
  );

  const syncServerWorkspace = useCallback(
    async (
      currentListings: PropertyListing[],
      firestoreManagers: SocietyManager[] | null,
      firestoreLeads: BuyerLead[]
    ) => {
      if (!isAdminFirebase) return;
      const token = await getIdToken();
      if (!token) return;
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };
      try {
        await fetch('/api/admin/marketplace/seed-snapshot', {
          method: 'POST',
          headers,
          body: JSON.stringify({societies, listings: currentListings, leads: firestoreLeads}),
        });

        if (firestoreManagers && firestoreManagers.length > 0) {
          const syncRes = await fetch('/api/admin/managers/sync', {
            method: 'POST',
            headers,
            body: JSON.stringify({managers: firestoreManagers}),
          });
          if (syncRes.status === 401 || syncRes.status === 403) {
            return;
          }
          const syncData = await parseApiJson(syncRes);
          if (syncRes.ok && Array.isArray(syncData?.managers)) {
            setManagers(syncData.managers as SocietyManager[]);
          }
        } else {
          const mgrRes = await fetch('/api/admin/managers', {headers});
          if (mgrRes.status === 401 || mgrRes.status === 403) {
            return;
          }
          const mgrData = await parseApiJson(mgrRes);
          if (mgrRes.ok && Array.isArray(mgrData?.managers)) {
            setManagers(mgrData.managers as SocietyManager[]);
          }
        }

        const pendingRes = await fetch('/api/admin/marketplace/pending-sync', {headers});
        const pendingData = await parseApiJson(pendingRes);
        if (pendingRes.ok && pendingData) {
          setPendingSyncSocieties(
            Array.isArray(pendingData.societies) ? (pendingData.societies as HousingSociety[]) : []
          );
          setPendingSyncListings(
            Array.isArray(pendingData.listings) ? (pendingData.listings as PropertyListing[]) : []
          );
          setPendingSyncLeads(
            Array.isArray(pendingData.leads) ? (pendingData.leads as BuyerLead[]) : []
          );
          setPendingDeletedIds(
            Array.isArray(pendingData.deletedListingIds)
              ? (pendingData.deletedListingIds as string[])
              : []
          );
        }

        await fetchPerformanceReport(perfYear, perfMonth);
      } catch {
        // Ignore in static-only environments
      }
    },
    [isAdminFirebase, getIdToken, societies, fetchPerformanceReport, perfYear, perfMonth]
  );

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      if (isAdminFirebase) {
        const [allListings, contacts, allLeads, dbManagers] = await Promise.all([
          fetchAdminAllListings(),
          fetchAdminSellerContacts(),
          fetchAdminLeads(),
          fetchAdminManagers().catch(() => [] as SocietyManager[]),
        ]);
        setListings(allListings);
        setSellerContacts(contacts);
        setLeads(allLeads);
        if (dbManagers.length > 0) {
          setManagers(dbManagers);
        }
        await syncServerWorkspace(allListings, dbManagers, allLeads);
      } else {
        await syncServerWorkspace([], null, []);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load Admin Hub data.');
    } finally {
      setLoading(false);
    }
  }, [isAdminFirebase, syncServerWorkspace]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  useEffect(() => {
    if (isAdminFirebase && activeTab === 'performance') {
      void fetchPerformanceReport(perfYear, perfMonth);
    }
  }, [isAdminFirebase, activeTab, perfYear, perfMonth, fetchPerformanceReport]);

  const counts = useMemo(() => {
    const pending = listings.filter((l) => l.status === 'PENDING').length;
    const approved = listings.filter((l) => l.isApproved).length;
    const disapproved = listings.filter((l) => l.status === 'DISAPPROVED').length;
    return {
      pending,
      approved,
      disapproved,
      leads: leads.length,
      societies: societies.length,
      managers: managers.length,
    };
  }, [listings, leads, societies, managers]);

  const pendingSyncCount =
    pendingSyncSocieties.length +
    pendingSyncListings.length +
    pendingSyncLeads.length +
    pendingDeletedIds.length;

  const handleSyncPendingToFirestore = async () => {
    if (!isAdminFirebase) return;
    const token = await getIdToken();
    if (!token) {
      setErrorMsg(`Please sign in with Google (${OFFICIAL_ADMIN_EMAIL}) first.`);
      return;
    }
    setSyncingPending(true);
    setErrorMsg('');
    try {
      for (const soc of pendingSyncSocieties) {
        await adminSaveSociety(soc, false);
      }
      for (const lst of pendingSyncListings) {
        const exists = listings.some((item) => item.id === lst.id);
        await adminSaveListing(lst, !exists);
      }
      for (const ld of pendingSyncLeads) {
        await adminUpsertSyncedLead(ld).catch(() => {});
      }
      for (const delId of pendingDeletedIds) {
        await adminDeleteListing(delId).catch(() => {});
      }
      await fetch('/api/admin/marketplace/mark-synced', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          societyIds: pendingSyncSocieties.map((s) => s.id),
          listingIds: pendingSyncListings.map((l) => l.id),
          leadIds: pendingSyncLeads.map((ld) => ld.id),
        }),
      });
      setPendingSyncSocieties([]);
      setPendingSyncListings([]);
      setPendingSyncLeads([]);
      setPendingDeletedIds([]);
      setBannerMsg('All society manager updates (societies, listings & closed leads) have been synced to Cloud Firestore.');
      await Promise.all([loadAdminData(), onRefreshPublic()]);
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Failed to sync manager updates to Firestore.'));
    } finally {
      setSyncingPending(false);
    }
  };

  const handleUpdateManager = async (
    mgr: SocietyManager,
    patch: Partial<
      Pick<
        SocietyManager,
        | 'fullName'
        | 'email'
        | 'phoneNumber'
        | 'officeAddress'
        | 'photoUrl'
        | 'description'
        | 'isActive'
        | 'societyId'
        | 'societyName'
      >
    >
  ) => {
    setErrorMsg('');
    const token = await getIdToken();
    if (!token) {
      setErrorMsg(`Please sign in with Google (${OFFICIAL_ADMIN_EMAIL}) first.`);
      return;
    }
    try {
      const res = await fetch(`/api/admin/managers/${encodeURIComponent(mgr.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(patch),
      });
      const data = await parseApiJson(res);
      if (!res.ok || !data?.manager) {
        throw new Error(String(data?.error || 'Could not update manager.'));
      }
      const updated = data.manager as SocietyManager;
      if (isAdminFirebase) {
        await adminSaveManager(updated, false).catch(() => {});
      }
      setManagers((prev) =>
        prev
          .map((m) => (m.id === updated.id ? updated : m))
          .sort((a, b) => a.fullName.localeCompare(b.fullName))
      );
      setBannerMsg(
        patch.isActive === false
          ? `Disabled ${updated.fullName}. Their Google access and public listing are immediately removed.`
          : patch.isActive === true
          ? `Re-enabled ${updated.fullName}. They now appear live under ${updated.societyName}.`
          : `Updated ${updated.fullName} (${updated.societyName}).`
      );
      await onRefreshPublic();
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Failed to update manager.'));
    }
  };

  const handleConfirmDeleteManager = async () => {
    if (!deleteMgrTarget) return;
    const token = await getIdToken();
    if (!token) {
      setErrorMsg(`Please sign in with Google (${OFFICIAL_ADMIN_EMAIL}) first.`);
      return;
    }
    setDeletingMgr(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/admin/managers/${encodeURIComponent(deleteMgrTarget.id)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!res.ok && res.status !== 404) {
        const data = await parseApiJson(res);
        throw new Error(String(data?.error || 'Failed to remove manager.'));
      }
      if (isAdminFirebase) {
        await adminDeleteManager(deleteMgrTarget.id).catch(() => {});
      }
      setManagers((prev) => prev.filter((m) => m.id !== deleteMgrTarget.id));
      setBannerMsg(`Removed manager ${deleteMgrTarget.fullName} (${deleteMgrTarget.email}) and revoked all access.`);
      setDeleteMgrTarget(null);
      await onRefreshPublic();
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Failed to remove manager.'));
    } finally {
      setDeletingMgr(false);
    }
  };

  const handleLinkGoogleAdmin = (): Promise<void> => {
    const authPromise = signInWithGoogle('BUYER', 'admin');
    setErrorMsg('');
    return authPromise
      .then(async ({isAdminEmail, redirected}) => {
        if (redirected) {
          setBannerMsg('Popup was blocked by your browser — redirecting to Google Sign-In...');
          return;
        }
        if (!isAdminEmail) {
          setErrorMsg(
            `Please sign in with the official Admin Google account (${OFFICIAL_ADMIN_EMAIL}).`
          );
          return;
        }
        await loadAdminData();
      })
      .catch((err) => {
        setErrorMsg(formatAuthError(err, 'Google Admin verification failed.'));
      });
  };

  const handleSeedDatabase = async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setErrorMsg('');
    try {
      await seedInitialMarketplaceData(firebaseUser.uid);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('gp_db_initialized', '1');
      }
      await onRefreshPublic();
      await loadAdminData();
      setBannerMsg('Official Pakistani Housing Societies and sample verified listings seeded into Cloud Firestore.');
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Seeding failed.'));
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (listing: PropertyListing) => {
    setErrorMsg('');
    try {
      await adminModerateListing(listing.id, 'APPROVED');
      setBannerMsg(`Approved & pushed live: ${listing.sizeLabel} ${listing.propertyType} in ${listing.societyName}.`);
      setInspectListing(null);
      await Promise.all([loadAdminData(), onRefreshPublic()]);
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Approval failed.'));
    }
  };

  const handleDelist = async (listing: PropertyListing) => {
    setErrorMsg('');
    try {
      await adminModerateListing(listing.id, 'PENDING');
      setBannerMsg(`Delisted from live feed back to Pending Review.`);
      await Promise.all([loadAdminData(), onRefreshPublic()]);
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Delist failed.'));
    }
  };

  const handleConfirmDisapprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disapproveTarget) return;
    try {
      await adminModerateListing(
        disapproveTarget.id,
        'DISAPPROVED',
        selectedTags,
        rejectionReason
      );
      setDisapproveTarget(null);
      setInspectListing(null);
      setSelectedTags([]);
      setRejectionReason('');
      setBannerMsg('Submission marked DISAPPROVED with audit notes.');
      await Promise.all([loadAdminData(), onRefreshPublic()]);
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Disapproval failed.'));
    }
  };

  const handleDeleteListing = async (listing: PropertyListing) => {
    try {
      await adminDeleteListing(listing.id);
      setBannerMsg(`Deleted listing ${listing.id}.`);
      await Promise.all([loadAdminData(), onRefreshPublic()]);
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Delete failed.'));
    }
  };

  const handleConfirmDeleteSociety = async () => {
    if (!deleteSocietyTarget) return;
    setDeletingSociety(true);
    setErrorMsg('');
    try {
      await adminDeleteSociety(deleteSocietyTarget.id);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('gp_db_initialized', '1');
      }
      setBannerMsg(`Removed housing society: ${deleteSocietyTarget.name}.`);
      setDeleteSocietyTarget(null);
      await onRefreshPublic();
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Failed to delete society.'));
    } finally {
      setDeletingSociety(false);
    }
  };

  const handleUpdateLead = async (lead: BuyerLead, nextStatus: LeadStatus) => {
    const notes = leadNotesDraft[lead.id] ?? lead.adminNotes;
    const rawVal = leadValueDraft[lead.id];
    const parsedVal =
      rawVal !== undefined && rawVal.trim() !== ''
        ? Number(rawVal)
        : lead.closedDealValuePkr ?? lead.pricePkr;
    const closedAt = nextStatus === 'CLOSED' ? (typeof lead.closedAt === 'string' && lead.closedAt ? lead.closedAt : new Date().toISOString()) : undefined;
    try {
      await adminUpdateLeadStatus(lead.id, nextStatus, notes, {
        ...(parsedVal !== undefined && Number.isFinite(parsedVal) && parsedVal >= 0
          ? {closedDealValuePkr: parsedVal}
          : {}),
        ...(lead.handledByManagerId ? {handledByManagerId: lead.handledByManagerId} : {}),
        ...(lead.handledByManagerName ? {handledByManagerName: lead.handledByManagerName} : {}),
        closedAt,
      });
      const token = await getIdToken();
      if (token) {
        await fetch('/api/admin/leads/upsert', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            ...lead,
            status: nextStatus,
            adminNotes: notes,
            closedDealValuePkr: parsedVal ?? 0,
            closedAt,
          }),
        }).catch(() => {});
      }
      setBannerMsg(`Lead ${lead.id} updated to ${nextStatus}.`);
      await loadAdminData();
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Failed to update lead.'));
    }
  };

  const filteredAudits = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return listings.filter((l) => {
      if (auditFilter === 'PENDING' && l.status !== 'PENDING') return false;
      if (auditFilter === 'DISAPPROVED' && l.status !== 'DISAPPROVED') return false;
      if (auditFilter === 'APPROVED' && !l.isApproved) return false;
      if (!q) return true;
      return (
        l.societyName.toLowerCase().includes(q) ||
        l.blockName.toLowerCase().includes(q) ||
        l.sizeLabel.toLowerCase().includes(q) ||
        l.propertyType.toLowerCase().includes(q)
      );
    });
  }, [listings, auditFilter, auditSearch]);

  const filteredInventory = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return listings.filter((l) => {
      if (invStatus !== 'ALL' && l.status !== invStatus) return false;
      if (invSociety !== 'ALL' && l.societyId !== invSociety) return false;
      if (invCategory !== 'ALL' && l.category !== invCategory) return false;
      if (!q) return true;
      return (
        l.societyName.toLowerCase().includes(q) ||
        l.blockName.toLowerCase().includes(q) ||
        l.plotNumber.toLowerCase().includes(q) ||
        l.sizeLabel.toLowerCase().includes(q)
      );
    });
  }, [listings, invSearch, invStatus, invSociety, invCategory]);

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      if (leadStageFilter !== 'ALL' && l.status !== leadStageFilter) return false;
      if (leadSocietyFilter !== 'ALL' && l.societyId !== leadSocietyFilter) return false;
      return true;
    });
  }, [leads, leadStageFilter, leadSocietyFilter]);

  return (
    <div className="min-h-screen bg-[#F5F7F4]">
      {/* Admin Top Banner */}
      <div className="bg-[#0F3A1A] text-white border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
              <img
                src="/assets/aistudio/logo_be58a49a.jpg"
                alt="GREEN PROPERTIES"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight">
                GREEN PROPERTIES — Admin Control Hub
              </h1>
              <p className="text-xs text-white/75">
                Official Account: {OFFICIAL_ADMIN_EMAIL} · 100% Escrow Inventory & Society Governance
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {societies.length === 0 && isAdminFirebase && (
              <button
                type="button"
                onClick={() => void handleSeedDatabase()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6BB11E] hover:bg-[#5ca016] text-white text-xs font-bold cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                Seed Initial Societies & Listings
              </button>
            )}
            <button
              type="button"
              onClick={onCloseAdmin}
              className="px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Exit Admin Panel
            </button>
          </div>
        </div>

        {/* Admin Section Navigation */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto pb-0">
          {(
            [
              {id: 'overview', label: 'Overview & KPIs', icon: LayoutDashboard},
              {id: 'audits', label: `Audit Queue (${counts.pending})`, icon: ClipboardCheck},
              {id: 'inventory', label: `Inventory (${listings.length})`, icon: Building2},
              {id: 'societies', label: `Societies (${societies.length})`, icon: ShieldCheck},
              {id: 'managers', label: `Managers (${managers.length})`, icon: UserCog},
              {id: 'performance', label: 'Manager Performance', icon: BarChart3},
              {id: 'leads', label: `Escrow Leads (${leads.length})`, icon: Users},
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-[#6BB11E] text-white bg-white/5'
                    : 'border-transparent text-white/75 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {!isAdminFirebase && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <strong>Google Admin Sign-In Required:</strong> Sign in with Google using{' '}
                <span className="font-mono">{OFFICIAL_ADMIN_EMAIL}</span> to authorize live Cloud Firestore Admin reads &amp; writes.
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleLinkGoogleAdmin()}
              className="px-4 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign in with Google ({OFFICIAL_ADMIN_EMAIL})
            </button>
          </div>
        )}

        {pendingSyncCount > 0 && (
          <div className="p-4 rounded-2xl bg-[#6BB11E]/15 border border-[#6BB11E]/40 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-[#1F3B08]">
              <RefreshCw className="w-4 h-4 shrink-0 mt-0.5 text-[#1F3B08]" />
              <div>
                <strong>{pendingSyncCount} Live Manager Update(s) Pending Permanent Sync:</strong> Society managers applied updates to live workspace ({pendingSyncSocieties.length} societies, {pendingSyncListings.length} listings, {pendingSyncLeads.length} leads, {pendingDeletedIds.length} removals).
              </div>
            </div>
            <button
              type="button"
              disabled={!isAdminFirebase || syncingPending}
              onClick={() => void handleSyncPendingToFirestore()}
              className="px-4 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              {syncingPending ? 'Syncing...' : 'Sync Manager Changes to Firestore'}
            </button>
          </div>
        )}

        {bannerMsg && (
          <div className="p-3.5 rounded-xl bg-[#6BB11E]/15 border border-[#6BB11E]/35 text-xs font-semibold text-[#1F3B08] flex items-center justify-between gap-2">
            <span>{bannerMsg}</span>
            <button onClick={() => setBannerMsg('')} className="p-0.5">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button onClick={() => setErrorMsg('')} className="p-0.5">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* 1. OVERVIEW & KPIs */}
        {activeTab === 'overview' && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-3.5">
              {[
                {label: 'Pending Audits', val: counts.pending, tab: 'audits' as AdminTab},
                {label: 'Approved Live', val: counts.approved, tab: 'inventory' as AdminTab},
                {label: 'Disapproved Posts', val: counts.disapproved, tab: 'audits' as AdminTab},
                {label: 'Escrow Buyer Leads', val: counts.leads, tab: 'leads' as AdminTab},
                {label: 'Deals Closed', val: perfTotals?.closedDeals ?? leads.filter((l) => l.status === 'CLOSED').length, tab: 'performance' as AdminTab},
                {label: 'Society Managers', val: counts.managers, tab: 'managers' as AdminTab},
              ].map((kpi) => (
                <button
                  key={kpi.label}
                  type="button"
                  onClick={() => setActiveTab(kpi.tab)}
                  className="bg-white rounded-2xl border border-[#1F3B08]/12 p-4 text-left hover:border-[#6BB11E] transition-colors cursor-pointer"
                >
                  <div className="text-xs font-medium text-[#5A6558]">{kpi.label}</div>
                  <div className="mt-1 text-2xl font-extrabold text-[#1F3B08] tabular-nums">
                    {kpi.val}
                  </div>
                </button>
              ))}
            </div>

            <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#111111]">Quick Administrative Actions</h2>
                <p className="text-xs text-[#5A6558]">
                  Manage pending seller submissions, society credentials, and active escrow deals.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('audits')}
                  className="px-4 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-semibold hover:bg-[#0F3A1A]"
                >
                  Review Pending Audits ({counts.pending})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreselectedSocietyId(societies[0]?.id || '');
                    setActiveTab('inventory');
                    setCreatingListing(true);
                  }}
                  className="px-4 py-2 rounded-xl border border-[#1F3B08] text-[#1F3B08] text-xs font-semibold hover:bg-[#F5F7F4] cursor-pointer"
                >
                  + Add Client Property
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('societies');
                    setCreatingSociety(true);
                  }}
                  className="px-4 py-2 rounded-xl border border-[#1F3B08] text-[#1F3B08] text-xs font-semibold hover:bg-[#F5F7F4] cursor-pointer"
                >
                  + Add Housing Society
                </button>
                {isAdminFirebase && (usingSeedFallback || societies.length === 0) && (
                  <button
                    type="button"
                    onClick={() => void handleSeedDatabase()}
                    className="px-4 py-2 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-[#111111] text-xs font-semibold hover:bg-[#E7EFE2] cursor-pointer"
                  >
                    Sync Default Societies & Listings
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 2. APPROVE / DISAPPROVE SUBMISSIONS QUEUE */}
        {activeTab === 'audits' && (
          <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F5F7F4] rounded-xl border border-[#1F3B08]/10">
                {(
                  [
                    {id: 'PENDING', label: 'Pending Review'},
                    {id: 'DISAPPROVED', label: 'Disapproved Posts'},
                    {id: 'APPROVED', label: 'Approved Live'},
                    {id: 'ALL', label: 'All Submissions'},
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAuditFilter(t.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      auditFilter === t.id
                        ? 'bg-[#1F3B08] text-white'
                        : 'text-[#5A6558] hover:text-[#111111]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-[#5A6558] absolute left-3 top-2.5" />
                <input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search submissions..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs"
                />
              </div>
            </div>

            {loading ? (
              <div className="py-8 text-center text-xs text-[#5A6558]">Loading audit queue...</div>
            ) : filteredAudits.length === 0 ? (
              <div className="py-10 text-center text-sm text-[#5A6558]">
                No property submissions in this queue.
              </div>
            ) : (
              <div className="divide-y divide-[#1F3B08]/10">
                {filteredAudits.map((item) => {
                  const contact = sellerContacts[item.id];
                  return (
                    <div
                      key={item.id}
                      className="py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`px-2 py-0.5 rounded font-bold ${
                              item.status === 'APPROVED'
                                ? 'bg-[#6BB11E]/15 text-[#1F3B08]'
                                : item.status === 'DISAPPROVED'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {item.status}
                          </span>
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#111111]">
                            <SocietyLogo
                              societyId={item.societyId}
                              societyName={item.societyName}
                              societies={societies}
                              size="xs"
                            />
                            {item.societyName} · {item.blockName}
                          </span>
                          <span className="text-[#5A6558]">
                            ({item.purpose} · {item.areaStatus} · {item.sizeLabel} {item.propertyType})
                          </span>
                        </div>
                        <div className="text-sm font-bold text-[#1F3B08] tabular-nums">
                          {formatPkrPrice(item.pricePkr, item.purpose)}
                        </div>
                        <div className="text-xs text-[#5A6558]">
                          Seller (Private Escrow):{' '}
                          <strong className="text-[#111111]">
                            {contact?.sellerName || 'Owner'}
                          </strong>{' '}
                          ·{' '}
                          <span className="font-mono text-[#1F3B08]">
                            {contact?.sellerPhone || 'No phone recorded'}
                          </span>
                        </div>
                        {item.status === 'DISAPPROVED' && item.rejectionTags.length > 0 && (
                          <div className="text-[11px] text-red-700">
                            Tags: {item.rejectionTags.join(', ')}
                            {item.rejectionReason ? ` — ${item.rejectionReason}` : ''}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setInspectListing(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#1F3B08]/20 text-xs font-semibold text-[#111111] hover:bg-[#F5F7F4]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Inspect Media & Info
                        </button>
                        {!item.isApproved ? (
                          <button
                            type="button"
                            onClick={() => void handleApprove(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1F3B08] text-white text-xs font-semibold hover:bg-[#0F3A1A]"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#6BB11E]" />
                            Approve & Push Live
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleDelist(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-400 text-amber-900 text-xs font-semibold hover:bg-amber-50"
                          >
                            Delist from Live
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDisapproveTarget(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Disapprove
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingListing(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#1F3B08]/20 text-xs font-semibold text-[#1F3B08] hover:bg-[#F5F7F4]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 3. FULL MARKETPLACE INVENTORY MANAGER */}
        {activeTab === 'inventory' && (
          <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 flex-1">
                <input
                  type="search"
                  value={invSearch}
                  onChange={(e) => setInvSearch(e.target.value)}
                  placeholder="Search block, plot, size..."
                  className="px-3 py-2 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs"
                />
                <select
                  value={invStatus}
                  onChange={(e) => setInvStatus(e.target.value as 'ALL' | ListingStatus)}
                  className="px-3 py-2 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="APPROVED">Approved Live</option>
                  <option value="PENDING">Pending Review</option>
                  <option value="DISAPPROVED">Disapproved</option>
                </select>
                <select
                  value={invSociety}
                  onChange={(e) => setInvSociety(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs"
                >
                  <option value="ALL">All Societies</option>
                  {societies.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  value={invCategory}
                  onChange={(e) => setInvCategory(e.target.value as 'ALL' | PropertyCategory)}
                  className="px-3 py-2 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs"
                >
                  <option value="ALL">All Categories</option>
                  <option value="RESIDENTIAL">Residential</option>
                  <option value="COMMERCIAL">Commercial</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => {
                  setPreselectedSocietyId(societies[0]?.id || '');
                  setCreatingListing(true);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A] whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Client Property
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1F3B08]/12 text-[#5A6558]">
                    <th className="py-2.5 pr-3 font-semibold">Property</th>
                    <th className="py-2.5 pr-3 font-semibold">Society & Block</th>
                    <th className="py-2.5 pr-3 font-semibold">Client (Escrow Private)</th>
                    <th className="py-2.5 pr-3 font-semibold">Status</th>
                    <th className="py-2.5 pr-3 font-semibold text-right">PKR Price</th>
                    <th className="py-2.5 pl-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F3B08]/8">
                  {filteredInventory.map((item) => {
                    const client = sellerContacts[item.id];
                    return (
                      <tr key={item.id} className="hover:bg-[#F5F7F4]/70">
                        <td className="py-3 pr-3 font-semibold text-[#111111]">
                          {item.sizeLabel} {item.propertyType}
                          <span className="block text-[11px] font-normal text-[#5A6558]">
                            {item.purpose} · {item.areaStatus} · {item.category}
                          </span>
                        </td>
                        <td className="py-3 pr-3">
                          <div className="inline-flex items-center gap-1.5 font-medium text-[#111111]">
                            <SocietyLogo
                              societyId={item.societyId}
                              societyName={item.societyName}
                              societies={societies}
                              size="xs"
                            />
                            <span>{item.societyName}</span>
                          </div>
                          <div className="text-[11px] text-[#5A6558]">
                            {item.blockName}
                            {item.plotNumber ? ` (${item.plotNumber})` : ''}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-medium text-[#111111]">
                            {client?.sellerName || 'Agency Desk'}
                          </div>
                          <div className="text-[11px] font-mono text-[#5A6558]">
                            {client?.sellerPhone || '+923008006322'}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`px-2 py-0.5 rounded font-bold ${
                              item.isApproved
                                ? 'bg-[#6BB11E]/15 text-[#1F3B08]'
                                : item.status === 'DISAPPROVED'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {item.status}
                          </span>
                        </td>
                        <td className="py-3 pr-3 text-right font-mono font-bold text-[#1F3B08] tabular-nums">
                          {formatPkrPrice(item.pricePkr, item.purpose)}
                        </td>
                        <td className="py-3 pl-3 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              item.isApproved ? void handleDelist(item) : void handleApprove(item)
                            }
                            className="px-2.5 py-1 rounded border border-[#1F3B08]/20 text-[11px] font-semibold text-[#1F3B08] hover:bg-white cursor-pointer"
                          >
                            {item.isApproved ? 'Delist' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingListing(item)}
                            className="px-2.5 py-1 rounded border border-[#1F3B08]/20 text-[11px] font-semibold text-[#111111] hover:bg-white cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteListing(item)}
                            className="px-2.5 py-1 rounded border border-red-200 text-[11px] font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 4. HOUSING SOCIETIES & CREDENTIALS MANAGER */}
        {activeTab === 'societies' && (
          <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#111111]">
                  Housing Societies & Credentials Registry
                </h2>
                <p className="text-xs text-[#5A6558]">
                  Add or remove housing societies, configure site offices, blocks, and add client properties directly inside any society.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {isAdminFirebase && (usingSeedFallback || societies.length === 0) && (
                  <button
                    type="button"
                    onClick={() => void handleSeedDatabase()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#1F3B08]/25 bg-[#F5F7F4] text-[#111111] text-xs font-bold hover:bg-[#E7EFE2] cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5 text-[#1F3B08]" />
                    Load Default Societies
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCreatingSociety(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add Housing Society
                </button>
              </div>
            </div>

            {societies.length === 0 ? (
              <div className="py-12 px-4 rounded-xl border border-dashed border-[#1F3B08]/25 bg-[#F5F7F4]/60 text-center space-y-3">
                <p className="text-sm font-semibold text-[#111111]">
                  No housing societies currently in Firestore.
                </p>
                <p className="text-xs text-[#5A6558]">
                  Click <strong>+ Add Housing Society</strong> to add your own housing society, or load the default Pakistani societies.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {societies.map((soc) => {
                  const socListingCount = listings.filter((l) => l.societyId === soc.id).length;
                  return (
                    <div
                      key={soc.id}
                      className="p-4 rounded-xl border border-[#1F3B08]/15 bg-[#F5F7F4]/50 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <SocietyLogo
                              societyId={soc.id}
                              societyName={soc.name}
                              logoUrl={soc.logoUrl}
                              size="md"
                            />
                            <h3 className="text-sm font-bold text-[#111111] truncate">
                              {soc.name} ({soc.city})
                            </h3>
                          </div>
                          <span className="text-[11px] font-semibold text-[#1F3B08] shrink-0">
                            {soc.approvalAuthority}
                          </span>
                        </div>
                        <div className="text-xs text-[#5A6558]">
                          Site Office: <strong className="text-[#111111]">{soc.transferOffice}</strong>
                        </div>
                        <div className="text-xs text-[#111111]">
                          Agent: <strong>{soc.agentName}</strong> ({soc.agentDesignation}) ·{' '}
                          <span className="font-mono">{soc.agentPhone}</span>
                        </div>
                        <div className="text-[11px] text-[#5A6558]">
                          Dev Blocks ({soc.developedBlocks.length}): {soc.developedBlocks.join(', ') || 'None'}
                        </div>
                        <div className="text-[11px] text-[#5A6558]">
                          Under-Dev ({soc.underDevelopedBlocks.length}):{' '}
                          {soc.underDevelopedBlocks.join(', ') || 'None'}
                        </div>
                        <div className="text-[11px] text-[#5A6558]">
                          Plot Sizes ({(soc.predefinedSizes?.length ? soc.predefinedSizes : DEFAULT_PREDEFINED_SIZES).length}):{' '}
                          {(soc.predefinedSizes?.length ? soc.predefinedSizes : DEFAULT_PREDEFINED_SIZES).join(', ')}{' '}
                          <span className="text-[#1F3B08] font-semibold">+ OTHERS</span>
                        </div>
                        <div className="text-[11px] text-[#1F3B08] font-medium">
                          Listings: {socListingCount} · Flows: {soc.allowSellFlow ? 'SELL ' : ''}
                          {soc.allowRentFlow ? 'RENT ' : ''}
                          {soc.allowUnderDeveloped ? 'UNDER-DEV ' : ''}
                          {soc.isComingSoon ? '· COMING SOON' : ''}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#1F3B08]/10">
                        <button
                          type="button"
                          onClick={() => {
                            setPreselectedSocietyId(soc.id);
                            setCreatingListing(true);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1F3B08] text-white text-xs font-semibold hover:bg-[#0F3A1A] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Client Property
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingSociety(soc)}
                          className="px-3 py-1.5 rounded-lg border border-[#1F3B08]/20 bg-white text-xs font-semibold text-[#1F3B08] hover:bg-[#F5F7F4] cursor-pointer"
                        >
                          Edit Credentials
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteSocietyTarget(soc)}
                          className="px-3 py-1.5 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 4B. SOCIETY MANAGERS (CONNECTED TO MAIN SCREEN MANAGERS TAB & SOCIETIES) */}
        {activeTab === 'managers' && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#111111]">
                    Society Managers — Add, Edit &amp; Assign
                  </h2>
                  <p className="text-xs text-[#5A6558] max-w-2xl">
                    Enter each manager&apos;s Gmail address, name, housing society, office address, phone number, photo, and description. Active managers automatically appear under their assigned housing society and in the main screen&apos;s <strong>Managers</strong> tab.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={societies.length === 0}
                  onClick={() => setCreatingManager(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white text-xs font-bold disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Add Society Manager
                </button>
              </div>

              <div className="p-3.5 rounded-xl bg-[#0F3A1A]/5 border border-[#1F3B08]/15 text-xs text-[#1F3B08]">
                <strong>Connected Live to Main Screen &amp; Google Sign-In:</strong> Managers sign in to the Manager Portal strictly with their registered Gmail above. Disabling or removing a manager immediately removes them from the public Managers tab, their housing society card, and Manager Portal access.
              </div>

              {societies.length === 0 && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Add at least one housing society under the <strong>Societies</strong> tab before registering a manager.
                </div>
              )}

              {managers.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#5A6558] border border-dashed border-[#1F3B08]/20 rounded-xl space-y-2">
                  <p className="font-semibold text-[#111111]">No society managers registered yet.</p>
                  <p>
                    Click <strong>+ Add Society Manager</strong> to add a manager&apos;s photo, Gmail, phone number, office address, description, and assigned housing society.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {managers.map((mgr) => (
                    <div
                      key={mgr.id}
                      className="p-4 rounded-xl border border-[#1F3B08]/15 bg-[#F5F7F4]/50 flex flex-col justify-between gap-3 text-xs"
                    >
                      <div className="flex items-start gap-3">
                        <ManagerAvatar name={mgr.fullName} photoUrl={mgr.photoUrl} size="md" />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-bold text-[#111111]">{mgr.fullName}</h3>
                            <span
                              className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                                mgr.isActive
                                  ? 'bg-[#6BB11E]/20 text-[#1F3B08]'
                                  : 'bg-red-100 text-red-800'
                              }`}
                            >
                              {mgr.isActive ? 'ACTIVE · LIVE' : 'SUSPENDED'}
                            </span>
                          </div>
                          <div className="inline-flex items-center gap-1.5 text-[#1F3B08] font-bold">
                            <SocietyLogo
                              societyId={mgr.societyId}
                              societyName={mgr.societyName}
                              societies={societies}
                              size="xs"
                            />
                            <span>Society: <span className="text-[#111111]">{mgr.societyName}</span></span>
                          </div>
                          <div className="font-mono text-[#1F3B08] font-semibold break-all">
                            {mgr.email || 'Missing Gmail — please edit'}
                          </div>
                          {mgr.phoneNumber && (
                            <div className="font-mono text-[#5A6558] text-[11px]">
                              Phone: {mgr.phoneNumber}
                            </div>
                          )}
                          {mgr.officeAddress && (
                            <div className="text-[#5A6558] text-[11px] flex items-start gap-1">
                              <MapPin className="w-3 h-3 shrink-0 mt-0.5 text-[#1F3B08]" />
                              <span>{mgr.officeAddress}</span>
                            </div>
                          )}
                          {mgr.description && (
                            <p className="text-[#374135] text-[11px] leading-relaxed pt-1 border-t border-[#1F3B08]/8">
                              {mgr.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1F3B08]/10">
                        <select
                          aria-label={`Reassign society for ${mgr.fullName}`}
                          value={mgr.societyId}
                          onChange={(e) => {
                            const nextSoc = societies.find((s) => s.id === e.target.value);
                            if (nextSoc && nextSoc.id !== mgr.societyId) {
                              void handleUpdateManager(mgr, {
                                societyId: nextSoc.id,
                                societyName: nextSoc.name,
                              });
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-[#1F3B08]/20 bg-white text-[11px] font-semibold text-[#111111]"
                        >
                          {societies.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingManager(mgr)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#1F3B08]/20 bg-white text-[11px] font-semibold text-[#1F3B08] hover:bg-[#F5F7F4] cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdateManager(mgr, {isActive: !mgr.isActive})}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                              mgr.isActive
                                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                : 'border-[#6BB11E] bg-[#6BB11E]/15 text-[#1F3B08] hover:bg-[#6BB11E]/25'
                            }`}
                          >
                            {mgr.isActive ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteMgrTarget(mgr)}
                            className="px-3 py-1.5 rounded-lg border border-red-200 bg-white text-[11px] font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 4C. MANAGER PERFORMANCE ANALYTICS (MONTHLY / YEARLY / ALL-TIME) */}
        {activeTab === 'performance' && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#111111] flex items-center gap-2">
                    <TrendingUp className="w-5 h-5 text-[#6BB11E]" />
                    Manager Performance &amp; User Interest Report
                  </h2>
                  <p className="text-xs text-[#5A6558]">
                    Track every manager&apos;s leads received, buyer interest clicks, closed deals, conversion rate, and monthly or yearly sales volume.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center p-1 bg-[#F5F7F4] rounded-xl border border-[#1F3B08]/12 text-xs font-bold">
                    {(
                      [
                        {id: 'monthly', label: 'Monthly'},
                        {id: 'yearly', label: 'Yearly'},
                        {id: 'all', label: 'All Time'},
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPerfPeriod(p.id)}
                        className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                          perfPeriod === p.id
                            ? 'bg-[#1F3B08] text-white'
                            : 'text-[#5A6558] hover:text-[#111111]'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  {perfPeriod !== 'all' && (
                    <select
                      value={perfYear}
                      onChange={(e) => setPerfYear(Number(e.target.value))}
                      className="px-3 py-1.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-bold text-[#111111]"
                    >
                      {perfYears.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  )}

                  {perfPeriod === 'monthly' && (
                    <select
                      value={perfMonth}
                      onChange={(e) => setPerfMonth(Number(e.target.value))}
                      className="px-3 py-1.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-bold text-[#111111]"
                    >
                      {MONTH_NAMES.map((name, idx) => (
                        <option key={name} value={idx + 1}>
                          {name}
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    value={perfManagerFilter}
                    onChange={(e) => setPerfManagerFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-bold text-[#1F3B08]"
                  >
                    <option value="ALL">All Managers ({perfManagers.length})</option>
                    {perfManagers.map((pm) => (
                      <option key={pm.managerId} value={pm.managerId}>
                        {pm.managerName} ({pm.societyName})
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => void fetchPerformanceReport(perfYear, perfMonth)}
                    className="p-2 rounded-xl bg-[#F5F7F4] hover:bg-[#EAF4DC] border border-[#1F3B08]/15 text-[#1F3B08] cursor-pointer"
                    title="Refresh report"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {(() => {
                const selectedMgr =
                  perfManagerFilter !== 'ALL'
                    ? perfManagers.find((m) => m.managerId === perfManagerFilter) || null
                    : null;
                const seriesToPlot = selectedMgr ? selectedMgr.monthlySeries : perfSeries;

                const kpiClicks = selectedMgr
                  ? perfPeriod === 'monthly'
                    ? selectedMgr.monthlyClicks
                    : perfPeriod === 'yearly'
                    ? selectedMgr.yearlyClicks
                    : selectedMgr.totalClicks
                  : perfPeriod === 'monthly'
                  ? perfTotals?.monthlyClicks ?? 0
                  : perfPeriod === 'yearly'
                  ? perfTotals?.yearlyClicks ?? 0
                  : perfTotals?.totalClicks ?? 0;

                const kpiLeads = selectedMgr
                  ? perfPeriod === 'monthly'
                    ? selectedMgr.monthlyLeads
                    : perfPeriod === 'yearly'
                    ? selectedMgr.yearlyLeads
                    : selectedMgr.totalLeads
                  : perfPeriod === 'monthly'
                  ? perfTotals?.monthlyLeads ?? 0
                  : perfPeriod === 'yearly'
                  ? perfTotals?.yearlyLeads ?? 0
                  : perfTotals?.totalLeads ?? leads.length;

                const kpiClosed = selectedMgr
                  ? perfPeriod === 'monthly'
                    ? selectedMgr.monthlyClosedDeals
                    : perfPeriod === 'yearly'
                    ? selectedMgr.yearlyClosedDeals
                    : selectedMgr.closedDeals
                  : perfPeriod === 'monthly'
                  ? perfTotals?.monthlyClosedDeals ?? 0
                  : perfPeriod === 'yearly'
                  ? perfTotals?.yearlyClosedDeals ?? 0
                  : perfTotals?.closedDeals ?? leads.filter((l) => l.status === 'CLOSED').length;

                const kpiClosedValue = selectedMgr
                  ? perfPeriod === 'monthly'
                    ? selectedMgr.monthlyClosedValuePkr
                    : perfPeriod === 'yearly'
                    ? selectedMgr.yearlyClosedValuePkr
                    : selectedMgr.closedValuePkr
                  : perfPeriod === 'monthly'
                  ? seriesToPlot[perfMonth - 1]?.closedValuePkr ?? 0
                  : perfPeriod === 'yearly'
                  ? seriesToPlot.reduce((s, b) => s + b.closedValuePkr, 0)
                  : perfTotals?.closedValuePkr ?? 0;

                const kpiRate = kpiLeads > 0 ? Math.round((kpiClosed / kpiLeads) * 100) : 0;

                return (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                      {[
                        {label: 'Interested Clicks', val: String(kpiClicks)},
                        {label: 'Leads Received', val: String(kpiLeads)},
                        {label: 'Deals Closed', val: String(kpiClosed)},
                        {label: 'Closed Volume', val: kpiClosedValue > 0 ? formatCompactPkr(kpiClosedValue) : '—'},
                        {label: 'Close Rate', val: `${kpiRate}%`},
                      ].map((kpi) => (
                        <div key={kpi.label} className="rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 p-3.5">
                          <div className="text-[11px] font-medium text-[#5A6558]">{kpi.label}</div>
                          <div className="mt-1 text-xl font-extrabold text-[#1F3B08] tabular-nums">
                            {kpi.val}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* 12-Month Breakdown Chart */}
                    <div className="rounded-xl border border-[#1F3B08]/12 p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-bold text-[#111111]">
                          {selectedMgr
                            ? `${selectedMgr.managerName} (${selectedMgr.societyName}) — ${perfYear} Month-by-Month`
                            : `All Societies Combined — ${perfYear} Month-by-Month`}
                        </h3>
                        <span className="text-[11px] text-[#5A6558]">
                          Dark Green = month with closed deal · Lime = leads / clicks
                        </span>
                      </div>
                      <div className="grid grid-cols-6 sm:grid-cols-12 gap-2 items-end h-36 pt-2">
                        {seriesToPlot.map((b) => {
                          const maxTotal = Math.max(
                            1,
                            ...seriesToPlot.map((x) => x.leads + x.interestClicks)
                          );
                          const total = b.leads + b.interestClicks;
                          const pct = total > 0 ? Math.max(10, Math.round((total / maxTotal) * 100)) : 5;
                          const isCurrentMonth =
                            perfPeriod === 'monthly' && b.key === `${perfYear}-${String(perfMonth).padStart(2, '0')}`;
                          return (
                            <div
                              key={b.key}
                              className={`flex flex-col items-center gap-1 h-full justify-end rounded-lg px-0.5 py-1 ${
                                isCurrentMonth ? 'bg-[#EAF4DC]' : ''
                              }`}
                            >
                              <span className="text-[9px] font-mono font-bold text-[#1F3B08]">
                                {total > 0 ? `${b.leads}/${b.closedDeals}` : ''}
                              </span>
                              <div
                                title={`${b.label}: ${b.interestClicks} clicks, ${b.leads} leads, ${b.closedDeals} closed (${formatCompactPkr(b.closedValuePkr)})`}
                                className={`w-full rounded-t ${
                                  b.closedDeals > 0
                                    ? 'bg-[#1F3B08]'
                                    : total > 0
                                    ? 'bg-[#6BB11E]'
                                    : 'bg-[#E5ECE2]'
                                }`}
                                style={{height: `${pct}%`}}
                              />
                              <span className="text-[9px] font-semibold text-[#5A6558]">
                                {b.label.split(' ')[0]}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Manager Performance Leaderboard Table */}
            <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#111111]">
                  Manager Performance Table (
                  {perfPeriod === 'monthly'
                    ? `${MONTH_NAMES[perfMonth - 1]} ${perfYear}`
                    : perfPeriod === 'yearly'
                    ? `Full Year ${perfYear}`
                    : 'All Time'}
                  )
                </h3>
                <span className="text-[11px] text-[#5A6558]">
                  Click any manager to drill into their 12-month chart
                </span>
              </div>

              {perfManagers.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#5A6558]">
                  No managers registered yet. Add managers under the <strong>Managers</strong> tab.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#1F3B08]/12 text-[#5A6558]">
                        <th className="py-2.5 pr-3 font-semibold">Manager</th>
                        <th className="py-2.5 pr-3 font-semibold">Assigned Society</th>
                        <th className="py-2.5 pr-3 font-semibold text-center">Clicks</th>
                        <th className="py-2.5 pr-3 font-semibold text-center">Leads</th>
                        <th className="py-2.5 pr-3 font-semibold text-center">Closed Deals</th>
                        <th className="py-2.5 pr-3 font-semibold text-center">Close Rate</th>
                        <th className="py-2.5 pl-3 font-semibold text-right">Closed Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F3B08]/8">
                      {perfManagers.map((pm) => {
                        const clicks =
                          perfPeriod === 'monthly'
                            ? pm.monthlyClicks
                            : perfPeriod === 'yearly'
                            ? pm.yearlyClicks
                            : pm.totalClicks;
                        const ld =
                          perfPeriod === 'monthly'
                            ? pm.monthlyLeads
                            : perfPeriod === 'yearly'
                            ? pm.yearlyLeads
                            : pm.totalLeads;
                        const closed =
                          perfPeriod === 'monthly'
                            ? pm.monthlyClosedDeals
                            : perfPeriod === 'yearly'
                            ? pm.yearlyClosedDeals
                            : pm.closedDeals;
                        const val =
                          perfPeriod === 'monthly'
                            ? pm.monthlyClosedValuePkr
                            : perfPeriod === 'yearly'
                            ? pm.yearlyClosedValuePkr
                            : pm.closedValuePkr;
                        const rate = ld > 0 ? Math.round((closed / ld) * 100) : 0;
                        const selected = perfManagerFilter === pm.managerId;
                        return (
                          <tr
                            key={pm.managerId}
                            onClick={() =>
                              setPerfManagerFilter(selected ? 'ALL' : pm.managerId)
                            }
                            className={`cursor-pointer transition-colors ${
                              selected ? 'bg-[#EAF4DC]' : 'hover:bg-[#F5F7F4]'
                            }`}
                          >
                            <td className="py-3 pr-3">
                              <div className="flex items-center gap-2.5">
                                <ManagerAvatar
                                  name={pm.managerName}
                                  photoUrl={pm.managerPhotoUrl}
                                  size="sm"
                                />
                                <div>
                                  <div className="font-bold text-[#111111]">{pm.managerName}</div>
                                  <div className="text-[10px] font-mono text-[#5A6558]">
                                    {pm.managerEmail}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 pr-3">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-[#1F3B08]">
                                <SocietyLogo
                                  societyId={pm.societyId}
                                  societyName={pm.societyName}
                                  societies={societies}
                                  size="xs"
                                />
                                <span>{pm.societyName}</span>
                              </span>
                            </td>
                            <td className="py-3 pr-3 text-center font-mono font-bold text-[#5A6558]">
                              {clicks}
                            </td>
                            <td className="py-3 pr-3 text-center font-mono font-bold text-[#111111]">
                              {ld}
                            </td>
                            <td className="py-3 pr-3 text-center">
                              <span className="px-2 py-0.5 rounded bg-[#6BB11E]/20 text-[#1F3B08] font-mono font-extrabold">
                                {closed}
                              </span>
                            </td>
                            <td className="py-3 pr-3 text-center font-mono font-bold text-[#1F3B08]">
                              {rate}%
                            </td>
                            <td className="py-3 pl-3 text-right font-mono font-bold text-[#1F3B08] tabular-nums">
                              {val > 0 ? formatCompactPkr(val) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 5. ESCROW BUYER LEADS CRM */}
        {activeTab === 'leads' && (
          <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#111111]">
                  Agency Escrow Buyer Leads CRM
                </h2>
                <p className="text-xs text-[#5A6558]">
                  Total Interested Clicks: <strong>{perfTotals?.totalClicks ?? 0}</strong> · Submitted Leads: <strong>{leads.length}</strong> · Coordinate viewings and closed deals across all housing societies.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={leadSocietyFilter}
                  onChange={(e) => setLeadSocietyFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-semibold"
                >
                  <option value="ALL">All Societies</option>
                  {societies.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({bySocietyClicks[s.id] ?? 0} clicks)
                    </option>
                  ))}
                </select>
                <select
                  value={leadStageFilter}
                  onChange={(e) => setLeadStageFilter(e.target.value as 'ALL' | LeadStatus)}
                  className="px-3 py-2 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-semibold"
                >
                  <option value="ALL">All Stages ({leads.length})</option>
                  {LEAD_STAGES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredLeads.length === 0 ? (
              <div className="py-10 text-center text-sm text-[#5A6558]">
                No buyer interest leads in this filter yet.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredLeads.map((lead) => {
                  const seller = sellerContacts[lead.listingId];
                  return (
                    <div
                      key={lead.id}
                      className="p-4 rounded-xl border border-[#1F3B08]/15 bg-[#F5F7F4]/50 space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div>
                          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1F3B08]">
                            <SocietyLogo
                              societyId={lead.societyId}
                              societyName={lead.societyName}
                              societies={societies}
                              size="xs"
                            />
                            <span>{lead.societyName} — {lead.listingSummary}</span>
                          </div>
                          <div className="text-xs text-[#5A6558] mt-0.5">
                            Buyer: <strong className="text-[#111111]">{lead.buyerName}</strong> ·{' '}
                            <span className="font-mono text-[#1F3B08]">{lead.buyerPhone}</span>
                            {seller && (
                              <>
                                {' '}
                                | Seller: <strong className="text-[#111111]">{seller.sellerName}</strong> ·{' '}
                                <span className="font-mono text-[#1F3B08]">{seller.sellerPhone}</span>
                              </>
                            )}
                          </div>
                          {(lead.handledByManagerName || Boolean(lead.closedAt)) && (
                            <div className="text-[11px] text-[#1F3B08] font-medium mt-0.5">
                              {lead.handledByManagerName ? `Manager: ${lead.handledByManagerName}` : ''}
                              {lead.closedAt
                                ? ` · Closed ${new Date(String(lead.closedAt)).toLocaleDateString()}`
                                : ''}
                            </div>
                          )}
                        </div>

                        <select
                          value={lead.status}
                          onChange={(e) => void handleUpdateLead(lead, e.target.value as LeadStatus)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-[#1F3B08]/25 text-xs font-bold text-[#1F3B08]"
                        >
                          {LEAD_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>

                      <p className="text-xs text-[#111111] bg-white p-2.5 rounded-lg border border-[#1F3B08]/10">
                        “{lead.message}”
                      </p>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="number"
                          min={0}
                          value={
                            leadValueDraft[lead.id] ??
                            (lead.closedDealValuePkr
                              ? String(lead.closedDealValuePkr)
                              : lead.pricePkr
                              ? String(lead.pricePkr)
                              : '')
                          }
                          onChange={(e) =>
                            setLeadValueDraft((prev) => ({...prev, [lead.id]: e.target.value}))
                          }
                          placeholder="Deal Value (PKR)"
                          className="sm:w-44 px-3 py-2 rounded-lg bg-white border border-[#1F3B08]/15 text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={leadNotesDraft[lead.id] ?? lead.adminNotes}
                          onChange={(e) =>
                            setLeadNotesDraft((prev) => ({...prev, [lead.id]: e.target.value}))
                          }
                          placeholder="Internal escrow CRM notes (viewing date, token amount, NDC status)..."
                          className="flex-1 px-3 py-2 rounded-lg bg-white border border-[#1F3B08]/15 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleUpdateLead(lead, lead.status)}
                          className="px-4 py-2 rounded-lg bg-[#1F3B08] text-white text-xs font-semibold hover:bg-[#0F3A1A] cursor-pointer"
                        >
                          Save Notes
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Inspect Submission Modal (Photos, Video, Maps, Private Seller PII, Financials) */}
      {inspectListing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 bg-[#1F3B08] text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <SocietyLogo
                  societyId={inspectListing.societyId}
                  societyName={inspectListing.societyName}
                  societies={societies}
                  size="md"
                />
                <div>
                  <h3 className="text-base font-bold">
                    Inspect Submission — {inspectListing.societyName} ({inspectListing.blockName})
                  </h3>
                  <p className="text-xs text-white/80">
                    {inspectListing.purpose} · {inspectListing.areaStatus} · {inspectListing.sizeLabel}{' '}
                    {inspectListing.propertyType}
                  </p>
                </div>
              </div>
              <button onClick={() => setInspectListing(null)} className="p-1 text-white/80 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              {/* Seller Identity (Admin Only) */}
              <div className="p-3.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[#5A6558] block">Verified Seller Contact (Hidden from Public)</span>
                  <strong className="text-sm text-[#111111]">
                    {sellerContacts[inspectListing.id]?.sellerName || 'Seller'}
                  </strong>
                </div>
                <div className="font-mono text-sm font-bold text-[#1F3B08] flex items-center gap-1.5">
                  <Phone className="w-4 h-4" />
                  {sellerContacts[inspectListing.id]?.sellerPhone || 'Not provided'}
                </div>
              </div>

              {/* Financial Details */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl border border-[#1F3B08]/15">
                <div>
                  <span className="text-[#5A6558] block">Asking / Rent</span>
                  <strong className="text-sm text-[#1F3B08] tabular-nums">
                    {formatPkrPrice(inspectListing.pricePkr, inspectListing.purpose)}
                  </strong>
                </div>
                <div>
                  <span className="text-[#5A6558] block">Land Cost</span>
                  <strong className="text-sm tabular-nums">
                    {formatCompactPkr(inspectListing.landCostPkr)}
                  </strong>
                </div>
                <div>
                  <span className="text-[#5A6558] block">Dev Charges</span>
                  <strong className="text-sm tabular-nums">
                    {formatCompactPkr(inspectListing.developmentChargesPkr)}
                  </strong>
                </div>
                <div>
                  <span className="text-[#5A6558] block">Paid Amount</span>
                  <strong className="text-sm tabular-nums">
                    {formatCompactPkr(inspectListing.paidAmountPkr)}
                  </strong>
                </div>
              </div>

              <p className="text-sm text-[#111111] leading-relaxed">{inspectListing.description}</p>

              {/* Maps Verification Link */}
              <a
                href={inspectListing.mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-semibold text-[#1F3B08]"
              >
                <MapPin className="w-4 h-4 text-[#6BB11E]" />
                Verify Pin on Google Maps ({inspectListing.mapLat}, {inspectListing.mapLng})
              </a>

              {/* Uploaded Photos */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {inspectListing.photos.map((url, idx) => (
                  <img
                    key={idx}
                    src={url}
                    alt={`Submission photo ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full aspect-[4/3] object-cover rounded-xl border border-[#1F3B08]/15"
                  />
                ))}
              </div>

              {inspectListing.videoUrl && (() => {
                const ytId = extractYouTubeVideoId(inspectListing.videoUrl);
                return ytId ? (
                  <div className="space-y-2">
                    <iframe
                      src={`https://www.youtube-nocookie.com/embed/${ytId}?rel=0`}
                      title="Submission YouTube Walkthrough"
                      allowFullScreen
                      className="w-full h-64 rounded-xl border-0 bg-black"
                    />
                    <a
                      href={inspectListing.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1F3B08] hover:underline"
                    >
                      <Play className="w-3.5 h-3.5 text-red-600" />
                      Open on YouTube ({inspectListing.videoUrl})
                    </a>
                  </div>
                ) : (
                  <video
                    src={inspectListing.videoUrl}
                    controls
                    className="w-full max-h-64 rounded-xl bg-black"
                  />
                );
              })()}
            </div>

            <div className="px-6 py-4 bg-[#F5F7F4] border-t border-[#1F3B08]/12 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setDisapproveTarget(inspectListing)}
                className="px-4 py-2 rounded-xl border border-red-300 bg-white text-red-700 text-xs font-bold hover:bg-red-50"
              >
                Disapprove with Reason
              </button>
              <button
                type="button"
                onClick={() => void handleApprove(inspectListing)}
                className="px-5 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A]"
              >
                Approve & Push Live
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Disapprove Modal with Selectable Tags */}
      {disapproveTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleConfirmDisapprove}
            className="w-full max-w-md bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-red-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold">
                <ShieldAlert className="w-4 h-4" />
                Disapprove Submission
              </div>
              <button
                type="button"
                onClick={() => setDisapproveTarget(null)}
                className="p-1 text-white/80 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#111111] mb-2">
                  Select Compliance Tags
                </label>
                <div className="flex flex-wrap gap-2">
                  {REJECTION_TAGS.map((tag) => {
                    const active = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          setSelectedTags((prev) =>
                            active ? prev.filter((t) => t !== tag) : [...prev, tag]
                          )
                        }
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold border transition-colors ${
                          active
                            ? 'bg-red-700 text-white border-red-700'
                            : 'bg-[#F5F7F4] text-[#111111] border-[#1F3B08]/15'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#111111] mb-1">
                  Rejection Reason Note
                </label>
                <textarea
                  rows={3}
                  required
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="Explain the issue for the seller/audit log..."
                  className="w-full px-3 py-2 rounded-xl border border-[#1F3B08]/20 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDisapproveTarget(null)}
                  className="px-4 py-2 rounded-xl border border-[#1F3B08]/20 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-red-700 text-white text-xs font-bold hover:bg-red-800"
                >
                  Confirm Disapprove
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Remove Housing Society Modal */}
      {deleteSocietyTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-red-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold">
                <Trash2 className="w-4 h-4" />
                Remove Housing Society
              </div>
              <button
                type="button"
                onClick={() => setDeleteSocietyTarget(null)}
                className="p-1 text-white/80 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs text-[#111111]">
              {!isAdminFirebase && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-2">
                  <div>
                    Sign in with Google ({OFFICIAL_ADMIN_EMAIL}) to authorize removing societies from Cloud Firestore.
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLinkGoogleAdmin()}
                    className="px-3 py-1.5 rounded-lg bg-[#1F3B08] text-white font-bold"
                  >
                    Link Google ({OFFICIAL_ADMIN_EMAIL})
                  </button>
                </div>
              )}
              <p className="leading-relaxed text-[#5A6558]">
                Are you sure you want to remove{' '}
                <strong className="text-[#111111]">
                  {deleteSocietyTarget.name} ({deleteSocietyTarget.city})
                </strong>{' '}
                from the Housing Societies registry?
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteSocietyTarget(null)}
                  className="px-4 py-2 rounded-xl border border-[#1F3B08]/20 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingSociety || !isAdminFirebase}
                  onClick={() => void handleConfirmDeleteSociety()}
                  className="px-4 py-2 rounded-xl bg-red-700 text-white text-xs font-bold hover:bg-red-800 disabled:opacity-50 cursor-pointer"
                >
                  {deletingSociety ? 'Removing...' : 'Confirm Remove'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Remove Society Manager Modal */}
      {deleteMgrTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-red-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold">
                <Trash2 className="w-4 h-4" />
                Remove Society Manager
              </div>
              <button
                type="button"
                onClick={() => setDeleteMgrTarget(null)}
                className="p-1 text-white/80 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs text-[#111111]">
              <p className="leading-relaxed text-[#5A6558]">
                Remove <strong className="text-[#111111]">{deleteMgrTarget.fullName}</strong> (
                <span className="font-mono">{deleteMgrTarget.email}</span>) from{' '}
                <strong className="text-[#111111]">{deleteMgrTarget.societyName}</strong>? Their Google Manager access will be revoked immediately.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteMgrTarget(null)}
                  className="px-4 py-2 rounded-xl border border-[#1F3B08]/20 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingMgr}
                  onClick={() => void handleConfirmDeleteManager()}
                  className="px-4 py-2 rounded-xl bg-red-700 text-white text-xs font-bold hover:bg-red-800 disabled:opacity-50 cursor-pointer"
                >
                  {deletingMgr ? 'Removing...' : 'Confirm Remove'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin Listing Create/Edit Modal */}
      {(creatingListing || editingListing) && (
        <AdminListingEditorModal
          societies={societies}
          existing={editingListing}
          existingContact={editingListing ? sellerContacts[editingListing.id] : undefined}
          initialSocietyId={preselectedSocietyId}
          adminUid={firebaseUser?.uid || 'admin'}
          isAdminFirebase={isAdminFirebase}
          onLinkGoogle={handleLinkGoogleAdmin}
          onClose={() => {
            setCreatingListing(false);
            setEditingListing(null);
            setPreselectedSocietyId('');
          }}
          onSaved={async () => {
            setCreatingListing(false);
            setEditingListing(null);
            setPreselectedSocietyId('');
            setBannerMsg('Client property saved to inventory successfully.');
            await Promise.all([loadAdminData(), onRefreshPublic()]);
          }}
        />
      )}

      {/* Admin Society Create/Edit Modal */}
      {(creatingSociety || editingSociety) && (
        <AdminSocietyEditorModal
          existing={editingSociety}
          existingIds={societies.map((s) => s.id)}
          isAdminFirebase={isAdminFirebase}
          onLinkGoogle={handleLinkGoogleAdmin}
          onClose={() => {
            setCreatingSociety(false);
            setEditingSociety(null);
          }}
          onSaved={async () => {
            setCreatingSociety(false);
            setEditingSociety(null);
            if (typeof window !== 'undefined') {
              window.localStorage.setItem('gp_db_initialized', '1');
            }
            setBannerMsg('Housing Society credentials & block schema saved.');
            await onRefreshPublic();
          }}
        />
      )}

      {/* Admin Society Manager Create/Edit Modal */}
      {(creatingManager || editingManager) && (
        <AdminManagerEditorModal
          societies={societies}
          existing={editingManager}
          isAdminFirebase={isAdminFirebase}
          getIdToken={getIdToken}
          onLinkGoogle={handleLinkGoogleAdmin}
          onClose={() => {
            setCreatingManager(false);
            setEditingManager(null);
          }}
          onSaved={async (saved, isNew) => {
            setCreatingManager(false);
            setEditingManager(null);
            setManagers((prev) => {
              const next = isNew
                ? [...prev, saved]
                : prev.map((m) => (m.id === saved.id ? saved : m));
              return next.sort((a, b) => a.fullName.localeCompare(b.fullName));
            });
            setBannerMsg(
              isNew
                ? `Added manager ${saved.fullName} (${saved.societyName}). Profile is now live in the main Managers tab and under ${saved.societyName}.`
                : `Updated manager ${saved.fullName} (${saved.societyName}).`
            );
            await onRefreshPublic();
          }}
        />
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Admin Society Manager Create/Edit Modal                                    */
/* -------------------------------------------------------------------------- */
const AdminManagerEditorModal: React.FC<{
  societies: HousingSociety[];
  existing: SocietyManager | null;
  isAdminFirebase: boolean;
  getIdToken: () => Promise<string | null>;
  onLinkGoogle: () => Promise<void>;
  onClose: () => void;
  onSaved: (manager: SocietyManager, isNew: boolean) => Promise<void>;
}> = ({societies, existing, isAdminFirebase, getIdToken, onLinkGoogle, onClose, onSaved}) => {
  const [fullName, setFullName] = useState(existing?.fullName || '');
  const [email, setEmail] = useState(existing?.email || '');
  const [societyId, setSocietyId] = useState(existing?.societyId || societies[0]?.id || '');
  const [phoneNumber, setPhoneNumber] = useState(existing?.phoneNumber || '');
  const [officeAddress, setOfficeAddress] = useState(existing?.officeAddress || '');
  const [photoUrl, setPhotoUrl] = useState(existing?.photoUrl || '');
  const [photoUrlInput, setPhotoUrlInput] = useState(
    existing?.photoUrl && !existing.photoUrl.startsWith('data:') ? existing.photoUrl : ''
  );
  const [description, setDescription] = useState(existing?.description || '');
  const [isActive, setIsActive] = useState(existing?.isActive ?? true);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErr('Please choose a valid image file (JPG, PNG, or WebP).');
      e.target.value = '';
      return;
    }
    setErr('');
    setUploadingPhoto(true);
    try {
      const tempId = existing?.id || `mgr-${Date.now()}`;
      const uploaded = await uploadManagerPhoto(file, tempId);
      setPhotoUrl(uploaded);
      setPhotoUrlInput('');
    } catch (uploadErr) {
      setErr(formatAppError(uploadErr, 'Could not process manager photo.'));
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');

    const cleanName = fullName.trim();
    if (cleanName.length < 2) {
      setErr('Manager full name must be at least 2 characters.');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErr('Enter a valid Gmail / Google email address.');
      return;
    }
    if (cleanEmail === OFFICIAL_ADMIN_EMAIL.toLowerCase()) {
      setErr('The Master Admin Gmail cannot be assigned as a society manager.');
      return;
    }
    const targetSoc = societies.find((s) => s.id === societyId);
    if (!targetSoc) {
      setErr('Select a housing society to assign to this manager.');
      return;
    }
    let normalizedPhone = '';
    if (phoneNumber.trim()) {
      const parsed = normalizePkPhone(phoneNumber);
      if (!parsed) {
        setErr('Enter a valid Pakistani phone number (+923XXXXXXXXX or 03XXXXXXXXX), or leave blank.');
        return;
      }
      normalizedPhone = parsed;
    }
    const finalPhoto = photoUrlInput.trim() ? photoUrlInput.trim() : photoUrl;
    if (finalPhoto && !/^(https?:\/\/|\/|data:image\/)/i.test(finalPhoto)) {
      setErr('Photo URL must start with https:// or http:// (or upload an image file).');
      return;
    }

    const token = await getIdToken();
    if (!token) {
      setErr(`Please sign in with Google (${OFFICIAL_ADMIN_EMAIL}) first.`);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        fullName: cleanName,
        email: cleanEmail,
        societyId: targetSoc.id,
        societyName: targetSoc.name,
        phoneNumber: normalizedPhone,
        officeAddress: officeAddress.trim().slice(0, VALIDATION_LIMITS.officeAddressMaxLength),
        photoUrl: finalPhoto.slice(0, VALIDATION_LIMITS.managerPhotoUrlMaxLength),
        description: description.trim().slice(0, VALIDATION_LIMITS.managerDescriptionMaxLength),
        isActive,
      };

      const url = existing
        ? `/api/admin/managers/${encodeURIComponent(existing.id)}`
        : '/api/admin/managers';
      const res = await fetch(url, {
        method: existing ? 'PATCH' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await parseApiJson(res);
      if (!res.ok || !data?.manager) {
        throw new Error(String(data?.error || 'Could not save society manager.'));
      }
      const saved = data.manager as SocietyManager;
      if (isAdminFirebase) {
        await adminSaveManager(saved, !existing);
      }
      await onSaved(saved, !existing);
    } catch (saveErr) {
      setErr(formatAppError(saveErr, 'Failed to save manager.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col"
      >
        <div className="px-6 py-4 bg-[#1F3B08] text-white flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold">
              {existing ? `Edit Society Manager: ${existing.fullName}` : 'Add Housing Society Manager'}
            </h3>
            <p className="text-[11px] text-white/75">
              Appears automatically under the assigned housing society and in the main screen&apos;s Managers tab.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-white/80 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          {!isAdminFirebase && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <span>Sign in with Google ({OFFICIAL_ADMIN_EMAIL}) to save managers to Cloud Firestore.</span>
              <button
                type="button"
                onClick={() => void onLinkGoogle()}
                className="px-3 py-1.5 rounded-lg bg-[#1F3B08] text-white font-bold cursor-pointer"
              >
                Sign in with Google
              </button>
            </div>
          )}

          {err && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700">{err}</div>}

          {/* Photo Picker + Preview */}
          <div className="p-4 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 flex flex-col sm:flex-row sm:items-center gap-4">
            <ManagerAvatar
              name={fullName || 'Manager'}
              photoUrl={photoUrlInput.trim() || photoUrl}
              size="lg"
            />
            <div className="flex-1 space-y-2">
              <div className="font-bold text-[#111111]">Manager Photo</div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1F3B08] text-white font-semibold cursor-pointer hover:bg-[#0F3A1A]">
                  <ImagePlus className="w-3.5 h-3.5" />
                  {uploadingPhoto ? 'Uploading...' : 'Upload Photo'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoFileChange}
                    className="hidden"
                  />
                </label>
                {(photoUrl || photoUrlInput) && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoUrl('');
                      setPhotoUrlInput('');
                    }}
                    className="px-3 py-1.5 rounded-lg border border-red-200 bg-white text-red-700 font-semibold hover:bg-red-50 cursor-pointer"
                  >
                    Remove Photo
                  </button>
                )}
              </div>
              <input
                type="url"
                value={photoUrlInput}
                onChange={(e) => {
                  setPhotoUrlInput(e.target.value);
                  if (e.target.value.trim()) setPhotoUrl('');
                }}
                placeholder="Or paste an image URL (https://...)"
                className="w-full px-3 py-1.5 rounded-lg border border-[#1F3B08]/20 bg-white font-mono text-[11px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[#111111] mb-1">
                Manager Full Name <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.displayNameMaxLength}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Bilal Ahmed"
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#111111] mb-1">
                Gmail Address (Google Sign-In) <span className="text-red-600">*</span>
              </label>
              <input
                type="email"
                required
                maxLength={VALIDATION_LIMITS.emailMaxLength}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="manager@gmail.com"
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#111111] mb-1">
                Assigned Housing Society <span className="text-red-600">*</span>
              </label>
              <select
                required
                value={societyId}
                onChange={(e) => setSocietyId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white"
              >
                {societies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.city})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#111111] mb-1">
                Phone Number (+92 / 03XX)
              </label>
              <input
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="03001234567"
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-[#111111] mb-1">
              Office Address
            </label>
            <input
              type="text"
              maxLength={VALIDATION_LIMITS.officeAddressMaxLength}
              value={officeAddress}
              onChange={(e) => setOfficeAddress(e.target.value)}
              placeholder="e.g. Office #12, Main Boulevard, Phase 6, Lahore"
              className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-[#111111] mb-1">
              Manager Description / Bio
            </label>
            <textarea
              rows={3}
              maxLength={VALIDATION_LIMITS.managerDescriptionMaxLength}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Official site verification manager with 10+ years handling plots, NDC checks, and file transfers. Available Mon–Sat, 10 AM – 7 PM."
              className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white"
            />
            <div className="text-[11px] text-[#5A6558] text-right mt-0.5 tabular-nums">
              {description.length}/{VALIDATION_LIMITS.managerDescriptionMaxLength}
            </div>
          </div>

          {existing && (
            <label className="flex items-center gap-2 p-3 rounded-xl border border-[#1F3B08]/15 bg-[#F5F7F4] cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="accent-[#1F3B08]"
              />
              <span className="font-semibold text-[#111111]">
                Active &amp; visible on main screen (uncheck to suspend Google Manager access and hide profile)
              </span>
            </label>
          )}
        </div>

        <div className="px-6 py-4 bg-[#F5F7F4] border-t border-[#1F3B08]/12 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#1F3B08]/20 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || uploadingPhoto || societies.length === 0}
            className="px-5 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A] disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving...' : existing ? 'Save Manager Changes' : 'Add Manager'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Admin Listing Full CRUD Modal (Agency & On Behalf of Clients)              */
/* -------------------------------------------------------------------------- */
const AdminListingEditorModal: React.FC<{
  societies: HousingSociety[];
  existing: PropertyListing | null;
  existingContact?: ListingSellerContact;
  initialSocietyId?: string;
  adminUid: string;
  isAdminFirebase: boolean;
  onLinkGoogle: () => Promise<void>;
  onClose: () => void;
  onSaved: () => Promise<void>;
}> = ({
  societies,
  existing,
  existingContact,
  initialSocietyId,
  adminUid,
  isAdminFirebase,
  onLinkGoogle,
  onClose,
  onSaved,
}) => {
  const [societyId, setSocietyId] = useState(
    existing?.societyId || initialSocietyId || societies[0]?.id || ''
  );
  const [purpose, setPurpose] = useState<ListingPurpose>(existing?.purpose || 'SELL');
  const [areaStatus, setAreaStatus] = useState<AreaStatus>(existing?.areaStatus || 'DEVELOPED');
  const [blockName, setBlockName] = useState(existing?.blockName || '');
  const [category, setCategory] = useState<PropertyCategory>(existing?.category || 'RESIDENTIAL');
  const [propertyType, setPropertyType] = useState<PropertyType>(existing?.propertyType || 'HOUSE');
  const [sizeLabel, setSizeLabel] = useState(existing?.sizeLabel || '5 Marla');
  const [plotNumber, setPlotNumber] = useState(existing?.plotNumber || '');
  const [pricePkr, setPricePkr] = useState(String(existing?.pricePkr || ''));
  const [landCostPkr, setLandCostPkr] = useState(String(existing?.landCostPkr || 0));
  const [devChargesPkr, setDevChargesPkr] = useState(String(existing?.developmentChargesPkr || 0));
  const [paidAmountPkr, setPaidAmountPkr] = useState(String(existing?.paidAmountPkr || 0));
  const [description, setDescription] = useState(existing?.description || '');
  const [mapsUrl, setMapsUrl] = useState(
    existing?.mapsUrl || 'https://maps.google.com/?q=31.469700,74.409400'
  );
  const [status, setStatus] = useState<ListingStatus>(existing?.status || 'APPROVED');
  const [photos, setPhotos] = useState<string[]>(existing?.photos || []);
  const [videoUrl, setVideoUrl] = useState(existing?.videoUrl || '');

  // Client / Seller Details (On Behalf of Client — Private Escrow Vault)
  const [clientName, setClientName] = useState(existingContact?.sellerName || '');
  const [clientPhone, setClientPhone] = useState(existingContact?.sellerPhone || '');
  const [clientEmail, setClientEmail] = useState(existingContact?.sellerEmail || '');

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const soc = societies.find((s) => s.id === societyId);
  const suggestedBlocks = useMemo(() => {
    if (!soc) return [];
    return areaStatus === 'DEVELOPED'
      ? soc.developedBlocks
      : soc.underDevelopedBlocks.length > 0
      ? soc.underDevelopedBlocks
      : soc.developedBlocks;
  }, [soc, areaStatus]);
  const suggestedSizes = useMemo(() => {
    if (soc?.predefinedSizes && soc.predefinedSizes.length > 0) {
      return soc.predefinedSizes;
    }
    return DEFAULT_PREDEFINED_SIZES;
  }, [soc]);

  const handleAddPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 5 - photos.length);
    if (files.length === 0) return;
    setErr('');
    try {
      const id = existing?.id || `prop-${Date.now()}`;
      const uploaded: string[] = [];
      for (let i = 0; i < files.length; i++) {
        uploaded.push(await uploadCompressedPhoto(files[i], id, photos.length + i));
      }
      setPhotos((prev) => [...prev, ...uploaded].slice(0, 5));
    } catch (uploadErr) {
      setErr(formatAppError(uploadErr, 'Could not process selected photo.'));
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminFirebase) {
      setErr(`Please link your Google Admin account (${OFFICIAL_ADMIN_EMAIL}) first to save to Cloud Firestore.`);
      return;
    }
    if (!soc) {
      setErr('Select a Housing Society first (or add one under the Societies tab).');
      return;
    }
    if (sizeLabel.trim().length < 2) {
      setErr('Size must be at least 2 characters (e.g. 5 Marla, 1 Kanal).');
      return;
    }
    let normalizedVideoUrl = '';
    if (videoUrl.trim()) {
      const parsedYt = normalizeYouTubeUrl(videoUrl);
      if (!parsedYt) {
        setErr('Enter a valid YouTube video link (e.g. https://www.youtube.com/watch?v=... or https://youtu.be/...).');
        return;
      }
      normalizedVideoUrl = parsedYt;
    }

    let finalClientPhone = '+923008006322';
    if (clientPhone.trim()) {
      const normalized = normalizePkPhone(clientPhone);
      if (!normalized) {
        setErr('Enter a valid Pakistani client mobile number (+923XXXXXXXXX or 03XXXXXXXXX), or leave blank for Agency Desk.');
        return;
      }
      finalClientPhone = normalized;
    }

    setSaving(true);
    setErr('');
    try {
      const coords = parseCoordsFromMapsUrl(mapsUrl) || {lat: 31.4697, lng: 74.4094};
      const id = existing?.id || `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await adminSaveListing(
        {
          id,
          societyId: soc.id,
          societyName: soc.name,
          city: soc.city,
          purpose,
          areaStatus,
          blockName: blockName.trim() || suggestedBlocks[0] || 'Main Block',
          category,
          propertyType,
          sizeLabel: sizeLabel.trim(),
          plotNumber: plotNumber.trim(),
          pricePkr: Math.max(0, Number(pricePkr) || 0),
          landCostPkr: Math.max(0, Number(landCostPkr) || 0),
          developmentChargesPkr: Math.max(0, Number(devChargesPkr) || 0),
          paidAmountPkr: Math.max(0, Number(paidAmountPkr) || 0),
          description: description.trim(),
          photos,
          videoUrl: normalizedVideoUrl,
          mapLat: coords.lat,
          mapLng: coords.lng,
          mapsUrl: mapsUrl.trim() || buildGoogleMapsUrl(coords.lat, coords.lng),
          sellerId: existing?.sellerId || adminUid,
          status,
          isApproved: status === 'APPROVED',
          isRejected: status === 'DISAPPROVED',
          rejectionTags: existing?.rejectionTags || [],
          rejectionReason: existing?.rejectionReason || '',
        },
        !existing,
        {
          listingId: id,
          sellerId: existing?.sellerId || adminUid,
          sellerName: clientName.trim() || 'GREEN Properties Verified Desk',
          sellerPhone: finalClientPhone,
          sellerEmail: clientEmail.trim() || OFFICIAL_ADMIN_EMAIL,
        }
      );
      await onSaved();
    } catch (error) {
      setErr(formatAppError(error, 'Save failed.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col"
      >
        <div className="px-6 py-4 bg-[#1F3B08] text-white flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold">
              {existing ? 'Edit Client / Agency Property' : 'Add Real Estate on Behalf of Client'}
            </h3>
            <p className="text-[11px] text-white/75">
              Post verified properties in any Housing Society; client contact remains private in Escrow.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-white/80 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          {!isAdminFirebase && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <span>Link your Google Admin session ({OFFICIAL_ADMIN_EMAIL}) to publish to Firestore.</span>
              <button
                type="button"
                onClick={() => void onLinkGoogle()}
                className="px-3 py-1.5 rounded-lg bg-[#1F3B08] text-white font-bold"
              >
                Link Google
              </button>
            </div>
          )}

          {err && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700">{err}</div>}

          {societies.length === 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
              No Housing Societies found in Firestore. Please add a Housing Society first in the <strong>Societies</strong> tab.
            </div>
          )}

          {/* Private Client / Owner Escrow Details */}
          <div className="p-3.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#1F3B08]">
                On Behalf of Client (Private Escrow Contact — Hidden from Public)
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block font-semibold text-[#111111] mb-1">Client / Owner Name</label>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="e.g. Tariq Mahmood (or Agency Desk)"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#1F3B08]/20 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#111111] mb-1">Client Mobile (+92 / 03XX)</label>
                <input
                  type="tel"
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  placeholder="03001234567 (optional)"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#1F3B08]/20 bg-white font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#111111] mb-1">Client Email (Optional)</label>
                <input
                  type="email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  placeholder="client@email.com"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#1F3B08]/20 bg-white"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Housing Society</label>
              <select
                value={societyId}
                onChange={(e) => setSocietyId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white"
              >
                {societies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.city}) {s.isComingSoon ? '· Coming Soon' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Block / Sector Name</label>
              <input
                type="text"
                required
                value={blockName}
                onChange={(e) => setBlockName(e.target.value)}
                placeholder={suggestedBlocks[0] ? `e.g. ${suggestedBlocks[0]}` : 'e.g. Phase 6 - Block C'}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              />
              {suggestedBlocks.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {suggestedBlocks.slice(0, 8).map((blk) => (
                    <button
                      key={blk}
                      type="button"
                      onClick={() => setBlockName(blk)}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors cursor-pointer ${
                        blockName === blk
                          ? 'bg-[#1F3B08] text-white border-[#1F3B08]'
                          : 'bg-[#F5F7F4] text-[#1F3B08] border-[#1F3B08]/15 hover:border-[#6BB11E]'
                      }`}
                    >
                      {blk}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <label className="block font-semibold mb-1">Purpose</label>
              <select
                value={purpose}
                onChange={(e) => setPurpose(e.target.value as ListingPurpose)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              >
                <option value="SELL">SELL</option>
                <option value="RENT">RENT</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Area Status</label>
              <select
                value={areaStatus}
                onChange={(e) => setAreaStatus(e.target.value as AreaStatus)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              >
                <option value="DEVELOPED">DEVELOPED</option>
                <option value="UNDER_DEVELOPED">UNDER_DEVELOPED</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as PropertyCategory)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              >
                <option value="RESIDENTIAL">RESIDENTIAL</option>
                <option value="COMMERCIAL">COMMERCIAL</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Property Type</label>
              <select
                value={propertyType}
                onChange={(e) => setPropertyType(e.target.value as PropertyType)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              >
                <option value="PLOT">PLOT</option>
                <option value="HOUSE">HOUSE</option>
                <option value="PLAZA">PLAZA</option>
                <option value="SHOP">SHOP</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Size</label>
              <input
                type="text"
                required
                maxLength={VALIDATION_LIMITS.sizeLabelMaxLength}
                value={sizeLabel}
                onChange={(e) => setSizeLabel(e.target.value)}
                placeholder="Select below or enter custom size"
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              />
              {suggestedSizes.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {suggestedSizes.slice(0, 10).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setSizeLabel(sz)}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors cursor-pointer ${
                        sizeLabel === sz
                          ? 'bg-[#1F3B08] text-white border-[#1F3B08]'
                          : 'bg-[#F5F7F4] text-[#1F3B08] border-[#1F3B08]/15 hover:border-[#6BB11E]'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <label className="block font-semibold mb-1">Plot / Unit Number</label>
              <input
                type="text"
                value={plotNumber}
                onChange={(e) => setPlotNumber(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Asking Price / Monthly Rent (PKR)</label>
              <input
                type="number"
                min={0}
                required
                value={pricePkr}
                onChange={(e) => setPricePkr(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Publication Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ListingStatus)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              >
                <option value="APPROVED">APPROVED (Live)</option>
                <option value="PENDING">PENDING</option>
                <option value="DISAPPROVED">DISAPPROVED</option>
              </select>
            </div>
          </div>

          {areaStatus === 'UNDER_DEVELOPED' && purpose === 'SELL' && (
            <div className="grid grid-cols-3 gap-3 p-3 rounded-xl bg-[#F5F7F4]">
              <div>
                <label className="block font-semibold mb-1">Land Cost (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={landCostPkr}
                  onChange={(e) => setLandCostPkr(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-[#1F3B08]/20 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Dev Charges (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={devChargesPkr}
                  onChange={(e) => setDevChargesPkr(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-[#1F3B08]/20 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Paid Amount (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={paidAmountPkr}
                  onChange={(e) => setPaidAmountPkr(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded border border-[#1F3B08]/20 bg-white"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block font-semibold mb-1">Google Maps Pin URL</label>
            <input
              type="url"
              value={mapsUrl}
              onChange={(e) => setMapsUrl(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 font-mono"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1">Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
            />
          </div>

          <div className="space-y-2 p-3 rounded-xl bg-[#F5F7F4]">
            <div className="flex items-center justify-between font-semibold">
              <span>Photos ({photos.length}/5) & Video</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {photos.map((p, idx) => (
                <div key={idx} className="relative w-16 h-12 rounded overflow-hidden border">
                  <img src={p} alt="" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-0.5 right-0.5 bg-black/70 text-white p-0.5 rounded"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))}
              {photos.length < 5 && (
                <label className="w-16 h-12 rounded border border-dashed border-[#1F3B08]/30 bg-white flex items-center justify-center cursor-pointer">
                  <ImagePlus className="w-4 h-4 text-[#1F3B08]" />
                  <input type="file" accept="image/*" multiple onChange={handleAddPhotos} className="hidden" />
                </label>
              )}
            </div>
            <div className="pt-1">
              <label className="block font-semibold mb-1">YouTube Video Link (Optional)</label>
              <input
                type="url"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white font-mono"
              />
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-[#F5F7F4] border-t border-[#1F3B08]/12 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-xs font-semibold">
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || societies.length === 0}
            className="px-5 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A] disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Property'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Admin Housing Society Editor Modal                                         */
/* -------------------------------------------------------------------------- */
const AdminSocietyEditorModal: React.FC<{
  existing: HousingSociety | null;
  existingIds: string[];
  isAdminFirebase: boolean;
  onLinkGoogle: () => Promise<void>;
  onClose: () => void;
  onSaved: () => Promise<void>;
}> = ({existing, existingIds, isAdminFirebase, onLinkGoogle, onClose, onSaved}) => {
  const [name, setName] = useState(existing?.name || '');
  const [city, setCity] = useState(existing?.city || 'Lahore');
  const [logoUrl, setLogoUrl] = useState(existing?.logoUrl || '');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [description, setDescription] = useState(existing?.description || '');
  const [isComingSoon, setIsComingSoon] = useState(existing?.isComingSoon || false);
  const [approvalAuthority, setApprovalAuthority] = useState<ApprovalAuthority>(
    existing?.approvalAuthority || 'LDA Approved'
  );
  const [transferOffice, setTransferOffice] = useState(existing?.transferOffice || '');
  const [devBlocksText, setDevBlocksText] = useState(
    existing?.developedBlocks.join(', ') || 'Block A, Block B'
  );
  const [underDevBlocksText, setUnderDevBlocksText] = useState(
    existing?.underDevelopedBlocks.join(', ') || 'Extension Block'
  );
  const [predefinedSizesText, setPredefinedSizesText] = useState(
    (existing?.predefinedSizes && existing.predefinedSizes.length > 0
      ? existing.predefinedSizes
      : DEFAULT_PREDEFINED_SIZES
    ).join(', ')
  );
  const [allowSellFlow, setAllowSellFlow] = useState(existing?.allowSellFlow ?? true);
  const [allowRentFlow, setAllowRentFlow] = useState(existing?.allowRentFlow ?? true);
  const [allowUnderDeveloped, setAllowUnderDeveloped] = useState(
    existing?.allowUnderDeveloped ?? true
  );
  const [allowPlotNumber, setAllowPlotNumber] = useState(existing?.allowPlotNumber ?? true);
  const [agentName, setAgentName] = useState(existing?.agentName || 'Usman Malik');
  const [agentPhone, setAgentPhone] = useState(existing?.agentPhone || '+92 300 8006322');
  const [agentDesignation, setAgentDesignation] = useState(
    existing?.agentDesignation || 'Society Director'
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const parseSizes = (raw: string) =>
    Array.from(
      new Set(
        raw
          .split(/[,\n]/)
          .map((s) => s.trim())
          .filter((s) => s.length >= 2 && s.toUpperCase() !== 'OTHERS')
      )
    ).slice(0, VALIDATION_LIMITS.maxSizesPerList);

  const activeSizeList = useMemo(() => parseSizes(predefinedSizesText), [predefinedSizesText]);

  const toggleQuickSize = (size: string) => {
    const current = parseSizes(predefinedSizesText);
    const next = current.includes(size)
      ? current.filter((item) => item !== size)
      : [...current, size];
    setPredefinedSizesText(next.join(', '));
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    setErr('');
    try {
      const tempId = existing?.id || sanitizeId(name || `society-${Date.now()}`);
      const uploaded = await uploadSocietyLogo(file, tempId);
      setLogoUrl(uploaded);
    } catch (uploadErr) {
      setErr(uploadErr instanceof Error ? uploadErr.message : 'Failed to process logo image.');
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminFirebase) {
      setErr(`Please link your Google Admin account (${OFFICIAL_ADMIN_EMAIL}) first to save to Cloud Firestore.`);
      return;
    }
    if (name.trim().length < 2 || city.trim().length < 2) {
      setErr('Society Name and City must each be at least 2 characters.');
      return;
    }
    if (transferOffice.trim().length < 3) {
      setErr('Site Office Address is compulsory (minimum 3 characters).');
      return;
    }
    const parsedSizes = parseSizes(predefinedSizesText);
    if (parsedSizes.length === 0) {
      setErr('Add at least 1 predefined plot/property size (e.g. 5 Marla, 10 Marla, 1 Kanal).');
      return;
    }
    if (agentName.trim().length < 2 || agentDesignation.trim().length < 2 || agentPhone.trim().length < 6) {
      setErr('Assigned Agent Name, Designation (min 2 chars), and Phone (min 6 chars) are required.');
      return;
    }

    setSaving(true);
    setErr('');
    try {
      let id = existing?.id || sanitizeId(name);
      if (!existing && existingIds.includes(id)) {
        id = `${id.slice(0, 70)}-${Date.now().toString(36).slice(-4)}`;
      }
      const parseBlocks = (raw: string) =>
        raw
          .split(/[,\n]/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 40);

      await adminSaveSociety(
        {
          id,
          name: name.trim(),
          city: city.trim(),
          logoUrl: logoUrl.trim(),
          description: description.trim(),
          isComingSoon,
          approvalAuthority,
          nocNumber: existing?.nocNumber || '',
          transferOffice: transferOffice.trim(),
          helpline: existing?.helpline || '',
          developedBlocks: parseBlocks(devBlocksText),
          underDevelopedBlocks: parseBlocks(underDevBlocksText),
          predefinedSizes: parsedSizes,
          allowSellFlow,
          allowRentFlow,
          allowUnderDeveloped,
          allowPlotNumber,
          agentName: agentName.trim(),
          agentPhone: agentPhone.trim(),
          agentDesignation: agentDesignation.trim(),
          liveCount: existing?.liveCount || 0,
        },
        !existing
      );
      await onSaved();
    } catch (error) {
      setErr(formatAppError(error, 'Failed to save housing society.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col"
      >
        <div className="px-6 py-4 bg-[#1F3B08] text-white flex items-center justify-between">
          <h3 className="text-base font-bold">
            {existing ? `Edit Society: ${existing.name}` : 'Add New Housing Society'}
          </h3>
          <button type="button" onClick={onClose} className="p-1 text-white/80 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          {!isAdminFirebase && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <span>Link your Google Admin session ({OFFICIAL_ADMIN_EMAIL}) to save Housing Societies.</span>
              <button
                type="button"
                onClick={() => void onLinkGoogle()}
                className="px-3 py-1.5 rounded-lg bg-[#1F3B08] text-white font-bold"
              >
                Link Google
              </button>
            </div>
          )}

          {err && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700">{err}</div>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Society Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Etihad Town Phase 2"
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">City</label>
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Approval Authority</label>
              <select
                value={approvalAuthority}
                onChange={(e) => setApprovalAuthority(e.target.value as ApprovalAuthority)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              >
                {APPROVAL_AUTHORITIES.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">
                Site Office Address <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={transferOffice}
                onChange={(e) => setTransferOffice(e.target.value)}
                placeholder="e.g. Main Raiwind Road Site Office, Lahore"
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              />
            </div>
          </div>

          {/* Official Housing Society Logo */}
          <div className="p-3.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 flex flex-col sm:flex-row sm:items-center gap-3.5">
            <SocietyLogo
              societyId={existing?.id || sanitizeId(name)}
              societyName={name || 'Housing Society'}
              logoUrl={logoUrl}
              size="xl"
            />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="font-semibold text-[#111111]">
                Official Housing Society Logo
              </div>
              <p className="text-[11px] text-[#5A6558]">
                Upload the society&apos;s official logo (PNG/JPG/SVG) or paste an HTTPS image link. Shown next to the society name across the entire website.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#1F3B08]/25 text-[#1F3B08] font-semibold hover:bg-[#E7EFE2] cursor-pointer">
                  <ImagePlus className="w-3.5 h-3.5" />
                  {uploadingLogo ? 'Processing...' : 'Upload Logo'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    disabled={uploadingLogo}
                    onChange={(e) => void handleLogoFileChange(e)}
                    className="hidden"
                  />
                </label>
                {logoUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoUrl('')}
                    className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-white text-red-700 font-semibold hover:bg-red-50 cursor-pointer"
                  >
                    Use Default Official Logo
                  </button>
                )}
              </div>
              <input
                type="url"
                value={logoUrl.startsWith('data:') ? '' : logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder={
                  logoUrl.startsWith('data:')
                    ? 'Custom logo uploaded (paste HTTPS URL to replace)'
                    : 'Or paste official HTTPS logo URL (optional)'
                }
                className="w-full px-3 py-1.5 rounded-lg border border-[#1F3B08]/20 bg-white text-[11px]"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1">Society Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Developed Blocks (comma-separated)</label>
              <textarea
                rows={2}
                value={devBlocksText}
                onChange={(e) => setDevBlocksText(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Under-Developed Blocks (comma-separated)</label>
              <textarea
                rows={2}
                value={underDevBlocksText}
                onChange={(e) => setUnderDevBlocksText(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              />
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="font-semibold text-[#111111]">
                Predefined Plot / Property Sizes (comma-separated) <span className="text-red-600">*</span>
              </label>
              <span className="text-[11px] text-[#5A6558]">
                &quot;OTHERS&quot; is automatically added last for custom sizes
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {COMMON_PAKISTAN_SIZES.map((sz) => {
                const selected = activeSizeList.includes(sz);
                return (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => toggleQuickSize(sz)}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#1F3B08] text-white border-[#1F3B08]'
                        : 'bg-white text-[#1F3B08] border-[#1F3B08]/20 hover:border-[#6BB11E]'
                    }`}
                  >
                    {selected ? `✓ ${sz}` : `+ ${sz}`}
                  </button>
                );
              })}
            </div>
            <textarea
              rows={2}
              required
              value={predefinedSizesText}
              onChange={(e) => setPredefinedSizesText(e.target.value)}
              placeholder="e.g. 3 Marla, 5 Marla, 7 Marla, 10 Marla, 1 Kanal, 2 Kanal"
              className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white"
            />
          </div>

          {/* Assigned Society Agent */}
          <div className="p-3 rounded-xl bg-[#F5F7F4] grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold mb-1">Assigned Agent Name</label>
              <input
                type="text"
                required
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-[#1F3B08]/20 bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Agent Designation</label>
              <input
                type="text"
                required
                value={agentDesignation}
                onChange={(e) => setAgentDesignation(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-[#1F3B08]/20 bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Agent Phone</label>
              <input
                type="text"
                required
                value={agentPhone}
                onChange={(e) => setAgentPhone(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded border border-[#1F3B08]/20 bg-white font-mono"
              />
            </div>
          </div>

          {/* SELL Button Flow Toggles & Coming Soon */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
            {[
              {label: 'Coming Soon (Lock SELL)', val: isComingSoon, set: setIsComingSoon},
              {label: 'Allow SELL Flow', val: allowSellFlow, set: setAllowSellFlow},
              {label: 'Allow RENT Flow', val: allowRentFlow, set: setAllowRentFlow},
              {label: 'Allow Under-Dev', val: allowUnderDeveloped, set: setAllowUnderDeveloped},
              {label: 'Show Plot/Unit Number', val: allowPlotNumber, set: setAllowPlotNumber},
            ].map((tog) => (
              <label
                key={tog.label}
                className="flex items-center gap-2 p-2 rounded-lg border border-[#1F3B08]/15 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={tog.val}
                  onChange={(e) => tog.set(e.target.checked)}
                  className="accent-[#1F3B08]"
                />
                <span className="font-medium text-[#111111]">{tog.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="px-6 py-4 bg-[#F5F7F4] border-t border-[#1F3B08]/12 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border text-xs font-semibold">
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A] disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Housing Society'}
          </button>
        </div>
      </form>
    </div>
  );
};
