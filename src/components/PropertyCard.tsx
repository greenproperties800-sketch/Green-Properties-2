import React, {useState} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import {formatCompactPkr, formatPkrPrice} from '../lib/formatters';
import {PropertyListing} from '../types/realestate';

interface PropertyCardProps {
  listing: PropertyListing;
  allowPlotNumber?: boolean;
  onInterested: (listing: PropertyListing) => void;
}

export const PropertyCard: React.FC<PropertyCardProps> = ({
  listing,
  allowPlotNumber = true,
  onInterested,
}) => {
  const mediaItems: Array<{type: 'photo' | 'video'; url: string}> = [
    ...listing.photos.slice(0, 5).map((url) => ({type: 'photo' as const, url})),
    ...(listing.videoUrl ? [{type: 'video' as const, url: listing.videoUrl}] : []),
  ];

  const [mediaIdx, setMediaIdx] = useState(0);
  const currentMedia = mediaItems[mediaIdx] || null;

  const nextMedia = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (mediaItems.length <= 1) return;
    setMediaIdx((i) => (i + 1) % mediaItems.length);
  };

  const prevMedia = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (mediaItems.length <= 1) return;
    setMediaIdx((i) => (i - 1 + mediaItems.length) % mediaItems.length);
  };

  const isUnderDevSale =
    listing.purpose === 'SELL' && listing.areaStatus === 'UNDER_DEVELOPED';

  return (
    <article className="bg-white rounded-2xl border border-[#1F3B08]/12 overflow-hidden flex flex-col justify-between hover:shadow-md transition-shadow">
      {/* Interactive Media Carousel (Up to 5 Photos + 1 Walkthrough Video) */}
      <div>
        <div className="relative aspect-[4/3] bg-[#0F3A1A]/10 overflow-hidden">
          {currentMedia ? (
            currentMedia.type === 'video' ? (
              <video
                src={currentMedia.url}
                controls
                className="w-full h-full object-cover bg-black"
              />
            ) : (
              <img
                src={currentMedia.url}
                alt={`${listing.sizeLabel} ${listing.propertyType} in ${listing.societyName}`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            )
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#F5F7F4] to-[#E7EFE2] text-[#1F3B08] p-4 text-center">
              <ShieldCheck className="w-8 h-8 text-[#6BB11E] mb-1.5" />
              <span className="text-xs font-semibold">{listing.societyName}</span>
            </div>
          )}

          {/* Top Gradient Scrim + Purpose / Area Status Tags */}
          <div className="absolute inset-x-0 top-0 p-3 flex items-center justify-between gap-2 bg-gradient-to-b from-black/55 to-transparent pointer-events-none">
            <span
              className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold tracking-wide text-white ${
                listing.purpose === 'SELL' ? 'bg-[#6BB11E]' : 'bg-[#1F3B08]'
              }`}
            >
              {listing.purpose === 'SELL' ? 'FOR SALE' : 'FOR RENT'}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-black/65 text-white text-[11px] font-medium backdrop-blur-xs">
              {listing.areaStatus === 'DEVELOPED' ? 'Developed' : 'Under Development'}
            </span>
          </div>

          {/* Media Carousel Controls */}
          {mediaItems.length > 1 && (
            <>
              <button
                type="button"
                onClick={prevMedia}
                aria-label="Previous media"
                className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={nextMedia}
                aria-label="Next media"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <div className="absolute bottom-2 inset-x-0 flex items-center justify-center gap-1.5 pointer-events-none">
                {mediaItems.map((m, idx) => (
                  <span
                    key={idx}
                    className={`h-1.5 rounded-full transition-all ${
                      idx === mediaIdx
                        ? 'w-4 bg-white'
                        : 'w-1.5 bg-white/60'
                    }`}
                  />
                ))}
              </div>
            </>
          )}

          {listing.videoUrl && currentMedia?.type !== 'video' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMediaIdx(mediaItems.length - 1);
              }}
              className="absolute bottom-2 right-2 px-2 py-1 rounded-md bg-black/75 text-white text-[10px] font-semibold flex items-center gap-1 hover:bg-black cursor-pointer"
            >
              <Film className="w-3 h-3 text-[#6BB11E]" />
              Video
            </button>
          )}
        </div>

        {/* Card Content */}
        <div className="p-4 space-y-3">
          {/* Unboxed Metadata Line + Price */}
          <div>
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#5A6558]">
              <span>{listing.category}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#111111] font-semibold">
                {listing.sizeLabel} {listing.propertyType}
              </span>
            </div>

            <div className="mt-1 flex items-baseline justify-between gap-2">
              <div className="text-xl font-extrabold text-[#1F3B08] tabular-nums">
                {formatPkrPrice(listing.pricePkr, listing.purpose)}
              </div>
            </div>
          </div>

          {/* Society, Block & Optional Plot Number */}
          <div className="text-sm font-semibold text-[#111111]">
            {listing.societyName}
            <span className="text-[#5A6558] font-normal">
              {' '}
              — {listing.blockName}
              {allowPlotNumber && listing.plotNumber ? ` (${listing.plotNumber})` : ''}
            </span>
          </div>

          {/* Under-Developed Sale Financial Breakdown */}
          {isUnderDevSale && (
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 p-2.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/10 text-[11px]">
              <div>
                <span className="text-[#5A6558] block">Total Land Cost</span>
                <strong className="text-[#111111] font-mono tabular-nums">
                  {formatCompactPkr(listing.landCostPkr)}
                </strong>
              </div>
              <div>
                <span className="text-[#5A6558] block">Dev Charges</span>
                <strong className="text-[#111111] font-mono tabular-nums">
                  {formatCompactPkr(listing.developmentChargesPkr)}
                </strong>
              </div>
              <div>
                <span className="text-[#5A6558] block">Paid Amount</span>
                <strong className="text-[#1F3B08] font-mono tabular-nums">
                  {formatCompactPkr(listing.paidAmountPkr)}
                </strong>
              </div>
              <div>
                <span className="text-[#5A6558] block">Asking Price</span>
                <strong className="text-[#1F3B08] font-mono tabular-nums">
                  {formatCompactPkr(listing.pricePkr)}
                </strong>
              </div>
            </div>
          )}

          {/* Description Snippet (prominent for Rent & informative for Sale) */}
          {listing.description && (
            <p className="text-xs text-[#5A6558] leading-relaxed line-clamp-2">
              {listing.description}
            </p>
          )}
        </div>
      </div>

      {/* Card Footer Actions (Google Maps Pin + Escrow Interested Button — ZERO Seller PII) */}
      <div className="px-4 pb-4 pt-2 border-t border-[#1F3B08]/8 flex items-center justify-between gap-2">
        <a
          href={listing.mapsUrl || `https://maps.google.com/?q=${listing.mapLat},${listing.mapLng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1F3B08] hover:underline whitespace-nowrap"
        >
          <MapPin className="w-3.5 h-3.5 text-[#6BB11E]" />
          Maps Pin
        </a>

        <button
          type="button"
          onClick={() => onInterested(listing)}
          className="px-4 py-2 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
        >
          Interested / Contact Agency
        </button>
      </div>
    </article>
  );
};
