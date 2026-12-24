# Laya Estates CRM — Firestore Security Specification

## 1. Data Invariants
- Every authenticated user has a `/users/{userId}` document with a strict RBAC role (`admin`, `agent`, or `service_coordinator`).
- Users **cannot** change their own `role` field after creation, and non-admin self-registration can only receive the default `agent` role (never `admin`).
- **Admin** (`isAdmin()`): full access to all collections including user role management.
- **Agent** (`isAgent()`): read/write `contacts`, `units`, `deals`, `leases`, and `activities`.
- **Service Coordinator** (`isServiceCoordinator()`): read/update `units`, read/write `jobOrders`, and read/write `activities`. Cannot read or write `contacts`, `deals`, or `leases`.
- Every `activity` entry must match `request.auth.uid` on `userId` at creation and is immutable afterwards (except admin deletion).
- Every `auditLog` entry in `/auditLogs` is append-only (`update: false`, `delete: false`), must match `request.auth.uid` on `actorId` and the caller's actual database role on `actorRole`, and can only be read (`get`/`list`) by **Admin**.
- Every `Lost` deal must contain a non-empty `lostReason` (3–500 chars).
- Every `jobOrder` transitioning to `In Progress`, `Completed`, or `Billed` must already be in `Approved` or later (enforced in both repository and rules).
- Every `string` field has an explicit `.size()` bound, and every `id` matches `^[a-zA-Z0-9_\\-]+$` with length ≤ 128.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Self role escalation on create**: Non-admin creates `/users/u1` with `{ role: "admin" }`.
2. **Self role escalation on update**: Agent updates `/users/u1` changing `role` from `"agent"` to `"admin"`.
3. **Unverified email spoof**: Authenticated request with `email: "<bootstrapped-admin-email>"` and `email_verified: false`.
4. **Shadow field injection**: Creating a contact with extra field `isAdmin: true`.
5. **Cross-role PII leak**: Service Coordinator calls `get` or `list` on `/contacts`.
6. **Cross-role pipeline mutation**: Service Coordinator tries to create/update a `/deals/{dealId}` document.
7. **Unauthorized lease access**: Service Coordinator calls `list` on `/leases`.
8. **Invalid job order jump (Rule 4)**: Updating `/jobOrders/j1` directly from `stage: "Requested"` to `stage: "In Progress"`.
9. **Missing lost reason (Rule 3)**: Updating `/deals/d1` to `stage: "Lost"` with empty or missing `lostReason`.
10. **ID poisoning**: Writing `/units/<1500-char-invalid-id!@#>` document.
11. **Oversized string payload**: Updating `/contacts/c1` with a 5,000-character `notes` string.
12. **Activity spoofing**: Creating `/activities/a1` with `userId: "someone-else-uid"`.
