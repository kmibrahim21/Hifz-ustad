# Security Specification — Hifz Ustad Cloud Sync

## 1. Data Invariants
1. Every cloud workspace document at `/users/{userId}` belongs strictly to the authenticated Firebase user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. Users cannot list `/users` or read/write any other user's `/users/{otherUid}` document (PII isolation: protects email and guardian phone numbers).
3. `profile.uid` is immutable and must always equal `request.auth.uid` and the path `{userId}`.
4. `students` and `records` arrays are strictly capped at `<= 500` items to prevent document bloat / Denial-of-Wallet and stay well within Firestore's 1MB limit.
5. No arbitrary/shadow top-level or nested keys are allowed (`hasOnly(...)` enforced on top-level, `profile`, `settings`, and `personalKhatam`).

## 2. Adversarial "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. Unauthenticated read of `/users/user123`.
2. Authenticated `list` query on `/users`.
3. Cross-tenant `get` on `/users/victimUid` by `attackerUid`.
4. Cross-tenant `create` or `update` on `/users/victimUid` by `attackerUid`.
5. Unverified email user (`email_verified: false`) writing `/users/{uid}`.
6. Identity spoofing: `profile.uid` differs from `request.auth.uid`.
7. Shadow field injection at top level (e.g. `isAdmin: true`).
8. Shadow field injection inside `profile` (e.g. `role: 'superadmin'`).
9. Array exhaustion: `records` list with `501` items.
10. Resource poisoning: `activeStudentId` with a 500-character string or oversized `userId` path variable.
11. Missing required key (`records` omitted on `create`).
12. Invalid type (`students` passed as a string instead of a list, or `students[0]` missing `id`).
