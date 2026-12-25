import React, {useState} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Images,
  MapPin,
  Play,
} from 'lucide-react';
import {
  extractYouTubeVideoId,
  formatCompactPkr,
  formatPkrPrice,
} from '../lib/formatters';
import {PropertyListing} from '../types/realestate';
import {SocietyLogo} from './SocietyLogo';

interface PropertyCardProps {
  listing: PropertyListing;
  societyLogoUrl?: string;
  allowPlotNumber?: boolean;
  onInterested: (listing: PropertyListing) => void;
}

export const PropertyCard: React.FC<PropertyCardProps> = ({
  listing,
  societyLogoUrl,
  allowPlotNumber = true,
  onInterested,
}) => {
  const photos = listing.photos.slice(0, 5);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [showVideo, setShowVideo] = useState(false);

  const youtubeId = listing.videoUrl ? extractYouTubeVideoId(listing.videoUrl) : null;
  const hasVideo = Boolean(listing.videoUrl && listing.videoUrl.trim().length > 0);
  const currentPhoto = photos[photoIdx] || null;

  const nextPhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (photos.length <= 1) return;
    setPhotoIdx((i) => (i + 1) % photos.length);
  };

  const prevPhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (photos.length <= 1) return;
    setPhotoIdx((i) => (i - 1 + photos.length) % photos.length);
  };

  const isUnderDevSale =
    listing.purpose === 'SELL' && listing.areaStatus === 'UNDER_DEVELOPED';

  return (
    <article className="bg-white rounded-2xl border border-[#1F3B08]/12 overflow-hidden flex flex-col justify-between hover:shadow-md transition-shadow">
      {/* Interactive Photo Carousel + Left-Corner YouTube Video Tab */}
      <div>
        <div className="relative aspect-[4/3] bg-[#0F3A1A]/10 overflow-hidden">
          {showVideo && hasVideo ? (
            youtubeId ? (
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0`}
                title={`${listing.sizeLabel} ${listing.propertyType} Walkthrough`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="w-full h-full border-0 bg-black"
              />
            ) : (
              <video
                src={listing.videoUrl}
                controls
                className="w-full h-full object-cover bg-black"
              />
            )
          ) : currentPhoto ? (
            <img
              src={currentPhoto}
              alt={`${listing.sizeLabel} ${listing.propertyType} in ${listing.societyName}`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#F5F7F4] to-[#E7EFE2] text-[#1F3B08] p-4 text-center gap-2">
              <SocietyLogo
                societyId={listing.societyId}
                societyName={listing.societyName}
                logoUrl={societyLogoUrl}
                size="xl"
              />
              <span className="text-xs font-bold">{listing.societyName}</span>
            </div>
          )}

          {/* Top Gradient Scrim + Purpose / Area Status Tags */}
          {!showVideo && (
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
          )}

          {/* Photo Carousel Controls */}
          {!showVideo && photos.length > 1 && (
            <>
              <button
                type="button"
                onClick={prevPhoto}
                aria-label="Previous photo"
                className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={nextPhoto}
                aria-label="Next photo"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <div className="absolute bottom-2.5 right-3 flex items-center gap-1.5 pointer-events-none">
                {photos.map((_, idx) => (
                  <span
                    key={idx}
                    className={`h-1.5 rounded-full transition-all ${
                      idx === photoIdx ? 'w-4 bg-white' : 'w-1.5 bg-white/60'
                    }`}
                  />
                ))}
              </div>
            </>
          )}

          {/* Left-Corner YouTube Video Tab (Shown only when YouTube video link is provided) */}
          {hasVideo && (
            <div className="absolute bottom-2 left-2 z-10 flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowVideo((v) => !v);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer ${
                  showVideo
                    ? 'bg-[#1F3B08] text-white hover:bg-[#0F3A1A]'
                    : 'bg-black/80 text-white hover:bg-red-600'
                }`}
              >
                {showVideo ? (
                  <>
                    <Images className="w-3.5 h-3.5 text-[#6BB11E]" />
                    Photos
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 text-red-500 fill-red-500" />
                    YouTube Video
                  </>
                )}
              </button>
              {showVideo && (
                <a
                  href={listing.videoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="px-2 py-1 rounded-md bg-black/75 text-white text-[10px] font-semibold flex items-center gap-1 hover:bg-black"
                >
                  <ExternalLink className="w-3 h-3" />
                  Watch
                </a>
              )}
            </div>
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
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111111]">
            <SocietyLogo
              societyId={listing.societyId}
              societyName={listing.societyName}
              logoUrl={societyLogoUrl}
              size="sm"
            />
            <div className="min-w-0 leading-snug">
              <span>{listing.societyName}</span>
              <span className="text-[#5A6558] font-normal">
                {' '}
                — {listing.blockName}
                {allowPlotNumber && listing.plotNumber ? ` (${listing.plotNumber})` : ''}
              </span>
            </div>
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
