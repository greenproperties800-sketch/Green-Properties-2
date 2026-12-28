import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {SEED_LISTINGS, SEED_SOCIETIES} from '../data/seedData';
import {OperationType, db, handleFirestoreError} from '../lib/firebase';
import {clampStr} from '../lib/formatters';
import {
  BuyerLead,
  DEFAULT_PREDEFINED_SIZES,
  HousingSociety,
  LeadStatus,
  ListingSellerContact,
  ListingStatus,
  PropertyListing,
  RejectionTag,
  SocietyManager,
  VALIDATION_LIMITS,
} from '../types/realestate';

export async function fetchPublicSocieties(): Promise<HousingSociety[]> {
  const path = 'societies';
  try {
    const q = query(collection(db, path), orderBy('name', 'asc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as HousingSociety;
      return {
        ...data,
        logoUrl: typeof data.logoUrl === 'string' ? data.logoUrl : '',
        predefinedSizes: Array.isArray(data.predefinedSizes)
          ? data.predefinedSizes
          : DEFAULT_PREDEFINED_SIZES,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchApprovedListings(): Promise<PropertyListing[]> {
  const path = 'listings';
  try {
    const q = query(
      collection(db, path),
      where('isApproved', '==', true),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PropertyListing);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchSellerOwnListings(uid: string): Promise<PropertyListing[]> {
  const path = 'listings';
  try {
    const q = query(
      collection(db, path),
      where('sellerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PropertyListing);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAdminAllListings(): Promise<PropertyListing[]> {
  const path = 'listings';
  try {
    const q = query(collection(db, path), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PropertyListing);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAdminSellerContacts(): Promise<Record<string, ListingSellerContact>> {
  const path = 'listingSellerContacts';
  try {
    const q = query(collection(db, path), limit(150));
    const snap = await getDocs(q);
    const map: Record<string, ListingSellerContact> = {};
    snap.docs.forEach((d) => {
      const data = d.data() as ListingSellerContact;
      map[data.listingId] = data;
    });
    return map;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAdminLeads(): Promise<BuyerLead[]> {
  const path = 'leads';
  try {
    const q = query(collection(db, path), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as BuyerLead);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchBuyerLeads(uid: string): Promise<BuyerLead[]> {
  const path = 'leads';
  try {
    const q = query(collection(db, path), where('buyerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as BuyerLead);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createPropertySubmission(
  listing: Omit<PropertyListing, 'createdAt' | 'updatedAt'>,
  sellerContact: Omit<ListingSellerContact, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const batch = writeBatch(db);
  const listingRef = doc(db, 'listings', listing.id);
  const contactRef = doc(db, 'listingSellerContacts', listing.id);

  const sanitizedListing: PropertyListing = {
    ...listing,
    societyName: clampStr(listing.societyName, VALIDATION_LIMITS.societyNameMaxLength),
    city: clampStr(listing.city, VALIDATION_LIMITS.cityMaxLength),
    blockName: clampStr(listing.blockName, VALIDATION_LIMITS.blockNameMaxLength),
    sizeLabel: clampStr(listing.sizeLabel, VALIDATION_LIMITS.sizeLabelMaxLength),
    plotNumber: clampStr(listing.plotNumber, VALIDATION_LIMITS.plotNumberMaxLength),
    description: clampStr(listing.description, VALIDATION_LIMITS.descriptionMaxLength),
    photos: listing.photos.slice(0, VALIDATION_LIMITS.maxPhotos),
    videoUrl: clampStr(listing.videoUrl, VALIDATION_LIMITS.videoUrlMaxLength),
    mapsUrl: clampStr(listing.mapsUrl, VALIDATION_LIMITS.mapsUrlMaxLength),
    rejectionReason: clampStr(listing.rejectionReason, VALIDATION_LIMITS.rejectionReasonMaxLength),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const sanitizedContact: ListingSellerContact = {
    listingId: sellerContact.listingId,
    sellerId: sellerContact.sellerId,
    sellerName: clampStr(sellerContact.sellerName, VALIDATION_LIMITS.displayNameMaxLength) || 'Seller',
    sellerPhone: clampStr(sellerContact.sellerPhone, VALIDATION_LIMITS.phoneMaxLength),
    sellerEmail: clampStr(sellerContact.sellerEmail, VALIDATION_LIMITS.emailMaxLength),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(listingRef, sanitizedListing);
  batch.set(contactRef, sanitizedContact);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `listings/${listing.id}`);
  }
}

export async function adminSaveSociety(
  society: Omit<HousingSociety, 'createdAt' | 'updatedAt'>,
  isNew: boolean
): Promise<void> {
  const path = `societies/${society.id}`;
  const ref = doc(db, 'societies', society.id);

  const payload = {
    ...society,
    name: clampStr(society.name, VALIDATION_LIMITS.societyNameMaxLength),
    city: clampStr(society.city, VALIDATION_LIMITS.cityMaxLength),
    logoUrl: clampStr(society.logoUrl || '', VALIDATION_LIMITS.societyLogoUrlMaxLength),
    description: clampStr(society.description, VALIDATION_LIMITS.societyDescriptionMaxLength),
    nocNumber: clampStr(society.nocNumber, VALIDATION_LIMITS.nocNumberMaxLength),
    transferOffice: clampStr(society.transferOffice, VALIDATION_LIMITS.transferOfficeMaxLength),
    helpline: clampStr(society.helpline, VALIDATION_LIMITS.helplineMaxLength),
    developedBlocks: society.developedBlocks.slice(0, VALIDATION_LIMITS.maxBlocksPerList),
    underDevelopedBlocks: society.underDevelopedBlocks.slice(0, VALIDATION_LIMITS.maxBlocksPerList),
    predefinedSizes: (society.predefinedSizes || DEFAULT_PREDEFINED_SIZES)
      .map((s) => clampStr(s, VALIDATION_LIMITS.sizeLabelMaxLength))
      .filter((s) => s.length >= 2 && s.toUpperCase() !== 'OTHERS')
      .slice(0, VALIDATION_LIMITS.maxSizesPerList),
    agentName: clampStr(society.agentName, VALIDATION_LIMITS.agentNameMaxLength),
    agentPhone: clampStr(society.agentPhone, VALIDATION_LIMITS.agentPhoneMaxLength),
    agentDesignation: clampStr(society.agentDesignation, VALIDATION_LIMITS.agentDesignationMaxLength),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function adminDeleteSociety(societyId: string): Promise<void> {
  const path = `societies/${societyId}`;
  try {
    await deleteDoc(doc(db, 'societies', societyId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function adminSaveListing(
  listing: Omit<PropertyListing, 'createdAt' | 'updatedAt'>,
  isNew: boolean,
  sellerContact?: Omit<ListingSellerContact, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const path = `listings/${listing.id}`;
  const listingRef = doc(db, 'listings', listing.id);

  const sanitized = {
    ...listing,
    societyName: clampStr(listing.societyName, VALIDATION_LIMITS.societyNameMaxLength),
    city: clampStr(listing.city, VALIDATION_LIMITS.cityMaxLength),
    blockName: clampStr(listing.blockName, VALIDATION_LIMITS.blockNameMaxLength),
    sizeLabel: clampStr(listing.sizeLabel, VALIDATION_LIMITS.sizeLabelMaxLength),
    plotNumber: clampStr(listing.plotNumber, VALIDATION_LIMITS.plotNumberMaxLength),
    description: clampStr(listing.description, VALIDATION_LIMITS.descriptionMaxLength),
    photos: listing.photos.slice(0, VALIDATION_LIMITS.maxPhotos),
    videoUrl: clampStr(listing.videoUrl, VALIDATION_LIMITS.videoUrlMaxLength),
    mapsUrl: clampStr(listing.mapsUrl, VALIDATION_LIMITS.mapsUrlMaxLength),
    rejectionReason: clampStr(listing.rejectionReason, VALIDATION_LIMITS.rejectionReasonMaxLength),
    updatedAt: serverTimestamp(),
  };

  try {
    const sanitizedContact = sellerContact
      ? {
          listingId: listing.id,
          sellerId: sellerContact.sellerId,
          sellerName:
            clampStr(sellerContact.sellerName, VALIDATION_LIMITS.displayNameMaxLength) ||
            'GREEN Properties Verified Desk',
          sellerPhone:
            clampStr(sellerContact.sellerPhone, VALIDATION_LIMITS.phoneMaxLength) ||
            '+923008006322',
          sellerEmail: clampStr(sellerContact.sellerEmail, VALIDATION_LIMITS.emailMaxLength),
        }
      : null;

    if (isNew) {
      const batch = writeBatch(db);
      batch.set(listingRef, {
        ...sanitized,
        createdAt: serverTimestamp(),
      });
      if (sanitizedContact) {
        batch.set(doc(db, 'listingSellerContacts', listing.id), {
          ...sanitizedContact,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } else {
      await updateDoc(listingRef, sanitized);
      if (sanitizedContact) {
        const contactRef = doc(db, 'listingSellerContacts', listing.id);
        const existingContact = await getDoc(contactRef);
        if (existingContact.exists()) {
          await updateDoc(contactRef, {
            sellerName: sanitizedContact.sellerName,
            sellerPhone: sanitizedContact.sellerPhone,
            sellerEmail: sanitizedContact.sellerEmail,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(contactRef, {
            ...sanitizedContact,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function adminModerateListing(
  listingId: string,
  status: ListingStatus,
  rejectionTags: RejectionTag[] = [],
  rejectionReason = ''
): Promise<void> {
  const path = `listings/${listingId}`;
  try {
    await updateDoc(doc(db, 'listings', listingId), {
      status,
      isApproved: status === 'APPROVED',
      isRejected: status === 'DISAPPROVED',
      rejectionTags: status === 'DISAPPROVED' ? rejectionTags.slice(0, 10) : [],
      rejectionReason:
        status === 'DISAPPROVED'
          ? clampStr(rejectionReason, VALIDATION_LIMITS.rejectionReasonMaxLength)
          : '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminDeleteListing(listingId: string): Promise<void> {
  const path = `listings/${listingId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'listings', listingId));
    batch.delete(doc(db, 'listingSellerContacts', listingId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function submitBuyerLead(
  lead: Omit<BuyerLead, 'status' | 'adminNotes' | 'closedDealValuePkr' | 'handledByManagerId' | 'handledByManagerName' | 'closedAt' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const path = `leads/${lead.id}`;
  try {
    const payload: Record<string, unknown> = {
      id: lead.id,
      listingId: lead.listingId,
      listingSummary: clampStr(lead.listingSummary, 200),
      societyId: lead.societyId,
      societyName: clampStr(lead.societyName, VALIDATION_LIMITS.societyNameMaxLength),
      buyerId: lead.buyerId,
      buyerName: clampStr(lead.buyerName, VALIDATION_LIMITS.displayNameMaxLength),
      buyerPhone: clampStr(lead.buyerPhone, VALIDATION_LIMITS.phoneMaxLength),
      message: clampStr(lead.message, VALIDATION_LIMITS.leadMessageMaxLength),
      status: 'NEW',
      adminNotes: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof lead.pricePkr === 'number' && Number.isFinite(lead.pricePkr) && lead.pricePkr >= 0) {
      payload.pricePkr = lead.pricePkr;
    }
    await setDoc(doc(db, 'leads', lead.id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function adminUpdateLeadStatus(
  leadId: string,
  status: LeadStatus,
  adminNotes: string,
  extra?: {
    closedDealValuePkr?: number;
    handledByManagerId?: string;
    handledByManagerName?: string;
    closedAt?: string | null;
  }
): Promise<void> {
  const path = `leads/${leadId}`;
  try {
    const payload: Record<string, unknown> = {
      status,
      adminNotes: clampStr(adminNotes, VALIDATION_LIMITS.adminNotesMaxLength),
      updatedAt: serverTimestamp(),
    };
    if (
      extra &&
      typeof extra.closedDealValuePkr === 'number' &&
      Number.isFinite(extra.closedDealValuePkr) &&
      extra.closedDealValuePkr >= 0
    ) {
      payload.closedDealValuePkr = extra.closedDealValuePkr;
    }
    if (extra?.handledByManagerId) {
      payload.handledByManagerId = clampStr(extra.handledByManagerId, 128);
    }
    if (extra?.handledByManagerName) {
      payload.handledByManagerName = clampStr(extra.handledByManagerName, 100);
    }
    if (status === 'CLOSED') {
      payload.closedAt =
        extra?.closedAt && typeof extra.closedAt === 'string'
          ? extra.closedAt.slice(0, 40)
          : new Date().toISOString();
    }
    await updateDoc(doc(db, 'leads', leadId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminUpsertSyncedLead(lead: BuyerLead): Promise<void> {
  const path = `leads/${lead.id}`;
  const ref = doc(db, 'leads', lead.id);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const payload: Record<string, unknown> = {
        status: lead.status,
        adminNotes: clampStr(lead.adminNotes || '', VALIDATION_LIMITS.adminNotesMaxLength),
        updatedAt: serverTimestamp(),
      };
      if (typeof lead.closedDealValuePkr === 'number' && Number.isFinite(lead.closedDealValuePkr)) {
        payload.closedDealValuePkr = Math.max(0, lead.closedDealValuePkr);
      }
      if (lead.handledByManagerId) {
        payload.handledByManagerId = clampStr(lead.handledByManagerId, 128);
      }
      if (lead.handledByManagerName) {
        payload.handledByManagerName = clampStr(lead.handledByManagerName, 100);
      }
      if (typeof lead.closedAt === 'string' && lead.closedAt) {
        payload.closedAt = lead.closedAt.slice(0, 40);
      }
      await updateDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

function normalizeManagerRecord(data: Partial<SocietyManager>): SocietyManager {
  return {
    id: data.id || '',
    societyId: data.societyId || '',
    societyName: data.societyName || '',
    fullName: data.fullName || '',
    email: (data.email || '').toLowerCase(),
    phoneNumber: data.phoneNumber || '',
    officeAddress: data.officeAddress || '',
    photoUrl: data.photoUrl || '',
    description: data.description || '',
    isActive: data.isActive !== false,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

export async function fetchPublicManagers(): Promise<SocietyManager[]> {
  const path = 'publicManagers';
  try {
    const q = query(
      collection(db, path),
      where('isActive', '==', true),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => normalizeManagerRecord(d.data() as Partial<SocietyManager>))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAdminManagers(): Promise<SocietyManager[]> {
  const path = 'managers';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => normalizeManagerRecord(d.data() as Partial<SocietyManager>))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adminSaveManager(
  manager: Omit<SocietyManager, 'createdAt' | 'updatedAt'>,
  isNew: boolean
): Promise<void> {
  const path = `managers/${manager.id}`;
  const privateRef = doc(db, 'managers', manager.id);
  const publicRef = doc(db, 'publicManagers', manager.id);
  const payload = {
    id: manager.id,
    societyId: manager.societyId,
    societyName: clampStr(manager.societyName, VALIDATION_LIMITS.societyNameMaxLength),
    fullName: clampStr(manager.fullName, VALIDATION_LIMITS.displayNameMaxLength),
    email: clampStr(manager.email.toLowerCase(), VALIDATION_LIMITS.emailMaxLength),
    phoneNumber: clampStr(manager.phoneNumber || '', VALIDATION_LIMITS.phoneMaxLength),
    officeAddress: clampStr(manager.officeAddress || '', VALIDATION_LIMITS.officeAddressMaxLength),
    photoUrl: clampStr(manager.photoUrl || '', VALIDATION_LIMITS.managerPhotoUrlMaxLength),
    description: clampStr(manager.description || '', VALIDATION_LIMITS.managerDescriptionMaxLength),
    isActive: Boolean(manager.isActive),
    updatedAt: serverTimestamp(),
  };
  try {
    const batch = writeBatch(db);
    if (isNew) {
      batch.set(privateRef, {
        ...payload,
        createdAt: serverTimestamp(),
      });
      batch.set(publicRef, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      const existingPrivate = await getDoc(privateRef);
      const existingPublic = await getDoc(publicRef);
      if (existingPrivate.exists()) {
        batch.update(privateRef, payload);
      } else {
        batch.set(privateRef, {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
      if (existingPublic.exists()) {
        batch.update(publicRef, payload);
      } else {
        batch.set(publicRef, {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function adminDeleteManager(managerId: string): Promise<void> {
  const path = `managers/${managerId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'managers', managerId));
    batch.delete(doc(db, 'publicManagers', managerId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function seedInitialMarketplaceData(adminUid: string): Promise<void> {
  const batch = writeBatch(db);

  for (const society of SEED_SOCIETIES) {
    batch.set(doc(db, 'societies', society.id), {
      ...society,
      logoUrl: society.logoUrl || '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const listing of SEED_LISTINGS) {
    batch.set(doc(db, 'listings', listing.id), {
      ...listing,
      sellerId: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'listingSellerContacts', listing.id), {
      listingId: listing.id,
      sellerId: adminUid,
      sellerName: 'GREEN Properties Verified Escrow Portfolio',
      sellerPhone: '+923008006322',
      sellerEmail: 'greenproperties800@gmail.com',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'societies_and_listings_seed');
  }
}
