import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  BarChart3,
  Bell,
  Building2,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Eye,
  ImagePlus,
  LogOut,
  MapPin,
  MousePointerClick,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
  TrendingUp,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {useAuth} from '../contexts/AuthContext';
import {
  buildGoogleMapsUrl,
  extractYouTubeVideoId,
  formatAppError,
  formatCompactPkr,
  formatPkrPrice,
  normalizeYouTubeUrl,
  parseCoordsFromMapsUrl,
  uploadCompressedPhoto,
  uploadSocietyLogo,
} from '../lib/formatters';
import {SocietyLogo} from './SocietyLogo';
import {
  ApprovalAuthority,
  AreaStatus,
  BuyerLead,
  DEFAULT_PREDEFINED_SIZES,
  HousingSociety,
  InterestClickEvent,
  LeadStatus,
  ListingPurpose,
  ListingStatus,
  PropertyCategory,
  PropertyListing,
  PropertyType,
  RejectionTag,
  SocietyAnalytics,
  SocietyInterestSummary,
  VALIDATION_LIMITS,
} from '../types/realestate';

type ManagerTab = 'analytics' | 'leads' | 'audits' | 'listings' | 'society';
type AuditFilterTab = 'PENDING' | 'DISAPPROVED' | 'APPROVED' | 'ALL';

const LEAD_STAGES: LeadStatus[] = [
  'NEW',
  'CONTACTED',
  'VIEWING_SCHEDULED',
  'DEAL_IN_PROGRESS',
  'CLOSED',
];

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

async function parseApiJson(res: Response): Promise<Record<string, unknown> | null> {
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return null;
  return (await res.json()) as Record<string, unknown>;
}

interface ManagerDashboardProps {
  fallbackSocieties: HousingSociety[];
  onCloseManager: () => void;
  onRefreshPublic: () => Promise<void>;
}

export const ManagerDashboard: React.FC<ManagerDashboardProps> = ({
  fallbackSocieties,
  onCloseManager,
  onRefreshPublic,
}) => {
  const {activeManager, getIdToken, clearManagerSession} = useAuth();
  const [activeTab, setActiveTab] = useState<ManagerTab>('analytics');
  const [society, setSociety] = useState<HousingSociety | null>(null);
  const [listings, setListings] = useState<PropertyListing[]>([]);
  const [analytics, setAnalytics] = useState<SocietyAnalytics | null>(null);
  const [leads, setLeads] = useState<BuyerLead[]>([]);
  const [recentClicks, setRecentClicks] = useState<InterestClickEvent[]>([]);
  const [interestSummary, setInterestSummary] = useState<SocietyInterestSummary | null>(null);
  const [leadStageFilter, setLeadStageFilter] = useState<'ALL' | LeadStatus>('ALL');
  const [leadNotesDraft, setLeadNotesDraft] = useState<Record<string, string>>({});
  const [leadValueDraft, setLeadValueDraft] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [revokedMsg, setRevokedMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Audit queue states
  const [auditFilter, setAuditFilter] = useState<AuditFilterTab>('PENDING');
  const [auditSearch, setAuditSearch] = useState('');
  const [inspectListing, setInspectListing] = useState<PropertyListing | null>(null);
  const [disapproveTarget, setDisapproveTarget] = useState<PropertyListing | null>(null);
  const [selectedTags, setSelectedTags] = useState<RejectionTag[]>([]);
  const [rejectionReason, setRejectionReason] = useState('');

  // Listing CRUD states
  const [invSearch, setInvSearch] = useState('');
  const [invStatus, setInvStatus] = useState<'ALL' | ListingStatus>('ALL');
  const [creatingListing, setCreatingListing] = useState(false);
  const [editingListing, setEditingListing] = useState<PropertyListing | null>(null);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const token = await getIdToken();
    return {
      'Content-Type': 'application/json',
      ...(token ? {Authorization: `Bearer ${token}`} : {}),
    };
  }, [getIdToken]);

  const handleAuthFailure = useCallback((status: number, message?: string) => {
    if (status === 401 || status === 403) {
      setRevokedMsg(
        message || 'Your manager access has expired or been revoked by the Master Admin.'
      );
      return true;
    }
    return false;
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!activeManager) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/manager/workspace', {headers});
      const data = await parseApiJson(res);
      if (!res.ok) {
        if (!handleAuthFailure(res.status, String(data?.error || ''))) {
          setErrorMsg(String(data?.error || 'Could not load society workspace.'));
        }
        return;
      }
      const serverSociety = data?.society as HousingSociety | null;
      const fallback =
        fallbackSocieties.find((s) => s.id === activeManager.societyId) || null;
      setSociety(serverSociety || fallback);
      setListings(Array.isArray(data?.listings) ? (data.listings as PropertyListing[]) : []);
      setAnalytics((data?.analytics as SocietyAnalytics) || null);
      setLeads(Array.isArray(data?.leads) ? (data.leads as BuyerLead[]) : []);
      setRecentClicks(
        Array.isArray(data?.recentInterestClicks)
          ? (data.recentInterestClicks as InterestClickEvent[])
          : []
      );
      setInterestSummary((data?.interestSummary as SocietyInterestSummary) || null);
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Failed to connect to society workspace.'));
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders, activeManager, fallbackSocieties, handleAuthFailure]);

  const refreshLeads = useCallback(async () => {
    if (!activeManager) return;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/manager/leads', {headers});
      const data = await parseApiJson(res);
      if (res.ok && data) {
        setLeads(Array.isArray(data.leads) ? (data.leads as BuyerLead[]) : []);
        setRecentClicks(
          Array.isArray(data.recentInterestClicks)
            ? (data.recentInterestClicks as InterestClickEvent[])
            : []
        );
        if (data.interestSummary) {
          setInterestSummary(data.interestSummary as SocietyInterestSummary);
        }
      }
    } catch {
      // silent background refresh
    }
  }, [activeManager, getAuthHeaders]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Lightweight live notification poll every 25 seconds
  useEffect(() => {
    if (!activeManager) return;
    const id = window.setInterval(() => {
      void refreshLeads();
    }, 25_000);
    return () => window.clearInterval(id);
  }, [activeManager, refreshLeads]);

  const handleMarkNotificationsRead = async () => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/manager/notifications/mark-read', {
        method: 'POST',
        headers,
      });
      const data = await parseApiJson(res);
      if (res.ok && data?.interestSummary) {
        setInterestSummary(data.interestSummary as SocietyInterestSummary);
        setLeads((prev) => prev.map((l) => ({...l, managerRead: true})));
        setRecentClicks((prev) => prev.map((c) => ({...c, isReadByManager: true})));
        setBannerMsg('All buyer interest notifications marked as read.');
      }
    } catch {
      // ignore
    }
  };

  const handleUpdateLead = async (lead: BuyerLead, nextStatus: LeadStatus) => {
    setErrorMsg('');
    const notes = leadNotesDraft[lead.id] ?? lead.adminNotes;
    const rawVal = leadValueDraft[lead.id];
    const parsedVal =
      rawVal !== undefined && rawVal.trim() !== '' ? Number(rawVal) : lead.closedDealValuePkr;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/manager/leads/${encodeURIComponent(lead.id)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          status: nextStatus,
          adminNotes: notes,
          ...(parsedVal !== undefined && Number.isFinite(parsedVal) && parsedVal >= 0
            ? {closedDealValuePkr: parsedVal}
            : {}),
        }),
      });
      const data = await parseApiJson(res);
      if (!res.ok || !data?.lead) {
        if (!handleAuthFailure(res.status, String(data?.error || ''))) {
          setErrorMsg(String(data?.error || 'Could not update buyer lead.'));
        }
        return;
      }
      const updated = data.lead as BuyerLead;
      setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      if (data.interestSummary) {
        setInterestSummary(data.interestSummary as SocietyInterestSummary);
      }
      setBannerMsg(
        nextStatus === 'CLOSED'
          ? `Deal marked CLOSED for ${lead.listingSummary} — credited to your performance report.`
          : `Updated lead "${lead.buyerName}" to ${nextStatus}.`
      );
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Failed to update lead status.'));
    }
  };

  const handleModerate = async (
    listing: PropertyListing,
    status: ListingStatus,
    tags: RejectionTag[] = [],
    reason = ''
  ) => {
    setErrorMsg('');
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/manager/listings/${encodeURIComponent(listing.id)}/moderate`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            status,
            rejectionTags: tags,
            rejectionReason: reason,
          }),
        }
      );
      const data = await parseApiJson(res);
      if (!res.ok) {
        if (!handleAuthFailure(res.status, String(data?.error || ''))) {
          setErrorMsg(String(data?.error || 'Moderation action failed.'));
        }
        return;
      }
      const updated = data?.listing as PropertyListing;
      setListings((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      if (data?.analytics) setAnalytics(data.analytics as SocietyAnalytics);
      setInspectListing(null);
      setDisapproveTarget(null);
      setSelectedTags([]);
      setRejectionReason('');
      setBannerMsg(
        status === 'APPROVED'
          ? `Approved & published live: ${listing.sizeLabel} ${listing.propertyType} (${listing.blockName}).`
          : status === 'DISAPPROVED'
          ? `Listing marked DISAPPROVED with audit notes.`
          : `Listing moved back to PENDING review.`
      );
      await onRefreshPublic();
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Moderation request failed.'));
    }
  };

  const handleDeleteListing = async (listing: PropertyListing) => {
    setErrorMsg('');
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/manager/listings/${encodeURIComponent(listing.id)}`, {
        method: 'DELETE',
        headers,
      });
      const data = await parseApiJson(res);
      if (!res.ok) {
        if (!handleAuthFailure(res.status, String(data?.error || ''))) {
          setErrorMsg(String(data?.error || 'Delete failed.'));
        }
        return;
      }
      setListings((prev) => prev.filter((l) => l.id !== listing.id));
      if (data?.analytics) setAnalytics(data.analytics as SocietyAnalytics);
      setBannerMsg(`Removed listing ${listing.sizeLabel} ${listing.propertyType} from ${listing.societyName}.`);
      await onRefreshPublic();
    } catch (err) {
      setErrorMsg(formatAppError(err, 'Failed to remove listing.'));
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
        l.blockName.toLowerCase().includes(q) ||
        l.sizeLabel.toLowerCase().includes(q) ||
        l.propertyType.toLowerCase().includes(q) ||
        l.plotNumber.toLowerCase().includes(q)
      );
    });
  }, [listings, auditFilter, auditSearch]);

  const filteredListings = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return listings.filter((l) => {
      if (invStatus !== 'ALL' && l.status !== invStatus) return false;
      if (!q) return true;
      return (
        l.blockName.toLowerCase().includes(q) ||
        l.plotNumber.toLowerCase().includes(q) ||
        l.sizeLabel.toLowerCase().includes(q) ||
        l.propertyType.toLowerCase().includes(q)
      );
    });
  }, [listings, invSearch, invStatus]);

  const filteredLeads = useMemo(() => {
    if (leadStageFilter === 'ALL') return leads;
    return leads.filter((l) => l.status === leadStageFilter);
  }, [leads, leadStageFilter]);

  const unreadLeadsCount = useMemo(
    () => leads.filter((l) => !l.managerRead && l.status === 'NEW').length,
    [leads]
  );
  const unreadClicksCount = interestSummary?.unreadClicks ?? 0;
  const totalUnreadAlerts = unreadLeadsCount + unreadClicksCount;

  if (revokedMsg) {
    return (
      <div className="min-h-screen bg-[#F5F7F4] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-red-200 shadow-lg p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-red-100 text-red-700 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-extrabold text-[#111111]">Manager Session Ended</h2>
          <p className="text-xs text-[#5A6558] leading-relaxed">{revokedMsg}</p>
          <button
            type="button"
            onClick={() => {
              clearManagerSession();
              onCloseManager();
            }}
            className="w-full py-2.5 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A] cursor-pointer"
          >
            Return to Marketplace
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F7F4]">
      {/* Top Bar */}
      <div className="bg-[#0F3A1A] text-white border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <SocietyLogo
                societyId={society?.id || activeManager?.societyId}
                societyName={society?.name || activeManager?.societyName || 'Housing Society'}
                logoUrl={society?.logoUrl}
                size="md"
              />
              <div>
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight">
                  {society?.name || activeManager?.societyName} — Manager Workspace
                </h1>
                <p className="text-xs text-white/75">
                  {activeManager?.fullName} ({activeManager?.email}) · Scoped Exclusively to Assigned Society
                </p>
              </div>
            </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCloseManager}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer"
            >
              View Live Site
            </button>
            <button
              type="button"
              onClick={() => {
                clearManagerSession();
                onCloseManager();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600/80 hover:bg-red-600 text-white text-xs font-semibold cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto pb-0">
          {(
            [
              {id: 'analytics', label: 'Analytics & Overview', icon: BarChart3, badge: 0},
              {
                id: 'leads',
                label: `Buyer Interest & Leads (${leads.length})`,
                icon: Users,
                badge: totalUnreadAlerts,
              },
              {
                id: 'audits',
                label: `Approve / Disapprove (${analytics?.pending ?? listings.filter((l) => l.status === 'PENDING').length})`,
                icon: ClipboardCheck,
                badge: 0,
              },
              {id: 'listings', label: `Society Real Estate (${listings.length})`, icon: Building2, badge: 0},
              {id: 'society', label: 'Manage Society Page', icon: Settings2, badge: 0},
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
                <span>{t.label}</span>
                {t.badge > 0 && (
                  <span className="ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-[#0F3A1A] text-[10px] font-extrabold animate-pulse">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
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

        {!loading && totalUnreadAlerts > 0 && (
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-950">
              <Bell className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 animate-pulse" />
              <div>
                <strong>New Buyer Interest in {society?.name || activeManager?.societyName}:</strong>{' '}
                {unreadLeadsCount} new inquiry lead(s) and {unreadClicksCount} new Interested click(s) waiting for your review.
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('leads')}
                className="px-3.5 py-1.5 rounded-lg bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A] cursor-pointer"
              >
                View Buyer Interest
              </button>
              <button
                type="button"
                onClick={() => void handleMarkNotificationsRead()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-950 text-xs font-semibold hover:bg-amber-100 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark Read
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="py-16 text-center text-sm text-[#5A6558]">
            Loading {activeManager?.societyName} workspace...
          </div>
        ) : (
          <>
            {/* 1. ANALYTICS & OVERVIEW */}
            {activeTab === 'analytics' && analytics && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {[
                    {label: 'Total Society Listings', value: String(analytics.total)},
                    {label: 'Approved & Live', value: String(analytics.approved)},
                    {label: 'Pending Approval', value: String(analytics.pending)},
                    {label: 'Disapproved', value: String(analytics.disapproved)},
                    {label: 'Interested Clicks', value: String(interestSummary?.totalClicks ?? 0)},
                    {label: 'Buyer Leads Received', value: String(interestSummary?.totalLeads ?? leads.length)},
                    {label: 'Deals Closed', value: String(interestSummary?.closedDeals ?? 0)},
                    {
                      label: 'Closed Deal Volume',
                      value: interestSummary?.closedValuePkr
                        ? formatCompactPkr(interestSummary.closedValuePkr)
                        : '—',
                    },
                    {label: 'Total Sell Inventory', value: formatCompactPkr(analytics.totalSellValuePkr)},
                    {label: 'Avg. Sell Price', value: analytics.avgSellPricePkr ? formatCompactPkr(analytics.avgSellPricePkr) : '—'},
                    {label: 'Avg. Monthly Rent', value: analytics.avgMonthlyRentPkr ? formatCompactPkr(analytics.avgMonthlyRentPkr) : '—'},
                    {label: 'Lead Conversion Rate', value: `${interestSummary?.conversionRate ?? 0}%`},
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="bg-white rounded-2xl border border-[#1F3B08]/12 p-4"
                    >
                      <div className="text-xs font-medium text-[#5A6558]">{kpi.label}</div>
                      <div className="mt-1 text-2xl font-extrabold text-[#1F3B08] tabular-nums">
                        {kpi.value}
                      </div>
                    </div>
                  ))}
                </div>

                {interestSummary && (
                  <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#111111] flex items-center gap-1.5">
                        <TrendingUp className="w-4 h-4 text-[#6BB11E]" />
                        Monthly Buyer Interest &amp; Deals ({new Date().getFullYear()})
                      </h3>
                      <span className="text-[11px] font-semibold text-[#5A6558]">
                        This Month: {interestSummary.monthlyClicks} clicks · {interestSummary.monthlyLeads} leads · {interestSummary.monthlyClosedDeals} closed
                      </span>
                    </div>
                    <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5 items-end h-28 pt-2">
                      {interestSummary.monthlySeries.map((b) => {
                        const maxVal = Math.max(
                          1,
                          ...interestSummary.monthlySeries.map((x) => x.leads + x.interestClicks)
                        );
                        const total = b.leads + b.interestClicks;
                        const pct = total > 0 ? Math.max(12, Math.round((total / maxVal) * 100)) : 6;
                        return (
                          <div key={b.key} className="flex flex-col items-center gap-1 h-full justify-end">
                            <span className="text-[9px] font-mono font-bold text-[#1F3B08]">
                              {total > 0 ? total : ''}
                            </span>
                            <div
                              title={`${b.label}: ${b.interestClicks} clicks, ${b.leads} leads, ${b.closedDeals} closed`}
                              className={`w-full rounded-t ${
                                b.closedDeals > 0
                                  ? 'bg-[#1F3B08]'
                                  : total > 0
                                  ? 'bg-[#6BB11E]'
                                  : 'bg-[#E6ECE3]'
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
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <BreakdownCard title="Listings by Block" data={analytics.byBlock} total={analytics.total} />
                  <BreakdownCard title="Listings by Plot Size" data={analytics.bySize} total={analytics.total} />
                  <BreakdownCard title="Listings by Property Type" data={analytics.byType} total={analytics.total} />
                </div>

                <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#111111]">
                      Quick Actions for {society?.name || activeManager?.societyName}
                    </h2>
                    <p className="text-xs text-[#5A6558]">
                      Sell: {analytics.sellCount} · Rent: {analytics.rentCount} · Residential: {analytics.residentialCount} · Commercial: {analytics.commercialCount}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('leads')}
                      className="px-4 py-2 rounded-xl bg-[#6BB11E] text-[#0F3A1A] text-xs font-extrabold hover:bg-[#5ea116] cursor-pointer"
                    >
                      Open Buyer Interest ({leads.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('audits')}
                      className="px-4 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A] cursor-pointer"
                    >
                      Review Pending Queue ({analytics.pending})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('listings');
                        setCreatingListing(true);
                      }}
                      className="px-4 py-2 rounded-xl border border-[#1F3B08] text-[#1F3B08] text-xs font-bold hover:bg-[#F5F7F4] cursor-pointer"
                    >
                      + Add Property
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('society')}
                      className="px-4 py-2 rounded-xl border border-[#1F3B08]/25 text-[#111111] text-xs font-semibold hover:bg-[#F5F7F4] cursor-pointer"
                    >
                      Edit Society Page
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 1B. DEDICATED SOCIETY BUYER INTEREST & LEADS NOTIFICATIONS */}
            {activeTab === 'leads' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                  {[
                    {label: 'Total Interest Clicks', value: String(interestSummary?.totalClicks ?? 0)},
                    {label: 'Submitted Leads', value: String(interestSummary?.totalLeads ?? leads.length)},
                    {label: 'This Month Leads', value: String(interestSummary?.monthlyLeads ?? 0)},
                    {label: 'This Year Leads', value: String(interestSummary?.yearlyLeads ?? 0)},
                    {label: 'Deals Closed', value: String(interestSummary?.closedDeals ?? 0)},
                  ].map((k) => (
                    <div key={k.label} className="bg-white rounded-2xl border border-[#1F3B08]/12 p-3.5">
                      <div className="text-[11px] font-medium text-[#5A6558]">{k.label}</div>
                      <div className="mt-1 text-xl font-extrabold text-[#1F3B08] tabular-nums">{k.value}</div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  {/* Leads CRM (Left 2 columns) */}
                  <div className="lg:col-span-2 bg-white rounded-2xl border border-[#1F3B08]/12 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-bold text-[#111111]">
                          {society?.name || activeManager?.societyName} — Escrow Buyer Leads
                        </h2>
                        <p className="text-[11px] text-[#5A6558]">
                          Strictly isolated to your assigned housing society. Mark deals <strong>CLOSED</strong> to record your monthly &amp; yearly performance.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void refreshLeads()}
                          className="p-2 rounded-lg border border-[#1F3B08]/15 bg-[#F5F7F4] hover:bg-[#EAF4DC] text-[#1F3B08] cursor-pointer"
                          title="Refresh notifications"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                        <select
                          value={leadStageFilter}
                          onChange={(e) => setLeadStageFilter(e.target.value as 'ALL' | LeadStatus)}
                          className="px-3 py-1.5 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-semibold"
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
                      <div className="py-10 text-center text-xs text-[#5A6558] border border-dashed border-[#1F3B08]/15 rounded-xl">
                        No buyer interest leads in this stage yet for {society?.name || activeManager?.societyName}.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {filteredLeads.map((lead) => (
                          <div
                            key={lead.id}
                            className={`p-4 rounded-xl border space-y-3 text-xs ${
                              !lead.managerRead && lead.status === 'NEW'
                                ? 'bg-amber-50/70 border-amber-300'
                                : 'bg-[#F5F7F4]/60 border-[#1F3B08]/15'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  {!lead.managerRead && lead.status === 'NEW' && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-400 text-[#0F3A1A] text-[10px] font-extrabold">
                                      NEW
                                    </span>
                                  )}
                                  <span className="font-bold text-[#1F3B08]">{lead.listingSummary}</span>
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5A6558]">
                                  <span>
                                    Buyer: <strong className="text-[#111111]">{lead.buyerName}</strong>
                                  </span>
                                  {lead.buyerPhone && (
                                    <span className="inline-flex items-center gap-1 font-mono text-[#1F3B08] font-semibold">
                                      <Phone className="w-3 h-3" />
                                      {lead.buyerPhone}
                                    </span>
                                  )}
                                  <span>
                                    {typeof lead.createdAt === 'string'
                                      ? new Date(lead.createdAt).toLocaleString()
                                      : ''}
                                  </span>
                                </div>
                              </div>
                              <select
                                value={lead.status}
                                onChange={(e) => void handleUpdateLead(lead, e.target.value as LeadStatus)}
                                className="px-2.5 py-1.5 rounded-lg bg-white border border-[#1F3B08]/25 text-xs font-bold text-[#1F3B08]"
                              >
                                {LEAD_STAGES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            </div>

                            {lead.message && (
                              <p className="text-xs text-[#111111] bg-white p-2.5 rounded-lg border border-[#1F3B08]/10">
                                “{lead.message}”
                              </p>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <input
                                type="number"
                                min={0}
                                value={
                                  leadValueDraft[lead.id] ??
                                  (lead.closedDealValuePkr ? String(lead.closedDealValuePkr) : lead.pricePkr ? String(lead.pricePkr) : '')
                                }
                                onChange={(e) =>
                                  setLeadValueDraft((prev) => ({...prev, [lead.id]: e.target.value}))
                                }
                                placeholder="Deal Value (PKR)"
                                className="px-3 py-2 rounded-lg bg-white border border-[#1F3B08]/15 text-xs font-mono"
                              />
                              <input
                                type="text"
                                value={leadNotesDraft[lead.id] ?? lead.adminNotes}
                                onChange={(e) =>
                                  setLeadNotesDraft((prev) => ({...prev, [lead.id]: e.target.value}))
                                }
                                placeholder="Follow-up / viewing / token notes..."
                                className="px-3 py-2 rounded-lg bg-white border border-[#1F3B08]/15 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => void handleUpdateLead(lead, lead.status)}
                                className="px-3 py-2 rounded-lg bg-[#1F3B08] hover:bg-[#0F3A1A] text-white text-xs font-bold cursor-pointer"
                              >
                                Save Progress
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Right Column: Live "Interested" Click Notifications Feed */}
                  <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 space-y-3 h-fit">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#111111] flex items-center gap-1.5">
                        <MousePointerClick className="w-4 h-4 text-[#6BB11E]" />
                        Interested Click Feed
                      </h3>
                      <span className="text-[11px] font-mono font-bold text-[#1F3B08]">
                        {interestSummary?.totalClicks ?? 0} total
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5A6558]">
                      Real-time notifications whenever visitors click <strong>Interested</strong> on properties in {society?.name || activeManager?.societyName}.
                    </p>
                    {recentClicks.length === 0 ? (
                      <div className="py-6 text-center text-xs text-[#5A6558] border border-dashed border-[#1F3B08]/15 rounded-xl">
                        No clicks recorded yet.
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                        {recentClicks.map((clk) => (
                          <div
                            key={clk.id}
                            className={`p-2.5 rounded-xl border text-[11px] space-y-0.5 ${
                              !clk.isReadByManager
                                ? 'bg-amber-50 border-amber-300'
                                : 'bg-[#F5F7F4] border-[#1F3B08]/10'
                            }`}
                          >
                            <div className="font-bold text-[#111111] flex items-center justify-between gap-1">
                              <span className="truncate">{clk.userName || 'Marketplace Visitor'}</span>
                              {!clk.isReadByManager && (
                                <span className="text-[9px] font-extrabold px-1 py-0.5 rounded bg-amber-400 text-[#0F3A1A]">
                                  NEW
                                </span>
                              )}
                            </div>
                            <div className="text-[#1F3B08] font-medium truncate">{clk.listingSummary}</div>
                            <div className="text-[10px] text-[#5A6558]">
                              {new Date(clk.createdAt).toLocaleString()}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {totalUnreadAlerts > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleMarkNotificationsRead()}
                        className="w-full py-2 rounded-lg bg-[#F5F7F4] hover:bg-[#EAF4DC] border border-[#1F3B08]/15 text-xs font-bold text-[#1F3B08] cursor-pointer"
                      >
                        Mark All Notifications Read
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 2. APPROVE / DISAPPROVE QUEUE */}
            {activeTab === 'audits' && (
              <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F5F7F4] rounded-xl border border-[#1F3B08]/10">
                    {(
                      [
                        {id: 'PENDING', label: 'Pending Review'},
                        {id: 'DISAPPROVED', label: 'Disapproved'},
                        {id: 'APPROVED', label: 'Approved Live'},
                        {id: 'ALL', label: 'All'},
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setAuditFilter(t.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          auditFilter === t.id
                            ? 'bg-[#1F3B08] text-white'
                            : 'text-[#5A6558] hover:text-[#111111]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-[#5A6558] absolute left-3 top-2.5" />
                    <input
                      type="search"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Search block, size, plot..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs"
                    />
                  </div>
                </div>

                {filteredAudits.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#5A6558]">
                    No listings in this queue for {society?.name || activeManager?.societyName}.
                  </div>
                ) : (
                  <div className="divide-y divide-[#1F3B08]/10">
                    {filteredAudits.map((item) => (
                      <div
                        key={item.id}
                        className="py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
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
                            <span className="font-semibold text-[#111111]">
                              {item.blockName} · {item.sizeLabel} {item.propertyType}
                            </span>
                            <span className="text-[#5A6558]">
                              ({item.purpose} · {item.areaStatus})
                            </span>
                          </div>
                          <div className="text-sm font-bold text-[#1F3B08] tabular-nums">
                            {formatPkrPrice(item.pricePkr, item.purpose)}
                          </div>
                          {item.status === 'DISAPPROVED' && item.rejectionReason && (
                            <div className="text-[11px] text-red-700">
                              {item.rejectionTags.length > 0 ? `${item.rejectionTags.join(', ')} — ` : ''}
                              {item.rejectionReason}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setInspectListing(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#1F3B08]/20 text-xs font-semibold hover:bg-[#F5F7F4] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Inspect
                          </button>
                          {!item.isApproved ? (
                            <button
                              type="button"
                              onClick={() => void handleModerate(item, 'APPROVED')}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1F3B08] text-white text-xs font-semibold hover:bg-[#0F3A1A] cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#6BB11E]" />
                              Approve
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleModerate(item, 'PENDING')}
                              className="px-3 py-1.5 rounded-lg border border-amber-400 text-amber-900 text-xs font-semibold hover:bg-amber-50 cursor-pointer"
                            >
                              Delist
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDisapproveTarget(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-50 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Disapprove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 3. SOCIETY REAL ESTATE CRUD */}
            {activeTab === 'listings' && (
              <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex flex-wrap gap-2 flex-1">
                    <input
                      type="search"
                      value={invSearch}
                      onChange={(e) => setInvSearch(e.target.value)}
                      placeholder="Search block, plot, size..."
                      className="flex-1 min-w-[180px] px-3 py-2 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs"
                    />
                    <select
                      value={invStatus}
                      onChange={(e) => setInvStatus(e.target.value as 'ALL' | ListingStatus)}
                      className="px-3 py-2 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-semibold"
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="APPROVED">Approved Live</option>
                      <option value="PENDING">Pending Review</option>
                      <option value="DISAPPROVED">Disapproved</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCreatingListing(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A] cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add Property in {society?.name || activeManager?.societyName}
                  </button>
                </div>

                {filteredListings.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#5A6558]">
                    No properties found. Click <strong>+ Add Property</strong> to publish one.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#1F3B08]/12 text-[#5A6558]">
                          <th className="py-2.5 pr-3 font-semibold">Property</th>
                          <th className="py-2.5 pr-3 font-semibold">Block / Plot</th>
                          <th className="py-2.5 pr-3 font-semibold">Status</th>
                          <th className="py-2.5 pr-3 font-semibold text-center">Interest</th>
                          <th className="py-2.5 pr-3 font-semibold text-right">PKR Price</th>
                          <th className="py-2.5 pl-3 font-semibold text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1F3B08]/8">
                        {filteredListings.map((item) => (
                          <tr key={item.id} className="hover:bg-[#F5F7F4]/60">
                            <td className="py-3 pr-3 font-semibold text-[#111111]">
                              {item.sizeLabel} {item.propertyType}
                              <span className="block text-[11px] font-normal text-[#5A6558]">
                                {item.purpose} · {item.areaStatus} · {item.category}
                              </span>
                            </td>
                            <td className="py-3 pr-3">
                              <div className="font-medium text-[#111111]">{item.blockName}</div>
                              {item.plotNumber && (
                                <div className="text-[11px] text-[#5A6558]">Plot {item.plotNumber}</div>
                              )}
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
                            <td className="py-3 pr-3 text-center">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F5F7F4] border border-[#1F3B08]/12 font-mono text-[11px] font-bold text-[#1F3B08]">
                                {interestSummary?.byListingClicks?.[item.id] ?? 0}
                              </span>
                            </td>
                            <td className="py-3 pr-3 text-right font-mono font-bold text-[#1F3B08] tabular-nums">
                              {formatPkrPrice(item.pricePkr, item.purpose)}
                            </td>
                            <td className="py-3 pl-3 text-right whitespace-nowrap space-x-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingListing(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#1F3B08]/20 text-[11px] font-semibold hover:bg-white cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteListing(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-200 text-[11px] font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* 4. MANAGE ASSIGNED SOCIETY PAGE */}
            {activeTab === 'society' && society && (
              <ManagerSocietyEditor
                society={society}
                getAuthHeaders={getAuthHeaders}
                onAuthFailure={handleAuthFailure}
                onSaved={async (updated) => {
                  setSociety(updated);
                  setBannerMsg(`Saved updated society page details for ${updated.name}.`);
                  await onRefreshPublic();
                }}
              />
            )}
          </>
        )}
      </div>

      {/* Inspect Listing Modal */}
      {inspectListing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 bg-[#1F3B08] text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">
                  {inspectListing.sizeLabel} {inspectListing.propertyType} — {inspectListing.blockName}
                </h3>
                <p className="text-xs text-white/75">
                  {inspectListing.purpose} · {inspectListing.areaStatus} ·{' '}
                  {formatPkrPrice(inspectListing.pricePkr, inspectListing.purpose)}
                </p>
              </div>
              <button onClick={() => setInspectListing(null)} className="p-1 text-white/80 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <p className="text-sm text-[#111111] leading-relaxed">{inspectListing.description}</p>
              <a
                href={inspectListing.mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 font-semibold text-[#1F3B08]"
              >
                <MapPin className="w-4 h-4 text-[#6BB11E]" />
                View Pin on Google Maps
              </a>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {inspectListing.photos.map((url, idx) => (
                  <img
                    key={idx}
                    src={url}
                    alt={`Property ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full aspect-[4/3] object-cover rounded-xl border border-[#1F3B08]/15"
                  />
                ))}
              </div>
              {inspectListing.videoUrl && (() => {
                const ytId = extractYouTubeVideoId(inspectListing.videoUrl);
                return ytId ? (
                  <div className="space-y-1.5">
                    <iframe
                      src={`https://www.youtube-nocookie.com/embed/${ytId}?rel=0`}
                      title="Property Walkthrough Video"
                      allowFullScreen
                      className="w-full h-60 rounded-xl border-0 bg-black"
                    />
                    <a
                      href={inspectListing.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#1F3B08] font-semibold hover:underline"
                    >
                      <Play className="w-3.5 h-3.5 text-red-600" />
                      Open on YouTube
                    </a>
                  </div>
                ) : null;
              })()}
            </div>
            <div className="px-6 py-4 bg-[#F5F7F4] border-t border-[#1F3B08]/12 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDisapproveTarget(inspectListing)}
                className="px-4 py-2 rounded-xl border border-red-300 bg-white text-red-700 text-xs font-bold hover:bg-red-50 cursor-pointer"
              >
                Disapprove
              </button>
              <button
                type="button"
                onClick={() => void handleModerate(inspectListing, 'APPROVED')}
                className="px-5 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A] cursor-pointer"
              >
                Approve & Publish Live
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Disapprove Modal */}
      {disapproveTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleModerate(disapproveTarget, 'DISAPPROVED', selectedTags, rejectionReason);
            }}
            className="w-full max-w-md bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-red-700 text-white flex items-center justify-between">
              <span className="text-sm font-bold">Disapprove Listing</span>
              <button type="button" onClick={() => setDisapproveTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="flex flex-wrap gap-1.5">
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
                      className={`px-2 py-1 rounded border text-[10px] font-mono font-semibold cursor-pointer ${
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
              <textarea
                rows={3}
                required
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Reason for disapproval..."
                className="w-full px-3 py-2 rounded-xl border border-[#1F3B08]/20"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDisapproveTarget(null)}
                  className="px-4 py-2 rounded-xl border font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-red-700 text-white font-bold hover:bg-red-800 cursor-pointer"
                >
                  Confirm Disapprove
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Manager Listing Create/Edit Modal */}
      {(creatingListing || editingListing) && society && (
        <ManagerListingModal
          society={society}
          existing={editingListing}
          getAuthHeaders={getAuthHeaders}
          onAuthFailure={handleAuthFailure}
          onClose={() => {
            setCreatingListing(false);
            setEditingListing(null);
          }}
          onSaved={async (saved, nextAnalytics) => {
            setCreatingListing(false);
            setEditingListing(null);
            setListings((prev) => {
              const exists = prev.some((l) => l.id === saved.id);
              return exists ? prev.map((l) => (l.id === saved.id ? saved : l)) : [saved, ...prev];
            });
            if (nextAnalytics) setAnalytics(nextAnalytics);
            setBannerMsg(`Saved property in ${society.name}.`);
            await onRefreshPublic();
          }}
        />
      )}
    </div>
  );
};

const BreakdownCard: React.FC<{title: string; data: Record<string, number>; total: number}> = ({
  title,
  data,
  total,
}) => {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  return (
    <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-4 space-y-3">
      <h3 className="text-xs font-bold text-[#111111]">{title}</h3>
      {entries.length === 0 ? (
        <p className="text-xs text-[#5A6558]">No data yet.</p>
      ) : (
        <div className="space-y-2">
          {entries.slice(0, 6).map(([label, count]) => {
            const pct = total > 0 ? Math.round((count / total) * 100) : 0;
            return (
              <div key={label} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[#111111] truncate pr-2">{label}</span>
                  <span className="font-mono font-bold text-[#1F3B08]">{count}</span>
                </div>
                <div className="h-2 rounded-full bg-[#F5F7F4] overflow-hidden">
                  <div
                    className="h-full bg-[#6BB11E] rounded-full"
                    style={{width: `${Math.max(4, pct)}%`}}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const ManagerSocietyEditor: React.FC<{
  society: HousingSociety;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onAuthFailure: (status: number, message?: string) => boolean;
  onSaved: (updated: HousingSociety) => Promise<void>;
}> = ({society, getAuthHeaders, onAuthFailure, onSaved}) => {
  const [name, setName] = useState(society.name);
  const [city, setCity] = useState(society.city);
  const [logoUrl, setLogoUrl] = useState(society.logoUrl || '');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [description, setDescription] = useState(society.description);
  const [approvalAuthority, setApprovalAuthority] = useState<ApprovalAuthority>(
    society.approvalAuthority
  );
  const [transferOffice, setTransferOffice] = useState(society.transferOffice);
  const [devBlocksText, setDevBlocksText] = useState(society.developedBlocks.join(', '));
  const [underDevBlocksText, setUnderDevBlocksText] = useState(
    society.underDevelopedBlocks.join(', ')
  );
  const [predefinedSizesText, setPredefinedSizesText] = useState(
    (society.predefinedSizes?.length ? society.predefinedSizes : DEFAULT_PREDEFINED_SIZES).join(', ')
  );
  const [agentName, setAgentName] = useState(society.agentName);
  const [agentDesignation, setAgentDesignation] = useState(society.agentDesignation);
  const [agentPhone, setAgentPhone] = useState(society.agentPhone);
  const [isComingSoon, setIsComingSoon] = useState(society.isComingSoon);
  const [allowSellFlow, setAllowSellFlow] = useState(society.allowSellFlow);
  const [allowRentFlow, setAllowRentFlow] = useState(society.allowRentFlow);
  const [allowUnderDeveloped, setAllowUnderDeveloped] = useState(society.allowUnderDeveloped);
  const [allowPlotNumber, setAllowPlotNumber] = useState(society.allowPlotNumber);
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

  const toggleQuickSize = (sz: string) => {
    const cur = parseSizes(predefinedSizesText);
    const next = cur.includes(sz) ? cur.filter((x) => x !== sz) : [...cur, sz];
    setPredefinedSizesText(next.join(', '));
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    setErr('');
    try {
      const uploaded = await uploadSocietyLogo(file, society.id);
      setLogoUrl(uploaded);
    } catch (uploadErr) {
      setErr(uploadErr instanceof Error ? uploadErr.message : 'Failed to process logo image.');
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (name.trim().length < 2 || city.trim().length < 2) {
      setErr('Society name and city must be at least 2 characters.');
      return;
    }
    if (transferOffice.trim().length < 3) {
      setErr('Site Office Address is compulsory.');
      return;
    }
    const parsedSizes = parseSizes(predefinedSizesText);
    if (parsedSizes.length === 0) {
      setErr('Add at least 1 predefined plot size.');
      return;
    }

    const parseBlocks = (raw: string) =>
      raw
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 40);

    setSaving(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/manager/society', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          id: society.id,
          name: name.trim(),
          city: city.trim(),
          logoUrl: logoUrl.trim(),
          description: description.trim(),
          approvalAuthority,
          transferOffice: transferOffice.trim(),
          nocNumber: society.nocNumber || '',
          helpline: society.helpline || '',
          developedBlocks: parseBlocks(devBlocksText),
          underDevelopedBlocks: parseBlocks(underDevBlocksText),
          predefinedSizes: parsedSizes,
          agentName: agentName.trim(),
          agentDesignation: agentDesignation.trim(),
          agentPhone: agentPhone.trim(),
          isComingSoon,
          allowSellFlow,
          allowRentFlow,
          allowUnderDeveloped,
          allowPlotNumber,
          liveCount: society.liveCount || 0,
        }),
      });
      const data = await parseApiJson(res);
      if (!res.ok || !data?.society) {
        if (!onAuthFailure(res.status, String(data?.error || ''))) {
          setErr(String(data?.error || 'Could not update society page.'));
        }
        return;
      }
      await onSaved(data.society as HousingSociety);
    } catch (error) {
      setErr(formatAppError(error, 'Failed to update society page.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="bg-white rounded-2xl border border-[#1F3B08]/12 p-5 sm:p-6 space-y-4 text-xs"
    >
      <div>
        <h2 className="text-base font-bold text-[#111111]">
          Manage Society Page — {society.name}
        </h2>
        <p className="text-xs text-[#5A6558]">
          Update your assigned housing society&apos;s public page details, blocks, predefined plot sizes, site office, and flow options.
        </p>
      </div>

      {err && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700">{err}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block font-semibold mb-1">Society Name</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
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
            className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white"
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
            className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
          />
        </div>
      </div>

      {/* Official Housing Society Logo */}
      <div className="p-3.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 flex flex-col sm:flex-row sm:items-center gap-3.5">
        <SocietyLogo
          societyId={society.id}
          societyName={name || society.name}
          logoUrl={logoUrl}
          size="xl"
        />
        <div className="flex-1 min-w-0 space-y-2">
          <div className="font-semibold text-[#111111]">
            Official Housing Society Logo
          </div>
          <p className="text-[11px] text-[#5A6558]">
            Upload your society&apos;s official logo (PNG/JPG/SVG) or paste an HTTPS image link.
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
          rows={3}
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
            Predefined Plot Sizes (comma-separated) <span className="text-red-600">*</span>
          </label>
          <span className="text-[11px] text-[#5A6558]">
            &quot;OTHERS&quot; is appended automatically for custom sizes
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
                className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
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
          className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white"
        />
      </div>

      <div className="p-3 rounded-xl bg-[#F5F7F4] grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block font-semibold mb-1">Society Contact / Agent Name</label>
          <input
            type="text"
            required
            value={agentName}
            onChange={(e) => setAgentName(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded border border-[#1F3B08]/20 bg-white"
          />
        </div>
        <div>
          <label className="block font-semibold mb-1">Designation</label>
          <input
            type="text"
            required
            value={agentDesignation}
            onChange={(e) => setAgentDesignation(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded border border-[#1F3B08]/20 bg-white"
          />
        </div>
        <div>
          <label className="block font-semibold mb-1">Office Phone</label>
          <input
            type="text"
            required
            value={agentPhone}
            onChange={(e) => setAgentPhone(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded border border-[#1F3B08]/20 bg-white font-mono"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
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

      <div className="flex justify-end pt-2">
        <button
          type="submit"
          disabled={saving}
          className="px-6 py-2.5 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A] disabled:opacity-50 cursor-pointer"
        >
          {saving ? 'Saving Society Page...' : 'Save Society Page Updates'}
        </button>
      </div>
    </form>
  );
};

const ManagerListingModal: React.FC<{
  society: HousingSociety;
  existing: PropertyListing | null;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onAuthFailure: (status: number, message?: string) => boolean;
  onClose: () => void;
  onSaved: (listing: PropertyListing, analytics: SocietyAnalytics | null) => Promise<void>;
}> = ({society, existing, getAuthHeaders, onAuthFailure, onClose, onSaved}) => {
  const [purpose, setPurpose] = useState<ListingPurpose>(existing?.purpose || 'SELL');
  const [areaStatus, setAreaStatus] = useState<AreaStatus>(existing?.areaStatus || 'DEVELOPED');
  const [blockName, setBlockName] = useState(
    existing?.blockName || society.developedBlocks[0] || 'Main Block'
  );
  const [category, setCategory] = useState<PropertyCategory>(existing?.category || 'RESIDENTIAL');
  const [propertyType, setPropertyType] = useState<PropertyType>(existing?.propertyType || 'PLOT');
  const [sizeLabel, setSizeLabel] = useState(
    existing?.sizeLabel || society.predefinedSizes?.[0] || '5 Marla'
  );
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
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const suggestedBlocks =
    areaStatus === 'DEVELOPED'
      ? society.developedBlocks
      : society.underDevelopedBlocks.length > 0
      ? society.underDevelopedBlocks
      : society.developedBlocks;
  const suggestedSizes =
    society.predefinedSizes && society.predefinedSizes.length > 0
      ? society.predefinedSizes
      : DEFAULT_PREDEFINED_SIZES;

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
      setErr(formatAppError(uploadErr, 'Could not process photo.'));
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (sizeLabel.trim().length < 2) {
      setErr('Size must be at least 2 characters.');
      return;
    }
    let normalizedVideoUrl = '';
    if (videoUrl.trim()) {
      const parsedYt = normalizeYouTubeUrl(videoUrl);
      if (!parsedYt) {
        setErr('Enter a valid YouTube link or leave blank.');
        return;
      }
      normalizedVideoUrl = parsedYt;
    }

    setSaving(true);
    try {
      const coords = parseCoordsFromMapsUrl(mapsUrl) || {lat: 31.4697, lng: 74.4094};
      const url = existing
        ? `/api/manager/listings/${encodeURIComponent(existing.id)}`
        : '/api/manager/listings';
      const method = existing ? 'PUT' : 'POST';
      const headers = await getAuthHeaders();
      const res = await fetch(url, {
        method,
        headers,
        body: JSON.stringify({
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
          status,
        }),
      });
      const data = await parseApiJson(res);
      if (!res.ok || !data?.listing) {
        if (!onAuthFailure(res.status, String(data?.error || ''))) {
          setErr(String(data?.error || 'Could not save property.'));
        }
        return;
      }
      await onSaved(
        data.listing as PropertyListing,
        (data.analytics as SocietyAnalytics) || null
      );
    } catch (error) {
      setErr(formatAppError(error, 'Failed to save listing.'));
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
              {existing ? 'Edit Society Property' : `Add Property — ${society.name}`}
            </h3>
            <p className="text-[11px] text-white/75">
              Strictly scoped to {society.name} ({society.city})
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-white/80 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          {err && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700">{err}</div>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Block / Sector</label>
              <input
                type="text"
                required
                value={blockName}
                onChange={(e) => setBlockName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              />
              {suggestedBlocks.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {suggestedBlocks.slice(0, 8).map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setBlockName(b)}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                        blockName === b
                          ? 'bg-[#1F3B08] text-white border-[#1F3B08]'
                          : 'bg-[#F5F7F4] text-[#1F3B08] border-[#1F3B08]/15'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <label className="block font-semibold mb-1">Size</label>
              <input
                type="text"
                required
                value={sizeLabel}
                onChange={(e) => setSizeLabel(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20"
              />
              <div className="mt-1 flex flex-wrap gap-1">
                {suggestedSizes.slice(0, 8).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setSizeLabel(sz)}
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                      sizeLabel === sz
                        ? 'bg-[#1F3B08] text-white border-[#1F3B08]'
                        : 'bg-[#F5F7F4] text-[#1F3B08] border-[#1F3B08]/15'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Purpose</label>
              <select
                value={purpose}
                onChange={(e) => setPurpose(e.target.value as ListingPurpose)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white"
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
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white"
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
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white"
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
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white"
              >
                <option value="PLOT">PLOT</option>
                <option value="HOUSE">HOUSE</option>
                <option value="PLAZA">PLAZA</option>
                <option value="SHOP">SHOP</option>
              </select>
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
              <label className="block font-semibold mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ListingStatus)}
                className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white"
              >
                <option value="APPROVED">APPROVED (Live)</option>
                <option value="PENDING">PENDING</option>
                <option value="DISAPPROVED">DISAPPROVED</option>
              </select>
            </div>
          </div>

          {areaStatus === 'UNDER_DEVELOPED' && purpose === 'SELL' && (
            <div className="grid grid-cols-3 gap-2.5 p-3 rounded-xl bg-[#F5F7F4]">
              <div>
                <label className="block font-semibold mb-1">Land Cost</label>
                <input
                  type="number"
                  min={0}
                  value={landCostPkr}
                  onChange={(e) => setLandCostPkr(e.target.value)}
                  className="w-full px-2 py-1.5 rounded border border-[#1F3B08]/20 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Dev Charges</label>
                <input
                  type="number"
                  min={0}
                  value={devChargesPkr}
                  onChange={(e) => setDevChargesPkr(e.target.value)}
                  className="w-full px-2 py-1.5 rounded border border-[#1F3B08]/20 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Paid Amount</label>
                <input
                  type="number"
                  min={0}
                  value={paidAmountPkr}
                  onChange={(e) => setPaidAmountPkr(e.target.value)}
                  className="w-full px-2 py-1.5 rounded border border-[#1F3B08]/20 bg-white"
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
            <div className="font-semibold">Photos ({photos.length}/5) & Video</div>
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
            <input
              type="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="YouTube Video Link (Optional)"
              className="w-full px-3 py-2 rounded-lg border border-[#1F3B08]/20 bg-white font-mono"
            />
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
            {saving ? 'Saving...' : 'Save Property'}
          </button>
        </div>
      </form>
    </div>
  );
};
