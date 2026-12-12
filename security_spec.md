# Security Specification — GREEN PROPERTIES (greenproperties.pk)

## 1. Data Invariants
1. **Role Isolation**: Users can only create `BUYER` or `SELLER` profiles for their own `request.auth.uid`. Users can never self-assign or escalate to `ADMIN`.
2. **Admin Authorization**: Admin operations require a verified Google account (`greenproperties800@gmail.com` with `email_verified == true`) or membership in `/admins/{uid}`.
3. **100% Agency Escrow Privacy**: Seller phone numbers and email addresses are stored exclusively in `/listingSellerContacts/{listingId}`, readable only by the listing owner or Admin. Public `/listings/{listingId}` documents contain zero seller PII.
4. **Listing Approval Gate**: Non-admin sellers can only create listings in `PENDING` state (`isApproved == false`, `isRejected == false`) referencing an existing housing society in `/societies/{societyId}`. Public queries (`get`/`list`) only access `isApproved == true` listings.
5. **Lead Escrow Workflow**: Authenticated buyers can only create leads for existing listings with initial status `NEW` and empty `adminNotes`. Only Admin can transition leads through `CONTACTED`, `VIEWING_SCHEDULED`, `DEAL_IN_PROGRESS`, and `CLOSED`.
6. **Temporal Integrity & Path Hardening**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), all strings/arrays have bounded sizes, and `createdAt`/`updatedAt` strictly equal `request.time`.

## 2. Dirty Dozen Adversarial Payloads
1. **Role Self-Escalation**: `users/{uid}` create with `{ role: 'ADMIN' }` by non-admin user -> `PERMISSION_DENIED`.
2. **Cross-User Profile Hijack**: `users/{otherUid}` create/update by attacker `uid` -> `PERMISSION_DENIED`.
3. **Profile Role Mutability**: `users/{uid}` update changing `role` from `BUYER` to `ADMIN` -> `PERMISSION_DENIED`.
4. **Self-Approved Listing**: `listings/{id}` create by seller with `{ status: 'APPROVED', isApproved: true }` -> `PERMISSION_DENIED`.
5. **Orphan Listing**: `listings/{id}` create referencing non-existent `societyId: 'fake_society'` -> `PERMISSION_DENIED`.
6. **Seller Identity Spoofing**: `listings/{id}` create with `sellerId` != `request.auth.uid` -> `PERMISSION_DENIED`.
7. **Post-Approval Seller Tampering**: Seller updating an `APPROVED` listing price -> `PERMISSION_DENIED`.
8. **Shadow Field Injection**: `listings/{id}` create with extra ghost field `featuredBoost: true` -> `PERMISSION_DENIED`.
9. **Public Scraping of Pending Listings**: Unauthenticated `list` on `/listings` without `isApproved == true` filter -> `PERMISSION_DENIED`.
10. **Seller PII Extraction**: Buyer calling `get` on `/listingSellerContacts/{listingId}` -> `PERMISSION_DENIED`.
11. **Lead Status Shortcutting**: Buyer creating lead with `status: 'CLOSED'` or non-empty `adminNotes` -> `PERMISSION_DENIED`.
12. **ID Poisoning**: Single-document write to `/listings/..%2Fadmin` or 200-char ID -> `PERMISSION_DENIED`.
