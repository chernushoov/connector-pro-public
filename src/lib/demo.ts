// ============================================
// DEMO MODE — Seed data + offline fallback
// ============================================
// Activated by: NEXT_PUBLIC_DEMO_MODE=1
// When active, store actions return seed data
// instead of calling API endpoints.
// ============================================

import type { QuickProfile, QuickTask, ShiftPosting } from '@/types'

export function isDemoMode(): boolean {
  if (typeof window !== 'undefined') {
    return process.env.NEXT_PUBLIC_DEMO_MODE === '1'
  }
  return process.env.NEXT_PUBLIC_DEMO_MODE === '1'
}

// ============================================
// SEED: Nearby Workers
// ============================================

export const DEMO_WORKERS: QuickProfile[] = [
  {
    id: 'demo-w1',
    phone: '+972501234567',
    name: 'Алексей К.',
    skills: ['Construction', 'Painting'],
    location: { latitude: 32.0870, longitude: 34.7810, address: 'Rothschild Blvd, Tel Aviv' },
    availabilityStatus: 'available',
    rating: 4.8,
    reviewCount: 34,
    hourlyRate: 65,
    createdAt: new Date('2025-06-01'),
    updatedAt: new Date(),
    language: 'ru',
    isVerified: true,
    verificationStatus: 'verified',
  },
  {
    id: 'demo-w2',
    phone: '+972502345678',
    name: 'דוד ל.',
    skills: ['Cleaning', 'Moving'],
    location: { latitude: 32.0830, longitude: 34.7850, address: 'Dizengoff St, Tel Aviv' },
    availabilityStatus: 'available',
    rating: 4.5,
    reviewCount: 21,
    hourlyRate: 50,
    createdAt: new Date('2025-08-15'),
    updatedAt: new Date(),
    language: 'he',
    isVerified: true,
    verificationStatus: 'verified',
  },
  {
    id: 'demo-w3',
    phone: '+972503456789',
    name: 'Ahmed M.',
    skills: ['Delivery', 'Warehouse'],
    location: { latitude: 32.0900, longitude: 34.7750, address: 'Allenby St, Tel Aviv' },
    availabilityStatus: 'busy',
    rating: 4.2,
    reviewCount: 12,
    hourlyRate: 45,
    createdAt: new Date('2025-10-01'),
    updatedAt: new Date(),
    language: 'ar',
    isVerified: false,
    verificationStatus: 'pending',
  },
  {
    id: 'demo-w4',
    phone: '+972504567890',
    name: 'Maria S.',
    skills: ['Catering', 'Events'],
    location: { latitude: 32.0810, longitude: 34.7880, address: 'Ben Yehuda St, Tel Aviv' },
    availabilityStatus: 'available',
    rating: 4.9,
    reviewCount: 56,
    hourlyRate: 75,
    createdAt: new Date('2025-04-20'),
    updatedAt: new Date(),
    language: 'en',
    isVerified: true,
    verificationStatus: 'verified',
  },
  {
    id: 'demo-w5',
    phone: '+972505678901',
    name: 'Игорь Б.',
    skills: ['Construction', 'Retail'],
    location: { latitude: 32.0845, longitude: 34.7790, address: 'King George St, Tel Aviv' },
    availabilityStatus: 'available',
    rating: 4.6,
    reviewCount: 18,
    hourlyRate: 55,
    createdAt: new Date('2025-09-10'),
    updatedAt: new Date(),
    language: 'ru',
    isVerified: true,
    verificationStatus: 'verified',
  },
]

// ============================================
// SEED: Nearby Tasks
// ============================================

export const DEMO_TASKS: QuickTask[] = [
  {
    id: 'demo-t1',
    title: 'Help moving furniture — 2 people needed',
    description: 'Moving from 3rd floor apartment, no elevator. Need 2 strong people for ~3 hours.',
    creator: { id: 'demo-e1', name: 'Yael R.', phone: '+972506789012', isVerified: true },
    location: { latitude: 32.0860, longitude: 34.7830, address: 'Bograshov St, Tel Aviv' },
    when: 'now',
    duration: 3,
    amount: 450,
    isNegotiable: false,
    status: 'open',
    createdAt: new Date(),
    viewCount: 14,
    responseCount: 2,
  },
  {
    id: 'demo-t2',
    title: 'Office cleaning after renovation',
    description: 'Small office 50m², post-renovation cleaning. All supplies provided.',
    creator: { id: 'demo-e2', name: 'Connector Office', phone: '+972507890123', isVerified: true },
    location: { latitude: 32.0820, longitude: 34.7870, address: 'Nahalat Binyamin, Tel Aviv' },
    when: 'today',
    duration: 4,
    amount: 300,
    isNegotiable: true,
    status: 'open',
    createdAt: new Date(Date.now() - 3600000),
    viewCount: 8,
    responseCount: 1,
  },
  {
    id: 'demo-t3',
    title: 'Deliver packages — 10 stops',
    description: 'Deliver 10 small packages within Tel Aviv center. Need a car.',
    creator: { id: 'demo-e3', name: 'Quick Ship', phone: '+972508901234', isVerified: true },
    location: { latitude: 32.0890, longitude: 34.7760, address: 'Carmel Market, Tel Aviv' },
    when: 'tomorrow',
    duration: 5,
    amount: 500,
    isNegotiable: false,
    status: 'open',
    createdAt: new Date(Date.now() - 7200000),
    viewCount: 22,
    responseCount: 5,
  },
  {
    id: 'demo-t4',
    title: 'Event setup — wedding hall',
    description: 'Set up tables, chairs, decorations for 150-person wedding.',
    creator: { id: 'demo-e4', name: 'Event Masters', phone: '+972509012345', isVerified: true },
    location: { latitude: 32.0780, longitude: 34.7900, address: 'Jaffa Port, Tel Aviv' },
    when: 'today',
    duration: 6,
    amount: 800,
    isNegotiable: true,
    status: 'open',
    createdAt: new Date(Date.now() - 1800000),
    viewCount: 31,
    responseCount: 4,
  },
]

// ============================================
// SEED: Employer shifts (for demo employer view)
// ============================================

export const DEMO_SHIFTS: ShiftPosting[] = [
  {
    id: 'demo-s1',
    title: 'Warehouse helper — morning shift',
    description: 'Sort and organize inventory. Light lifting required.',
    employer: {
      id: 'demo-e5',
      name: 'LogiStore',
      company: 'LogiStore Ltd',
      phone: '+972501112233',
      rating: 4.7,
      reviewCount: 89,
      totalPaid: 45000,
      isVerified: true,
    },
    location: { latitude: 32.0950, longitude: 34.7700, address: 'Industrial Area, Tel Aviv', city: 'Tel Aviv' },
    city: 'Tel Aviv',
    date: new Date(),
    startTime: '08:00',
    endTime: '14:00',
    urgency: 'today',
    baseRate: 50,
    surgeMultiplier: 1.0,
    totalEstimate: 300,
    paymentGuarantee: true,
    slots: 3,
    filled: 1,
    applicants: 5,
    requirements: { needsCar: false, needsTools: false, needsTeam: 0, minExperience: 0, minRating: 3.0 },
    requiredSkills: ['Warehouse'],
    status: 'open',
    isInstant: false,
    acceptsTeams: true,
    hasEscrow: true,
    hasInsurance: false,
    workplaceRating: 4.3,
    createdAt: new Date(Date.now() - 86400000),
    updatedAt: new Date(),
    viewCount: 45,
  },
]
