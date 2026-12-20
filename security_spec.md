# Security Specification — CrediZap

## 1. Data Invariants
1. **Owner Isolation**: Every `Client`, `Loan`, `Dispatch`, and `UserSettings` document belongs strictly to a single authenticated, email-verified user (`ownerId == request.auth.uid`). No cross-tenant reads, lists, updates, or deletes are permitted.
2. **Relational Integrity**: A `Loan` cannot be created without a valid `clientId` that exists after the write batch and belongs to the same `ownerId`. A `Dispatch` cannot be created without a valid `loanId` that exists after the write batch and belongs to the same `ownerId`.
3. **Terminal State Locking**: Once a `Loan` reaches `status == 'paid'`, its financial fields and status are locked against further modification.
4. **Temporal & Identity Immutability**: `ownerId`, `clientId`, `loanId`, and `createdAt` cannot be modified after creation. Server timestamps (`request.time`) are strictly enforced on `createdAt` and `updatedAt`.
5. **PII Protection**: Client phone numbers, CPFs, loan balances, Pix keys, and webhook URLs are never readable by unauthenticated or non-owner users.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Identity Spoofing on Client Create**: Creating `/clients/c1` with `ownerId: "victim_uid"` while authenticated as `attacker_uid`.
2. **Unverified Email Write**: Creating `/clients/c1` when `request.auth.token.email_verified == false`.
3. **Shadow / Ghost Field Injection**: Creating `/clients/c1` with an extra field `isAdmin: true` (blocked by `keys().hasOnly(...)`).
4. **Orphaned Loan Creation**: Creating `/loans/l1` pointing to a non-existent `clientId` or another user's `clientId`.
5. **Negative / Zero Principal Amount**: Creating `/loans/l1` with `principalAmount: -500` or `totalAmount: 0`.
6. **Oversized String / Resource Poisoning**: Creating `/clients/c1` with a 5,000-character `name` or a 1,000-character `clientId`.
7. **Terminal State Bypass**: Updating a `Loan` whose `existing().status == 'paid'` to reset `status: 'active'` or reduce `paidAmount`.
8. **Immutable Field Tampering**: Updating `/loans/l1` to change `ownerId`, `clientId`, or `createdAt`.
9. **Client Timestamp Forgery**: Creating `/loans/l1` with a backdated `createdAt` timestamp instead of `request.time`.
10. **Invalid Phone Format**: Creating `/clients/c1` with `phone: "abc<script>"` failing `^[0-9]{10,15}$`.
11. **Cross-Tenant List Scraping**: Querying `/clients`, `/loans`, or `/dispatches` without filtering by `ownerId == request.auth.uid`.
12. **UserSettings Path Mismatch**: Writing `/userSettings/other_uid` even when `ownerId` is set to `request.auth.uid`.
