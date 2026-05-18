'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { useUI, useConnectorStore } from '@/store'
import { Header, LoadingState, ErrorState } from '@/components/shared'
import { ShiftDetail } from '@/components/worker'
import type { ShiftPosting } from '@/types'


export default function ShiftDetailPage() {
  const params = useParams()
  const shiftId = params.id as string

  const { language, isRTL } = useUI()
  const [shift, setShift] = useState<ShiftPosting | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  useEffect(() => {
    const loadShift = async () => {
      try {
        setIsLoading(true)
        const res = await fetch(`/api/jobs/${shiftId}`)
        if (!res.ok) throw new Error('Not found')
        const data = await res.json()
        if (data.shift) setShift(data.shift)
        else if (data) setShift(data)
      } catch (err) {
        setError(err as Error)
      } finally {
        setIsLoading(false)
      }
    }

    loadShift()
  }, [shiftId])

  const handleApply = () => {
    window.location.href = '/worker/my-tasks'
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-white">
        <Header showBack title="Loading..." />
        <LoadingState fullScreen />
      </div>
    )
  }

  if (error || !shift) {
    return (
      <div className="min-h-screen bg-white">
        <Header showBack title="Error" />
        <ErrorState
          type="generic"
          message="Could not load shift details"
          onRetry={() => window.location.reload()}
        />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-white" dir={isRTL ? 'rtl' : 'ltr'}>
      <Header
        showBack
        transparent
      />
      <ShiftDetail
        shift={shift}
        onApply={handleApply}
      />
    </div>
  )
}
