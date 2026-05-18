'use client'

import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { useUI, useWorker } from '@/store'
import { fetchWithAuth } from '@/hooks/useAuth'
import { t } from '@/i18n/translations'
import { useRouter } from 'next/navigation'
import { Header, Navigation, EmptyState, ErrorState } from '@/components/shared'
import { EarningsChart, EarningsSummary } from '@/components/worker'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import {
  DollarSign,
  TrendingUp,
  Download,
  Clock,
  Briefcase,
  ChevronRight,
  Search
} from 'lucide-react'

type Period = 'week' | 'month' | 'year'

export default function EarningsPage() {
  const router = useRouter()
  const { language, isRTL } = useUI()
  const { totalEarned, completedShifts } = useWorker()

  const [period, setPeriod] = useState<Period>('week')
  const [weeklyData, setWeeklyData] = useState<any[]>([])
  const [recentTransactions, setRecentTransactions] = useState<any[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const loadStats = () => {
    setIsLoading(true)
    setLoadError(null)
    fetchWithAuth('/api/worker/stats')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(data => {
        setWeeklyData(data?.weeklyData || [])
        setRecentTransactions(data?.recentTransactions || [])
      })
      .catch(e => setLoadError(e?.message || 'Failed to load earnings'))
      .finally(() => setIsLoading(false))
  }

  useEffect(loadStats, [])

  return (
    <div
      className="min-h-screen bg-neutral-50 pb-20"
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      <Header
        title={t('profile.earned', language as any)}
        showBack
        rightContent={
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => {}}
          >
            <Download className="w-5 h-5" />
          </Button>
        }
      />

      <main className="px-4 py-4 space-y-6">
        {/* Summary cards */}
        <EarningsSummary />

        {/* Period selector */}
        <div className="flex gap-2">
          {(['week', 'month', 'year'] as Period[]).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={cn(
                'flex-1 py-2 rounded-xl text-sm font-medium',
                'transition-all duration-200',
                period === p
                  ? 'bg-brand-primary text-white'
                  : 'bg-white text-neutral-600 hover:bg-neutral-100'
              )}
            >
              {p === 'week' && t('filter.week', language as any)}
              {p === 'month' && 'Month'}
              {p === 'year' && 'Year'}
            </button>
          ))}
        </div>

        {/* Chart */}
        <EarningsChart data={weeklyData} period={period} />

        {/* Quick stats */}
        <div className="grid grid-cols-2 gap-3">
          <Card variant="outlined" className="flex items-center gap-3">
            <div className="w-10 h-10 bg-success/10 rounded-xl flex items-center justify-center">
              <Clock className="w-5 h-5 text-success" />
            </div>
            <div>
              <p className="text-sm text-neutral-500">Total hours</p>
              <p className="text-lg font-bold">156h</p>
            </div>
          </Card>
          <Card variant="outlined" className="flex items-center gap-3">
            <div className="w-10 h-10 bg-brand-primary/10 rounded-xl flex items-center justify-center">
              <DollarSign className="w-5 h-5 text-brand-primary" />
            </div>
            <div>
              <p className="text-sm text-neutral-500">Avg rate</p>
              <p className="text-lg font-bold">₪58/hr</p>
            </div>
          </Card>
        </div>

        {/* Recent transactions */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-neutral-900">
              Recent Transactions
            </h2>
            <Button variant="ghost" size="sm">
              See all
            </Button>
          </div>

          {loadError && !isLoading && (
            <ErrorState
              type="generic"
              title="Couldn’t load transactions"
              message={loadError}
              onRetry={loadStats}
            />
          )}

          {!loadError && !isLoading && recentTransactions.length === 0 && (
            <EmptyState
              type="no-shifts"
              title="No earnings yet"
              subtitle="Take your first shift to start earning. Payouts land every Tuesday."
              action={{
                label: 'Find a shift',
                onClick: () => router.push('/worker/my-tasks'),
              }}
            />
          )}

          <div className="space-y-3">
            {recentTransactions.map((transaction, index) => (
              <motion.div
                key={transaction.id}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.05 }}
              >
                <TransactionCard transaction={transaction} />
              </motion.div>
            ))}
          </div>
        </section>

        {/* Forward CTA — escape hatch out of the earnings page */}
        <Button
          variant="ghost"
          fullWidth
          leftIcon={<Search className="w-4 h-4" />}
          onClick={() => router.push('/search')}
        >
          Browse open shifts
        </Button>

        {/* Payout info */}
        <Card variant="accent" className="flex items-center justify-between">
          <div>
            <p className="font-semibold text-neutral-900">Next payout</p>
            <p className="text-sm text-neutral-600">Tuesday, Jan 23</p>
          </div>
          <div className="text-right">
            <p className="text-xl font-bold text-brand-primary">₪650</p>
            <p className="text-xs text-neutral-500">Pending</p>
          </div>
        </Card>
      </main>

      <Navigation />
    </div>
  )
}

function TransactionCard({
  transaction
}: {
  transaction: {
    id: string
    type: string
    title: string
    employer: string
    amount: number
    date: Date
    status: string
  }
}) {
  const isPayout = transaction.type === 'payout'

  return (
    <Card
      variant="default"
      interactive
      className="flex items-center gap-3"
    >
      <div className={cn(
        'w-10 h-10 rounded-xl flex items-center justify-center',
        isPayout ? 'bg-success/10' : 'bg-brand-primary/10'
      )}>
        {isPayout ? (
          <TrendingUp className="w-5 h-5 text-success" />
        ) : (
          <Briefcase className="w-5 h-5 text-brand-primary" />
        )}
      </div>

      <div className="flex-1 min-w-0">
        <p className="font-medium text-neutral-900 truncate">
          {transaction.title}
        </p>
        <p className="text-sm text-neutral-500 truncate">
          {transaction.employer}
        </p>
      </div>

      <div className="text-right">
        <p className={cn(
          'font-bold',
          isPayout ? 'text-success' : 'text-neutral-900'
        )}>
          {isPayout ? '+' : ''}₪{transaction.amount}
        </p>
        <p className="text-xs text-neutral-400">
          {formatRelativeTime(transaction.date)}
        </p>
      </div>

      <ChevronRight className="w-4 h-4 text-neutral-400" />
    </Card>
  )
}

function formatRelativeTime(date: Date): string {
  const now = Date.now()
  const diff = now - date.getTime()

  const hours = Math.floor(diff / 3600000)
  const days = Math.floor(diff / 86400000)

  if (hours < 1) return 'Just now'
  if (hours < 24) return `${hours}h ago`
  if (days < 7) return `${days}d ago`

  return date.toLocaleDateString()
}
