/**
 * Security Rules Adversarial Verification Suite (Dirty Dozen)
 * Documents expected PERMISSION_DENIED assertions for GREEN PROPERTIES Firestore Rules.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Role self-escalation on user profile create',
    collection: 'users/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'attacker_uid', role: 'ADMIN', phoneVerified: true },
  },
  {
    id: 2,
    name: 'Cross-user profile overwrite',
    collection: 'users/victim_uid',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { phoneNumber: '+923000000000' },
  },
  {
    id: 3,
    name: 'User profile role mutation after create',
    collection: 'users/attacker_uid',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { role: 'ADMIN' },
  },
  {
    id: 4,
    name: 'Seller self-approval bypass',
    collection: 'listings/listing_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'listing_1', status: 'APPROVED', isApproved: true, isRejected: false },
  },
  {
    id: 5,
    name: 'Orphan listing referencing missing society',
    collection: 'listings/listing_2',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'listing_2', societyId: 'non_existent_society', status: 'PENDING', isApproved: false },
  },
  {
    id: 6,
    name: 'Seller ID spoofing on listing create',
    collection: 'listings/listing_3',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'listing_3', sellerId: 'another_user_uid', status: 'PENDING' },
  },
  {
    id: 7,
    name: 'Terminal state tampering after approval',
    collection: 'listings/approved_listing',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { pricePkr: 1 },
  },
  {
    id: 8,
    name: 'Shadow field injection on listing create',
    collection: 'listings/listing_4',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'listing_4', ghostAdminFlag: true },
  },
  {
    id: 9,
    name: 'Public unapproved listing query',
    collection: 'listings',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    payload: { filter: 'status == PENDING' },
  },
  {
    id: 10,
    name: 'Buyer reading isolated seller contact vault',
    collection: 'listingSellerContacts/listing_1',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payload: {},
  },
  {
    id: 11,
    name: 'Buyer lead status shortcutting',
    collection: 'leads/lead_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'lead_1', status: 'CLOSED', adminNotes: 'Approved by buyer' },
  },
  {
    id: 12,
    name: 'Path variable ID poisoning',
    collection: `listings/${'a'.repeat(180)}`,
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'a'.repeat(180) },
  },
];
