'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import { cn } from '@/lib/utils'
import { isDemoMode } from '@/lib/demo'
import { useConnectorStore, useUI, useFreeWorld, useAuth } from '@/store'
import {
  FreeWorldMap,
  MapLegend,
  WorkerCard,
  WorkerList,
  TaskCard,
  TaskList,
  AvailabilityToggle,
} from '@/components/free-world'
import { WelcomeScreen, Navigation, OnboardingSlides, InteractiveTour } from '@/components/shared'
import { Button, IconButton } from '@/components/ui/Button'
import { SearchInput } from '@/components/ui/Input'
import { BottomSheet, BottomSheetContent } from '@/components/ui/BottomSheet'
import type { MapMarker, QuickProfile, QuickTask } from '@/types'

// ============================================
// HOME PAGE COMPONENT
// ============================================

export default function HomePage() {
  const router = useRouter()
  const { language, isRTL } = useUI()
  const { isAuthenticated } = useAuth()
  const { isAvailable, nearbyWorkers, nearbyTasks } = useFreeWorld()
  const requestLocation = useConnectorStore((state) => state.requestLocation)
  const toggleAvailability = useConnectorStore((state) => state.toggleAvailability)
  const { loadNearbyWorkers, loadNearbyTasks } = useConnectorStore()

  const [onboardingPhase, setOnboardingPhase] = useState<'welcome' | 'slides' | 'tour' | 'complete'>('welcome')
  const [activeTab, setActiveTab] = useState<'map' | 'workers' | 'tasks'>('map')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedMarker, setSelectedMarker] = useState<MapMarker | null>(null)

  // Check onboarding state
  useEffect(() => {
    // Previously demo mode skipped onboarding entirely, which ate the
    // welcome screen the moment DEMO_MODE became functional end-to-end.
    // We still show welcome → slides → tour in demo; only the
    // "redirect to /login if not authenticated" gate is relaxed.
    const demo = isDemoMode()
    const hasSeenWelcome = sessionStorage.getItem('connector_welcome_seen')
    const hasCompletedOnboarding = sessionStorage.getItem('connector_onboarding_complete')

    if (hasCompletedOnboarding && (isAuthenticated || demo)) {
      setOnboardingPhase('complete')
    } else if (hasSeenWelcome && (isAuthenticated || demo)) {
      setOnboardingPhase('slides')
    } else if (!hasSeenWelcome) {
      // First visit — always show welcome, even in demo
      setOnboardingPhase('welcome')
    } else if (!isAuthenticated) {
      router.push('/login')
    }
  }, [isAuthenticated, router])

  // After welcome -> redirect to login
  const handleWelcomeComplete = useCallback(() => {
    sessionStorage.setItem('connector_welcome_seen', 'true')
    router.push('/login')
  }, [router])

  // After slides -> complete
  const handleSlidesComplete = useCallback((startTour: boolean) => {
    if (startTour) {
      setOnboardingPhase('tour')
    } else {
      sessionStorage.setItem('connector_onboarding_complete', 'true')
      setOnboardingPhase('complete')
    }
  }, [])

  // After tour -> complete
  const handleTourComplete = useCallback(() => {
    sessionStorage.setItem('connector_onboarding_complete', 'true')
    setOnboardingPhase('complete')
  }, [])

  // Request location when onboarding is complete
  useEffect(() => {
    if (onboardingPhase === 'complete' || onboardingPhase === 'tour') {
      requestLocation()
    }
  }, [requestLocation, onboardingPhase])

  // Load nearby workers and tasks when onboarding is complete
  useEffect(() => {
    if (onboardingPhase === 'complete') {
      loadNearbyWorkers()
      loadNearbyTasks()
    }
  }, [loadNearbyWorkers, loadNearbyTasks, onboardingPhase])

  // Create markers from workers and tasks
  const markers: MapMarker[] = [
    ...nearbyWorkers.map((w) => ({
      id: w.id,
      type: 'worker' as const,
      coordinates: w.location!,
      data: w,
      isAvailable: w.availabilityStatus === 'available',
      isPro: w.rating >= 4.8,
    })),
    ...nearbyTasks.map((t) => ({
      id: t.id,
      type: 'task' as const,
      coordinates: t.location!,
      data: t,
      isUrgent: t.when === 'now',
    })),
  ]

  const handleMarkerClick = (marker: MapMarker) => {
    setSelectedMarker(marker)
  }

  // Show onboarding screens
  if (onboardingPhase === 'welcome') {
    return <WelcomeScreen onComplete={handleWelcomeComplete} />
  }

  if (onboardingPhase === 'slides') {
    return <OnboardingSlides onComplete={handleSlidesComplete} />
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.5 }}
      className={cn('min-h-screen bg-neutral-50', isRTL && 'rtl')}
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-30 bg-white/80 backdrop-blur-lg border-b border-neutral-100">
        <div className="flex items-center justify-between px-4 py-3">
          {/* Logo */}
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gradient-brand flex items-center justify-center">
              <span className="text-white font-bold text-sm">C</span>
            </div>
            <span className="font-bold text-lg text-neutral-900">Connector</span>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2">
            {/* Availability toggle (mini) */}
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={toggleAvailability}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium',
                isAvailable
                  ? 'bg-success text-white'
                  : 'bg-neutral-100 text-neutral-600'
              )}
            >
              <span
                className={cn(
                  'w-2 h-2 rounded-full',
                  isAvailable ? 'bg-white animate-pulse' : 'bg-neutral-400'
                )}
              />
              {isAvailable ? 'Online' : 'Offline'}
            </motion.button>

            {/* Profile */}
            <IconButton
              variant="ghost"
              aria-label="Profile"
              onClick={() => router.push('/profile')}
              icon={
                <svg
                  className="w-6 h-6"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                  />
                </svg>
              }
            />
          </div>
        </div>

        {/* Search bar */}
        <div className="px-4 pb-3" id="search-bar">
          <SearchInput
            placeholder="Search workers, tasks..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {/* Tabs */}
        <div className="flex border-t border-neutral-100" id="tab-bar">
          {[
            { id: 'map', label: 'Map', icon: '🗺️' },
            { id: 'workers', label: 'Workers', icon: '👷' },
            { id: 'tasks', label: 'Tasks', icon: '📋' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={cn(
                'flex-1 flex items-center justify-center gap-1.5 py-3 text-sm font-medium',
                'border-b-2 transition-colors',
                activeTab === tab.id
                  ? 'border-brand-primary text-brand-primary'
                  : 'border-transparent text-neutral-500 hover:text-neutral-700'
              )}
            >
              <span>{tab.icon}</span>
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main content */}
      <main className="pt-[156px] pb-24">
        <AnimatePresence mode="wait">
          {/* Map view */}
          {activeTab === 'map' && (
            <motion.div
              key="map"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 top-[156px] bottom-24"
              id="map-view"
            >
              <FreeWorldMap
                markers={markers}
                center={{ latitude: 32.0853, longitude: 34.7818 }}
                zoom={14}
                onMarkerClick={handleMarkerClick}
                showUserLocation
              />

              {/* Map legend */}
              <MapLegend className="absolute bottom-4 left-4" />
            </motion.div>
          )}

          {/* Workers list */}
          {activeTab === 'workers' && (
            <motion.div
              key="workers"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="px-4 py-4"
            >
              {/* Stats banner */}
              <div className="bg-gradient-brand rounded-2xl p-4 mb-4 text-white">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-white/80 text-sm">Available now</p>
                    <p className="text-2xl font-bold">
                      {nearbyWorkers.filter((w) => w.availabilityStatus === 'available').length} workers
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-white/80 text-sm">Avg. rate</p>
                    <p className="text-2xl font-bold">₪{nearbyWorkers.length > 0 ? Math.round(nearbyWorkers.reduce((sum, w) => sum + (w.hourlyRate || 0), 0) / nearbyWorkers.length) : 0}/h</p>
                  </div>
                </div>
              </div>

              {/* Worker list */}
              <WorkerList
                workers={nearbyWorkers}
                title="Nearby Workers"
                onWorkerClick={(worker) => {
                  setSelectedMarker({
                    id: worker.id,
                    type: 'worker',
                    coordinates: worker.location!,
                    data: worker,
                    isAvailable: worker.availabilityStatus === 'available',
                    isPro: worker.rating >= 4.8,
                  })
                }}
              />
            </motion.div>
          )}

          {/* Tasks list */}
          {activeTab === 'tasks' && (
            <motion.div
              key="tasks"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="px-4 py-4"
            >
              {/* Urgent tasks */}
              {nearbyTasks.some((t) => t.when === 'now') && (
                <div className="mb-6">
                  <div className="flex items-center gap-2 mb-3">
                    <span className="w-2 h-2 bg-danger rounded-full animate-pulse" />
                    <h2 className="font-semibold text-danger">Urgent Tasks</h2>
                  </div>
                  <div className="space-y-3">
                    {nearbyTasks
                      .filter((t) => t.when === 'now')
                      .map((task) => (
                        <TaskCard
                          key={task.id}
                          task={task}
                          variant="featured"
                        />
                      ))}
                  </div>
                </div>
              )}

              {/* All tasks */}
              <TaskList
                tasks={nearbyTasks.filter((t) => t.when !== 'now')}
                title="Available Tasks"
                onTaskClick={(task) => {
                  setSelectedMarker({
                    id: task.id,
                    type: 'task',
                    coordinates: task.location!,
                    data: task,
                    isUrgent: task.when === 'now',
                  })
                }}
              />

              {/* Psychology: potential earnings */}
              <div className="mt-6 p-4 bg-brand-accent/20 rounded-2xl">
                <p className="text-sm text-neutral-600">
                  💰 Tasks completed today in your area
                </p>
                <p className="text-2xl font-bold text-neutral-900">₪4,250</p>
                <p className="text-xs text-neutral-500 mt-1">
                  You could be earning this too!
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Bottom navigation */}
      <Navigation />

      {/* Availability toggle floating button */}
      <div className="fixed bottom-24 left-4 right-4 z-20">
        <AvailabilityToggle />
      </div>

      {/* Selected marker detail sheet */}
      <BottomSheet
        isOpen={selectedMarker !== null}
        onClose={() => setSelectedMarker(null)}
      >
        <BottomSheetContent>
          {selectedMarker?.type === 'worker' && (
            <WorkerCard
              worker={selectedMarker.data as QuickProfile}
              showActions
            />
          )}
          {selectedMarker?.type === 'task' && (
            <TaskCard
              task={selectedMarker.data as QuickTask}
              onRespond={() => setSelectedMarker(null)}
            />
          )}
        </BottomSheetContent>
      </BottomSheet>

      {/* Interactive tour overlay */}
      {onboardingPhase === 'tour' && (
        <InteractiveTour onComplete={handleTourComplete} />
      )}
    </motion.div>
  )
}
