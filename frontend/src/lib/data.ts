// Verified historical benchmark data — NOT live system metrics.
// Sources: README.md, docs/PHASE_6_RESULTS.md, docs/PHASE_5_1_READINESS.md.

export const VERIFIED_REVISION = 'af8ffc973d6b7d0f84222a261a8bd0f74953ef04';
export const TARGET_SUBMISSION_SECONDS = 120;

export const PRODUCTION_BENCHMARK = {
  environment: 'Azure Ubuntu 24.04 VM · 2 vCPU · 4 GiB RAM · Caddy HTTPS',
  revision: VERIFIED_REVISION,
  orders: 300,
  riders: 100,
  locationPings: 1700,
  submissionSeconds: 74.756,
  completionSeconds: 76.344,
  throughputOrdersPerSec: 3.93,
  backendTestsPassed: 85,
  errors: 0,
  duplicateAssignments: 0,
  capacityViolations: 0,
  reservationViolations: 0,
  expiredAcceptances: 0,
  unreleasedAssignments: 0,
  strandedOrders: 0,
  sampledDbLockWaiters: 0,
  readyToOfferMs: { p50: 599, p95: 1223, p99: 2041 },
  readyToAssignmentMs: { p50: 1374, p95: 2634, p99: 3471 },
  terminalSseP95Ms: 398,
  etaSmoke: { beforeSec: 293, afterSec: 36 },
  groqExchangeCalls: 1,
  note:
    'Production benchmark did not kill a worker mid-run and recorded max_active_per_rider=1. Simultaneous two-order batching, surge-aware assignment, and mid-run worker crash recovery were verified separately on local Compose.',
} as const;

export const LATENCY_SERIES = [
  { stage: 'READY → Offer', p50: 599, p95: 1223, p99: 2041 },
  { stage: 'READY → Assign', p50: 1374, p95: 2634, p99: 3471 },
];

export const DENSE_PICKUP_COMPARISON = [
  { metric: 'Burst offered (ms)', before: 10169, after: 2921 },
  { metric: 'READY→offer p50', before: 4452, after: 1077 },
  { metric: 'READY→offer p95', before: 9042, after: 1383 },
  { metric: 'READY→offer p99', before: 9544, after: 1428 },
];

export const DENSE_PICKUP_RESOURCES = [
  { metric: 'PG xact commits', before: 2010, after: 313 },
  { metric: 'Redis commands', before: 6714, after: 499 },
];

export const LOCAL_WORKLOAD_COMPARISON = [
  { run: 'G2 (200 orders)', submitSec: 49.79, completeSec: 51.52, targetSec: 120 },
  { run: 'Local 300 (defaults)', submitSec: 74.77, completeSec: 76.53, targetSec: 120 },
  { run: 'Local 300 (bonuses)', submitSec: 74.77, completeSec: 76.81, targetSec: 120 },
  { run: 'Azure Prod 300', submitSec: 74.756, completeSec: 76.344, targetSec: 120 },
];

// Clearly labeled illustrative catalog — backend has NO commercial menu service.
// Client-supplied totals are mock INR prices per docs/API_CONTRACT.md.
export interface DemoMenuItem {
  id: string;
  name: string;
  description: string;
  mockPriceInr: number;
  tag: string;
}

export const DEMO_MENU: DemoMenuItem[] = [
  {
    id: 'bowl-tikka',
    name: 'Smoked Paneer Tikka Bowl',
    description: 'Charred paneer, saffron rice, mint chutney (demo item)',
    mockPriceInr: 320,
    tag: 'Popular',
  },
  {
    id: 'biryani-veg',
    name: 'Hyderabadi Dum Biryani',
    description: 'Slow-cooked basmati rice, mirchi ka salan (demo item)',
    mockPriceInr: 380,
    tag: 'Hot',
  },
  {
    id: 'margherita',
    name: 'Wood-Fired Margherita',
    description: 'San Marzano tomato sauce, fresh basil, buffalo mozzarella (demo item)',
    mockPriceInr: 450,
    tag: 'Classic',
  },
  {
    id: 'cold-brew',
    name: 'Sparkling Espresso Tonic',
    description: 'Single-origin cold brew, tonic, orange peel (demo item)',
    mockPriceInr: 180,
    tag: 'Drink',
  },
];

export const DEFAULT_CENTER = { lat: 23.3441, lng: 85.3096 };
export const DEFAULT_DELIVERY = { lat: 23.3500, lng: 85.3200 };
export const DEFAULT_PRODUCTION_URL = 'https://tomato-live.indiasouthcentral.cloudapp.azure.com';
export const GITHUB_REPO_URL = 'https://github.com/prashantmishra45/tomato';
