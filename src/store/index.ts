// ============================================
// CONNECTOR 2.0 - Zustand Store
// ============================================

import { create } from 'zustand'
import { persist, devtools } from 'zustand/middleware'
import { immer } from 'zustand/middleware/immer'
import { fetchWithAuth } from '@/hooks/useAuth'
import { isDemoMode, DEMO_WORKERS, DEMO_TASKS, DEMO_SHIFTS } from '@/lib/demo'

// Fire-and-forget telemetry ping
function trackEvent(metric: string) {
  if (isDemoMode()) return
  fetch('/api/telemetry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ metric }),
  }).catch(() => {}) // swallow errors — telemetry must never break UX
}
import type {
  Language,
  UserMode,
  AvailabilityStatus,
  WorkerAvailability,
  DayFilter,
  Coordinates,
  Location,
  QuickProfile,
  WorkerProfile,
  EmployerProfile,
  ShiftPosting,
  QuickTask,
  TaskFlow,
  FilterState,
  MapRegion,
  Notification,
  TrialStatus,
  UserSubscriptionState,
  SubscriptionPlan,
  PricingPlan,
} from '@/types'

// ============================================
// HELPERS
// ============================================

function mapMatchState(state: string): string {
  switch (state) {
    case 'CANDIDATE':
    case 'OBSERVED':
      return 'applied'
    case 'RESERVED':
      return 'approved'
    case 'LOCKED':
      return 'approved'
    case 'ACTIVE':
      return 'in_progress'
    case 'VERIFIED':
      return 'completed'
    case 'SETTLED':
      return 'paid'
    case 'FAILED':
    case 'ARCHIVED':
      return 'cancelled'
    default:
      return 'applied'
  }
}

// ============================================
// STATE INTERFACES
// ============================================

interface AuthState {
  isAuthenticated: boolean
  isLoading: boolean
  phone: string | null
  verificationCode: string | null
  userId: string | null
}

interface UserState {
  mode: UserMode
  quickProfile: QuickProfile | null
  workerProfile: WorkerProfile | null
  employerProfile: EmployerProfile | null
  currentLocation: Location | null
  isLocationLoading: boolean
  locationError: string | null
}

interface FreeWorldState {
  // My availability
  isAvailable: boolean
  availableUntil: Date | null
  availabilityStatus: AvailabilityStatus

  // Nearby data
  nearbyWorkers: QuickProfile[]
  nearbyTasks: QuickTask[]
  isLoadingNearby: boolean

  // Map state
  mapRegion: MapRegion
  selectedMarkerId: string | null

  // Quick registration
  isQuickRegistering: boolean
  quickRegistrationStep: number
}

interface WorkerState {
  // Feed
  shifts: ShiftPosting[]
  recommendedShifts: ShiftPosting[]
  isLoadingShifts: boolean

  // My tasks
  myTasks: TaskFlow[]
  activeTask: TaskFlow | null
  isLoadingTasks: boolean

  // Filters
  filters: FilterState

  // Statistics
  totalEarned: number
  completedShifts: number
  upcomingShifts: number
}

interface EmployerState {
  // My shifts
  myShifts: ShiftPosting[]
  activeShift: ShiftPosting | null
  isLoadingShifts: boolean

  // Applications
  pendingApplications: TaskFlow[]
  approvedWorkers: TaskFlow[]
  isLoadingApplications: boolean

  // Statistics
  totalPaid: number
  activeWorkers: number
  shiftsThisMonth: number
}

interface UIState {
  language: Language
  isRTL: boolean
  theme: 'light' | 'dark'

  // Modals
  isFilterModalOpen: boolean
  isProfileModalOpen: boolean
  isShiftDetailOpen: boolean
  isWorkerDetailOpen: boolean
  selectedShiftId: string | null
  selectedWorkerId: string | null

  // Bottom sheets
  activeBottomSheet: 'none' | 'apply' | 'create-task' | 'availability' | 'filters'

  // Notifications
  notifications: Notification[]
  unreadCount: number

  // Search
  searchQuery: string
  searchResults: (ShiftPosting | QuickProfile | QuickTask)[]
  isSearching: boolean

  // Toast
  toast: {
    message: string
    type: 'success' | 'error' | 'warning' | 'info'
    isVisible: boolean
  }
}

interface SubscriptionState {
  // Current status
  subscriptionState: UserSubscriptionState
  currentPlan: SubscriptionPlan

  // Trial info
  trialStatus: TrialStatus
  trialStartedAt: Date | null
  trialEndsAt: Date | null

  // Stats during trial
  trialStats: {
    earnings: number
    shiftsCompleted: number
    applicationsApproved: number
    profileViews: number
    agencySavings: number
  }

  // Modals
  showTrialEndModal: boolean
  showPricingModal: boolean
}

// ============================================
// COMBINED STORE STATE
// ============================================

interface ConnectorStore {
  // States
  auth: AuthState
  user: UserState
  freeWorld: FreeWorldState
  worker: WorkerState
  employer: EmployerState
  ui: UIState
  subscription: SubscriptionState

  // Auth actions
  setPhone: (phone: string) => void
  setVerificationCode: (code: string) => void
  login: () => Promise<void>
  logout: () => void

  // User actions
  setMode: (mode: UserMode) => void
  updateQuickProfile: (profile: Partial<QuickProfile>) => void
  updateWorkerProfile: (profile: Partial<WorkerProfile>) => void
  updateEmployerProfile: (profile: Partial<EmployerProfile>) => void
  setCurrentLocation: (location: Location) => void
  requestLocation: () => Promise<void>

  // Free World actions
  toggleAvailability: () => void
  setAvailableUntil: (date: Date | null) => void
  setAvailabilityStatus: (status: AvailabilityStatus) => void
  loadNearbyWorkers: () => Promise<void>
  loadNearbyTasks: () => Promise<void>
  setMapRegion: (region: MapRegion) => void
  selectMarker: (id: string | null) => void
  startQuickRegistration: () => void
  nextQuickRegistrationStep: () => void
  finishQuickRegistration: (profile: QuickProfile) => void

  // Worker actions
  loadShifts: () => Promise<void>
  loadRecommendedShifts: () => Promise<void>
  loadMyTasks: () => Promise<void>
  applyToShift: (shiftId: string, message?: string) => Promise<void>
  cancelApplication: (taskFlowId: string) => Promise<void>
  setWorkerFilters: (filters: Partial<FilterState>) => void
  resetWorkerFilters: () => void

  // Employer actions
  loadMyShifts: () => Promise<void>
  createShift: (shift: Omit<ShiftPosting, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>
  updateShift: (shiftId: string, updates: Partial<ShiftPosting>) => Promise<void>
  deleteShift: (shiftId: string) => Promise<void>
  loadApplications: (shiftId: string) => Promise<void>
  approveApplication: (taskFlowId: string) => Promise<void>
  rejectApplication: (taskFlowId: string) => Promise<void>

  // UI actions
  setLanguage: (lang: Language) => void
  toggleTheme: () => void
  openFilterModal: () => void
  closeFilterModal: () => void
  openProfileModal: () => void
  closeProfileModal: () => void
  openShiftDetail: (shiftId: string) => void
  closeShiftDetail: () => void
  openWorkerDetail: (workerId: string) => void
  closeWorkerDetail: () => void
  setBottomSheet: (sheet: UIState['activeBottomSheet']) => void
  setSearchQuery: (query: string) => void
  search: () => Promise<void>
  showToast: (message: string, type: UIState['toast']['type']) => void
  hideToast: () => void
  markNotificationRead: (id: string) => void
  markAllNotificationsRead: () => void

  // Subscription actions
  startTrial: () => void
  checkTrialStatus: () => void
  subscribe: (plan: SubscriptionPlan) => Promise<void>
  cancelSubscription: () => Promise<void>
  openTrialEndModal: () => void
  closeTrialEndModal: () => void
  openPricingModal: () => void
  closePricingModal: () => void
  updateTrialStats: (stats: Partial<SubscriptionState['trialStats']>) => void
  getTrialDaysRemaining: () => number
  getTrialHoursRemaining: () => number
}

// ============================================
// DEFAULT STATES
// ============================================

const defaultAuthState: AuthState = {
  isAuthenticated: false,
  isLoading: false,
  phone: null,
  verificationCode: null,
  userId: null,
}

const defaultUserState: UserState = {
  mode: 'free-world',
  quickProfile: null,
  workerProfile: null,
  employerProfile: null,
  currentLocation: null,
  isLocationLoading: false,
  locationError: null,
}

const defaultFreeWorldState: FreeWorldState = {
  isAvailable: false,
  availableUntil: null,
  availabilityStatus: 'offline',
  nearbyWorkers: [],
  nearbyTasks: [],
  isLoadingNearby: false,
  mapRegion: {
    center: { latitude: 32.0853, longitude: 34.7818 }, // Tel Aviv
    zoom: 13,
  },
  selectedMarkerId: null,
  isQuickRegistering: false,
  quickRegistrationStep: 0,
}

const defaultFilterState: FilterState = {
  search: '',
  day: 'all',
  maxDistance: 50,
  minRate: undefined,
  maxRate: undefined,
  instantOnly: false,
  teamsOnly: false,
  verifiedOnly: false,
  skills: undefined,
  urgency: undefined,
}

const defaultWorkerState: WorkerState = {
  shifts: [],
  recommendedShifts: [],
  isLoadingShifts: false,
  myTasks: [],
  activeTask: null,
  isLoadingTasks: false,
  filters: defaultFilterState,
  // Demo statistics - will be replaced with real API data
  totalEarned: 28500,
  completedShifts: 67,
  upcomingShifts: 3,
}

const defaultEmployerState: EmployerState = {
  myShifts: [],
  activeShift: null,
  isLoadingShifts: false,
  pendingApplications: [],
  approvedWorkers: [],
  isLoadingApplications: false,
  // Demo statistics - will be replaced with real API data
  totalPaid: 125000,
  activeWorkers: 7,
  shiftsThisMonth: 12,
}

const defaultUIState: UIState = {
  language: 'ru',
  isRTL: false,
  theme: 'light',
  isFilterModalOpen: false,
  isProfileModalOpen: false,
  isShiftDetailOpen: false,
  isWorkerDetailOpen: false,
  selectedShiftId: null,
  selectedWorkerId: null,
  activeBottomSheet: 'none',
  notifications: [],
  unreadCount: 0,
  searchQuery: '',
  searchResults: [],
  isSearching: false,
  toast: {
    message: '',
    type: 'info',
    isVisible: false,
  },
}

const defaultSubscriptionState: SubscriptionState = {
  subscriptionState: 'anonymous',
  currentPlan: 'free',
  trialStatus: 'not_started',
  trialStartedAt: null,
  trialEndsAt: null,
  trialStats: {
    earnings: 0,
    shiftsCompleted: 0,
    applicationsApproved: 0,
    profileViews: 0,
    agencySavings: 0,
  },
  showTrialEndModal: false,
  showPricingModal: false,
}

// ============================================
// STORE IMPLEMENTATION
// ============================================

export const useConnectorStore = create<ConnectorStore>()(
  devtools(
    persist(
      immer((set, get) => ({
        // Initial states
        auth: defaultAuthState,
        user: defaultUserState,
        freeWorld: defaultFreeWorldState,
        worker: defaultWorkerState,
        employer: defaultEmployerState,
        ui: defaultUIState,
        subscription: defaultSubscriptionState,

        // ========================================
        // AUTH ACTIONS
        // ========================================

        setPhone: (phone) =>
          set((state) => {
            state.auth.phone = phone
          }),

        setVerificationCode: (code) =>
          set((state) => {
            state.auth.verificationCode = code
          }),

        login: async () => {
          set((state) => {
            state.auth.isLoading = true
          })

          try {
            // Auth is managed by authStore (src/store/authStore.ts).
            // Sync authenticated session from localStorage after authStore.verifyCode().
            const token = typeof window !== 'undefined'
              ? localStorage.getItem('connector-auth-token')
              : null
            const userStr = typeof window !== 'undefined'
              ? localStorage.getItem('connector-auth-user')
              : null

            if (token && userStr) {
              const user = JSON.parse(userStr)
              set((state) => {
                state.auth.isAuthenticated = true
                state.auth.isLoading = false
                state.auth.userId = user.userId
              })
            } else {
              set((state) => {
                state.auth.isLoading = false
              })
              throw new Error('No active session. Please log in.')
            }
          } catch (error) {
            set((state) => {
              state.auth.isLoading = false
            })
            throw error
          }
        },

        logout: () =>
          set((state) => {
            state.auth = defaultAuthState
            state.user = defaultUserState
            state.freeWorld = defaultFreeWorldState
            state.worker = defaultWorkerState
            state.employer = defaultEmployerState
          }),

        // ========================================
        // USER ACTIONS
        // ========================================

        setMode: (mode) =>
          set((state) => {
            state.user.mode = mode
          }),

        updateQuickProfile: (profile) =>
          set((state) => {
            if (state.user.quickProfile) {
              Object.assign(state.user.quickProfile, profile)
            } else {
              state.user.quickProfile = profile as QuickProfile
            }
          }),

        updateWorkerProfile: (profile) =>
          set((state) => {
            if (state.user.workerProfile) {
              Object.assign(state.user.workerProfile, profile)
            } else {
              state.user.workerProfile = profile as WorkerProfile
            }
          }),

        updateEmployerProfile: (profile) =>
          set((state) => {
            if (state.user.employerProfile) {
              Object.assign(state.user.employerProfile, profile)
            } else {
              state.user.employerProfile = profile as EmployerProfile
            }
          }),

        setCurrentLocation: (location) =>
          set((state) => {
            state.user.currentLocation = location
            state.user.isLocationLoading = false
            state.user.locationError = null
          }),

        requestLocation: async () => {
          set((state) => {
            state.user.isLocationLoading = true
            state.user.locationError = null
          })

          try {
            const position = await new Promise<GeolocationPosition>(
              (resolve, reject) => {
                navigator.geolocation.getCurrentPosition(resolve, reject, {
                  enableHighAccuracy: true,
                  timeout: 10000,
                  maximumAge: 60000,
                })
              }
            )

            set((state) => {
              state.user.currentLocation = {
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
              }
              state.user.isLocationLoading = false

              // Update map center
              state.freeWorld.mapRegion.center = {
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
              }
            })
          } catch (error) {
            set((state) => {
              state.user.isLocationLoading = false
              state.user.locationError = 'Could not get location'
            })
          }
        },

        // ========================================
        // FREE WORLD ACTIONS
        // ========================================

        toggleAvailability: () =>
          set((state) => {
            state.freeWorld.isAvailable = !state.freeWorld.isAvailable
            state.freeWorld.availabilityStatus = state.freeWorld.isAvailable
              ? 'available'
              : 'offline'
          }),

        setAvailableUntil: (date) =>
          set((state) => {
            state.freeWorld.availableUntil = date
          }),

        setAvailabilityStatus: (status) =>
          set((state) => {
            state.freeWorld.availabilityStatus = status
            state.freeWorld.isAvailable = status === 'available'
          }),

        loadNearbyWorkers: async () => {
          set((state) => {
            state.freeWorld.isLoadingNearby = true
          })

          // Demo mode: return seed data
          if (isDemoMode()) {
            set((state) => {
              state.freeWorld.nearbyWorkers = DEMO_WORKERS
              state.freeWorld.isLoadingNearby = false
            })
            return
          }

          try {
            const { mapRegion } = get().freeWorld
            const lat = mapRegion?.center?.latitude || 32.0853
            const lng = mapRegion?.center?.longitude || 34.7818
            const res = await fetch(`/api/workers/nearby?lat=${lat}&lng=${lng}&limit=50`)
            const data = await res.json()

            set((state) => {
              state.freeWorld.nearbyWorkers = (data.workers || []).map((w: any) => ({
                id: w.id,
                name: w.name,
                skills: w.skills || [],
                availabilityStatus: w.availabilityStatus || 'available',
                rating: w.rating || 4.0,
                location: w.location,
                isVerified: w.isVerified || false,
              }))
              state.freeWorld.isLoadingNearby = false
            })
          } catch (error) {
            console.error('Failed to load nearby workers:', error)
            set((state) => {
              state.freeWorld.isLoadingNearby = false
            })
          }
        },

        loadNearbyTasks: async () => {
          set((state) => {
            state.freeWorld.isLoadingNearby = true
          })

          // Demo mode: return seed data
          if (isDemoMode()) {
            set((state) => {
              state.freeWorld.nearbyTasks = DEMO_TASKS
              state.freeWorld.isLoadingNearby = false
            })
            return
          }

          try {
            const res = await fetch('/api/jobs/open?limit=20')
            const data = await res.json()

            set((state) => {
              state.freeWorld.nearbyTasks = (data.shifts || []).map((s: any) => ({
                id: s.id,
                title: s.title,
                description: s.description || '',
                location: s.location,
                when: s.urgency === 'instant' ? 'now' : s.urgency === 'today' ? 'today' : 'tomorrow',
                duration: 0,
                amount: s.totalEstimate || 0,
                status: 'open',
                createdAt: new Date(s.createdAt),
              }))
              state.freeWorld.isLoadingNearby = false
            })
          } catch (error) {
            console.error('Failed to load nearby tasks:', error)
            set((state) => {
              state.freeWorld.isLoadingNearby = false
            })
          }
        },

        setMapRegion: (region) =>
          set((state) => {
            state.freeWorld.mapRegion = region
          }),

        selectMarker: (id) =>
          set((state) => {
            state.freeWorld.selectedMarkerId = id
          }),

        startQuickRegistration: () =>
          set((state) => {
            state.freeWorld.isQuickRegistering = true
            state.freeWorld.quickRegistrationStep = 1
          }),

        nextQuickRegistrationStep: () =>
          set((state) => {
            state.freeWorld.quickRegistrationStep += 1
          }),

        finishQuickRegistration: (profile) =>
          set((state) => {
            state.user.quickProfile = profile
            state.freeWorld.isQuickRegistering = false
            state.freeWorld.quickRegistrationStep = 0
            state.auth.isAuthenticated = true
          }),

        // ========================================
        // WORKER ACTIONS
        // ========================================

        loadShifts: async () => {
          set((state) => {
            state.worker.isLoadingShifts = true
          })

          // Demo mode: return seed shifts
          if (isDemoMode()) {
            set((state) => {
              state.worker.shifts = DEMO_SHIFTS
              state.worker.isLoadingShifts = false
            })
            return
          }

          try {
            const filters = get().worker.filters
            const params = new URLSearchParams({ limit: '20' })
            if (filters.skills?.length) params.set('skills', filters.skills.join(','))
            if (filters.minRate) params.set('minRate', String(filters.minRate))
            if (filters.day === 'today') params.set('today', 'true')
            if (filters.urgency?.includes('instant')) params.set('instant', 'true')

            const res = await fetch(`/api/jobs/open?${params}`)
            const data = await res.json()

            set((state) => {
              state.worker.shifts = data.shifts || []
              state.worker.isLoadingShifts = false
            })
          } catch (error) {
            console.error('Failed to load shifts:', error)
            set((state) => {
              state.worker.isLoadingShifts = false
            })
            get().showToast('Failed to load shifts', 'error')
          }
        },

        loadRecommendedShifts: async () => {
          // Demo mode: use seed shifts as recommendations
          if (isDemoMode()) {
            set((state) => {
              state.worker.recommendedShifts = DEMO_SHIFTS
            })
            return
          }

          try {
            const res = await fetchWithAuth('/api/worker/matches?status=upcoming&limit=10')
            if (!res.ok) return
            const data = await res.json()

            set((state) => {
              state.worker.recommendedShifts = (data.tasks || []).map((t: any) => ({
                id: t.job?.id || t.id,
                title: t.job?.title || '',
                description: t.job?.description || '',
                employer: {
                  id: t.employer?.id || '',
                  name: t.employer?.companyName || '',
                  company: t.employer?.companyName || '',
                },
                location: { address: t.job?.address || '' },
                date: t.job?.startAt ? new Date(t.job.startAt) : new Date(),
                baseRate: t.job?.payRate || 0,
                status: 'open',
              }))
            })
          } catch (error) {
            console.error('Failed to load recommended shifts:', error)
          }
        },

        loadMyTasks: async () => {
          set((state) => {
            state.worker.isLoadingTasks = true
          })

          // Demo mode: return empty task list
          if (isDemoMode()) {
            set((state) => {
              state.worker.myTasks = []
              state.worker.isLoadingTasks = false
            })
            return
          }

          try {
            const res = await fetchWithAuth('/api/worker/matches?status=all')
            if (!res.ok) throw new Error('Failed to load tasks')
            const data = await res.json()

            const tasks: TaskFlow[] = (data.tasks || []).map((t: any) => {
              const startAt = t.job?.startAt ? new Date(t.job.startAt) : new Date()
              const endAt = t.job?.endAt ? new Date(t.job.endAt) : new Date()
              return {
                id: t.id,
                shiftId: t.job?.id || '',
                shift: {
                  id: t.job?.id || '',
                  title: t.job?.title || '',
                  description: t.job?.description || '',
                  employer: {
                    id: t.employer?.id || '',
                    name: t.employer?.companyName || '',
                    company: t.employer?.companyName || '',
                    phone: '',
                    rating: 0,
                    reviewCount: 0,
                    totalPaid: 0,
                    isVerified: t.employer?.trustTier !== 'BRONZE',
                  },
                  location: { address: t.job?.address || '' },
                  city: t.job?.address?.split(',').pop()?.trim() || '',
                  date: startAt,
                  startTime: startAt.toTimeString().slice(0, 5),
                  endTime: endAt.toTimeString().slice(0, 5),
                  urgency: 'scheduled',
                  baseRate: t.job?.payRate || 0,
                  surgeMultiplier: 1.0,
                  totalEstimate: t.job?.payRate ? t.job.payRate * ((endAt.getTime() - startAt.getTime()) / 3600000) : 0,
                  paymentGuarantee: true,
                  slots: 1,
                  filled: 0,
                  applicants: 0,
                  requirements: { needsCar: false, needsTools: false, needsTeam: 0, minExperience: 0, minRating: 0 },
                  requiredSkills: t.job?.requirements || [],
                  status: t.state === 'ACTIVE' ? 'in_progress' : 'open',
                  isInstant: false,
                  acceptsTeams: false,
                  hasEscrow: !!t.escrow,
                  hasInsurance: false,
                  workplaceRating: 0,
                  createdAt: startAt,
                  updatedAt: new Date(),
                  viewCount: 0,
                },
                workerId: '',
                status: mapMatchState(t.state),
                appliedAt: new Date(t.createdAt),
                agreedRate: t.job?.payRate || 0,
                paymentStatus: t.escrow?.state === 'RELEASED' ? 'released' : 'pending',
                createdAt: new Date(t.createdAt),
                updatedAt: new Date(),
              }
            })

            set((state) => {
              state.worker.myTasks = tasks
              state.worker.isLoadingTasks = false
            })
          } catch (error) {
            console.error('Failed to load tasks:', error)
            set((state) => {
              state.worker.isLoadingTasks = false
            })
            get().showToast('Failed to load your tasks', 'error')
          }
        },

        applyToShift: async (shiftId, message) => {
          // Demo mode: simulate successful application
          if (isDemoMode()) {
            get().showToast('Application sent (demo)!', 'success')
            return
          }

          try {
            const res = await fetchWithAuth(`/api/match/${shiftId}`, {
              method: 'PATCH',
              body: JSON.stringify({ event: 'WORKER_ACCEPT', message }),
            })
            if (!res.ok) {
              const err = await res.json().catch(() => ({}))
              throw new Error(err.error || 'Failed to apply')
            }

            get().showToast('Application sent!', 'success')
            trackEvent('applications')
          } catch (error) {
            get().showToast('Failed to apply', 'error')
            throw error
          }
        },

        cancelApplication: async (taskFlowId) => {
          try {
            const res = await fetchWithAuth(`/api/match/${taskFlowId}`, {
              method: 'POST',
              body: JSON.stringify({ action: 'DECLINE' }),
            })
            if (!res.ok) {
              const err = await res.json().catch(() => ({}))
              throw new Error(err.error || 'Failed to cancel')
            }

            set((state) => {
              state.worker.myTasks = state.worker.myTasks.filter(
                (t) => t.id !== taskFlowId
              )
            })

            get().showToast('Application cancelled', 'info')
          } catch (error) {
            get().showToast('Failed to cancel', 'error')
            throw error
          }
        },

        setWorkerFilters: (filters) =>
          set((state) => {
            Object.assign(state.worker.filters, filters)
          }),

        resetWorkerFilters: () =>
          set((state) => {
            state.worker.filters = defaultFilterState
          }),

        // ========================================
        // EMPLOYER ACTIONS
        // ========================================

        loadMyShifts: async () => {
          set((state) => {
            state.employer.isLoadingShifts = true
          })

          // Demo mode: return seed data
          if (isDemoMode()) {
            set((state) => {
              state.employer.myShifts = DEMO_SHIFTS
              state.employer.isLoadingShifts = false
            })
            return
          }

          try {
            const res = await fetchWithAuth('/api/employer/jobs')
            if (!res.ok) throw new Error('Failed to load shifts')
            const data = await res.json()

            const shifts: ShiftPosting[] = (data.jobs || []).map((j: any) => {
              const startAt = new Date(j.startAt)
              const endAt = new Date(j.endAt)
              const hours = (endAt.getTime() - startAt.getTime()) / 3600000
              return {
                id: j.id,
                title: j.title,
                description: '',
                employer: {
                  id: '',
                  name: '',
                  company: '',
                  phone: '',
                  rating: 0,
                  reviewCount: 0,
                  totalPaid: 0,
                  isVerified: true,
                },
                location: { address: j.address || '' },
                city: j.address?.split(',').pop()?.trim() || '',
                date: startAt,
                startTime: startAt.toTimeString().slice(0, 5),
                endTime: endAt.toTimeString().slice(0, 5),
                urgency: 'scheduled',
                baseRate: j.payRate,
                surgeMultiplier: 1.0,
                totalEstimate: Math.round(j.payRate * hours),
                paymentGuarantee: true,
                slots: 1,
                filled: 0,
                applicants: j.matchCount || 0,
                requirements: { needsCar: false, needsTools: false, needsTeam: 0, minExperience: 0, minRating: 0 },
                requiredSkills: [],
                status: j.state === 'OPEN' ? 'open' : j.state === 'IN_PROGRESS' ? 'in_progress' : j.state === 'CLOSED' ? 'completed' : 'open',
                isInstant: false,
                acceptsTeams: false,
                hasEscrow: !!j.escrow,
                hasInsurance: false,
                workplaceRating: 0,
                createdAt: startAt,
                updatedAt: new Date(),
                viewCount: 0,
              }
            })

            set((state) => {
              state.employer.myShifts = shifts
              state.employer.isLoadingShifts = false
            })
          } catch (error) {
            console.error('Failed to load shifts:', error)
            set((state) => {
              state.employer.isLoadingShifts = false
            })
            get().showToast('Failed to load your shifts', 'error')
          }
        },

        createShift: async (shift) => {
          // Demo mode: persist to store only (no API)
          if (isDemoMode()) {
            const newShift = {
              ...shift,
              id: `demo-${Date.now()}`,
              createdAt: new Date(),
              updatedAt: new Date(),
            } as ShiftPosting
            set((state) => {
              state.employer.myShifts.unshift(newShift)
            })
            get().showToast('Shift created (demo)!', 'success')
            return
          }

          try {
            const res = await fetchWithAuth('/api/employer/jobs', {
              method: 'POST',
              body: JSON.stringify({
                title: shift.title,
                description: shift.description,
                locationLat: shift.location?.latitude || 32.0853,
                locationLng: shift.location?.longitude || 34.7818,
                address: shift.location?.address || shift.city || '',
                startAt: shift.date,
                endAt: new Date(new Date(shift.date).getTime() + 8 * 3600000),
                payRate: shift.baseRate,
                requirements: shift.requiredSkills || [],
              }),
            })
            if (!res.ok) throw new Error('Failed to create shift')
            const data = await res.json()

            const newShift: ShiftPosting = {
              ...shift,
              id: data.job?.id || '',
              createdAt: new Date(),
              updatedAt: new Date(),
            } as ShiftPosting

            set((state) => {
              state.employer.myShifts.unshift(newShift)
            })

            get().showToast('Shift created!', 'success')
            trackEvent('shifts_created')
          } catch (error) {
            get().showToast('Failed to create shift', 'error')
            throw error
          }
        },

        updateShift: async (shiftId, updates) => {
          try {
            const res = await fetchWithAuth(`/api/employer/jobs/${shiftId}`, {
              method: 'PATCH',
              body: JSON.stringify({
                title: updates.title,
                description: updates.description,
                startAt: updates.date,
                payRate: updates.baseRate,
                address: updates.location?.address,
                requirements: updates.requiredSkills,
              }),
            })
            if (!res.ok) throw new Error('Failed to update shift')

            set((state) => {
              const index = state.employer.myShifts.findIndex(
                (s) => s.id === shiftId
              )
              if (index !== -1) {
                Object.assign(state.employer.myShifts[index], updates)
                state.employer.myShifts[index].updatedAt = new Date()
              }
            })

            get().showToast('Shift updated', 'success')
          } catch (error) {
            get().showToast('Failed to update shift', 'error')
            throw error
          }
        },

        deleteShift: async (shiftId) => {
          try {
            const res = await fetchWithAuth(`/api/employer/jobs/${shiftId}`, {
              method: 'DELETE',
            })
            if (!res.ok) throw new Error('Failed to delete shift')

            set((state) => {
              state.employer.myShifts = state.employer.myShifts.filter(
                (s) => s.id !== shiftId
              )
            })

            get().showToast('Shift deleted', 'info')
          } catch (error) {
            get().showToast('Failed to delete shift', 'error')
            throw error
          }
        },

        loadApplications: async (shiftId) => {
          set((state) => {
            state.employer.isLoadingApplications = true
          })

          try {
            const params = new URLSearchParams()
            if (shiftId) params.set('jobId', shiftId)
            const res = await fetchWithAuth(`/api/employer/applicants?${params}`)
            if (!res.ok) throw new Error('Failed to load applications')
            const data = await res.json()

            set((state) => {
              state.employer.pendingApplications = (data.applications || []).map((a: any) => ({
                id: a.id,
                shiftId: a.shiftId,
                shift: {
                  id: a.shift?.id || '',
                  title: a.shift?.title || '',
                  description: a.shift?.description || '',
                  employer: { id: '', name: '', company: '', phone: '', rating: 0, reviewCount: 0, totalPaid: 0, isVerified: true },
                  location: a.shift?.location || { address: '' },
                  city: '',
                  date: a.shift?.date ? new Date(a.shift.date) : new Date(),
                  startTime: a.shift?.startTime || '',
                  endTime: a.shift?.endTime || '',
                  urgency: 'scheduled',
                  baseRate: a.shift?.baseRate || a.agreedRate || 0,
                  surgeMultiplier: 1.0,
                  totalEstimate: 0,
                  paymentGuarantee: true,
                  slots: 1,
                  filled: 0,
                  applicants: 0,
                  requirements: { needsCar: false, needsTools: false, needsTeam: 0, minExperience: 0, minRating: 0 },
                  requiredSkills: a.shift?.requirements || [],
                  status: 'open',
                  isInstant: false,
                  acceptsTeams: false,
                  hasEscrow: false,
                  hasInsurance: false,
                  workplaceRating: 0,
                  createdAt: new Date(),
                  updatedAt: new Date(),
                  viewCount: 0,
                },
                workerId: a.workerId,
                worker: a.worker ? {
                  id: a.worker.id,
                  phone: a.worker.phone || '',
                  name: a.worker.name || '',
                  skills: a.worker.skills || [],
                  city: a.worker.city || '',
                  reliabilityScore: a.worker.reliabilityScore || 0,
                  availabilityStatus: 'available',
                  rating: Math.min(5, 3.5 + ((a.worker.reliabilityScore || 0) / 100) * 1.5),
                  reviewCount: 0,
                  isVerified: a.worker.trustTier !== 'BRONZE',
                } : undefined,
                status: a.status || 'applied',
                appliedAt: a.appliedAt ? new Date(a.appliedAt) : new Date(),
                agreedRate: a.agreedRate || 0,
                paymentStatus: 'pending',
                createdAt: a.createdAt ? new Date(a.createdAt) : new Date(),
                updatedAt: new Date(),
              }))
              state.employer.isLoadingApplications = false
            })
          } catch (error) {
            console.error('Failed to load applications:', error)
            set((state) => {
              state.employer.isLoadingApplications = false
            })
            get().showToast('Failed to load applications', 'error')
          }
        },

        approveApplication: async (taskFlowId) => {
          try {
            const res = await fetchWithAuth(`/api/employer/applicants/${taskFlowId}`, {
              method: 'PATCH',
              body: JSON.stringify({ action: 'approve' }),
            })
            if (!res.ok) throw new Error('Failed to approve')

            set((state) => {
              const app = state.employer.pendingApplications.find(
                (a) => a.id === taskFlowId
              )
              if (app) {
                app.status = 'approved'
                state.employer.approvedWorkers.push(app)
                state.employer.pendingApplications =
                  state.employer.pendingApplications.filter(
                    (a) => a.id !== taskFlowId
                  )
              }
            })

            get().showToast('Worker approved!', 'success')
          } catch (error) {
            get().showToast('Failed to approve', 'error')
            throw error
          }
        },

        rejectApplication: async (taskFlowId) => {
          try {
            const res = await fetchWithAuth(`/api/employer/applicants/${taskFlowId}`, {
              method: 'PATCH',
              body: JSON.stringify({ action: 'reject' }),
            })
            if (!res.ok) throw new Error('Failed to reject')

            set((state) => {
              state.employer.pendingApplications =
                state.employer.pendingApplications.filter(
                  (a) => a.id !== taskFlowId
                )
            })

            get().showToast('Application rejected', 'info')
          } catch (error) {
            get().showToast('Failed to reject', 'error')
            throw error
          }
        },

        // ========================================
        // UI ACTIONS
        // ========================================

        setLanguage: (lang) =>
          set((state) => {
            state.ui.language = lang
            state.ui.isRTL = lang === 'he' || lang === 'ar'
          }),

        toggleTheme: () =>
          set((state) => {
            state.ui.theme = state.ui.theme === 'light' ? 'dark' : 'light'
          }),

        openFilterModal: () =>
          set((state) => {
            state.ui.isFilterModalOpen = true
          }),

        closeFilterModal: () =>
          set((state) => {
            state.ui.isFilterModalOpen = false
          }),

        openProfileModal: () =>
          set((state) => {
            state.ui.isProfileModalOpen = true
          }),

        closeProfileModal: () =>
          set((state) => {
            state.ui.isProfileModalOpen = false
          }),

        openShiftDetail: (shiftId) =>
          set((state) => {
            state.ui.selectedShiftId = shiftId
            state.ui.isShiftDetailOpen = true
          }),

        closeShiftDetail: () =>
          set((state) => {
            state.ui.selectedShiftId = null
            state.ui.isShiftDetailOpen = false
          }),

        openWorkerDetail: (workerId) =>
          set((state) => {
            state.ui.selectedWorkerId = workerId
            state.ui.isWorkerDetailOpen = true
          }),

        closeWorkerDetail: () =>
          set((state) => {
            state.ui.selectedWorkerId = null
            state.ui.isWorkerDetailOpen = false
          }),

        setBottomSheet: (sheet) =>
          set((state) => {
            state.ui.activeBottomSheet = sheet
          }),

        setSearchQuery: (query) =>
          set((state) => {
            state.ui.searchQuery = query
          }),

        search: async () => {
          const query = get().ui.searchQuery
          if (!query.trim()) {
            set((state) => {
              state.ui.searchResults = []
            })
            return
          }

          set((state) => {
            state.ui.isSearching = true
          })

          // Demo mode: filter seed data locally
          if (isDemoMode()) {
            const q = query.toLowerCase()
            const matched = [...DEMO_SHIFTS, ...DEMO_TASKS].filter(
              (item) => item.title.toLowerCase().includes(q) || item.description?.toLowerCase().includes(q)
            )
            set((state) => {
              state.ui.searchResults = matched as any
              state.ui.isSearching = false
            })
            return
          }

          try {
            const res = await fetch(`/api/jobs/open?query=${encodeURIComponent(query)}&limit=20`)
            const data = await res.json()

            set((state) => {
              state.ui.searchResults = data.shifts || []
              state.ui.isSearching = false
            })
          } catch (error) {
            set((state) => {
              state.ui.isSearching = false
            })
          }
        },

        showToast: (message, type) =>
          set((state) => {
            state.ui.toast = { message, type, isVisible: true }
          }),

        hideToast: () =>
          set((state) => {
            state.ui.toast.isVisible = false
          }),

        markNotificationRead: (id) =>
          set((state) => {
            const notification = state.ui.notifications.find((n) => n.id === id)
            if (notification && !notification.read) {
              notification.read = true
              state.ui.unreadCount = Math.max(0, state.ui.unreadCount - 1)
            }
          }),

        markAllNotificationsRead: () =>
          set((state) => {
            state.ui.notifications.forEach((n) => (n.read = true))
            state.ui.unreadCount = 0
          }),

        // ========================================
        // SUBSCRIPTION ACTIONS
        // ========================================

        startTrial: () =>
          set((state) => {
            const now = new Date()
            const trialEnd = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000) // 3 days

            state.subscription.subscriptionState = 'trial_active'
            state.subscription.trialStatus = 'active'
            state.subscription.trialStartedAt = now
            state.subscription.trialEndsAt = trialEnd
            state.subscription.currentPlan = 'pro' // Full access during trial
          }),

        checkTrialStatus: () => {
          const { trialEndsAt, trialStatus } = get().subscription

          if (!trialEndsAt || trialStatus === 'ended') return

          const now = new Date()
          const timeRemaining = trialEndsAt.getTime() - now.getTime()
          const hoursRemaining = timeRemaining / (1000 * 60 * 60)

          set((state) => {
            if (timeRemaining <= 0) {
              state.subscription.trialStatus = 'ended'
              state.subscription.subscriptionState = 'trial_ended'
              state.subscription.currentPlan = 'free'
              state.subscription.showTrialEndModal = true
            } else if (hoursRemaining <= 3) {
              state.subscription.trialStatus = 'ending_soon'
            }
          })
        },

        subscribe: async (_plan) => {
          // TODO CP-004: Integrate payment provider (Stripe/PayPlus)
          get().showToast('Payment integration coming soon', 'info')
        },

        cancelSubscription: async () => {
          // TODO CP-004: Integrate subscription management via payment provider
          get().showToast('Subscription management coming soon', 'info')
        },

        openTrialEndModal: () =>
          set((state) => {
            state.subscription.showTrialEndModal = true
          }),

        closeTrialEndModal: () =>
          set((state) => {
            state.subscription.showTrialEndModal = false
          }),

        openPricingModal: () =>
          set((state) => {
            state.subscription.showPricingModal = true
          }),

        closePricingModal: () =>
          set((state) => {
            state.subscription.showPricingModal = false
          }),

        updateTrialStats: (stats) =>
          set((state) => {
            Object.assign(state.subscription.trialStats, stats)
          }),

        getTrialDaysRemaining: () => {
          const { trialEndsAt } = get().subscription
          if (!trialEndsAt) return 0
          const remaining = trialEndsAt.getTime() - Date.now()
          return Math.max(0, Math.ceil(remaining / (1000 * 60 * 60 * 24)))
        },

        getTrialHoursRemaining: () => {
          const { trialEndsAt } = get().subscription
          if (!trialEndsAt) return 0
          const remaining = trialEndsAt.getTime() - Date.now()
          return Math.max(0, Math.ceil(remaining / (1000 * 60 * 60)))
        },
      })),
      {
        name: 'connector-storage',
        partialize: (state) => ({
          auth: {
            isAuthenticated: state.auth.isAuthenticated,
            userId: state.auth.userId,
          },
          user: {
            mode: state.user.mode,
            quickProfile: state.user.quickProfile,
          },
          ui: {
            language: state.ui.language,
            theme: state.ui.theme,
          },
          subscription: {
            subscriptionState: state.subscription.subscriptionState,
            currentPlan: state.subscription.currentPlan,
            trialStatus: state.subscription.trialStatus,
            trialStartedAt: state.subscription.trialStartedAt,
            trialEndsAt: state.subscription.trialEndsAt,
            trialStats: state.subscription.trialStats,
          },
        }),
      }
    ),
    { name: 'ConnectorStore' }
  )
)

// ============================================
// SELECTOR HOOKS
// ============================================

export const useAuth = () => useConnectorStore((state) => state.auth)
export const useUser = () => useConnectorStore((state) => state.user)
export const useFreeWorld = () => useConnectorStore((state) => state.freeWorld)
export const useWorker = () => useConnectorStore((state) => state.worker)
export const useEmployer = () => useConnectorStore((state) => state.employer)
export const useUI = () => useConnectorStore((state) => state.ui)
export const useSubscription = () => useConnectorStore((state) => state.subscription)

// Computed selectors
export const useIsWorkerMode = () =>
  useConnectorStore((state) => state.user.mode === 'worker')
export const useIsEmployerMode = () =>
  useConnectorStore((state) => state.user.mode === 'employer')
export const useIsFreeWorldMode = () =>
  useConnectorStore((state) => state.user.mode === 'free-world')
export const useCurrentProfile = () =>
  useConnectorStore((state) => {
    switch (state.user.mode) {
      case 'worker':
        return state.user.workerProfile
      case 'employer':
        return state.user.employerProfile
      default:
        return state.user.quickProfile
    }
  })
