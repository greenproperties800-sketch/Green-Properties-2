import {getDownloadURL, ref, uploadBytes} from 'firebase/storage';
import {storage} from './firebase';
import {ListingPurpose, VALIDATION_LIMITS} from '../types/realestate';

export function formatPkrPrice(amount: number, purpose: ListingPurpose): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    return 'Price on Call';
  }

  let formatted = '';
  if (amount >= 10000000) {
    const crore = amount / 10000000;
    formatted = `PKR ${Number(crore.toFixed(2))} Crore`;
  } else if (amount >= 100000) {
    const lac = amount / 100000;
    formatted = `PKR ${Number(lac.toFixed(2))} Lac`;
  } else {
    formatted = `PKR ${Math.round(amount).toLocaleString('en-PK')}`;
  }

  return purpose === 'RENT' ? `${formatted} / Month` : formatted;
}

export function formatCompactPkr(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return 'PKR 0';
  if (amount >= 10000000) {
    return `PKR ${Number((amount / 10000000).toFixed(2))} Cr`;
  }
  if (amount >= 100000) {
    return `PKR ${Number((amount / 100000).toFixed(2))} Lac`;
  }
  return `PKR ${Math.round(amount).toLocaleString('en-PK')}`;
}

export function normalizePkPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-()]/g, '').trim();
  if (/^\+923\d{9}$/.test(cleaned)) return cleaned;
  if (/^923\d{9}$/.test(cleaned)) return `+${cleaned}`;
  if (/^03\d{9}$/.test(cleaned)) return `+92${cleaned.slice(1)}`;
  return null;
}

export function isValidPkPhone(raw: string): boolean {
  return normalizePkPhone(raw) !== null;
}

export function buildGoogleMapsUrl(lat: number, lng: number): string {
  const safeLat = Number.isFinite(lat) ? lat : 31.4697;
  const safeLng = Number.isFinite(lng) ? lng : 74.4094;
  return `https://maps.google.com/?q=${safeLat.toFixed(6)},${safeLng.toFixed(6)}`;
}

export function parseCoordsFromMapsUrl(url: string): {lat: number; lng: number} | null {
  const match = url.match(/(-?\d{1,2}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {lat, lng};
}

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const ALLOWED_YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

export function extractYouTubeVideoId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_YT_HOSTS.has(host)) return null;

    let candidate = '';
    if (host.includes('youtu.be')) {
      candidate = parsed.pathname.split('/').filter(Boolean)[0] || '';
    } else if (parsed.pathname === '/watch') {
      candidate = parsed.searchParams.get('v') || '';
    } else {
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['shorts', 'embed', 'live'].includes(parts[0])) {
        candidate = parts[1];
      }
    }
    return YOUTUBE_ID_REGEX.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export function normalizeYouTubeUrl(rawUrl: string): string | null {
  const id = extractYouTubeVideoId(rawUrl);
  return id ? `https://www.youtube.com/watch?v=${id}` : null;
}

export function sanitizeId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned || `item-${Date.now()}`;
}

export function clampStr(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

export async function compressImageToDataUrl(file: File, maxDim = 960, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      let dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length > 90000) {
        dataUrl = canvas.toDataURL('image/jpeg', 0.52);
      }
      resolve(dataUrl);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to decode selected image.'));
    };
    img.src = objectUrl;
  });
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

export async function uploadCompressedPhoto(
  file: File,
  listingId: string,
  index: number
): Promise<string> {
  const compressedDataUrl = await compressImageToDataUrl(file);
  try {
    const blob = await dataUrlToBlob(compressedDataUrl);
    const storageRef = ref(storage, `listings/${listingId}/photo_${index}_${Date.now()}.jpg`);
    const uploadPromise = uploadBytes(storageRef, blob, {contentType: 'image/jpeg'}).then((snap) =>
      getDownloadURL(snap.ref)
    );
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('storage-timeout')), 4500)
    );
    return await Promise.race([uploadPromise, timeoutPromise]);
  } catch {
    return compressedDataUrl;
  }
}

export async function uploadManagerPhoto(file: File, managerId: string): Promise<string> {
  const compressedDataUrl = await compressImageToDataUrl(file, 480, 0.72);
  try {
    const blob = await dataUrlToBlob(compressedDataUrl);
    const storageRef = ref(storage, `managers/${managerId}/avatar_${Date.now()}.jpg`);
    const uploadPromise = uploadBytes(storageRef, blob, {contentType: 'image/jpeg'}).then((snap) =>
      getDownloadURL(snap.ref)
    );
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('storage-timeout')), 4500)
    );
    return await Promise.race([uploadPromise, timeoutPromise]);
  } catch {
    return compressedDataUrl;
  }
}

export async function uploadSocietyLogo(file: File, societyId: string): Promise<string> {
  // Preserve transparency for PNG/WebP logos when small enough; otherwise scale to 320px
  const isTransparentFriendly =
    file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/svg+xml';

  const logoDataUrl = await new Promise<string>((resolve, reject) => {
    if (file.type === 'image/svg+xml') {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        if (result && result.length <= VALIDATION_LIMITS.societyLogoUrlMaxLength) {
          resolve(result);
        } else {
          reject(new Error('SVG logo file is too large. Please upload a PNG or JPG logo under 150 KB.'));
        }
      };
      reader.onerror = () => reject(new Error('Failed to read SVG logo file.'));
      reader.readAsDataURL(file);
      return;
    }

    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 320;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      if (isTransparentFriendly) {
        const pngUrl = canvas.toDataURL('image/png');
        if (pngUrl.length <= 120000) {
          resolve(pngUrl);
          return;
        }
      }
      let dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      if (dataUrl.length > 90000) {
        dataUrl = canvas.toDataURL('image/jpeg', 0.65);
      }
      resolve(dataUrl);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to decode selected logo image.'));
    };
    img.src = objectUrl;
  });

  try {
    const blob = await dataUrlToBlob(logoDataUrl);
    const contentType = blob.type || (file.type || 'image/png');
    const ext = contentType.includes('svg') ? 'svg' : contentType.includes('png') ? 'png' : 'jpg';
    const storageRef = ref(storage, `societies/${societyId}/logo_${Date.now()}.${ext}`);
    const uploadPromise = uploadBytes(storageRef, blob, {contentType}).then((snap) =>
      getDownloadURL(snap.ref)
    );
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('storage-timeout')), 4500)
    );
    return await Promise.race([uploadPromise, timeoutPromise]);
  } catch {
    return logoDataUrl;
  }
}

export async function uploadWalkthroughVideo(
  file: File,
  listingId: string
): Promise<{url: string; note?: string}> {
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('Walkthrough video must be under 25 MB.');
  }
  try {
    const ext = file.name.split('.').pop()?.toLowerCase() || 'mp4';
    const storageRef = ref(storage, `listings/${listingId}/walkthrough_${Date.now()}.${ext}`);
    const uploadPromise = uploadBytes(storageRef, file, {
      contentType: file.type || 'video/mp4',
    }).then((snap) => getDownloadURL(snap.ref));
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('storage-timeout')), 8000)
    );
    const url = await Promise.race([uploadPromise, timeoutPromise]);
    return {url};
  } catch {
    return {
      url: '',
      note: 'Firebase Storage bucket upload is unavailable in preview; listing saved without remote video stream.',
    };
  }
}

export function validateListingId(id: string): boolean {
  return id.length >= 1 && id.length <= VALIDATION_LIMITS.idMaxLength && VALIDATION_LIMITS.idPattern.test(id);
}

export function formatAppError(err: unknown, fallback = 'Operation failed.'): string {
  if (!(err instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(err.message) as {error?: string; path?: string};
    if (parsed && typeof parsed.error === 'string') {
      if (parsed.error.toLowerCase().includes('permission')) {
        return `Firestore permission denied (${parsed.path || 'database'}). Ensure you are signed in with Google as greenproperties800@gmail.com.`;
      }
      return parsed.error;
    }
  } catch {
    // non-JSON message
  }
  return err.message || fallback;
}
