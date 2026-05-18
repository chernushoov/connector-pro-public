// Seed data used by /api/* routes when DEMO_MODE is on so the demo deploy
// renders something realistic without a Postgres connection.

export const IS_DEMO =
  process.env.DEMO_MODE === '1' || process.env.NEXT_PUBLIC_DEMO_MODE === '1';

const TLV = { lat: 32.0853, lng: 34.7818 };

export const demoJobs = [
  {
    id: 'demo-job-1',
    title: 'Move 2-bedroom apartment',
    description: 'Friday morning move, 3rd floor with elevator. 4-5 hours.',
    state: 'OPEN',
    city: 'Tel Aviv',
    address: 'Rothschild Blvd 45',
    location: { lat: TLV.lat, lng: TLV.lng },
    startAt: new Date(Date.now() + 86_400_000).toISOString(),
    payRate: 65,
    slots: 2,
    filled: 0,
    requirements: ['mover'],
    employerName: 'Demo Hospitality LLC',
  },
  {
    id: 'demo-job-2',
    title: 'Event staff for tech meetup',
    description: 'Setup + door + cleanup. Evening 18:00-23:00.',
    state: 'OPEN',
    city: 'Tel Aviv',
    address: 'Sarona Market',
    location: { lat: 32.0728, lng: 34.7857 },
    startAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    payRate: 55,
    slots: 4,
    filled: 1,
    requirements: ['events'],
    employerName: 'Demo Hospitality LLC',
  },
  {
    id: 'demo-job-3',
    title: 'Paint a 30m² wall',
    description: 'One day job, paint provided.',
    state: 'OPEN',
    city: 'Ramat Gan',
    address: 'Bialik 12',
    location: { lat: 32.0823, lng: 34.8141 },
    startAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    payRate: 70,
    slots: 1,
    filled: 0,
    requirements: ['painter', 'handyman'],
    employerName: 'Private',
  },
];

export const demoWorkers = [
  {
    id: 'demo-w-1',
    name: 'Alex M.',
    skills: ['handyman', 'mover'],
    rating: 4.9,
    completedJobs: 47,
    status: 'AVAILABLE',
    location: { lat: 32.0860, lng: 34.7820 },
    city: 'Tel Aviv',
  },
  {
    id: 'demo-w-2',
    name: 'Yossi K.',
    skills: ['driver', 'mover'],
    rating: 4.7,
    completedJobs: 23,
    status: 'AVAILABLE',
    location: { lat: 32.0810, lng: 34.7745 },
    city: 'Tel Aviv',
  },
  {
    id: 'demo-w-3',
    name: 'Maya R.',
    skills: ['cleaner', 'cook'],
    rating: 4.8,
    completedJobs: 31,
    status: 'AVAILABLE',
    location: { lat: 32.0917, lng: 34.7906 },
    city: 'Tel Aviv',
  },
  {
    id: 'demo-w-4',
    name: 'David S.',
    skills: ['painter', 'handyman'],
    rating: 4.6,
    completedJobs: 18,
    status: 'BUSY',
    location: { lat: 32.0790, lng: 34.7700 },
    city: 'Tel Aviv',
  },
];
