import {
  Activity,
  AuditLog,
  Contact,
  CrmSnapshot,
  Deal,
  JobOrder,
  Lease,
  TeamMember,
  Unit,
} from '../types/crm';
import { addDaysISO, addDaysISOString } from '../utils/format';

export const DEMO_TEAM: TeamMember[] = [
  { id: 'usr-admin-1', name: 'Marga Villanueva', role: 'admin', email: 'marga.v@layaestates.example.ph' },
  { id: 'usr-agent-1', name: 'Paolo Reyes', role: 'agent', email: 'paolo.r@layaestates.example.ph' },
  { id: 'usr-agent-2', name: 'Clarisse Tan', role: 'agent', email: 'clarisse.t@layaestates.example.ph' },
  { id: 'usr-coord-1', name: 'Jerome Dizon', role: 'service_coordinator', email: 'jerome.d@layaestates.example.ph' },
];

function startOfMonthSafeISO(daysOffset = 0): string {
  const now = new Date();
  const maxDay = Math.max(1, now.getDate() - Math.abs(daysOffset));
  return new Date(now.getFullYear(), now.getMonth(), maxDay, 11, 15, 0).toISOString();
}

function previousMonthISO(day = 15): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() - 1, Math.min(day, 28), 14, 0, 0).toISOString();
}

export function buildSeedData(): CrmSnapshot {
  const contacts: Contact[] = [
    // Owners (6)
    { id: 'c-01', name: 'Roberto Alcaraz', phone: '+63 917 501 2214', email: 'roberto.alcaraz@example.ph', types: ['owner'], notes: 'Owns two Makati condos; prefers bank transfer via BPI.' },
    { id: 'c-02', name: 'Teresita Lim-Sy', phone: '+63 918 412 8890', email: 'teresita.limsy@example.ph', types: ['owner'], notes: 'Prefers long-term corporate leases (24+ months).' },
    { id: 'c-03', name: 'Arturo Pangilinan', phone: '+63 917 623 1145', email: 'arturo.p@example.ph', types: ['owner', 'buyer'], notes: 'Open to acquiring another BGC 1BR for rental yield.' },
    { id: 'c-04', name: 'Evelyn Mendoza', phone: '+63 920 331 9421', email: 'evelyn.mendoza@example.ph', types: ['owner'], notes: 'Based in Cebu; authorizes repairs up to ₱15,000 without callback.' },
    { id: 'c-05', name: 'Victorino Bautista', phone: '+63 917 884 3012', email: 'vic.bautista@example.ph', types: ['owner'], notes: 'Strict non-smoking policy across all Quezon City units.' },
    { id: 'c-06', name: 'Nadine Ocampo', phone: '+63 919 710 4482', email: 'nadine.ocampo@example.ph', types: ['owner'], notes: 'Requests quarterly statement by the 5th of each month.' },
    // Tenants (8)
    { id: 'c-07', name: 'Rafael Soriano', phone: '+63 917 302 1844', email: 'rafael.soriano@example.ph', types: ['tenant'], notes: 'Software architect. Current lease ending soon; considering renewal.' },
    { id: 'c-08', name: 'Hana Kobayashi', phone: '+63 918 920 5517', email: 'hana.kobayashi@example.ph', types: ['tenant'], notes: 'Expat consultant assigned in BGC. Pays rent via PDCs.' },
    { id: 'c-09', name: 'Danilo Mercado', phone: '+63 917 445 6791', email: 'danilo.mercado@example.ph', types: ['tenant'], notes: 'Small family with one indoor cat. Good payment record.' },
    { id: 'c-10', name: 'Bianca Navarro', phone: '+63 927 118 2033', email: 'bianca.navarro@example.ph', types: ['tenant'], notes: 'Doctor at Makati Med; works night shifts, prefers quiet calls.' },
    { id: 'c-11', name: 'Kevin Chua', phone: '+63 917 779 3402', email: 'kevin.chua@example.ph', types: ['tenant'], notes: 'Corporate-sponsored lease through Northstar Logistics.' },
    { id: 'c-12', name: 'Sophia De Vera', phone: '+63 915 662 7810', email: 'sophia.devera@example.ph', types: ['tenant'], notes: 'Design director; asked about adding balcony planters.' },
    { id: 'c-13', name: 'Marco Antonio Cruz', phone: '+63 917 204 9981', email: 'marco.cruz@example.ph', types: ['tenant'], notes: 'Regional sales lead. Travels twice a month.' },
    { id: 'c-14', name: 'Andrea Pascual', phone: '+63 918 553 1209', email: 'andrea.pascual@example.ph', types: ['tenant'], notes: 'Attorney working near Vertis North. Always pays early.' },
    // Buyers (5)
    { id: 'c-15', name: 'Lorenzo Aquino', phone: '+63 917 912 3340', email: 'lorenzo.aquino@example.ph', types: ['buyer'], notes: 'Pre-approved home loan with Metrobank up to ₱16M.' },
    { id: 'c-16', name: 'Camille Serrano', phone: '+63 917 654 2180', email: 'camille.serrano@example.ph', types: ['buyer'], notes: 'Cash buyer looking for turnkey BGC 2BR investment.' },
    { id: 'c-17', name: 'Enrique Tolentino', phone: '+63 922 419 7732', email: 'enrique.t@example.ph', types: ['buyer'], notes: 'Completed purchase of Harborlight 19B this month.' },
    { id: 'c-18', name: 'Giselle Ong', phone: '+63 917 380 5192', email: 'giselle.ong@example.ph', types: ['buyer', 'lead'], notes: 'Comparing Makati Legazpi vs Salcedo 1BR resale prices.' },
    { id: 'c-19', name: 'Francis Del Rosario', phone: '+63 918 701 6644', email: 'francis.dr@example.ph', types: ['buyer'], notes: 'Needs parking slot included in total contract price.' },
    // Leads (6)
    { id: 'c-20', name: 'Mikaela Santos', phone: '+63 917 518 0923', email: 'mikaela.santos@example.ph', types: ['lead'], notes: 'Inquired via property portal for pet-friendly 1BR in Makati.' },
    { id: 'c-21', name: 'Gabriel Flores', phone: '+63 927 894 1150', email: 'gabriel.flores@example.ph', types: ['lead'], notes: 'Relocating from Davao in 45 days; budget ₱48k–₱60k.' },
    { id: 'c-22', name: 'Patricia Co', phone: '+63 917 266 4819', email: 'patricia.co@example.ph', types: ['lead', 'tenant'], notes: 'Needs 2BR near international school in BGC.' },
    { id: 'c-23', name: 'Nathaniel Ramos', phone: '+63 915 390 7721', email: 'nathaniel.ramos@example.ph', types: ['lead'], notes: 'Looking for semi-furnished QC studio near MRT.' },
    { id: 'c-24', name: 'Isabelle Tan-Lee', phone: '+63 917 833 2504', email: 'isabelle.tl@example.ph', types: ['lead'], notes: 'Referred by Teresita Lim-Sy. Viewing scheduled next week.' },
    { id: 'c-25', name: 'Ramon Castillo', phone: '+63 919 448 9065', email: 'ramon.castillo@example.ph', types: ['lead'], notes: 'Corporate relocation HR contact requesting 2-unit quote.' },
  ];

  const units: Unit[] = [
    // Makati (5)
    { id: 'u-01', code: 'MKT-SOL-14A', building: 'Solstice Residences', city: 'Makati', type: '1BR', sizeSqm: 52, furnishing: 'Fully Furnished', ownerId: 'c-01', listingType: 'rent', price: 48000, status: 'leased' },
    { id: 'u-02', code: 'MKT-SOL-21C', building: 'Solstice Residences', city: 'Makati', type: '2BR', sizeSqm: 84, furnishing: 'Fully Furnished', ownerId: 'c-01', listingType: 'rent', price: 78000, status: 'leased' },
    { id: 'u-03', code: 'MKT-VEL-08B', building: 'Velvet Courtyard', city: 'Makati', type: '1BR', sizeSqm: 46, furnishing: 'Semi-Furnished', ownerId: 'c-02', listingType: 'rent', price: 42000, status: 'leased' },
    { id: 'u-04', code: 'MKT-VEL-16F', building: 'Velvet Courtyard', city: 'Makati', type: '2BR', sizeSqm: 76, furnishing: 'Fully Furnished', ownerId: 'c-04', listingType: 'rent', price: 68000, status: 'reserved' },
    { id: 'u-05', code: 'MKT-SAL-11D', building: 'Salcedo Terraces', city: 'Makati', type: '1BR', sizeSqm: 50, furnishing: 'Semi-Furnished', ownerId: 'c-06', listingType: 'rent', price: 46000, status: 'listed' },
    // BGC (5)
    { id: 'u-06', code: 'BGC-HRB-27A', building: 'Harborlight Tower', city: 'BGC', type: '2BR', sizeSqm: 92, furnishing: 'Fully Furnished', ownerId: 'c-02', listingType: 'rent', price: 112000, status: 'leased' },
    { id: 'u-07', code: 'BGC-HRB-12C', building: 'Harborlight Tower', city: 'BGC', type: '1BR', sizeSqm: 58, furnishing: 'Fully Furnished', ownerId: 'c-03', listingType: 'rent', price: 64000, status: 'leased' },
    { id: 'u-08', code: 'BGC-VRB-09E', building: 'Verbena Park Suites', city: 'BGC', type: '3BR', sizeSqm: 128, furnishing: 'Fully Furnished', ownerId: 'c-03', listingType: 'rent', price: 145000, status: 'leased' },
    { id: 'u-09', code: 'BGC-VRB-22B', building: 'Verbena Park Suites', city: 'BGC', type: '2BR', sizeSqm: 89, furnishing: 'Semi-Furnished', ownerId: 'c-04', listingType: 'sale', price: 19800000, status: 'reserved' },
    { id: 'u-10', code: 'BGC-HRB-19B', building: 'Harborlight Tower', city: 'BGC', type: '2BR', sizeSqm: 86, furnishing: 'Fully Furnished', ownerId: 'c-02', listingType: 'sale', price: 18400000, status: 'sold' },
    // Quezon City (5)
    { id: 'u-11', code: 'QCY-ACA-07A', building: 'Acacia Terraces', city: 'Quezon City', type: '2BR', sizeSqm: 68, furnishing: 'Semi-Furnished', ownerId: 'c-05', listingType: 'rent', price: 38000, status: 'leased' },
    { id: 'u-12', code: 'QCY-ACA-15C', building: 'Acacia Terraces', city: 'Quezon City', type: '1BR', sizeSqm: 44, furnishing: 'Fully Furnished', ownerId: 'c-05', listingType: 'rent', price: 32000, status: 'leased' },
    { id: 'u-13', code: 'QCY-LND-10D', building: 'Linden Suites', city: 'Quezon City', type: 'Studio', sizeSqm: 31, furnishing: 'Semi-Furnished', ownerId: 'c-06', listingType: 'rent', price: 24000, status: 'listed' },
    { id: 'u-14', code: 'QCY-LND-04B', building: 'Linden Suites', city: 'Quezon City', type: '2BR', sizeSqm: 72, furnishing: 'Unfurnished', ownerId: 'c-05', listingType: 'sale', price: 8900000, status: 'vacant' },
    { id: 'u-15', code: 'QCY-ACA-18F', building: 'Acacia Terraces', city: 'Quezon City', type: '1BR', sizeSqm: 45, furnishing: 'Unfurnished', ownerId: 'c-06', listingType: 'rent', price: 29000, status: 'vacant' },
  ];

  // 8 active leases — 3 expiring within 60 days (+14, +32, +51)
  const leases: Lease[] = [
    { id: 'l-01', unitId: 'u-01', tenantId: 'c-07', startDate: addDaysISO(-351), endDate: addDaysISO(14), monthlyRent: 48000, deposit: 96000, paymentDay: 5, status: 'active' },
    { id: 'l-02', unitId: 'u-06', tenantId: 'c-08', startDate: addDaysISO(-333), endDate: addDaysISO(32), monthlyRent: 112000, deposit: 224000, paymentDay: 1, status: 'active' },
    { id: 'l-03', unitId: 'u-11', tenantId: 'c-09', startDate: addDaysISO(-314), endDate: addDaysISO(51), monthlyRent: 38000, deposit: 76000, paymentDay: 10, status: 'active' },
    { id: 'l-04', unitId: 'u-02', tenantId: 'c-10', startDate: addDaysISO(-220), endDate: addDaysISO(145), monthlyRent: 78000, deposit: 156000, paymentDay: 15, status: 'active' },
    { id: 'l-05', unitId: 'u-03', tenantId: 'c-11', startDate: addDaysISO(-155), endDate: addDaysISO(210), monthlyRent: 42000, deposit: 84000, paymentDay: 1, status: 'active' },
    { id: 'l-06', unitId: 'u-07', tenantId: 'c-12', startDate: addDaysISO(-177), endDate: addDaysISO(188), monthlyRent: 64000, deposit: 128000, paymentDay: 20, status: 'active' },
    { id: 'l-07', unitId: 'u-08', tenantId: 'c-13', startDate: addDaysISO(-90), endDate: addDaysISO(275), monthlyRent: 145000, deposit: 290000, paymentDay: 5, status: 'active' },
    { id: 'l-08', unitId: 'u-12', tenantId: 'c-14', startDate: addDaysISO(-55), endDate: addDaysISO(310), monthlyRent: 32000, deposit: 64000, paymentDay: 1, status: 'active' },
  ];

  // 20 deals across all 7 Property stages
  const deals: Deal[] = [
    // Inquiry (4)
    { id: 'd-01', contactId: 'c-20', unitId: 'u-04', agentId: 'usr-agent-1', type: 'lease', stage: 'Inquiry', value: 68000, source: 'Property Portal', nextFollowUp: addDaysISO(-3), createdAt: addDaysISOString(-9) },
    { id: 'd-02', contactId: 'c-23', unitId: 'u-13', agentId: 'usr-agent-2', type: 'lease', stage: 'Inquiry', value: 24000, source: 'Social Media', nextFollowUp: addDaysISO(2), createdAt: addDaysISOString(-6) },
    { id: 'd-03', contactId: 'c-18', unitId: 'u-14', agentId: 'usr-agent-1', type: 'sale', stage: 'Inquiry', value: 8900000, source: 'Website Form', nextFollowUp: addDaysISO(-1), createdAt: addDaysISOString(-5) },
    { id: 'd-04', contactId: 'c-25', unitId: 'u-15', agentId: 'usr-agent-2', type: 'lease', stage: 'Inquiry', value: 29000, source: 'Corporate Desk', nextFollowUp: addDaysISO(4), createdAt: addDaysISOString(-4) },
    // Qualified (3)
    { id: 'd-05', contactId: 'c-21', unitId: 'u-05', agentId: 'usr-agent-1', type: 'lease', stage: 'Qualified', value: 46000, source: 'Referral', nextFollowUp: addDaysISO(-2), createdAt: addDaysISOString(-12) },
    { id: 'd-06', contactId: 'c-19', unitId: 'u-14', agentId: 'usr-agent-2', type: 'sale', stage: 'Qualified', value: 8900000, source: 'Property Portal', nextFollowUp: addDaysISO(3), createdAt: addDaysISOString(-11) },
    { id: 'd-07', contactId: 'c-22', unitId: 'u-13', agentId: 'usr-agent-2', type: 'lease', stage: 'Qualified', value: 24000, source: 'Walk-in', nextFollowUp: addDaysISO(5), createdAt: addDaysISOString(-10) },
    // Viewing (3)
    { id: 'd-08', contactId: 'c-24', unitId: 'u-05', agentId: 'usr-agent-1', type: 'lease', stage: 'Viewing', value: 46000, source: 'Referral', nextFollowUp: addDaysISO(1), createdAt: addDaysISOString(-14) },
    { id: 'd-09', contactId: 'c-15', unitId: 'u-14', agentId: 'usr-agent-1', type: 'sale', stage: 'Viewing', value: 8700000, source: 'Open House', nextFollowUp: addDaysISO(0), createdAt: addDaysISOString(-16) },
    { id: 'd-10', contactId: 'c-20', unitId: 'u-15', agentId: 'usr-agent-2', type: 'lease', stage: 'Viewing', value: 29000, source: 'Property Portal', nextFollowUp: addDaysISO(-4), createdAt: addDaysISOString(-15) },
    // Negotiation (3)
    { id: 'd-11', contactId: 'c-21', unitId: 'u-05', agentId: 'usr-agent-1', type: 'lease', stage: 'Negotiation', value: 45000, source: 'Referral', nextFollowUp: addDaysISO(1), createdAt: addDaysISOString(-18) },
    { id: 'd-12', contactId: 'c-15', unitId: 'u-09', agentId: 'usr-agent-1', type: 'sale', stage: 'Negotiation', value: 19500000, source: 'Broker Network', nextFollowUp: addDaysISO(2), createdAt: addDaysISOString(-21) },
    { id: 'd-13', contactId: 'c-22', unitId: 'u-13', agentId: 'usr-agent-2', type: 'lease', stage: 'Negotiation', value: 23000, source: 'Walk-in', nextFollowUp: addDaysISO(-5), createdAt: addDaysISOString(-19) },
    // Reserved (2 — one per reserved unit!)
    { id: 'd-14', contactId: 'c-24', unitId: 'u-04', agentId: 'usr-agent-1', type: 'lease', stage: 'Reserved', value: 68000, source: 'Referral', nextFollowUp: addDaysISO(3), createdAt: addDaysISOString(-25) },
    { id: 'd-15', contactId: 'c-16', unitId: 'u-09', agentId: 'usr-agent-2', type: 'sale', stage: 'Reserved', value: 19800000, source: 'Website Form', nextFollowUp: addDaysISO(6), createdAt: addDaysISOString(-27) },
    // Closed (3 — 2 this month, 1 last month)
    { id: 'd-16', contactId: 'c-14', unitId: 'u-12', agentId: 'usr-agent-2', type: 'lease', stage: 'Closed', value: 32000, source: 'Property Portal', nextFollowUp: addDaysISO(30), closedAt: startOfMonthSafeISO(4), createdAt: addDaysISOString(-42) },
    { id: 'd-17', contactId: 'c-13', unitId: 'u-08', agentId: 'usr-agent-1', type: 'lease', stage: 'Closed', value: 145000, source: 'Corporate Desk', nextFollowUp: addDaysISO(45), closedAt: previousMonthISO(18), createdAt: addDaysISOString(-68) },
    { id: 'd-18', contactId: 'c-17', unitId: 'u-10', agentId: 'usr-agent-1', type: 'sale', stage: 'Closed', value: 18400000, source: 'Broker Network', nextFollowUp: addDaysISO(15), closedAt: startOfMonthSafeISO(2), createdAt: addDaysISOString(-50) },
    // Lost (2)
    { id: 'd-19', contactId: 'c-18', unitId: 'u-09', agentId: 'usr-agent-2', type: 'sale', stage: 'Lost', value: 19800000, source: 'Property Portal', nextFollowUp: addDaysISO(-12), lostReason: 'Buyer selected a larger unit in Ortigas within the same budget.', createdAt: addDaysISOString(-35) },
    { id: 'd-20', contactId: 'c-23', unitId: 'u-05', agentId: 'usr-agent-1', type: 'lease', stage: 'Lost', value: 46000, source: 'Social Media', nextFollowUp: addDaysISO(-8), lostReason: 'Move-in date postponed by employer to next quarter.', createdAt: addDaysISOString(-29) },
  ];

  // 12 job orders across all 8 Service stages
  const jobOrders: JobOrder[] = [
    { id: 'j-01', unitId: 'u-01', requesterId: 'c-07', title: 'AC deep cleaning & freon check', description: 'Bedroom split-type unit cooling slowly ahead of lease turnover.', category: 'repair', priority: 'medium', stage: 'Requested', assignee: 'Rico Mateo (HVAC)', estimate: 4500, actualCost: 0, dueDate: addDaysISO(4), createdAt: addDaysISOString(-2) },
    { id: 'j-02', unitId: 'u-15', requesterId: 'c-06', title: 'Move-in repainting quote', description: 'Full interior touch-up in matte warm white before relisting.', category: 'renovation', priority: 'low', stage: 'Requested', assignee: 'Unassigned', estimate: 18000, actualCost: 0, dueDate: addDaysISO(14), createdAt: addDaysISOString(-1) },
    { id: 'j-03', unitId: 'u-06', requesterId: 'c-08', title: 'Under-sink grease trap leak', description: 'Slow drip noticed on cabinet floor inside kitchen island.', category: 'repair', priority: 'high', stage: 'Assessment', assignee: 'Benito Cruz (Plumbing)', estimate: 6200, actualCost: 0, dueDate: addDaysISO(2), createdAt: addDaysISOString(-4) },
    { id: 'j-04', unitId: 'u-14', requesterId: 'c-05', title: 'Balcony door seal inspection', description: 'Water seepage during heavy rain; check rubber gasket.', category: 'repair', priority: 'medium', stage: 'Assessment', assignee: 'Lito Navarro', estimate: 5500, actualCost: 0, dueDate: addDaysISO(6), createdAt: addDaysISOString(-3) },
    { id: 'j-05', unitId: 'u-05', requesterId: 'c-06', title: 'Blackout blinds & sofa upgrade', description: 'Add neutral linen sofa and bedroom blackout roller blinds.', category: 'furnishing', priority: 'medium', stage: 'Quoted', assignee: 'Manila Living Interiors', estimate: 52000, actualCost: 0, dueDate: addDaysISO(12), createdAt: addDaysISOString(-7) },
    { id: 'j-06', unitId: 'u-11', requesterId: 'c-09', title: 'Kitchen range hood replacement', description: 'Motor bearing noisy; quote submitted to owner for approval.', category: 'repair', priority: 'medium', stage: 'Quoted', assignee: 'Rico Mateo (HVAC)', estimate: 14500, actualCost: 0, dueDate: addDaysISO(9), createdAt: addDaysISOString(-6) },
    { id: 'j-07', unitId: 'u-04', requesterId: 'c-04', title: 'Deep clean & smart lock install', description: 'Owner approved digital keypad lock prior to reserved move-in.', category: 'furnishing', priority: 'high', stage: 'Approved', assignee: 'SecureHome PH', estimate: 16800, actualCost: 0, dueDate: addDaysISO(5), createdAt: addDaysISOString(-8) },
    { id: 'j-08', unitId: 'u-02', requesterId: 'c-10', title: 'Master bath shower glass reseal', description: 'Stripping old silicone and applying mold-resistant sealant.', category: 'repair', priority: 'high', stage: 'In Progress', assignee: 'Benito Cruz (Plumbing)', estimate: 7800, actualCost: 3500, dueDate: addDaysISO(1), createdAt: addDaysISOString(-10) },
    { id: 'j-09', unitId: 'u-13', requesterId: 'c-06', title: 'Modular study desk fit-out', description: 'Installing built-in desk and overhead LED task strip.', category: 'renovation', priority: 'low', stage: 'In Progress', assignee: 'Woodcraft Studio QC', estimate: 38000, actualCost: 19000, dueDate: addDaysISO(7), createdAt: addDaysISOString(-12) },
    { id: 'j-10', unitId: 'u-07', requesterId: 'c-12', title: 'Induction cooktop circuit check', description: 'Breaker tripped twice; replaced 30A breaker and verified load.', category: 'repair', priority: 'urgent', stage: 'Completed', assignee: 'Arnel Electric', estimate: 8500, actualCost: 8200, dueDate: addDaysISO(-1), createdAt: addDaysISOString(-14) },
    { id: 'j-11', unitId: 'u-03', requesterId: 'c-11', title: 'Dining set & bar stools delivery', description: 'Four-seater oak dining set assembled and signed off.', category: 'furnishing', priority: 'medium', stage: 'Billed', assignee: 'Manila Living Interiors', estimate: 41000, actualCost: 39500, dueDate: addDaysISO(-6), createdAt: addDaysISOString(-22) },
    { id: 'j-12', unitId: 'u-08', requesterId: 'c-13', title: 'Wallpaper accent wall removal', description: 'Cancelled per tenant request after approving neutral paint option.', category: 'renovation', priority: 'low', stage: 'Cancelled', assignee: 'Unassigned', estimate: 22000, actualCost: 0, dueDate: addDaysISO(-10), createdAt: addDaysISOString(-24) },
  ];

  const activities: Activity[] = [
    { id: 'a-01', relatedType: 'deal', relatedId: 'd-14', kind: 'status_change', text: 'Stage changed from Negotiation to Reserved. Unit MKT-VEL-16F set to reserved.', userId: 'usr-agent-1', createdAt: addDaysISOString(-4, 14) },
    { id: 'a-02', relatedType: 'unit', relatedId: 'u-04', kind: 'status_change', text: 'Unit status changed to reserved via Deal d-14 (Isabelle Tan-Lee).', userId: 'usr-agent-1', createdAt: addDaysISOString(-4, 14) },
    { id: 'a-03', relatedType: 'deal', relatedId: 'd-15', kind: 'status_change', text: 'Stage changed from Negotiation to Reserved. Unit BGC-VRB-22B set to reserved.', userId: 'usr-agent-2', createdAt: addDaysISOString(-6, 11) },
    { id: 'a-04', relatedType: 'deal', relatedId: 'd-18', kind: 'status_change', text: 'Sale deal closed for ₱18,400,000. Unit BGC-HRB-19B marked sold.', userId: 'usr-agent-1', createdAt: startOfMonthSafeISO(2) },
    { id: 'a-05', relatedType: 'unit', relatedId: 'u-10', kind: 'status_change', text: 'Unit BGC-HRB-19B marked sold after Deed of Absolute Sale signing.', userId: 'usr-agent-1', createdAt: startOfMonthSafeISO(2) },
    { id: 'a-06', relatedType: 'jobOrder', relatedId: 'j-07', kind: 'status_change', text: 'Stage changed from Quoted to Approved. Owner Evelyn Mendoza approved via email.', userId: 'usr-coord-1', createdAt: addDaysISOString(-3, 9) },
    { id: 'a-07', relatedType: 'jobOrder', relatedId: 'j-08', kind: 'status_change', text: 'Stage changed from Approved to In Progress. Plumber scheduled on-site.', userId: 'usr-coord-1', createdAt: addDaysISOString(-2, 13) },
    { id: 'a-08', relatedType: 'jobOrder', relatedId: 'j-10', kind: 'status_change', text: 'Stage changed from In Progress to Completed. Tested breaker under full load.', userId: 'usr-coord-1', createdAt: addDaysISOString(-1, 16) },
    { id: 'a-09', relatedType: 'deal', relatedId: 'd-08', kind: 'viewing', text: 'Scheduled unit viewing at Salcedo Terraces 11D with Isabelle Tan-Lee.', userId: 'usr-agent-1', createdAt: addDaysISOString(-2, 10) },
    { id: 'a-10', relatedType: 'unit', relatedId: 'u-01', kind: 'note', text: 'Lease expires soon. Prepare 2027 renewal rate proposal (+5% benchmark).', userId: 'usr-agent-1', createdAt: addDaysISOString(-5, 15) },
    { id: 'a-11', relatedType: 'lease', relatedId: 'l-01', kind: 'message', text: 'Sent advance notice reminder to Rafael Soriano via SMS and email.', userId: 'usr-agent-1', createdAt: addDaysISOString(-3, 11) },
    { id: 'a-12', relatedType: 'deal', relatedId: 'd-19', kind: 'status_change', text: 'Stage changed from Viewing to Lost. Reason: Buyer selected a larger unit in Ortigas within the same budget.', userId: 'usr-agent-2', createdAt: addDaysISOString(-11, 15) },
    { id: 'a-13', relatedType: 'contact', relatedId: 'c-04', kind: 'call', text: 'Confirmed pre-approved maintenance threshold of ₱15,000 per incident.', userId: 'usr-admin-1', createdAt: addDaysISOString(-14, 9) },
    { id: 'a-14', relatedType: 'unit', relatedId: 'u-14', kind: 'note', text: 'Unit vacant after inspection. Ready for sale relisting once balcony check completes.', userId: 'usr-coord-1', createdAt: addDaysISOString(-7, 17) },
  ];

  const contactNames = new Map(contacts.map((c) => [c.id, c.name]));
  const unitsWithOwnerNames = units.map((u) => ({
    ...u,
    ownerName: contactNames.get(u.ownerId) ?? u.ownerName,
  }));

  const auditLogs: AuditLog[] = [
    {
      id: 'aud-01',
      actorId: 'usr-coord-1',
      actorName: 'Jerome Dizon',
      actorEmail: 'jerome.d@layaestates.example.ph',
      actorRole: 'service_coordinator',
      action: 'stage_change',
      entityType: 'jobOrder',
      entityId: 'j-10',
      entityLabel: 'Induction cooktop circuit check',
      summary: 'Moved job order stage from In Progress to Completed.',
      details: 'Unit BGC-HRB-12C · Actual cost ₱8,200',
      createdAt: addDaysISOString(-1, 16),
    },
    {
      id: 'aud-02',
      actorId: 'usr-coord-1',
      actorName: 'Jerome Dizon',
      actorEmail: 'jerome.d@layaestates.example.ph',
      actorRole: 'service_coordinator',
      action: 'stage_change',
      entityType: 'jobOrder',
      entityId: 'j-08',
      entityLabel: 'Master bath shower glass reseal',
      summary: 'Moved job order stage from Approved to In Progress.',
      details: 'Unit MKT-SOL-21C · Assigned Benito Cruz (Plumbing)',
      createdAt: addDaysISOString(-2, 13),
    },
    {
      id: 'aud-03',
      actorId: 'usr-agent-1',
      actorName: 'Paolo Reyes',
      actorEmail: 'paolo.r@layaestates.example.ph',
      actorRole: 'agent',
      action: 'note_logged',
      entityType: 'deal',
      entityId: 'd-08',
      entityLabel: 'MKT-SAL-11D · Isabelle Tan-Lee',
      summary: 'Logged viewing activity on Deal d-08.',
      details: 'Scheduled unit viewing at Salcedo Terraces 11D with Isabelle Tan-Lee.',
      createdAt: addDaysISOString(-2, 10),
    },
    {
      id: 'aud-04',
      actorId: 'usr-agent-1',
      actorName: 'Paolo Reyes',
      actorEmail: 'paolo.r@layaestates.example.ph',
      actorRole: 'agent',
      action: 'stage_change',
      entityType: 'deal',
      entityId: 'd-18',
      entityLabel: 'BGC-HRB-19B · Enrique Tolentino',
      summary: 'Closed sale deal for BGC-HRB-19B; unit marked sold.',
      details: 'Negotiation → Closed · ₱18,400,000',
      createdAt: startOfMonthSafeISO(2),
    },
    {
      id: 'aud-05',
      actorId: 'usr-coord-1',
      actorName: 'Jerome Dizon',
      actorEmail: 'jerome.d@layaestates.example.ph',
      actorRole: 'service_coordinator',
      action: 'stage_change',
      entityType: 'jobOrder',
      entityId: 'j-07',
      entityLabel: 'Deep clean & smart lock install',
      summary: 'Moved job order stage from Quoted to Approved.',
      details: 'Unit MKT-VEL-16F · Estimate ₱16,800',
      createdAt: addDaysISOString(-3, 9),
    },
    {
      id: 'aud-06',
      actorId: 'usr-agent-1',
      actorName: 'Paolo Reyes',
      actorEmail: 'paolo.r@layaestates.example.ph',
      actorRole: 'agent',
      action: 'note_logged',
      entityType: 'lease',
      entityId: 'l-01',
      entityLabel: 'MKT-SOL-14A · Rafael Soriano',
      summary: 'Logged message on Lease l-01.',
      details: 'Sent advance notice reminder to Rafael Soriano via SMS and email.',
      createdAt: addDaysISOString(-3, 11),
    },
    {
      id: 'aud-07',
      actorId: 'usr-agent-1',
      actorName: 'Paolo Reyes',
      actorEmail: 'paolo.r@layaestates.example.ph',
      actorRole: 'agent',
      action: 'stage_change',
      entityType: 'deal',
      entityId: 'd-14',
      entityLabel: 'MKT-VEL-16F · Isabelle Tan-Lee',
      summary: 'Moved deal from Negotiation to Reserved; MKT-VEL-16F set to reserved.',
      details: 'Monthly rent ₱68,000',
      createdAt: addDaysISOString(-4, 14),
    },
    {
      id: 'aud-08',
      actorId: 'usr-agent-2',
      actorName: 'Clarisse Tan',
      actorEmail: 'clarisse.t@layaestates.example.ph',
      actorRole: 'agent',
      action: 'stage_change',
      entityType: 'deal',
      entityId: 'd-15',
      entityLabel: 'BGC-VRB-22B · Camille Serrano',
      summary: 'Moved deal from Negotiation to Reserved; BGC-VRB-22B set to reserved.',
      details: 'Sale value ₱19,800,000',
      createdAt: addDaysISOString(-6, 11),
    },
    {
      id: 'aud-09',
      actorId: 'usr-coord-1',
      actorName: 'Jerome Dizon',
      actorEmail: 'jerome.d@layaestates.example.ph',
      actorRole: 'service_coordinator',
      action: 'note_logged',
      entityType: 'unit',
      entityId: 'u-14',
      entityLabel: 'QCY-LND-04B',
      summary: 'Logged turnover inspection note on unit QCY-LND-04B.',
      details: 'Unit vacant after inspection. Ready for sale relisting once balcony check completes.',
      createdAt: addDaysISOString(-7, 17),
    },
    {
      id: 'aud-10',
      actorId: 'usr-agent-2',
      actorName: 'Clarisse Tan',
      actorEmail: 'clarisse.t@layaestates.example.ph',
      actorRole: 'agent',
      action: 'stage_change',
      entityType: 'deal',
      entityId: 'd-19',
      entityLabel: 'BGC-VRB-22B · Giselle Ong',
      summary: 'Marked deal as Lost.',
      details: 'Reason: Buyer selected a larger unit in Ortigas within the same budget.',
      createdAt: addDaysISOString(-11, 15),
    },
    {
      id: 'aud-11',
      actorId: 'usr-admin-1',
      actorName: 'Marga Villanueva',
      actorEmail: 'marga.v@layaestates.example.ph',
      actorRole: 'admin',
      action: 'note_logged',
      entityType: 'contact',
      entityId: 'c-04',
      entityLabel: 'Evelyn Mendoza',
      summary: 'Logged call record for owner Evelyn Mendoza.',
      details: 'Confirmed pre-approved maintenance threshold of ₱15,000 per incident.',
      createdAt: addDaysISOString(-14, 9),
    },
    {
      id: 'aud-12',
      actorId: 'usr-admin-1',
      actorName: 'Marga Villanueva',
      actorEmail: 'marga.v@layaestates.example.ph',
      actorRole: 'admin',
      action: 'seed',
      entityType: 'system',
      entityId: 'workspace',
      entityLabel: 'Laya Estates Metro Manila',
      summary: 'Initialized portfolio dataset (25 contacts, 15 units, 20 deals, 8 leases, 12 job orders).',
      createdAt: addDaysISOString(-15, 8),
    },
  ];

  return {
    contacts,
    units: unitsWithOwnerNames,
    deals,
    leases,
    jobOrders,
    activities,
    auditLogs,
  };
}
