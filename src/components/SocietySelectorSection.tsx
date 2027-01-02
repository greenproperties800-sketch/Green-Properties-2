import React from 'react';
import {
  Building2,
  CheckCircle2,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {HousingSociety, SocietyManager} from '../types/realestate';
import {ManagerAvatar} from './ManagersSection';
import {SocietyLogo} from './SocietyLogo';

interface SocietySelectorSectionProps {
  societies: HousingSociety[];
  managers?: SocietyManager[];
  selectedSocietyId: string;
  onSelectSociety: (societyId: string) => void;
  onOpenManagersTab?: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  liveCountsBySociety: Record<string, number>;
}

export const SocietySelectorSection: React.FC<SocietySelectorSectionProps> = ({
  societies,
  managers = [],
  selectedSocietyId,
  onSelectSociety,
  onOpenManagersTab,
  searchQuery,
  onSearchChange,
  liveCountsBySociety,
}) => {
  const queryLower = searchQuery.trim().toLowerCase();

  const filteredSocieties = societies.filter((soc) => {
    if (!queryLower) return true;
    return (
      soc.name.toLowerCase().includes(queryLower) ||
      soc.city.toLowerCase().includes(queryLower) ||
      soc.approvalAuthority.toLowerCase().includes(queryLower) ||
      soc.nocNumber.toLowerCase().includes(queryLower)
    );
  });

  const selectedSociety =
    societies.find((s) => s.id === selectedSocietyId) || null;

  const managersBySociety = React.useMemo(() => {
    const map: Record<string, SocietyManager[]> = {};
    for (const mgr of managers) {
      if (!mgr.isActive) continue;
      if (!map[mgr.societyId]) map[mgr.societyId] = [];
      map[mgr.societyId].push(mgr);
    }
    return map;
  }, [managers]);

  const selectedSocietyManagers = selectedSociety
    ? managersBySociety[selectedSociety.id] || []
    : [];

  return (
    <section className="max-w-7xl w-full mx-auto px-3 sm:px-6 pt-4 sm:pt-5 pb-4 overflow-x-hidden">
      {/* Section Header + Live Search */}
      <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-3.5 sm:p-5 shadow-xs overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base sm:text-xl font-extrabold tracking-tight text-[#111111] leading-snug">
                SELECT HOUSING SOCIETY
              </h1>
              <span className="text-xs font-semibold text-[#1F3B08] bg-[#6BB11E]/15 px-2 py-0.5 rounded-md tabular-nums whitespace-nowrap shrink-0">
                {societies.length} Verified
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#5A6558] mt-0.5">
              Select housing society to buy or sell your specific real estate.
            </p>
          </div>

          <div className="flex items-center gap-2 w-full lg:w-96">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#5A6558] absolute left-3.5 top-3" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search by society name, city, or authority (LDA, DHA, RDA, CDA)..."
                aria-label="Search housing societies"
                className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-sm text-[#111111] placeholder:text-[#5A6558] focus:outline-none focus:ring-2 focus:ring-[#6BB11E] focus:bg-white transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear society search"
                  className="absolute right-2.5 top-2.5 p-0.5 text-[#5A6558] hover:text-[#111111]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            {selectedSocietyId !== 'ALL' && (
              <button
                type="button"
                onClick={() => onSelectSociety('ALL')}
                className="px-3 py-2.5 rounded-xl border border-[#1F3B08]/20 text-xs font-semibold text-[#1F3B08] hover:bg-[#F5F7F4] whitespace-nowrap shrink-0"
              >
                Show All
              </button>
            )}
          </div>
        </div>

        {/* Housing Societies Grid */}
        {filteredSocieties.length === 0 ? (
          <div className="py-10 text-center border border-dashed border-[#1F3B08]/15 rounded-xl bg-[#F5F7F4]/60">
            <p className="text-sm font-semibold text-[#111111]">
              No housing societies match “{searchQuery}”
            </p>
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="mt-2 text-xs font-semibold text-[#1F3B08] underline"
            >
              Reset society search
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {filteredSocieties.map((soc) => {
              const isSelected = selectedSocietyId === soc.id;
              const liveCount = liveCountsBySociety[soc.id] ?? soc.liveCount ?? 0;

              return (
                <button
                  key={soc.id}
                  type="button"
                  onClick={() =>
                    onSelectSociety(isSelected ? 'ALL' : soc.id)
                  }
                  className={`w-full min-w-0 overflow-hidden text-left rounded-xl p-3.5 sm:p-4 border transition-all cursor-pointer flex flex-col justify-between ${
                    isSelected
                      ? 'bg-[#1F3B08]/[0.03] border-[#1F3B08] ring-1 ring-[#1F3B08]'
                      : 'bg-white border-[#1F3B08]/12 hover:border-[#6BB11E] hover:shadow-sm'
                  }`}
                >
                  <div className="min-w-0 w-full">
                    {/* Top Row: Society Logo + Name + City + Live/Coming Soon */}
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <SocietyLogo
                          societyId={soc.id}
                          societyName={soc.name}
                          logoUrl={soc.logoUrl}
                          size="lg"
                        />
                        <div className="min-w-0 flex-1">
                          <h2 className="text-sm sm:text-base font-bold text-[#111111] leading-snug break-words">
                            {soc.name}
                          </h2>
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] sm:text-xs text-[#5A6558] mt-0.5 min-w-0">
                            <MapPin className="w-3.5 h-3.5 text-[#1F3B08] shrink-0" />
                            <span className="truncate">{soc.city}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums break-words">
                              {soc.developedBlocks.length} Dev / {soc.underDevelopedBlocks.length} Under-Dev
                            </span>
                          </div>
                        </div>
                      </div>

                      {soc.isComingSoon ? (
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[11px] font-bold whitespace-nowrap shrink-0">
                          COMING SOON
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md bg-[#6BB11E]/15 text-[#1F3B08] text-[11px] font-bold whitespace-nowrap shrink-0 tabular-nums">
                          {liveCount} Live
                        </span>
                      )}
                    </div>

                    {/* Assigned Society Manager(s) directly under Society Header */}
                    {(() => {
                      const socMgrs = managersBySociety[soc.id] || [];
                      const primaryMgr = socMgrs[0];
                      if (primaryMgr) {
                        return (
                          <div className="mt-2.5 p-2.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 space-y-1.5 text-xs">
                            <div className="flex items-start gap-2.5">
                              <ManagerAvatar
                                name={primaryMgr.fullName}
                                photoUrl={primaryMgr.photoUrl}
                                size="sm"
                              />
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center justify-between gap-2 min-w-0">
                                  <span className="font-bold text-[#111111] truncate min-w-0">
                                    {primaryMgr.fullName}
                                  </span>
                                  {socMgrs.length > 1 && (
                                    <span className="text-[10px] font-bold text-[#1F3B08] bg-[#6BB11E]/20 px-1.5 py-0.5 rounded whitespace-nowrap shrink-0">
                                      +{socMgrs.length - 1} more
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] font-semibold text-[#1F3B08] truncate">
                                  Assigned Society Manager
                                  {primaryMgr.phoneNumber ? ` · ${primaryMgr.phoneNumber}` : ''}
                                </div>
                                {primaryMgr.officeAddress && (
                                  <div className="text-[11px] text-[#5A6558] truncate">
                                    {primaryMgr.officeAddress}
                                  </div>
                                )}
                              </div>
                            </div>
                            {primaryMgr.description && (
                              <p className="text-[11px] text-[#374135] line-clamp-2 leading-snug pt-1 border-t border-[#1F3B08]/8">
                                {primaryMgr.description}
                              </p>
                            )}
                          </div>
                        );
                      }
                      return (
                        <div className="mt-2.5 py-1.5 px-2.5 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/10 flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <UserCheck className="w-3.5 h-3.5 text-[#1F3B08] shrink-0" />
                            <span className="font-semibold text-[#111111] truncate">
                              {soc.agentName}
                            </span>
                            <span className="text-[#5A6558] truncate hidden sm:inline">
                              · {soc.agentDesignation}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] font-semibold text-[#1F3B08] whitespace-nowrap shrink-0 tabular-nums">
                            {soc.agentPhone}
                          </span>
                        </div>
                      );
                    })()}

                    {/* Official Society Credentials */}
                    <div className="mt-3 pt-2.5 border-t border-[#1F3B08]/8 grid grid-cols-2 gap-x-2.5 gap-y-1.5 text-[11px] min-w-0">
                      <div className="flex items-center gap-1 text-[#1F3B08] font-semibold min-w-0">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#6BB11E] shrink-0" />
                        <span className="truncate">{soc.approvalAuthority}</span>
                      </div>
                      {soc.nocNumber ? (
                        <div className="text-[#5A6558] truncate font-mono min-w-0 text-right">
                          NOC: <span className="text-[#111111]">{soc.nocNumber}</span>
                        </div>
                      ) : (
                        <div className="text-right text-[#1F3B08] font-semibold whitespace-nowrap shrink-0">
                          {isSelected ? 'Selected' : 'View Listings →'}
                        </div>
                      )}
                      <div className="col-span-2 text-[#5A6558] truncate min-w-0">
                        Site Office: <span className="text-[#111111]">{soc.transferOffice}</span>
                      </div>
                      {(soc.helpline || soc.nocNumber) && (
                        <div className="col-span-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[#5A6558] min-w-0">
                          {soc.helpline ? (
                            <span className="truncate min-w-0">
                              Helpline: <strong className="text-[#111111] font-mono">{soc.helpline}</strong>
                            </span>
                          ) : (
                            <span />
                          )}
                          <span className="text-[#1F3B08] font-semibold whitespace-nowrap shrink-0">
                            {isSelected ? 'Selected' : 'View Listings →'}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Selected Society Detailed Credential & Assigned Manager Banner */}
        {selectedSociety && (
          <div className="mt-4 pt-4 border-t border-[#1F3B08]/12 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-8 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#1F3B08] text-white text-xs font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#6BB11E]" />
                    {selectedSociety.approvalAuthority}
                  </span>
                  {selectedSociety.nocNumber && (
                    <span className="text-xs font-mono text-[#5A6558]">
                      NOC Ref: <strong className="text-[#111111]">{selectedSociety.nocNumber}</strong>
                    </span>
                  )}
                  <span className="text-xs text-[#5A6558]">
                    · City: <strong className="text-[#111111]">{selectedSociety.city}</strong>
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <SocietyLogo
                    societyId={selectedSociety.id}
                    societyName={selectedSociety.name}
                    logoUrl={selectedSociety.logoUrl}
                    size="lg"
                  />
                  <h3 className="text-lg font-extrabold text-[#111111]">
                    {selectedSociety.name} — Official Verification Desk
                  </h3>
                </div>

                {selectedSocietyManagers.length === 0 && (
                  <div className="flex flex-wrap items-center gap-3 text-xs text-[#111111] bg-[#F5F7F4] px-3 py-2 rounded-xl border border-[#1F3B08]/10">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#1F3B08]">
                      <UserCheck className="w-4 h-4" />
                      Assigned Society Agent: {selectedSociety.agentName}
                    </span>
                    <span className="text-[#5A6558]">({selectedSociety.agentDesignation})</span>
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#1F3B08] tabular-nums">
                      <Phone className="w-3.5 h-3.5" />
                      {selectedSociety.agentPhone}
                    </span>
                  </div>
                )}

                <p className="text-xs sm:text-sm text-[#5A6558] leading-relaxed">
                  {selectedSociety.description}
                </p>
              </div>

              <div className="lg:col-span-4 bg-[#F5F7F4] rounded-xl border border-[#1F3B08]/12 p-3.5 space-y-2 text-xs">
                <div className="flex items-start gap-2">
                  <Building2 className="w-4 h-4 text-[#1F3B08] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-[#111111]">Site Office</div>
                    <div className="text-[#5A6558]">{selectedSociety.transferOffice}</div>
                  </div>
                </div>
                {selectedSociety.helpline && (
                  <div className="flex items-center justify-between pt-2 border-t border-[#1F3B08]/10">
                    <span className="text-[#5A6558]">Verification Helpline</span>
                    <span className="font-mono font-bold text-[#1F3B08]">{selectedSociety.helpline}</span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-[#5A6558]">Developed / Under-Dev</span>
                  <span className="font-semibold text-[#111111] tabular-nums">
                    {selectedSociety.developedBlocks.length} / {selectedSociety.underDevelopedBlocks.length} Blocks
                  </span>
                </div>
              </div>
            </div>

            {/* Assigned Society Managers Showcase (Connected to Admin Panel → Managers) */}
            {selectedSocietyManagers.length > 0 && (
              <div className="pt-3 border-t border-[#1F3B08]/10 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-[#1F3B08] uppercase tracking-wide">
                    <SocietyLogo
                      societyId={selectedSociety.id}
                      societyName={selectedSociety.name}
                      logoUrl={selectedSociety.logoUrl}
                      size="xs"
                    />
                    Assigned Manager{selectedSocietyManagers.length > 1 ? 's' : ''} — {selectedSociety.name}
                  </div>
                  {onOpenManagersTab && (
                    <button
                      type="button"
                      onClick={onOpenManagersTab}
                      className="text-xs font-bold text-[#1F3B08] hover:underline cursor-pointer"
                    >
                      View All Managers →
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {selectedSocietyManagers.map((mgr) => {
                    const waDigits = (mgr.phoneNumber || '').replace(/[^0-9]/g, '');
                    const waUrl = waDigits
                      ? `https://wa.me/${waDigits.startsWith('03') ? `92${waDigits.slice(1)}` : waDigits}`
                      : '';
                    return (
                      <div
                        key={mgr.id}
                        className="p-3.5 sm:p-4 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 flex flex-col sm:flex-row gap-3 sm:gap-3.5 text-xs min-w-0 overflow-hidden"
                      >
                        <ManagerAvatar name={mgr.fullName} photoUrl={mgr.photoUrl} size="lg" />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="min-w-0">
                            <h4 className="text-sm font-extrabold text-[#111111] truncate">
                              {mgr.fullName}
                            </h4>
                            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1F3B08] max-w-full min-w-0">
                              <SocietyLogo
                                societyId={mgr.societyId}
                                societyName={mgr.societyName}
                                societies={societies}
                                size="xs"
                              />
                              <span className="truncate">Assigned Manager · {mgr.societyName}</span>
                            </div>
                          </div>
                          {mgr.description && (
                            <p className="text-[#374135] leading-relaxed break-words">
                              {mgr.description}
                            </p>
                          )}
                          <div className="space-y-1 pt-1 min-w-0">
                            {mgr.officeAddress && (
                              <div className="flex items-start gap-1.5 text-[#374135] min-w-0">
                                <MapPin className="w-3.5 h-3.5 text-[#1F3B08] shrink-0 mt-0.5" />
                                <span className="break-words min-w-0">{mgr.officeAddress}</span>
                              </div>
                            )}
                            {mgr.phoneNumber && (
                              <div className="flex flex-wrap items-center gap-3">
                                <a
                                  href={`tel:${mgr.phoneNumber}`}
                                  className="inline-flex items-center gap-1 font-mono font-bold text-[#1F3B08] hover:underline tabular-nums"
                                >
                                  <Phone className="w-3.5 h-3.5" />
                                  {mgr.phoneNumber}
                                </a>
                                {waUrl && (
                                  <a
                                    href={waUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#25D366] hover:bg-[#1EBE5D] text-white font-bold text-[11px]"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    WhatsApp
                                  </a>
                                )}
                              </div>
                            )}
                            {mgr.email && (
                              <div className="flex items-center gap-1.5 min-w-0">
                                <Mail className="w-3.5 h-3.5 text-[#1F3B08] shrink-0" />
                                <a
                                  href={`mailto:${mgr.email}`}
                                  className="font-mono text-[#1F3B08] hover:underline truncate"
                                >
                                  {mgr.email}
                                </a>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
