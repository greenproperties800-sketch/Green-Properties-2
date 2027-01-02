import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ClipboardList,
  HelpCircle,
  Home,
  LogOut,
  Menu,
  Plus,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  UserCog,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import {AdminDashboard} from './components/AdminDashboard';
import {AIConsultantWidget} from './components/AIConsultantWidget';
import {
  AdminGateModal,
  MandatoryPhoneModal,
  UserAuthModal,
} from './components/AuthModals';
import {ErrorBoundary} from './components/ErrorBoundary';
import {EscrowInterestModal} from './components/EscrowInterestModal';
import {HelpContactSection} from './components/HelpContactSection';
import {ManagerDashboard} from './components/ManagerDashboard';
import {ManagersSection} from './components/ManagersSection';
import {MarketplaceFeed} from './components/MarketplaceFeed';
import {OfflineBanner, PWAInstallButton} from './components/PWAInstallButton';
import {SellPropertyModal} from './components/SellPropertyModal';
import {SocietyLogo} from './components/SocietyLogo';
import {SocietySelectorSection} from './components/SocietySelectorSection';
import {AuthProvider, useAuth} from './contexts/AuthContext';
import {SEED_LISTINGS, SEED_SOCIETIES} from './data/seedData';
import {formatPkrPrice} from './lib/formatters';
import {
  fetchApprovedListings,
  fetchBuyerLeads,
  fetchPublicManagers,
  fetchPublicSocieties,
  fetchSellerOwnListings,
  seedInitialMarketplaceData,
} from './services/marketplaceService';
import {BuyerLead, HousingSociety, PropertyListing, SocietyManager} from './types/realestate';

const EMBLEM_SRC = '/assets/aistudio/logo_be58a49a.jpg';

type MainView = 'marketplace' | 'managers' | 'help' | 'admin' | 'manager';

async function fetchPublicSnapshotOverlay(): Promise<{
  updatedSocieties: HousingSociety[];
  updatedListings: PropertyListing[];
  deletedListingIds: string[];
  activeManagers: SocietyManager[];
}> {
  try {
    const res = await fetch('/api/marketplace/snapshot');
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) {
      return {updatedSocieties: [], updatedListings: [], deletedListingIds: [], activeManagers: []};
    }
    const data = (await res.json()) as Record<string, unknown>;
    return {
      updatedSocieties: Array.isArray(data.updatedSocieties)
        ? (data.updatedSocieties as HousingSociety[])
        : [],
      updatedListings: Array.isArray(data.updatedListings)
        ? (data.updatedListings as PropertyListing[])
        : [],
      deletedListingIds: Array.isArray(data.deletedListingIds)
        ? (data.deletedListingIds as string[])
        : [],
      activeManagers: Array.isArray(data.activeManagers)
        ? (data.activeManagers as SocietyManager[])
        : [],
    };
  } catch {
    return {updatedSocieties: [], updatedListings: [], deletedListingIds: [], activeManagers: []};
  }
}

const MainShell: React.FC = () => {
  const {
    authReady,
    user,
    profile,
    isAdmin,
    isAdminAuthorized,
    isManagerAuthorized,
    redirectAdminStatus,
    redirectManagerStatus,
    redirectAuthError,
    clearRedirectStatus,
    logout,
  } = useAuth();

  const [view, setView] = useState<MainView>('marketplace');
  const [societies, setSocieties] = useState<HousingSociety[]>([]);
  const [listings, setListings] = useState<PropertyListing[]>([]);
  const [publicManagers, setPublicManagers] = useState<SocietyManager[]>([]);
  const [usingSeedFallback, setUsingSeedFallback] = useState(false);
  const [loadingData, setLoadingData] = useState(true);

  const [societySearch, setSocietySearch] = useState('');
  const [selectedSocietyId, setSelectedSocietyId] = useState('ALL');

  // Modals
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialRole, setAuthInitialRole] = useState<'BUYER' | 'SELLER'>('BUYER');
  const [adminGateOpen, setAdminGateOpen] = useState(false);
  const [adminGatePortal, setAdminGatePortal] = useState<'master' | 'manager'>('master');
  const [sellModalOpen, setSellModalOpen] = useState(false);
  const [interestedListing, setInterestedListing] = useState<PropertyListing | null>(null);
  const [myActivityOpen, setMyActivityOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [myListings, setMyListings] = useState<PropertyListing[]>([]);
  const [myLeads, setMyLeads] = useState<BuyerLead[]>([]);

  const autoSeededRef = useRef(false);

  const loadPublicData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [dbSocieties, dbListings, dbManagers, snapshot] = await Promise.all([
        fetchPublicSocieties(),
        fetchApprovedListings(),
        fetchPublicManagers().catch(() => [] as SocietyManager[]),
        fetchPublicSnapshotOverlay(),
      ]);

      const alreadyInitialized =
        typeof window !== 'undefined' &&
        window.localStorage.getItem('gp_db_initialized') === '1';

      let baseSocieties: HousingSociety[];
      let baseListings: PropertyListing[];

      if (dbSocieties.length > 0) {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('gp_db_initialized', '1');
        }
        setUsingSeedFallback(false);
        baseSocieties = dbSocieties;
        baseListings = dbListings;
      } else if (alreadyInitialized) {
        setUsingSeedFallback(false);
        baseSocieties = [];
        baseListings = dbListings;
      } else {
        setUsingSeedFallback(true);
        baseSocieties = SEED_SOCIETIES;
        baseListings = SEED_LISTINGS;
      }

      // Overlay live updates applied by verified Society Managers
      if (
        snapshot.updatedSocieties.length > 0 ||
        snapshot.updatedListings.length > 0 ||
        snapshot.deletedListingIds.length > 0
      ) {
        const socMap = new Map(baseSocieties.map((s) => [s.id, s]));
        for (const us of snapshot.updatedSocieties) {
          socMap.set(us.id, us);
        }
        baseSocieties = Array.from(socMap.values()).sort((a, b) => a.name.localeCompare(b.name));

        const deletedSet = new Set(snapshot.deletedListingIds);
        const listMap = new Map(
          baseListings.filter((l) => !deletedSet.has(l.id)).map((l) => [l.id, l])
        );
        for (const ul of snapshot.updatedListings) {
          if (ul.isApproved && !deletedSet.has(ul.id)) {
            listMap.set(ul.id, ul);
          } else {
            listMap.delete(ul.id);
          }
        }
        baseListings = Array.from(listMap.values());
      }

      const mgrMap = new Map<string, SocietyManager>();
      for (const m of dbManagers) {
        if (m.isActive) mgrMap.set(m.id, m);
      }
      for (const sm of snapshot.activeManagers) {
        if (sm.isActive) mgrMap.set(sm.id, sm);
      }

      setSocieties(baseSocieties);
      setListings(baseListings);
      setPublicManagers(
        Array.from(mgrMap.values()).sort((a, b) => a.fullName.localeCompare(b.fullName))
      );
    } catch {
      setUsingSeedFallback(true);
      setSocieties(SEED_SOCIETIES);
      setListings(SEED_LISTINGS);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    void loadPublicData();
  }, [loadPublicData]);

  // Complete navigation cleanly after Google redirect fallback returns
  useEffect(() => {
    if (redirectAdminStatus === 'authorized' && isAdminAuthorized) {
      setView('admin');
      clearRedirectStatus();
    } else if (redirectManagerStatus === 'authorized' && isManagerAuthorized) {
      setView('manager');
      clearRedirectStatus();
    }
  }, [
    redirectAdminStatus,
    redirectManagerStatus,
    isAdminAuthorized,
    isManagerAuthorized,
    clearRedirectStatus,
  ]);

  // One-time guarded seed when verified Admin first connects to an empty Firestore database
  useEffect(() => {
    if (!authReady || !isAdmin || !user || autoSeededRef.current) return;
    const alreadyInitialized =
      typeof window !== 'undefined' &&
      window.localStorage.getItem('gp_db_initialized') === '1';
    if (alreadyInitialized) return;
    autoSeededRef.current = true;
    fetchPublicSocieties()
      .then(async (existing) => {
        if (existing.length === 0) {
          await seedInitialMarketplaceData(user.uid);
          if (typeof window !== 'undefined') {
            window.localStorage.setItem('gp_db_initialized', '1');
          }
          await loadPublicData();
        }
      })
      .catch(() => {});
  }, [authReady, isAdmin, user, loadPublicData]);

  const loadMyActivity = useCallback(async () => {
    if (!user) return;
    try {
      const [ownProps, ownLeads] = await Promise.all([
        fetchSellerOwnListings(user.uid),
        fetchBuyerLeads(user.uid),
      ]);
      setMyListings(ownProps);
      setMyLeads(ownLeads);
    } catch {
      // ignore if user just signed out
    }
  }, [user]);

  useEffect(() => {
    if (myActivityOpen && user) {
      void loadMyActivity();
    }
  }, [myActivityOpen, user, loadMyActivity]);

  const liveCountsBySociety = useMemo(() => {
    const map: Record<string, number> = {};
    listings.forEach((l) => {
      if (l.isApproved) {
        map[l.societyId] = (map[l.societyId] || 0) + 1;
      }
    });
    return map;
  }, [listings]);

  const handleOpenSellFlow = () => {
    if (!profile) {
      setAuthInitialRole('SELLER');
      setAuthModalOpen(true);
      return;
    }
    setSellModalOpen(true);
  };

  const handleOpenAdmin = () => {
    if (isAdminAuthorized) {
      setView('admin');
    } else {
      setAdminGatePortal('master');
      setAdminGateOpen(true);
    }
  };

  const handleOpenManager = () => {
    if (isManagerAuthorized) {
      setView('manager');
    } else {
      setAdminGatePortal('manager');
      setAdminGateOpen(true);
    }
  };

  const handleInterestedClick = (item: PropertyListing) => {
    setInterestedListing(item);
    void fetch('/api/interest/click', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        societyId: item.societyId,
        societyName: item.societyName,
        listingId: item.id,
        listingSummary: `${item.sizeLabel} ${item.propertyType} · ${item.blockName} (${formatPkrPrice(
          item.pricePkr,
          item.purpose
        )})`,
        userName: profile?.displayName || 'Marketplace Visitor',
      }),
    }).catch(() => {});
  };

  if (view === 'admin' && isAdminAuthorized) {
    return (
      <>
        <OfflineBanner />
        <AdminDashboard
          societies={usingSeedFallback ? [] : societies}
          usingSeedFallback={usingSeedFallback}
          onCloseAdmin={() => setView('marketplace')}
          onRefreshPublic={loadPublicData}
        />
      </>
    );
  }

  if (view === 'manager' && isManagerAuthorized) {
    return (
      <>
        <OfflineBanner />
        <ManagerDashboard
          fallbackSocieties={societies}
          onCloseManager={() => setView('marketplace')}
          onRefreshPublic={loadPublicData}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen w-full overflow-x-hidden flex flex-col bg-[#F5F7F4] text-[#111111]">
      <OfflineBanner />

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 w-full bg-[#1F3B08] text-white border-b border-white/10 shadow-xs">
        <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-2 md:gap-4 min-w-0">
          {/* Brand Logo inside Pure White Container */}
          <button
            type="button"
            onClick={() => setView('marketplace')}
            className="flex items-center gap-2 md:gap-2.5 text-left min-w-0 shrink cursor-pointer"
          >
            <div className="w-9 h-9 md:w-11 md:h-11 rounded-xl bg-white p-0.5 flex items-center justify-center shadow-xs shrink-0 overflow-hidden">
              <img
                src={EMBLEM_SRC}
                alt="GREEN PROPERTIES — Real Estate Company"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="leading-tight min-w-0">
              <div className="text-sm sm:text-base font-extrabold tracking-tight text-white truncate">
                GREEN PROPERTIES
              </div>
              <div className="text-[10px] md:text-[11px] font-medium text-[#6BB11E] truncate">
                greenproperties.pk
              </div>
            </div>
          </button>

          {/* Mobile (< md) Right Control: Single Compact Profile/Menu Button */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open profile and menu"
            className="md:hidden relative inline-flex items-center justify-center gap-1.5 h-10 px-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white shrink-0 cursor-pointer"
          >
            {user ? (
              <UserIcon className="w-5 h-5 text-[#6BB11E]" />
            ) : (
              <Menu className="w-5 h-5 text-white" />
            )}
            <span className="text-xs font-bold whitespace-nowrap">Menu</span>
            {user && (
              <span
                className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#6BB11E] ring-2 ring-[#1F3B08]"
                aria-hidden="true"
              />
            )}
          </button>

          {/* Desktop Navigation Tabs */}
          <nav className="hidden md:flex items-center gap-5 text-sm font-semibold">
            <button
              type="button"
              onClick={() => setView('marketplace')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                view === 'marketplace'
                  ? 'border-[#6BB11E] text-white'
                  : 'border-transparent text-white/75 hover:text-white'
              }`}
            >
              Marketplace
            </button>
            <button
              type="button"
              onClick={() => setView('managers')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                view === 'managers'
                  ? 'border-[#6BB11E] text-white'
                  : 'border-transparent text-white/75 hover:text-white'
              }`}
            >
              Managers
            </button>
            <button
              type="button"
              onClick={handleOpenSellFlow}
              className="py-1 border-b-2 border-transparent text-white/85 hover:text-white hover:border-[#6BB11E] transition-colors whitespace-nowrap cursor-pointer"
            >
              Sell Property
            </button>
            <button
              type="button"
              onClick={() => setAiOpen(true)}
              className="inline-flex items-center gap-1.5 py-1 border-b-2 border-transparent text-[#C8E9A0] hover:text-white hover:border-[#6BB11E] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#6BB11E]" />
              Ask AI
            </button>
            <button
              type="button"
              onClick={() => setView('help')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                view === 'help'
                  ? 'border-[#6BB11E] text-white'
                  : 'border-transparent text-white/75 hover:text-white'
              }`}
            >
              Help & Contact
            </button>
          </nav>

          {/* Desktop Right Action Controls: PWA Install, Auth/Profile, Top-Right Admin Panel */}
          <div className="hidden md:flex items-center gap-2 shrink-0">
            <PWAInstallButton />

            {profile ? (
              <div className="flex items-center gap-1.5">
                {user && (
                  <button
                    type="button"
                    onClick={() => setMyActivityOpen(true)}
                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
                  >
                    <ClipboardList className="w-3.5 h-3.5 text-[#6BB11E]" />
                    My Posts
                  </button>
                )}
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 text-xs font-semibold text-white whitespace-nowrap">
                  <UserIcon className="w-3.5 h-3.5 text-[#6BB11E]" />
                  <span className="max-w-[90px] truncate">{profile.displayName}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void logout()}
                  title="Sign Out"
                  aria-label="Sign Out"
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthInitialRole('BUYER');
                  setAuthModalOpen(true);
                }}
                className="px-3 py-1.5 rounded-lg bg-white text-[#1F3B08] hover:bg-[#F5F7F4] text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
              >
                Login
              </button>
            )}

            <button
              type="button"
              onClick={handleOpenManager}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <UserCog className="w-3.5 h-3.5 text-[#6BB11E]" />
              Manager Portal
            </button>

            <button
              type="button"
              onClick={handleOpenAdmin}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F3A1A] border border-[#6BB11E]/50 hover:border-[#6BB11E] text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#6BB11E]" />
              Admin Panel
            </button>
          </div>
        </div>

      </header>

      {/* Main Content */}
      <main className="flex-1 w-full overflow-x-hidden pb-20 md:pb-0">
        {redirectAuthError && !adminGateOpen && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 flex items-center justify-between gap-3">
              <span>{redirectAuthError}</span>
              <button
                type="button"
                onClick={clearRedirectStatus}
                aria-label="Dismiss auth error"
                className="p-0.5 text-red-600 hover:text-red-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
        {view === 'help' ? (
          <HelpContactSection
            societies={societies}
            onBackToMarketplace={() => setView('marketplace')}
          />
        ) : view === 'managers' ? (
          <ManagersSection
            managers={publicManagers}
            societies={societies}
            onViewSociety={(socId) => {
              setSelectedSocietyId(socId);
              setView('marketplace');
            }}
            onBackToMarketplace={() => setView('marketplace')}
          />
        ) : (
          <>
            <SocietySelectorSection
              societies={societies}
              managers={publicManagers}
              selectedSocietyId={selectedSocietyId}
              onSelectSociety={setSelectedSocietyId}
              onOpenManagersTab={() => setView('managers')}
              searchQuery={societySearch}
              onSearchChange={setSocietySearch}
              liveCountsBySociety={liveCountsBySociety}
            />

            <MarketplaceFeed
              societies={societies}
              listings={listings}
              loading={loadingData}
              selectedSocietyId={selectedSocietyId}
              onSelectSociety={setSelectedSocietyId}
              onInterested={handleInterestedClick}
            />
          </>
        )}
      </main>

      {/* Desktop Bottom Action Zone & Social Footer */}
      <div className="hidden md:block sticky bottom-0 z-30 pointer-events-none">
        <div className="flex justify-center pb-2 pointer-events-none">
          <button
            type="button"
            onClick={handleOpenSellFlow}
            className="pointer-events-auto inline-flex items-center gap-2 px-7 py-3 rounded-full bg-[#1F3B08] hover:bg-[#0F3A1A] text-white text-sm font-extrabold tracking-wide shadow-lg border-2 border-[#6BB11E] transition-transform hover:-translate-y-0.5 cursor-pointer"
          >
            <PlusCircle className="w-4 h-4 text-[#6BB11E]" />
            SELL PROPERTY
          </button>
        </div>

        {/* Compact Single-Row Social Media Footer Bar (Never overlapped) */}
        <footer className="pointer-events-auto bg-[#0F3A1A] text-white border-t border-white/10">
          <div className="max-w-7xl mx-auto px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-white/80 font-medium">
              © 2026 GREEN PROPERTIES · <strong className="text-white">greenproperties.pk</strong>
            </span>
            <div className="flex items-center gap-4 font-semibold">
              <a
                href="https://www.youtube.com/@greenpropertiesusmanmalik"
                target="_blank"
                rel="noopener noreferrer"
                className="text-white/90 hover:text-[#6BB11E] transition-colors whitespace-nowrap"
              >
                YouTube (@greenpropertiesusmanmalik)
              </a>
              <a
                href="https://www.facebook.com/greenproperties800"
                target="_blank"
                rel="noopener noreferrer"
                className="text-white/90 hover:text-[#6BB11E] transition-colors whitespace-nowrap"
              >
                Facebook (@greenproperties800)
              </a>
              <a
                href="https://www.tiktok.com/@greenpropertiesusmanmalik"
                target="_blank"
                rel="noopener noreferrer"
                className="text-white/90 hover:text-[#6BB11E] transition-colors whitespace-nowrap"
              >
                TikTok (@greenpropertiesusmanmalik)
              </a>
            </div>
          </div>
        </footer>
      </div>

      {/* Mobile Compact Social Footer (scrolls cleanly above bottom nav) */}
      <footer className="md:hidden bg-[#0F3A1A] text-white border-t border-white/10 px-4 py-4 pb-24 text-[11px] space-y-2 w-full overflow-hidden">
        <div className="text-white/80 font-medium text-center">
          © 2026 GREEN PROPERTIES · <strong className="text-white">greenproperties.pk</strong>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 font-semibold">
          <a
            href="https://www.youtube.com/@greenpropertiesusmanmalik"
            target="_blank"
            rel="noopener noreferrer"
            className="text-white/90 hover:text-[#6BB11E] whitespace-nowrap"
          >
            YouTube
          </a>
          <a
            href="https://www.facebook.com/greenproperties800"
            target="_blank"
            rel="noopener noreferrer"
            className="text-white/90 hover:text-[#6BB11E] whitespace-nowrap"
          >
            Facebook
          </a>
          <a
            href="https://www.tiktok.com/@greenpropertiesusmanmalik"
            target="_blank"
            rel="noopener noreferrer"
            className="text-white/90 hover:text-[#6BB11E] whitespace-nowrap"
          >
            TikTok
          </a>
        </div>
      </footer>

      {/* Fixed Mobile Bottom Navigation Bar (OLX/Facebook Native App Style) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-white/98 backdrop-blur-md border-t border-[#1F3B08]/15 shadow-[0_-4px_20px_rgba(15,58,26,0.08)] safe-bottom"
      >
        <div className="grid grid-cols-5 items-end h-16 px-1">
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setView('marketplace');
              window.scrollTo({top: 0, behavior: 'smooth'});
            }}
            className={`flex flex-col items-center justify-center gap-0.5 h-full min-w-0 cursor-pointer transition-colors ${
              view === 'marketplace' && !aiOpen && !mobileMenuOpen
                ? 'text-[#1F3B08]'
                : 'text-[#5A6558]'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-[10px] font-bold leading-none truncate">Home</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setView('managers');
              window.scrollTo({top: 0, behavior: 'smooth'});
            }}
            className={`flex flex-col items-center justify-center gap-0.5 h-full min-w-0 cursor-pointer transition-colors ${
              view === 'managers' && !aiOpen && !mobileMenuOpen
                ? 'text-[#1F3B08]'
                : 'text-[#5A6558]'
            }`}
          >
            <Users className="w-5 h-5" />
            <span className="text-[10px] font-bold leading-none truncate">Managers</span>
          </button>

          {/* Prominent Center "+" Sell Button */}
          <div className="flex flex-col items-center justify-end pb-1.5 h-full">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                handleOpenSellFlow();
              }}
              aria-label="Sell Property"
              className="-mt-6 w-14 h-14 rounded-full bg-[#1F3B08] hover:bg-[#0F3A1A] text-white border-4 border-white ring-2 ring-[#6BB11E] shadow-lg flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
            >
              <Plus className="w-7 h-7 stroke-[2.75] text-[#6BB11E]" />
            </button>
            <span className="text-[10px] font-extrabold text-[#1F3B08] leading-none mt-0.5">
              Sell
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setAiOpen(true);
            }}
            className={`flex flex-col items-center justify-center gap-0.5 h-full min-w-0 cursor-pointer transition-colors ${
              aiOpen ? 'text-[#1F3B08]' : 'text-[#5A6558]'
            }`}
          >
            <Sparkles className="w-5 h-5 text-[#6BB11E]" />
            <span className="text-[10px] font-bold leading-none truncate">Ask AI</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className={`flex flex-col items-center justify-center gap-0.5 h-full min-w-0 cursor-pointer transition-colors ${
              mobileMenuOpen || view === 'help' ? 'text-[#1F3B08]' : 'text-[#5A6558]'
            }`}
          >
            {user ? <UserIcon className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            <span className="text-[10px] font-bold leading-none truncate">
              {user ? 'Profile' : 'Menu'}
            </span>
          </button>
        </div>
      </nav>

      {/* Mobile Slide-Up Profile / Menu Sheet */}
      {mobileMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-[60] bg-black/50 backdrop-blur-[2px] flex items-end"
          onClick={() => setMobileMenuOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Account and navigation menu"
        >
          <div
            className="w-full rounded-t-3xl bg-white shadow-2xl border-t border-[#1F3B08]/15 overflow-hidden safe-bottom"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sheet Handle & Header */}
            <div className="pt-2.5 pb-3 px-5 bg-[#1F3B08] text-white">
              <div className="w-10 h-1 rounded-full bg-white/30 mx-auto mb-3" />
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-white/15 border border-[#6BB11E]/50 flex items-center justify-center shrink-0">
                    <UserIcon className="w-5 h-5 text-[#6BB11E]" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold truncate">
                      {profile ? profile.displayName : 'GREEN Properties Account'}
                    </div>
                    <div className="text-[11px] text-white/75 truncate">
                      {profile ? profile.email : 'Sign in with Google / Gmail'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close menu"
                  className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-4 space-y-2.5 max-h-[70vh] overflow-y-auto">
              {/* Install App Button (automatically hides if standalone / unsupported) */}
              <div className="flex justify-start [&>button]:w-full [&>button]:justify-center [&>button]:py-2.5 [&>button]:rounded-xl [&>button]:text-sm">
                <PWAInstallButton />
              </div>

              {!profile ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setAuthInitialRole('BUYER');
                    setAuthModalOpen(true);
                  }}
                  className="w-full py-3 px-4 rounded-xl bg-[#1F3B08] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <UserIcon className="w-4 h-4 text-[#6BB11E]" />
                  Login / Sign In with Google
                </button>
              ) : null}

              <div className="grid grid-cols-1 gap-1.5 pt-1">
                {user && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setMyActivityOpen(true);
                    }}
                    className="w-full px-4 py-3 rounded-xl bg-[#F5F7F4] hover:bg-[#6BB11E]/15 border border-[#1F3B08]/10 text-left text-sm font-semibold text-[#111111] flex items-center gap-3 cursor-pointer"
                  >
                    <ClipboardList className="w-4 h-4 text-[#1F3B08] shrink-0" />
                    My Posts &amp; Inquiries
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleOpenManager();
                  }}
                  className="w-full px-4 py-3 rounded-xl bg-[#F5F7F4] hover:bg-[#6BB11E]/15 border border-[#1F3B08]/10 text-left text-sm font-semibold text-[#111111] flex items-center gap-3 cursor-pointer"
                >
                  <UserCog className="w-4 h-4 text-[#1F3B08] shrink-0" />
                  Manager Portal
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setView('help');
                    window.scrollTo({top: 0, behavior: 'smooth'});
                  }}
                  className="w-full px-4 py-3 rounded-xl bg-[#F5F7F4] hover:bg-[#6BB11E]/15 border border-[#1F3B08]/10 text-left text-sm font-semibold text-[#111111] flex items-center gap-3 cursor-pointer"
                >
                  <HelpCircle className="w-4 h-4 text-[#1F3B08] shrink-0" />
                  Help &amp; Contact
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleOpenAdmin();
                  }}
                  className="w-full px-4 py-3 rounded-xl bg-[#0F3A1A] border border-[#6BB11E]/50 text-left text-sm font-bold text-white flex items-center gap-3 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-[#6BB11E] shrink-0" />
                  Admin Panel
                </button>

                {profile && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      void logout();
                    }}
                    className="w-full px-4 py-3 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-left text-sm font-semibold text-red-700 flex items-center gap-3 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 shrink-0" />
                    Sign Out
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modals & Middleware */}
      <UserAuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        initialRole={authInitialRole}
      />

      <MandatoryPhoneModal />

      <AdminGateModal
        open={adminGateOpen}
        onClose={() => setAdminGateOpen(false)}
        onSuccess={() => setView('admin')}
        onManagerSuccess={() => setView('manager')}
        initialPortal={adminGatePortal}
      />

      <SellPropertyModal
        open={sellModalOpen}
        societies={societies}
        onClose={() => setSellModalOpen(false)}
        onRequireAuth={() => {
          setSellModalOpen(false);
          setAuthInitialRole('SELLER');
          setAuthModalOpen(true);
        }}
        onSubmitted={() => {
          void loadMyActivity();
        }}
      />

      <EscrowInterestModal
        listing={interestedListing}
        society={societies.find((s) => s.id === interestedListing?.societyId)}
        onClose={() => setInterestedListing(null)}
        onRequireAuth={() => {
          setInterestedListing(null);
          setAuthInitialRole('BUYER');
          setAuthModalOpen(true);
        }}
      />

      <AIConsultantWidget
        open={aiOpen}
        onOpenChange={setAiOpen}
        societies={societies}
        listings={listings}
        managers={publicManagers}
        onViewSociety={(socId) => {
          setSelectedSocietyId(socId);
          setView('marketplace');
          window.scrollTo({top: 0, behavior: 'smooth'});
        }}
        onInquireListing={handleInterestedClick}
      />

      {/* User's Own Submissions & Escrow Leads Modal */}
      {myActivityOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-[#1F3B08]/15 shadow-2xl overflow-hidden max-h-[85vh] flex flex-col">
            <div className="px-6 py-4 bg-[#1F3B08] text-white flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold">My Submissions & Escrow Inquiries</h2>
                <p className="text-xs text-white/80">
                  Track Admin review status and agency-coordinated buyer viewings
                </p>
              </div>
              <button onClick={() => setMyActivityOpen(false)} className="p-1 text-white/80 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-5 text-xs">
              <div>
                <h3 className="text-sm font-bold text-[#111111] mb-2">
                  Submitted Properties ({myListings.length})
                </h3>
                {myListings.length === 0 ? (
                  <p className="text-[#5A6558]">You haven’t submitted any properties yet.</p>
                ) : (
                  <div className="space-y-2">
                    {myListings.map((l) => (
                      <div
                        key={l.id}
                        className="p-3 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="inline-flex items-center gap-1.5 font-bold text-[#111111]">
                            <SocietyLogo
                              societyId={l.societyId}
                              societyName={l.societyName}
                              societies={societies}
                              size="xs"
                            />
                            <span>
                              {l.sizeLabel} {l.propertyType} — {l.societyName} ({l.blockName})
                            </span>
                          </div>
                          <div className="text-[#1F3B08] font-mono font-semibold">
                            {formatPkrPrice(l.pricePkr, l.purpose)}
                          </div>
                          {l.status === 'DISAPPROVED' && l.rejectionReason && (
                            <div className="text-red-700 mt-0.5">
                              Reason: {l.rejectionReason}
                            </div>
                          )}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded font-bold ${
                            l.isApproved
                              ? 'bg-[#6BB11E]/20 text-[#1F3B08]'
                              : l.status === 'DISAPPROVED'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {l.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-[#1F3B08]/10">
                <h3 className="text-sm font-bold text-[#111111] mb-2">
                  My Escrow Inquiries ({myLeads.length})
                </h3>
                {myLeads.length === 0 ? (
                  <p className="text-[#5A6558]">No buyer inquiries submitted yet.</p>
                ) : (
                  <div className="space-y-2">
                    {myLeads.map((ld) => (
                      <div
                        key={ld.id}
                        className="p-3 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="font-bold text-[#111111]">{ld.listingSummary}</div>
                          <div className="inline-flex items-center gap-1.5 text-[#5A6558] mt-0.5">
                            <SocietyLogo
                              societyId={ld.societyId}
                              societyName={ld.societyName}
                              societies={societies}
                              size="xs"
                            />
                            <span>{ld.societyName}</span>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-[#1F3B08] text-white font-bold">
                          {ld.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <MainShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
