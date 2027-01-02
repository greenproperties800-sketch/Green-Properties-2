import React, {useMemo, useState} from 'react';
import {
  Building2,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import {HousingSociety, SocietyManager} from '../types/realestate';
import {SocietyLogo} from './SocietyLogo';

function buildWhatsAppLink(phone: string): string {
  const digits = phone.replace(/[^0-9]/g, '');
  if (!digits) return 'https://wa.me/923008006322';
  const normalized = digits.startsWith('03') ? `92${digits.slice(1)}` : digits;
  return `https://wa.me/${normalized}`;
}

export function getManagerInitials(fullName: string): string {
  return fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'M';
}

interface ManagerAvatarProps {
  name: string;
  photoUrl?: string;
  size?: 'sm' | 'md' | 'lg';
}

export const ManagerAvatar: React.FC<ManagerAvatarProps> = ({
  name,
  photoUrl,
  size = 'md',
}) => {
  const sizeCls =
    size === 'sm'
      ? 'w-10 h-10 text-xs rounded-lg'
      : size === 'lg'
      ? 'w-20 h-20 text-lg rounded-2xl'
      : 'w-14 h-14 text-sm rounded-xl';

  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={name}
        referrerPolicy="no-referrer"
        className={`${sizeCls} object-cover border border-[#1F3B08]/15 bg-[#F5F7F4] shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${sizeCls} bg-[#1F3B08] text-white font-extrabold flex items-center justify-center shrink-0 border border-[#6BB11E]/35`}
      aria-hidden="true"
    >
      {getManagerInitials(name)}
    </div>
  );
};

interface ManagersSectionProps {
  managers: SocietyManager[];
  societies: HousingSociety[];
  onViewSociety: (societyId: string) => void;
  onBackToMarketplace: () => void;
}

export const ManagersSection: React.FC<ManagersSectionProps> = ({
  managers,
  societies,
  onViewSociety,
  onBackToMarketplace,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [societyFilter, setSocietyFilter] = useState('ALL');

  const activeManagers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return managers.filter((m) => {
      if (!m.isActive) return false;
      if (societyFilter !== 'ALL' && m.societyId !== societyFilter) return false;
      if (!q) return true;
      return (
        m.fullName.toLowerCase().includes(q) ||
        m.societyName.toLowerCase().includes(q) ||
        m.officeAddress.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.phoneNumber.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
      );
    });
  }, [managers, searchQuery, societyFilter]);

  return (
    <section className="max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-8 md:pb-16 space-y-5 overflow-x-hidden">
      <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-4 sm:p-6 shadow-xs space-y-4 overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <UserCheck className="w-5 h-5 text-[#1F3B08] shrink-0" />
              <h1 className="text-base sm:text-xl font-extrabold tracking-tight text-[#111111] leading-snug">
                ASSIGNED HOUSING SOCIETY MANAGERS
              </h1>
              <span className="text-xs font-semibold text-[#1F3B08] bg-[#6BB11E]/15 px-2 py-0.5 rounded-md tabular-nums whitespace-nowrap shrink-0">
                {managers.filter((m) => m.isActive).length} Active
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#5A6558] mt-1">
              Directly connected to the Admin Panel Managers registry. Contact the verified manager assigned to your housing society for viewings, file transfers, and site verification.
            </p>
          </div>

          <button
            type="button"
            onClick={onBackToMarketplace}
            className="px-4 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A] transition-colors self-start lg:self-auto cursor-pointer"
          >
            Back to Marketplace
          </button>
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 text-[#5A6558] absolute left-3.5 top-3" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by manager name, housing society, office address, phone, or Gmail..."
              aria-label="Search society managers"
              className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-sm text-[#111111] placeholder:text-[#5A6558] focus:outline-none focus:ring-2 focus:ring-[#6BB11E] focus:bg-white transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear manager search"
                className="absolute right-2.5 top-2.5 p-0.5 text-[#5A6558] hover:text-[#111111] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <select
            aria-label="Filter managers by housing society"
            value={societyFilter}
            onChange={(e) => setSocietyFilter(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-sm font-medium text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#6BB11E] focus:bg-white"
          >
            <option value="ALL">All Housing Societies</option>
            {societies.map((soc) => (
              <option key={soc.id} value={soc.id}>
                {soc.name} ({soc.city})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Managers Grid */}
      {activeManagers.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-[#1F3B08]/20 p-10 text-center space-y-2">
          <h2 className="text-base font-bold text-[#111111]">
            {managers.filter((m) => m.isActive).length === 0
              ? 'No society managers have been published yet'
              : 'No managers match your search'}
          </h2>
          <p className="text-xs sm:text-sm text-[#5A6558] max-w-lg mx-auto">
            {managers.filter((m) => m.isActive).length === 0
              ? 'When the Master Admin adds a manager inside Admin Panel → Managers, their profile, office address, phone number, photo, and description appear here and under their assigned housing society automatically.'
              : 'Try clearing your search text or selecting All Housing Societies.'}
          </p>
          {(searchQuery || societyFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSocietyFilter('ALL');
              }}
              className="mt-2 px-4 py-2 rounded-xl bg-[#1F3B08] text-white text-xs font-bold hover:bg-[#0F3A1A] cursor-pointer"
            >
              Show All Managers
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {activeManagers.map((mgr) => (
            <article
              key={mgr.id}
              className="w-full min-w-0 overflow-hidden bg-white rounded-2xl border border-[#1F3B08]/12 p-4 sm:p-5 shadow-xs hover:border-[#6BB11E] transition-colors flex flex-col justify-between gap-4"
            >
              <div className="space-y-3 min-w-0">
                {/* Header: Photo + Name + Assigned Society */}
                <div className="flex items-start gap-3 sm:gap-3.5 min-w-0">
                  <ManagerAvatar name={mgr.fullName} photoUrl={mgr.photoUrl} size="lg" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <h2 className="text-base font-extrabold text-[#111111] leading-snug break-words">
                      {mgr.fullName}
                    </h2>
                    <button
                      type="button"
                      onClick={() => onViewSociety(mgr.societyId)}
                      className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-md bg-[#6BB11E]/15 text-[#1F3B08] hover:bg-[#6BB11E]/25 text-[11px] font-bold transition-colors cursor-pointer max-w-full min-w-0"
                    >
                      <SocietyLogo
                        societyId={mgr.societyId}
                        societyName={mgr.societyName}
                        societies={societies}
                        size="xs"
                      />
                      <span className="truncate">{mgr.societyName}</span>
                    </button>
                    <div className="text-[11px] font-semibold text-[#5A6558]">
                      Official Assigned Society Manager
                    </div>
                  </div>
                </div>

                {/* Description */}
                {mgr.description && (
                  <p className="text-xs text-[#374135] leading-relaxed bg-[#F5F7F4] rounded-xl p-3 border border-[#1F3B08]/8 break-words">
                    {mgr.description}
                  </p>
                )}

                {/* Contact & Office Details */}
                <div className="space-y-2 text-xs min-w-0">
                  {mgr.officeAddress && (
                    <div className="flex items-start gap-2 text-[#374135] min-w-0">
                      <MapPin className="w-3.5 h-3.5 text-[#1F3B08] shrink-0 mt-0.5" />
                      <span className="break-words min-w-0">{mgr.officeAddress}</span>
                    </div>
                  )}
                  {mgr.phoneNumber && (
                    <div className="flex items-center gap-2 text-[#111111]">
                      <Phone className="w-3.5 h-3.5 text-[#1F3B08] shrink-0" />
                      <a
                        href={`tel:${mgr.phoneNumber}`}
                        className="font-mono font-bold text-[#1F3B08] hover:underline tabular-nums"
                      >
                        {mgr.phoneNumber}
                      </a>
                    </div>
                  )}
                  {mgr.email && (
                    <div className="flex items-center gap-2 text-[#374135] min-w-0">
                      <Mail className="w-3.5 h-3.5 text-[#1F3B08] shrink-0" />
                      <a
                        href={`mailto:${mgr.email}`}
                        className="font-mono text-[11px] text-[#1F3B08] hover:underline truncate"
                      >
                        {mgr.email}
                      </a>
                    </div>
                  )}
                </div>
              </div>

              {/* Action Row */}
              <div className="pt-3 border-t border-[#1F3B08]/10 flex flex-wrap items-center gap-2">
                {mgr.phoneNumber && (
                  <a
                    href={buildWhatsAppLink(mgr.phoneNumber)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-white text-xs font-bold transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => onViewSociety(mgr.societyId)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#1F3B08]/20 bg-[#F5F7F4] hover:bg-[#1F3B08] hover:text-white text-[#1F3B08] text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  View Society
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
