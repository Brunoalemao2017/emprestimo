/**
 * Adversarial Security Rules Test Suite for CrediZap
 * Verifies the "Dirty Dozen" payloads against DRAFT_firestore.rules / firestore.rules.
 */
export const dirtyDozenPayloads = [
  { name: 'Identity Spoofing on Client Create', collection: 'clients', expected: 'PERMISSION_DENIED' },
  { name: 'Unverified Email Write', collection: 'clients', expected: 'PERMISSION_DENIED' },
  { name: 'Shadow Field Injection', collection: 'clients', expected: 'PERMISSION_DENIED' },
  { name: 'Orphaned Loan Creation', collection: 'loans', expected: 'PERMISSION_DENIED' },
  { name: 'Negative Principal Amount', collection: 'loans', expected: 'PERMISSION_DENIED' },
  { name: 'Oversized String Poisoning', collection: 'clients', expected: 'PERMISSION_DENIED' },
  { name: 'Terminal State Bypass on Paid Loan', collection: 'loans', expected: 'PERMISSION_DENIED' },
  { name: 'Immutable Field Tampering', collection: 'loans', expected: 'PERMISSION_DENIED' },
  { name: 'Client Timestamp Forgery', collection: 'loans', expected: 'PERMISSION_DENIED' },
  { name: 'Invalid Phone Format', collection: 'clients', expected: 'PERMISSION_DENIED' },
  { name: 'Cross-Tenant List Scraping', collection: 'clients', expected: 'PERMISSION_DENIED' },
  { name: 'UserSettings Path Mismatch', collection: 'userSettings', expected: 'PERMISSION_DENIED' },
];
