import React, {useEffect, useState} from 'react';
import {HousingSociety} from '../types/realestate';

export type SocietyLogoSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface SocietyLogoProps {
  societyId?: string;
  societyName: string;
  logoUrl?: string;
  size?: SocietyLogoSize;
  className?: string;
  /** Optional societies list to automatically resolve an uploaded logoUrl by societyId or name. */
  societies?: HousingSociety[];
}

const SIZE_CLASSES: Record<SocietyLogoSize, {box: string; radius: string; pad: string}> = {
  xs: {box: 'h-5 w-5', radius: 'rounded-md', pad: 'p-[1px]'},
  sm: {box: 'h-7 w-7', radius: 'rounded-lg', pad: 'p-0.5'},
  md: {box: 'h-9 w-9', radius: 'rounded-xl', pad: 'p-0.5'},
  lg: {box: 'h-12 w-12', radius: 'rounded-xl', pad: 'p-1'},
  xl: {box: 'h-16 w-16', radius: 'rounded-2xl', pad: 'p-1.5'},
};

/**
 * Maps known Pakistani housing societies to their real official logo image files
 * downloaded directly from their official websites and stored locally under /assets/societies/.
 */
export function getOfficialSocietyLogoPath(
  societyId?: string,
  societyName?: string
): string | undefined {
  const id = (societyId || '').trim().toLowerCase();
  const name = (societyName || '').trim().toLowerCase();
  const combined = `${id} ${name}`;

  if (id === 'dha-lahore' || (combined.includes('dha') && combined.includes('lahore'))) {
    return '/assets/societies/dha-lahore.png';
  }
  if (id === 'dha-city-karachi' || (combined.includes('dha') && combined.includes('karachi'))) {
    return '/assets/societies/dha-city-karachi.png';
  }
  if (
    id === 'bahria-town-lahore' ||
    id === 'bahria-town-isb' ||
    combined.includes('bahria')
  ) {
    return '/assets/societies/bahria-town.png';
  }
  if (id === 'capital-smart-city' || combined.includes('capital smart')) {
    return '/assets/societies/capital-smart-city.png';
  }
  if (id === 'gulberg-greens' || combined.includes('gulberg')) {
    return '/assets/societies/gulberg-greens.png';
  }
  return undefined;
}

export function findSocietyLogoUrl(
  societyId?: string,
  societyName?: string,
  societies?: HousingSociety[]
): string | undefined {
  if (societies && societies.length > 0) {
    if (societyId) {
      const byId = societies.find((s) => s.id === societyId);
      if (byId?.logoUrl) return byId.logoUrl;
    }
    if (societyName) {
      const norm = societyName.trim().toLowerCase();
      const byName = societies.find((s) => s.name.trim().toLowerCase() === norm);
      if (byName?.logoUrl) return byName.logoUrl;
    }
  }
  return getOfficialSocietyLogoPath(societyId, societyName);
}

function getSocietyInitials(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'HS';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

const MONOGRAM_TEXT_CLASSES: Record<SocietyLogoSize, string> = {
  xs: 'text-[8px]',
  sm: 'text-[10px]',
  md: 'text-xs',
  lg: 'text-[15px]',
  xl: 'text-lg',
};

export const SocietyLogo: React.FC<SocietyLogoProps> = ({
  societyId,
  societyName,
  logoUrl,
  size = 'sm',
  className = '',
  societies,
}) => {
  const resolvedUrl = (
    (logoUrl && logoUrl.trim()) ||
    findSocietyLogoUrl(societyId, societyName, societies) ||
    ''
  ).trim();
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl]);

  const sz = SIZE_CLASSES[size];

  if (resolvedUrl && !imgFailed) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden border border-slate-200/90 bg-white shadow-xs ${sz.box} ${sz.radius} ${sz.pad} ${className}`}
        title={societyName}
      >
        <img
          src={resolvedUrl}
          alt={`${societyName} official logo`}
          referrerPolicy="no-referrer"
          className="h-full w-full object-contain"
          onError={() => setImgFailed(true)}
        />
      </span>
    );
  }

  const initials = getSocietyInitials(societyName);
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden border border-[#1F3B08]/20 bg-[#1F3B08] text-white font-extrabold shadow-xs select-none ${sz.box} ${sz.radius} ${MONOGRAM_TEXT_CLASSES[size]} ${className}`}
      title={societyName}
    >
      {initials}
    </span>
  );
};
