'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { useUI, useEmployer, useConnectorStore } from '@/store'
import { fetchWithAuth } from '@/hooks/useAuth'
import { Header, Navigation, EmptyState, LoadingState } from '@/components/shared'
import { ApplicantList } from '@/components/employer'
import type { TaskFlow, ShiftPosting } from '@/types'

export default function AllApplicantsPage() {
  const router = useRouter()
  const { language, isRTL } = useUI()
  const { pendingApplications, isLoadingApplications } = useEmployer()
  const { approveApplication, rejectApplication, showToast } = useConnectorStore()

  const [applications, setApplications] = useState<TaskFlow[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved'>('all')

  useEffect(() => {
    fetchWithAuth('/api/employer/applicants').then(r => r.ok ? r.json() : null).then(data => {
      if (data?.applications) setApplications(data.applications)
      setIsLoading(false)
    }).catch(() => setIsLoading(false))
  }, [])

  const handleApprove = async (applicationId: string) => {
    try {
      await approveApplication(applicationId)
      setApplications(prev => prev.map(a =>
        a.id === applicationId ? { ...a, status: 'approved' as const } : a
      ))
      showToast('Worker approved!', 'success')
    } catch (error) {
      showToast('Failed to approve', 'error')
    }
  }

  const handleReject = async (applicationId: string) => {
    try {
      await rejectApplication(applicationId)
      setApplications(prev => prev.filter(a => a.id !== applicationId))
      showToast('Application rejected', 'info')
    } catch (error) {
      showToast('Failed to reject', 'error')
    }
  }

  const filteredApplications = applications.filter(a => {
    if (filter === 'pending') return a.status === 'applied' || a.status === 'reviewing'
    if (filter === 'approved') return a.status === 'approved'
    return true
  })

  // Group by shift
  const groupedByShift = filteredApplications.reduce((acc, app) => {
    const shiftTitle = app.shift.title
    if (!acc[shiftTitle]) {
      acc[shiftTitle] = []
    }
    acc[shiftTitle].push(app)
    return acc
  }, {} as Record<string, TaskFlow[]>)

  return (
    <div
      className="min-h-screen bg-neutral-50 pb-20"
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      <Header
        title="All Applicants"
        showBack
      />

      {/* Filter tabs */}
      <div className="px-4 py-3 bg-white border-b border-neutral-100">
        <div className="flex gap-2">
          {(['all', 'pending', 'approved'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cn(
                'flex-1 py-2 rounded-xl text-sm font-medium capitalize',
                'transition-all duration-200',
                filter === f
                  ? 'bg-brand-primary text-white'
                  : 'bg-neutral-100 text-neutral-600'
              )}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      <main className="px-4 py-4">
        {isLoading ? (
          <LoadingState variant="skeleton" />
        ) : filteredApplications.length === 0 ? (
          <EmptyState
            type="no-applications"
            title="No applicants"
            subtitle="You'll see applicants here when people apply to your shifts"
          />
        ) : (
          <div className="space-y-6">
            {Object.entries(groupedByShift).map(([shiftTitle, apps]) => (
              <section key={shiftTitle}>
                <h2 className="text-sm font-medium text-neutral-500 mb-3 px-1">
                  {shiftTitle} ({apps.length})
                </h2>
                <ApplicantList
                  applications={apps}
                  onApprove={handleApprove}
                  onReject={handleReject}
                  onContact={(id) => {
                    const app = applications.find(a => a.workerId === id || a.id === id)
                    if (app?.worker?.phone) {
                      window.open(`tel:${app.worker.phone}`, '_blank')
                    } else {
                      showToast('Contact info not available', 'warning')
                    }
                  }}
                  onViewProfile={(id) => router.push(`/worker/${id}`)}
                />
              </section>
            ))}
          </div>
        )}
      </main>

      <Navigation />
    </div>
  )
}
