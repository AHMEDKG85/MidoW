# Mido Optics Security Specification (Phase 0 — Core & Inventory)

## 1. Data Invariants

1. **Owner Isolation (`/customers/{customerId}` & `/inv_*`)**: Every customer and inventory document MUST belong to an authenticated, email-verified user (`ownerId == request.auth.uid`). No user can read, list, create, update, or delete another user's records.
2. **PII Isolation (`/track/{trackId}`)**: Public order tracking documents MUST NOT contain PII (`phone`, `email`, `address`). Direct single-document `get` is permitted only for valid unguessable tokens (`trackId.size() >= 8`), while `list` is strictly `false` to prevent scraping or enumeration.
3. **Referential & Atomic Integrity (`/track/{trackId}`, `/inv_counts/{sessionId}/items/{variantId}`)**: A `track` document cannot be created without a corresponding `customers/{customerId}` belonging to the same `ownerId`. A count item cannot be created or updated unless its parent `inv_counts/{sessionId}` belongs to the same `ownerId` and is in `draft` status.
4. **Immutable Ownership, Ledger & Creation Timestamps**: `ownerId`, `id`, `customerId`, `tok`, and `createdAt` cannot be modified after creation. `inv_movements` and `inv_purchases` are strictly immutable (`allow update, delete: if false;`), and `inv_saleLinks` enforces terminal `cancelled` locking and non-repeating transitions (`pending`/`shortfall` -> `deducted` -> `cancelled`).
5. **No Purchase Price Exposure**: Purchase price / cost fields (`cost`, `purchasePrice`, `wholesalePrice`) are omitted from all `inv_*` `hasOnly()` allowlists and rejected by rules.
6. **Non-Negative Stock & Movement Consistency**: `inv_variants.qty >= 0` and `inv_branchStock.qty >= 0` always (with `stockId == branchId + '__' + variantId`), and `inv_movements` enforces `qtyAfter == qtyBefore + delta`.
7. **Valid Path IDs & Bounded Payloads**: All document IDs satisfy `isValidId()` (`^[a-zA-Z0-9_-]+$`, `<= 128` chars), and all strings/arrays have strict `.size()` limits.
8. **First-Time PIN Protection & Customer Password Ownership (`/track/{trackId}`)**: `pinHash` stores only a salted SHA-256 hash (`sha256$<salt>$<hash>`). Customers holding `trackId` may update ONLY `['pinHash', 'pinCustomSet', 'updatedAt']` with `pinCustomSet == true`. Once `pinCustomSet == true`, shop admin sync updates MUST preserve the customer's `pinHash` and `pinCustomSet`.

## 2. The "Dirty Dozen" Attack Payloads (Must All Return `PERMISSION_DENIED`)

1. **Unauthenticated Customer/Inventory Read/Write**: Unauthenticated user tries `get` or `list` on `/customers` or `/inv_variants` or `setDoc` on `/inv_models/m_1`.
2. **Unverified Email Spoof**: Signed-in user with `email_verified: false` tries to create `/customers/cust_1` or `/inv_variants/var_1`.
3. **Identity Spoofing on Create**: Verified User A tries to create `/customers/cust_2` or `/inv_models/m_2` with `ownerId: "user_B"`.
4. **Cross-Tenant Read/List**: Verified User A queries `/customers` or `/inv_movements` without `where('ownerId', '==', uid)` or attempts `get` on User B's document.
5. **Shadow / Ghost Field Injection (Including Purchase Price)**: Verified User A tries to create or update `/inv_models/m_1` or `/inv_purchases/p_1` with `purchasePrice: 120` or `isAdmin: true`.
6. **Path ID Poisoning**: Verified User A attempts to write `/inv_variants/bad$id..1500chars...` exceeding 128 chars or containing invalid characters.
7. **Immutable Field & Ledger Tampering**: Verified User A tries to update or delete an `/inv_movements/mov_1` entry, or modify `ownerId`, `barcode`, or `createdAt` on `/inv_variants/var_1`.
8. **Forged Client Timestamp**: Verified User A sends `createdAt: Timestamp.fromMillis(1000)` instead of `serverTimestamp()` (`request.time`).
9. **Public Track Enumeration (`list` scraping)**: User calls `getDocs(collection(db, 'track'))` to enumerate all orders.
10. **Duplicate Sale Deduction / Cancelled Link Re-open**: Verified User A tries to transition `/inv_saleLinks/cust_1` from `deducted` -> `deducted` or `cancelled` -> `deducted`.
11. **Approved Count Tampering & Orphaned Count Items**: Verified User A tries to modify `/inv_counts/cnt_1/items/var_1` after `cnt_1.status == 'approved'`.
12. **Out-of-Bounds / Negative Stock / Type Poisoning**: Verified User A sends `qty: -5`, `price: -10`, `qtyAfter != qtyBefore + delta`, or `status: 'hacked'` to `/inv_variants/var_1`.
13. **Tracking Field Escalation / Custom PIN Overwrite (`/track/{trackId}`)**: Public customer tries to modify `delivered`, `total`, or `s` while updating their PIN, or sends a plaintext `pinHash`, or shop admin sync tries to overwrite `pinHash` after `pinCustomSet == true`.

