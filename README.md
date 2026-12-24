# Laya Estates CRM — Dual-Pipeline Property & Service CRM

A responsive CRM built for a fictional Metro Manila property management company (**Laya Estates**), covering Makati, BGC, and Quezon City portfolios in **PHP** with dates formatted like `23 Dec 2026`.

## Architecture
- **Frontend**: React 19 + TypeScript + Vite, Tailwind CSS v4, React Router, `@dnd-kit/core`, Recharts, Lucide icons.
- **Swappable Data Layer**: All reads, writes, and business rule transitions sit behind `src/data/repository.ts` (`CrmRepository`):
  - **Demo Mode (`src/data/demoRepository.ts`)**: Runs completely locally on `localStorage` with zero login or Firebase setup. Includes a sidebar role switcher (`Admin`, `Agent`, `Service Coordinator`) and a **Reset demo data** button.
  - **Firebase Mode (`src/data/firestoreRepository.ts`)**: Uses Firebase Authentication (Google sign-in via popup) and Cloud Firestore with `firestore.rules` enforcing RBAC permissions and preventing users from editing their own role.
- **Shared Business Rules (`src/data/businessRules.ts`)**: Enforced identically in both repositories (and mirrored in `firestore.rules` for Lost reasons, Job Order approval gates, and immutable activity logs).

## Seed Data (Demo Mode & Optional Admin Seed)
All records are clearly fictional with dates computed relative to today so alerts always appear:
- **25 contacts** (owners, tenants, buyers, leads)
- **15 units** across Makati (5), BGC (5), and Quezon City (5)
- **20 deals** distributed across `Inquiry` → `Lost`
- **8 active leases** (3 expiring within 60 days: +14, +32, +51 days)
- **12 job orders** across `Requested` → `Cancelled`
- **14 initial activity timeline entries**

## Setup Steps

### 1. Local Development (Demo Mode — zero setup)
```bash
npm install
npm run dev
```
Open the app in the browser. It starts in **Demo Mode** as Admin with the full Metro Manila dataset loaded into `localStorage`. Use the sidebar dropdown to test **Agent** and **Service Coordinator** views.

### 2. Firebase Mode (Google Sign-In + Cloud Firestore)
Firebase Web SDK configuration is loaded from `VITE_FIREBASE_*` environment variables (see `.env.example`) or the local gitignored `firebase-applet-config.json` provisioned by AI Studio. Hardened security rules live in `firestore.rules`.

1. Enable **Google** as a sign-in provider in Firebase Authentication.
2. Deploy or review `firestore.rules` (see `security_spec.md` for invariants and adversarial test cases):
   ```bash
   npx eslint firestore.rules
   ```
3. In the app sidebar, click **Sign in with Google**.
4. The bootstrapped admin email configured server-side in `firestore.rules` receives the `admin` role on first verified sign-in. Other new users receive the default `agent` role and **cannot** change their own `role` field. An admin can assign `service_coordinator` or `admin` roles in the `users` collection in Firestore.
5. When signing in as Admin to an empty Firestore database, click **Load sample data** in the sidebar footer to populate the Metro Manila dataset once.

### 3. Deploying to Netlify
The project includes `netlify.toml` (`command = "npm run build"`, `publish = "dist"`) and `public/_redirects` so React Router routes resolve on page refresh.

- **Option A — Git deploy (GitHub → Netlify)**: Push the repository to GitHub (`firebase-applet-config.json` is gitignored so credentials are never committed), import it in Netlify, and configure the `VITE_FIREBASE_*` variables from `.env.example` in **Netlify → Site configuration → Environment variables**. If omitted, the deployed app automatically runs in local **Demo Mode** without errors.
- **Option B — Manual deploy (Netlify Drop)**: Run `npm run build` locally and drag the generated `dist/` folder into Netlify Drop.
- **Firebase Sign-In on Netlify**: Demo Mode works immediately with no extra setup. To enable **Sign in with Google** on your live site, add your Netlify hostname (e.g., `your-site.netlify.app`) under **Firebase Console → Authentication → Settings → Authorized domains**.

## Roles & Permissions
| Role | Access |
| :--- | :--- |
| **Admin** | Full access: Dashboard, Property Pipeline, Service Pipeline, Units, Contacts, Leases, Audit Trail, and user role management. |
| **Agent** | Contacts, Units, Property Pipeline, Leases, and Dashboard. |
| **Service Coordinator** | Units (status updates) and Service Pipeline (job orders), plus Dashboard overview. |

*Note: Please review and harden `firestore.rules` for your specific organization's governance and tenant-isolation requirements before sharing the app broadly in production.*

## 7-Rule Manual Test Checklist
Use **Demo Mode** (as **Admin**) or a live Firebase Admin account to verify each rule. Click **Reset demo data** in the sidebar if you want a fresh baseline between tests.

- [ ] **Rule 1 — Single reservation per unit**:
  1. Go to **Property Pipeline**.
  2. Drag Deal `d-01` (Mikaela Santos on `MKT-VEL-16F`, currently already reserved by `d-14`) into **Reserved**.
  3. **Expected**: Blocked with policy error *"Action blocked by policy — MKT-VEL-16F already has an active reservation"*.
  4. Drag Deal `d-11` (Gabriel Flores on `MKT-SAL-11D`, currently `listed`) into **Reserved**.
  5. **Expected**: Succeeds; opening **Units → MKT-SAL-11D** shows status `Reserved`.

- [ ] **Rule 2 — Closing lease opens lease form; closing sale sets unit sold**:
  1. On **Property Pipeline**, drag a `lease` deal (e.g. `d-11` on `MKT-SAL-11D`) into **Closed**.
  2. **Expected**: The **Finalize lease agreement** modal opens pre-filled with rent, 2x deposit, dates, and payment day. Save the form.
  3. **Expected**: New active lease appears in **Leases**, deal moves to `Closed`, and unit status updates to `Leased`.
  4. Drag a `sale` deal (e.g. `d-12` on `BGC-VRB-22B`) into **Closed**.
  5. **Expected**: Unit status immediately updates to `Sold`.

- [ ] **Rule 3 — Lost requires reason & releases reservation**:
  1. Drag Deal `d-14` (currently `Reserved` on `MKT-VEL-16F`) into **Lost**.
  2. **Expected**: The **Mark deal as Lost** modal opens. Submitting blank fails validation.
  3. Enter a reason (e.g. *"Client relocated abroad"*) and click **Confirm Lost**.
  4. **Expected**: Deal moves to `Lost` with the reason stored, and `MKT-VEL-16F` returns from `Reserved` to `Listed`.

- [ ] **Rule 4 — Job order cannot move to In Progress before Approved**:
  1. Go to **Service Pipeline**.
  2. Drag a job order from **Requested**, **Assessment**, or **Quoted** (e.g. `j-01`) directly into **In Progress**.
  3. **Expected**: Blocked with policy error *"A job order must be Approved before moving to In Progress."*
  4. Move the same job to **Approved** first, then drag to **In Progress**.
  5. **Expected**: Succeeds.

- [ ] **Rule 5 — 60-day lease expiry alert with duplicate-free renewal follow-up**:
  1. Go to **Leases** (or **Dashboard**).
  2. **Expected**: 3 expiring leases appear in the amber alert panel (`MKT-SOL-14A`, `BGC-HRB-27A`, `QCY-ACA-07A`).
  3. Click **Create renewal follow-up** on `MKT-SOL-14A`.
  4. **Expected**: A new `Inquiry` deal (`Lease Renewal`) is created in **Property Pipeline**, and the button disables with *"Renewal open (Inquiry)"*, preventing duplicates.

- [ ] **Rule 6 — Ending a lease without renewal vacates the unit**:
  1. Go to **Leases** (or **Units → MKT-SOL-14A**).
  2. Click **End** on an active lease and choose **Set unit vacant** (or **End & relist unit**).
  3. **Expected**: Lease status becomes `Ended`, unit becomes `Vacant` (or `Listed`), and a **Relist unit** button appears on the Unit Detail page when vacant.

- [ ] **Rule 7 — Every stage change is logged in activities**:
  1. Open any unit detail page (`/units/:id`), deal modal, or job order modal after moving stages.
  2. **Expected**: The **Activity Timeline** shows timestamped `Status change` entries naming the user, previous stage, new stage, and any lost reason.
