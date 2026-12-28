export type UserRole = 'BUYER' | 'SELLER' | 'ADMIN';
export type AuthProviderType = 'google';

export type ApprovalAuthority =
  | 'LDA Approved'
  | 'RDA Approved'
  | 'DHA Autonomous'
  | 'CDA Approved'
  | 'TMA Approved'
  | 'FDA Approved'
  | 'NOC Under Process';

export type ListingPurpose = 'SELL' | 'RENT';
export type AreaStatus = 'DEVELOPED' | 'UNDER_DEVELOPED';
export type PropertyCategory = 'RESIDENTIAL' | 'COMMERCIAL';
export type PropertyType = 'PLOT' | 'HOUSE' | 'PLAZA' | 'SHOP';
export type ListingStatus = 'PENDING' | 'APPROVED' | 'DISAPPROVED';

export type RejectionTag =
  | 'WATERMARK_PHONE_DETECTED'
  | 'UNREALISTIC_PRICE'
  | 'INVALID_LOCATION'
  | 'UNCLEAR_MEDIA'
  | 'DUPLICATE_SUBMISSION';

export type LeadStatus =
  | 'NEW'
  | 'CONTACTED'
  | 'VIEWING_SCHEDULED'
  | 'DEAL_IN_PROGRESS'
  | 'CLOSED';

export const VALIDATION_LIMITS = {
  idMaxLength: 128,
  idPattern: /^[a-zA-Z0-9_-]+$/,
  displayNameMaxLength: 100,
  emailMaxLength: 160,
  phoneMaxLength: 20,
  societyNameMaxLength: 120,
  cityMaxLength: 60,
  descriptionMaxLength: 1500,
  societyDescriptionMaxLength: 600,
  nocNumberMaxLength: 80,
  transferOfficeMaxLength: 200,
  helplineMaxLength: 30,
  agentNameMaxLength: 80,
  agentPhoneMaxLength: 25,
  agentDesignationMaxLength: 80,
  blockNameMaxLength: 80,
  sizeLabelMaxLength: 40,
  plotNumberMaxLength: 40,
  mapsUrlMaxLength: 300,
  videoUrlMaxLength: 2000,
  rejectionReasonMaxLength: 500,
  maxPhotos: 5,
  maxBlocksPerList: 40,
  maxSizesPerList: 40,
  leadMessageMaxLength: 600,
  adminNotesMaxLength: 1000,
  officeAddressMaxLength: 300,
  managerPhotoUrlMaxLength: 200000,
  managerDescriptionMaxLength: 800,
  societyLogoUrlMaxLength: 200000,
} as const;

export const DEFAULT_PREDEFINED_SIZES: string[] = [
  '3 Marla',
  '3.5 Marla',
  '5 Marla',
  '7 Marla',
  '8 Marla',
  '10 Marla',
  '1 Kanal',
  '2 Kanal',
];

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phoneNumber: string;
  phoneVerified: boolean;
  role: UserRole;
  authProvider: AuthProviderType;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HousingSociety {
  id: string;
  name: string;
  city: string;
  logoUrl?: string;
  description: string;
  isComingSoon: boolean;
  approvalAuthority: ApprovalAuthority;
  nocNumber: string;
  transferOffice: string;
  helpline: string;
  developedBlocks: string[];
  underDevelopedBlocks: string[];
  predefinedSizes?: string[];
  allowSellFlow: boolean;
  allowRentFlow: boolean;
  allowUnderDeveloped: boolean;
  allowPlotNumber: boolean;
  agentName: string;
  agentPhone: string;
  agentDesignation: string;
  liveCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PropertyListing {
  id: string;
  societyId: string;
  societyName: string;
  city: string;
  purpose: ListingPurpose;
  areaStatus: AreaStatus;
  blockName: string;
  category: PropertyCategory;
  propertyType: PropertyType;
  sizeLabel: string;
  plotNumber: string;
  pricePkr: number;
  landCostPkr: number;
  developmentChargesPkr: number;
  paidAmountPkr: number;
  description: string;
  photos: string[];
  videoUrl: string;
  mapLat: number;
  mapLng: number;
  mapsUrl: string;
  sellerId: string;
  status: ListingStatus;
  isApproved: boolean;
  isRejected: boolean;
  rejectionTags: RejectionTag[];
  rejectionReason: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ListingSellerContact {
  listingId: string;
  sellerId: string;
  sellerName: string;
  sellerPhone: string;
  sellerEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BuyerLead {
  id: string;
  listingId: string;
  listingSummary: string;
  societyId: string;
  societyName: string;
  buyerId: string;
  buyerName: string;
  buyerPhone: string;
  message: string;
  status: LeadStatus;
  adminNotes: string;
  pricePkr?: number;
  closedDealValuePkr?: number;
  handledByManagerId?: string;
  handledByManagerName?: string;
  closedAt?: unknown;
  managerRead?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InterestClickEvent {
  id: string;
  societyId: string;
  societyName: string;
  listingId: string;
  listingSummary: string;
  userName?: string;
  createdAt: string;
  isReadByManager?: boolean;
}

export interface MonthlyPerformanceBucket {
  key: string; // e.g. '2026-12'
  label: string; // e.g. 'Dec 2026'
  leads: number;
  interestClicks: number;
  closedDeals: number;
  closedValuePkr: number;
}

export interface ManagerPerformanceSummary {
  managerId: string;
  managerName: string;
  managerEmail: string;
  managerPhotoUrl: string;
  societyId: string;
  societyName: string;
  isActive: boolean;
  totalClicks: number;
  totalLeads: number;
  newLeads: number;
  inProgressLeads: number;
  closedDeals: number;
  closedValuePkr: number;
  conversionRate: number;
  monthlyLeads: number;
  monthlyClicks: number;
  monthlyClosedDeals: number;
  monthlyClosedValuePkr: number;
  yearlyLeads: number;
  yearlyClicks: number;
  yearlyClosedDeals: number;
  yearlyClosedValuePkr: number;
  monthlySeries: MonthlyPerformanceBucket[];
}

export interface SocietyInterestSummary {
  totalClicks: number;
  unreadClicks: number;
  totalLeads: number;
  newLeads: number;
  contactedLeads: number;
  viewingScheduledLeads: number;
  inProgressLeads: number;
  closedDeals: number;
  closedValuePkr: number;
  conversionRate: number;
  monthlyClicks: number;
  monthlyLeads: number;
  monthlyClosedDeals: number;
  yearlyClicks: number;
  yearlyLeads: number;
  yearlyClosedDeals: number;
  monthlySeries: MonthlyPerformanceBucket[];
  byListingClicks: Record<string, number>;
}

/**
 * Housing Society Manager registry record managed by Master Admin.
 * Managers sign in strictly using their registered Gmail / Google account.
 */
export interface SocietyManager {
  id: string;
  societyId: string;
  societyName: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  officeAddress: string;
  photoUrl: string;
  description: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SocietyAnalytics {
  total: number;
  approved: number;
  pending: number;
  disapproved: number;
  sellCount: number;
  rentCount: number;
  residentialCount: number;
  commercialCount: number;
  developedCount: number;
  underDevCount: number;
  withVideoCount: number;
  totalSellValuePkr: number;
  avgSellPricePkr: number;
  avgMonthlyRentPkr: number;
  byBlock: Record<string, number>;
  bySize: Record<string, number>;
  byType: Record<string, number>;
}
