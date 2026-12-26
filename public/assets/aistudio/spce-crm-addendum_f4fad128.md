# Dual-Pipeline Property \& Service CRM: Add-on Spec

This adds to the Build Kit. **Where the two differ, this file wins.**

> Status: concept requirements. Workflows, permit steps and fees need to be confirmed with SPCE Corp.

## 1\. Contacts and roles (linked records)

One contact can hold more than one role.

|Role|Fields|Links to|
|-|-|-|
|Unit Owner|portfolio size (calculated), fee structure (type, rate), payout schedule, active listings (calculated)|units, leases, owner statements|
|Tenant / Buyer|lease end date, move-in date, move-out date, payment status (current, due, overdue), preferred channel (SMS, email, Messenger, Instagram DM)|units, deals, leases, job orders|
|Vendor / Crew|trade (HVAC, pest control, movers, glass/repairs), availability, hourly rate, package rates|job orders|

Lease dates are stored on the lease and shown on the contact.

## 2\. Pipelines

These replace the earlier stages.

**Leasing \& Sales:** Inquiry → Viewing → Offer/Docs → Contract → Handover (plus Lost)

* Offer/Docs reserves the unit. Only one active reservation per unit.
* Contract requires a lease record (rent) or sale record.
* Handover requires a move-in or turnover date, then sets the unit to leased or sold.
* Lost requires a reason and releases that deal's reservation.

**Service \& Move-In:** DM/Quote Request → Site Check → Permit/Gate Pass (WPITS) → Scheduled Crew → QC Photo Sign-off → Invoice/Upsell (plus Cancelled)

* Permit fields: required (yes/no), status (not filed, filed, approved, rejected), reference number, valid from/to, building notes.
* Scheduled Crew requires quote approval, an assigned crew, and an approved permit when one is required.
* The visit date must fall within the permit's validity.
* Invoice/Upsell requires at least one QC photo and a sign-off by name and date.

## 3\. Renewal and upsell engine

|Trigger|Action|
|-|-|
|90, 60 and 30 days before lease end|Renewal task for the assigned agent|
|Every 3 months|Pest control suggestion|
|Every 6 months (editable)|AC cleaning suggestion|
|Contract signed|Move-in bundle offer|

Each reminder is created once per lease and date. It can be completed, snoozed or dismissed. A renewed lease cancels its open reminders. In the demo, reminders are in-app tasks with message drafts; nothing is sent.

## 4\. Executive dashboard KPIs

|KPI|Calculation|
|-|-|
|Occupancy rate|leased units ÷ managed rental units|
|Lease renewal rate|renewed leases ÷ leases that ended in the period|
|Open blockers|open job orders with a permit not approved or a passed due date|
|Ticket-to-close time|average days from request to invoice|
|Crew utilization|booked hours ÷ available hours|
|Revenue mix|recurring (management fees, service plans) vs. one-off (commissions, single jobs)|

Show a dash when the denominator is zero.

## Owner statements

For each owner and month: rent collected, less management fee and job costs charged to the owner, equals net payout. Export as CSV and a printable view.

```

