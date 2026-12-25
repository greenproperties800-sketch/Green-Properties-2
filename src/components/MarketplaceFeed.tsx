import React, {useMemo, useState} from 'react';
import {RotateCcw, SlidersHorizontal} from 'lucide-react';
import {
  AreaStatus,
  HousingSociety,
  ListingPurpose,
  PropertyCategory,
  PropertyListing,
  PropertyType,
} from '../types/realestate';
import {PropertyCard} from './PropertyCard';

export type SortOption = 'LATEST' | 'PRICE_ASC' | 'PRICE_DESC';

interface MarketplaceFeedProps {
  societies: HousingSociety[];
  listings: PropertyListing[];
  loading: boolean;
  selectedSocietyId: string;
  onSelectSociety: (societyId: string) => void;
  onInterested: (listing: PropertyListing) => void;
}

const SIZE_OPTIONS = [
  '3 Marla',
  '3.5 Marla',
  '5 Marla',
  '7 Marla',
  '8 Marla',
  '10 Marla',
  '1 Kanal',
  '2 Kanal',
];

export const MarketplaceFeed: React.FC<MarketplaceFeedProps> = ({
  societies,
  listings,
  loading,
  selectedSocietyId,
  onSelectSociety,
  onInterested,
}) => {
  const [purpose, setPurpose] = useState<'ALL' | ListingPurpose>('ALL');
  const [areaStatus, setAreaStatus] = useState<'ALL' | AreaStatus>('ALL');
  const [blockName, setBlockName] = useState<string>('ALL');
  const [category, setCategory] = useState<'ALL' | PropertyCategory>('ALL');
  const [propertyType, setPropertyType] = useState<'ALL' | PropertyType>('ALL');
  const [sizeFilter, setSizeFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('LATEST');

  const societyMap = useMemo(() => {
    const map: Record<string, HousingSociety> = {};
    societies.forEach((s) => {
      map[s.id] = s;
    });
    return map;
  }, [societies]);

  // Available block options dynamically scoped by selected society and area status
  const availableBlocks = useMemo(() => {
    const blockSet = new Set<string>();
    const targetSocieties =
      selectedSocietyId === 'ALL'
        ? societies
        : societies.filter((s) => s.id === selectedSocietyId);

    targetSocieties.forEach((s) => {
      if (areaStatus === 'ALL' || areaStatus === 'DEVELOPED') {
        s.developedBlocks.forEach((b) => blockSet.add(b));
      }
      if (areaStatus === 'ALL' || areaStatus === 'UNDER_DEVELOPED') {
        s.underDevelopedBlocks.forEach((b) => blockSet.add(b));
      }
    });

    listings.forEach((l) => {
      if (selectedSocietyId === 'ALL' || l.societyId === selectedSocietyId) {
        if (areaStatus === 'ALL' || l.areaStatus === areaStatus) {
          blockSet.add(l.blockName);
        }
      }
    });

    return Array.from(blockSet).sort();
  }, [societies, listings, selectedSocietyId, areaStatus]);

  // Available property types respecting RENT (no PLOT) and category
  const availablePropertyTypes = useMemo(() => {
    let types: PropertyType[] = ['PLOT', 'HOUSE', 'PLAZA', 'SHOP'];
    if (category === 'RESIDENTIAL') {
      types = ['PLOT', 'HOUSE'];
    } else if (category === 'COMMERCIAL') {
      types = ['PLOT', 'PLAZA', 'SHOP'];
    }
    if (purpose === 'RENT') {
      types = types.filter((t) => t !== 'PLOT');
    }
    return types;
  }, [category, purpose]);

  const availableSizes = useMemo(() => {
    const set = new Set(SIZE_OPTIONS);
    listings.forEach((l) => {
      if (l.sizeLabel) set.add(l.sizeLabel);
    });
    return Array.from(set);
  }, [listings]);

  const filteredListings = useMemo(() => {
    const result = listings.filter((item) => {
      if (!item.isApproved) return false;
      if (selectedSocietyId !== 'ALL' && item.societyId !== selectedSocietyId) return false;
      if (purpose !== 'ALL' && item.purpose !== purpose) return false;
      if (areaStatus !== 'ALL' && item.areaStatus !== areaStatus) return false;
      if (blockName !== 'ALL' && item.blockName !== blockName) return false;
      if (category !== 'ALL' && item.category !== category) return false;
      if (propertyType !== 'ALL' && item.propertyType !== propertyType) return false;
      if (sizeFilter !== 'ALL' && item.sizeLabel !== sizeFilter) return false;
      return true;
    });

    if (sortBy === 'PRICE_ASC') {
      return [...result].sort((a, b) => a.pricePkr - b.pricePkr);
    }
    if (sortBy === 'PRICE_DESC') {
      return [...result].sort((a, b) => b.pricePkr - a.pricePkr);
    }
    return result;
  }, [
    listings,
    selectedSocietyId,
    purpose,
    areaStatus,
    blockName,
    category,
    propertyType,
    sizeFilter,
    sortBy,
  ]);

  const resetFilters = () => {
    onSelectSociety('ALL');
    setPurpose('ALL');
    setAreaStatus('ALL');
    setBlockName('ALL');
    setCategory('ALL');
    setPropertyType('ALL');
    setSizeFilter('ALL');
    setSortBy('LATEST');
  };

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-28">
      {/* Multi-Attribute Filter Bar */}
      <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-4 sm:p-5 mb-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#1F3B08]" />
            <h2 className="text-base sm:text-lg font-extrabold text-[#111111]">
              VERIFIED MARKETPLACE INVENTORY
            </h2>
            <span className="text-xs font-semibold text-[#1F3B08] bg-[#6BB11E]/15 px-2 py-0.5 rounded-md tabular-nums">
              {filteredListings.length} Listings
            </span>
          </div>

          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#1F3B08]/15 text-xs font-semibold text-[#5A6558] hover:text-[#111111] hover:bg-[#F5F7F4] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Filters
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {/* 1. Housing Society */}
          <div>
            <label className="block text-[11px] font-semibold text-[#5A6558] mb-1">
              Society
            </label>
            <select
              value={selectedSocietyId}
              onChange={(e) => {
                onSelectSociety(e.target.value);
                setBlockName('ALL');
              }}
              className="w-full px-2.5 py-2 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-medium text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
            >
              <option value="ALL">All Societies</option>
              {societies.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Purpose */}
          <div>
            <label className="block text-[11px] font-semibold text-[#5A6558] mb-1">
              Purpose
            </label>
            <select
              value={purpose}
              onChange={(e) => {
                const next = e.target.value as 'ALL' | ListingPurpose;
                setPurpose(next);
                if (next === 'RENT' && propertyType === 'PLOT') {
                  setPropertyType('ALL');
                }
              }}
              className="w-full px-2.5 py-2 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-medium text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
            >
              <option value="ALL">Sell & Rent</option>
              <option value="SELL">For Sale</option>
              <option value="RENT">For Rent</option>
            </select>
          </div>

          {/* 3. Area Status */}
          <div>
            <label className="block text-[11px] font-semibold text-[#5A6558] mb-1">
              Area Status
            </label>
            <select
              value={areaStatus}
              onChange={(e) => {
                setAreaStatus(e.target.value as 'ALL' | AreaStatus);
                setBlockName('ALL');
              }}
              className="w-full px-2.5 py-2 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-medium text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
            >
              <option value="ALL">All Areas</option>
              <option value="DEVELOPED">Developed</option>
              <option value="UNDER_DEVELOPED">Under-Developed</option>
            </select>
          </div>

          {/* 4. Block Name */}
          <div>
            <label className="block text-[11px] font-semibold text-[#5A6558] mb-1">
              Block / Sector
            </label>
            <select
              value={blockName}
              onChange={(e) => setBlockName(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-medium text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
            >
              <option value="ALL">All Blocks</option>
              {availableBlocks.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          {/* 5. Category */}
          <div>
            <label className="block text-[11px] font-semibold text-[#5A6558] mb-1">
              Category
            </label>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value as 'ALL' | PropertyCategory);
                setPropertyType('ALL');
              }}
              className="w-full px-2.5 py-2 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-medium text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
            >
              <option value="ALL">All Categories</option>
              <option value="RESIDENTIAL">Residential</option>
              <option value="COMMERCIAL">Commercial</option>
            </select>
          </div>

          {/* 6. Property Type */}
          <div>
            <label className="block text-[11px] font-semibold text-[#5A6558] mb-1">
              Property Type
            </label>
            <select
              value={propertyType}
              onChange={(e) => setPropertyType(e.target.value as 'ALL' | PropertyType)}
              className="w-full px-2.5 py-2 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-medium text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
            >
              <option value="ALL">All Types</option>
              {availablePropertyTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          {/* 7. Size */}
          <div>
            <label className="block text-[11px] font-semibold text-[#5A6558] mb-1">
              Plot / Unit Size
            </label>
            <select
              value={sizeFilter}
              onChange={(e) => setSizeFilter(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-medium text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
            >
              <option value="ALL">Any Size</option>
              {availableSizes.map((sz) => (
                <option key={sz} value={sz}>
                  {sz}
                </option>
              ))}
            </select>
          </div>

          {/* 8. Sort */}
          <div>
            <label className="block text-[11px] font-semibold text-[#5A6558] mb-1">
              Sort By
            </label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="w-full px-2.5 py-2 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs font-medium text-[#111111] focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
            >
              <option value="LATEST">Latest Verified</option>
              <option value="PRICE_ASC">Price: Low to High</option>
              <option value="PRICE_DESC">Price: High to Low</option>
            </select>
          </div>
        </div>
      </div>

      {/* Listings Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-white rounded-2xl border border-[#1F3B08]/10 overflow-hidden animate-pulse"
            >
              <div className="aspect-[4/3] bg-[#F5F7F4]" />
              <div className="p-4 space-y-3">
                <div className="h-4 w-1/3 bg-[#F5F7F4] rounded" />
                <div className="h-6 w-1/2 bg-[#F5F7F4] rounded" />
                <div className="h-4 w-3/4 bg-[#F5F7F4] rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredListings.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#1F3B08]/12 p-10 text-center">
          <h3 className="text-base font-bold text-[#111111]">
            No approved properties match your current filters
          </h3>
          <p className="mt-1.5 text-sm text-[#5A6558]">
            Try clearing a block, size, or category filter to view more verified inventory across Pakistani housing societies.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 px-5 py-2.5 rounded-xl bg-[#1F3B08] text-white text-sm font-semibold hover:bg-[#0F3A1A] transition-colors cursor-pointer"
          >
            Show All Verified Properties
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredListings.map((item) => {
            const soc = societyMap[item.societyId];
            return (
              <PropertyCard
                key={item.id}
                listing={item}
                societyLogoUrl={soc?.logoUrl}
                allowPlotNumber={soc ? soc.allowPlotNumber : true}
                onInterested={onInterested}
              />
            );
          })}
        </div>
      )}
    </section>
  );
};
