'use client'

import { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { useUI, useEmployer, useConnectorStore } from '@/store'
import { t } from '@/i18n/translations'
import { Header, LoadingState, ErrorState } from '@/components/shared'
import { ApplicantList, ShiftManagement } from '@/components/employer'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import {
  MapPin,
  Clock,
  Calendar,
  Users,
  DollarSign,
  Edit2,
  Share2,
  Eye,
  TrendingUp
} from 'lucide-react'
import type { ShiftPosting, TaskFlow, WorkerProfile } from '@/types'
import { fetchWithAuth } from '@/hooks/useAuth'

export default function ShiftManagePage() {
  const params = useParams()
  const router = useRouter()
  const shiftId = params.id as string

  const { language, isRTL } = useUI()
  const { pendingApplications, isLoadingApplications } = useEmployer()
  const { loadApplications, approveApplication, rejectApplication, showToast } = useConnectorStore()

  const [shift, setShift] = useState<ShiftPosting | null>(null)
  const [applications, setApplications] = useState<TaskFlow[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<'details' | 'applicants'>('applicants')

  useEffect(() => {
    const loadData = async () => {
      setIsLoading(true)
      try {
        const [shiftRes, appsRes] = await Promise.all([
          fetchWithAuth(`/api/employer/jobs/${shiftId}`),
          fetchWithAuth(`/api/employer/applicants?jobId=${shiftId}`),
        ])
        if (shiftRes.ok) {
          const shiftData = await shiftRes.json()
          if (shiftData.job) setShift(shiftData.job)
        }
        if (appsRes.ok) {
          const appsData = await appsRes.json()
          if (appsData.applications) setApplications(appsData.applications)
        }
      } catch (err) {
        console.error(err)
      }
      setIsLoading(false)
    }
    loadData()
  }, [shiftId])

  const handleApprove = async (applicationId: string) => {
    try {
      await approveApplication(applicationId)
      setApplications(prev => prev.map(a =>
        a.id === applicationId ? { ...a, status: 'approved' as const } : a
      ))
    } catch (error) {
      showToast('Failed to approve', 'error')
    }
  }

  const handleReject = async (applicationId: string) => {
    try {
      await rejectApplication(applicationId)
      setApplications(prev => prev.filter(a => a.id !== applicationId))
    } catch (error) {
      showToast('Failed to reject', 'error')
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-neutral-50">
        <Header showBack title="Loading..." />
        <LoadingState fullScreen />
      </div>
    )
  }

  if (!shift) {
    return (
      <div className="min-h-screen bg-neutral-50">
        <Header showBack title="Error" />
        <ErrorState
          type="generic"
          message="Shift not found"
          onRetry={() => window.location.reload()}
        />
      </div>
    )
  }

  const slotsLeft = shift.slots - shift.filled

  return (
    <div
      className="min-h-screen bg-neutral-50 pb-20"
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      <Header
        showBack
        title={shift.title}
        rightContent={
          <div className="flex gap-2">
            <Button variant="ghost" size="icon-sm">
              <Share2 className="w-5 h-5" />
            </Button>
            <Button variant="ghost" size="icon-sm">
              <Edit2 className="w-5 h-5" />
            </Button>
          </div>
        }
      />

      {/* Quick stats */}
      <div className="px-4 py-3 bg-white border-b border-neutral-100">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4 text-sm">
            <span className="flex items-center gap-1 text-neutral-600">
              <Eye className="w-4 h-4" />
              {shift.viewCount} views
            </span>
            <span className="flex items-center gap-1 text-neutral-600">
              <Users className="w-4 h-4" />
              {shift.applicants} applicants
            </span>
          </div>
          <Badge
            variant={slotsLeft <= 2 ? 'danger' : 'success'}
            size="sm"
          >
            {slotsLeft} spots left
          </Badge>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-4 py-3 bg-white border-b border-neutral-100">
        <div className="flex gap-2">
          <button
            onClick={() => setActiveTab('applicants')}
            className={cn(
              'flex-1 py-2 rounded-xl text-sm font-medium',
              'transition-all duration-200',
              activeTab === 'applicants'
                ? 'bg-brand-primary text-white'
                : 'bg-neutral-100 text-neutral-600'
            )}
          >
            Applicants ({applications.length})
          </button>
          <button
            onClick={() => setActiveTab('details')}
            className={cn(
              'flex-1 py-2 rounded-xl text-sm font-medium',
              'transition-all duration-200',
              activeTab === 'details'
                ? 'bg-brand-primary text-white'
                : 'bg-neutral-100 text-neutral-600'
            )}
          >
            Shift Details
          </button>
        </div>
      </div>

      <main className="px-4 py-4">
        {activeTab === 'applicants' ? (
          <ApplicantList
            applications={applications}
            isLoading={isLoadingApplications}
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
        ) : (
          <div className="space-y-4">
            {/* Shift details */}
            <Card>
              <h3 className="font-semibold text-neutral-900 mb-3">Description</h3>
              <p className="text-neutral-600">{shift.description}</p>
            </Card>

            <Card>
              <h3 className="font-semibold text-neutral-900 mb-3">Details</h3>
              <div className="space-y-3">
                <DetailRow
                  icon={<MapPin className="w-5 h-5" />}
                  label="Location"
                  value={shift.location.address || shift.city}
                />
                <DetailRow
                  icon={<Calendar className="w-5 h-5" />}
                  label="Date"
                  value={new Date(shift.date).toLocaleDateString()}
                />
                <DetailRow
                  icon={<Clock className="w-5 h-5" />}
                  label="Time"
                  value={`${shift.startTime} - ${shift.endTime}`}
                />
                <DetailRow
                  icon={<DollarSign className="w-5 h-5" />}
                  label="Rate"
                  value={`₪${shift.baseRate}/hr`}
                />
                <DetailRow
                  icon={<Users className="w-5 h-5" />}
                  label="Workers"
                  value={`${shift.filled}/${shift.slots} filled`}
                />
              </div>
            </Card>

            <div className="flex gap-3">
              <Button variant="ghost" fullWidth>
                Cancel Shift
              </Button>
              <Button variant="primary" fullWidth>
                Edit Shift
              </Button>
            </div>
          </div>
        )}

        {/* Forward escape hatch — keep operators from getting stuck on one shift */}
        <div className="mt-6 flex flex-col gap-2">
          <Button
            variant="ghost"
            fullWidth
            onClick={() => router.push('/employer/my-shifts')}
          >
            See all my shifts
          </Button>
          <Button
            variant="ghost"
            fullWidth
            onClick={() => router.push('/employer/create-shift')}
          >
            Post another shift
          </Button>
        </div>
      </main>
    </div>
  )
}

function DetailRow({
  icon,
  label,
  value
}: {
  icon: React.ReactNode
  label: string
  value: string
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-neutral-400">{icon}</span>
      <div className="flex-1">
        <p className="text-sm text-neutral-500">{label}</p>
        <p className="font-medium">{value}</p>
      </div>
    </div>
  )
}
