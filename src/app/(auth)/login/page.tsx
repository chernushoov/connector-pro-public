'use client'

import Image from 'next/image'
import { useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import { cn } from '@/lib/utils'
import { useUI } from '@/store'
import { useAuthStore, type UserType } from '@/store/authStore'
import { PhoneInput, CodeInput } from '@/components/auth'
import { Button } from '@/components/ui/Button'
import { Header } from '@/components/shared'
import {
  ArrowRight,
  Sparkles,
  Briefcase,
  User,
  Building2,
  Camera,
  Check,
  Wrench,
  Truck,
  Package,
  Paintbrush,
  UtensilsCrossed,
  Warehouse,
  Calendar,
  MoreHorizontal
} from 'lucide-react'

// Типы шагов регистрации
type AuthStep = 'phone' | 'code' | 'role' | 'profile' | 'skills' | 'complete'

// Типы ролей
type UserRole = 'worker' | 'client' | 'company'

// Навыки для работника
const WORKER_SKILLS = [
  { id: 'handyman', icon: Wrench, label: { ru: 'Мастер на все руки', he: 'איש תחזוקה', en: 'Handyman' } },
  { id: 'driver', icon: Truck, label: { ru: 'Водитель', he: 'נהג', en: 'Driver' } },
  { id: 'mover', icon: Package, label: { ru: 'Грузчик', he: 'סבל', en: 'Mover' } },
  { id: 'cleaner', icon: Sparkles, label: { ru: 'Уборщик', he: 'מנקה', en: 'Cleaner' } },
  { id: 'painter', icon: Paintbrush, label: { ru: 'Маляр', he: 'צבע', en: 'Painter' } },
  { id: 'cook', icon: UtensilsCrossed, label: { ru: 'Повар', he: 'טבח', en: 'Cook' } },
  { id: 'warehouse', icon: Warehouse, label: { ru: 'Склад', he: 'מחסנאי', en: 'Warehouse' } },
  { id: 'events', icon: Calendar, label: { ru: 'Мероприятия', he: 'אירועים', en: 'Events' } },
  { id: 'other', icon: MoreHorizontal, label: { ru: 'Другое', he: 'אחר', en: 'Other' } },
]

export default function LoginPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { language, isRTL } = useUI()

  // Use the REAL auth store with API integration
  const {
    isLoading,
    isAuthenticated,
    error: authError,
    loginStep,
    sendCode,
    verifyCode,
    clearError,
    restoreSession,
    devCode,
  } = useAuthStore()

  // Состояния
  const [step, setStep] = useState<AuthStep>('phone')
  const [phone, setPhoneLocal] = useState('')
  const [code, setCodeLocal] = useState('')
  const [error, setError] = useState<string | null>(null)

  // Данные регистрации
  const [role, setRole] = useState<UserRole | null>(null)
  const [name, setName] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  const [selectedSkills, setSelectedSkills] = useState<string[]>([])

  // Restore session on mount and redirect if already authenticated
  useEffect(() => {
    restoreSession()
  }, [restoreSession])

  useEffect(() => {
    if (isAuthenticated) {
      const redirect = searchParams.get('redirect') || '/'
      router.push(redirect)
    }
  }, [isAuthenticated, router, searchParams])

  // Sync auth store error with local error
  useEffect(() => {
    if (authError) {
      setError(authError)
    }
  }, [authError])

  // Israeli phone: +972XXXXXXXXX (13 chars total) or 05XXXXXXXX (10 chars).
  // Match server-side validator src/lib/validation.ts::phoneSchema so the user
  // gets the error here instead of after a wasted send-code roundtrip.
  const ISRAELI_PHONE_RE = /^(\+972|0)[0-9]{9,10}$/

  const handlePhoneSubmit = async () => {
    const trimmed = phone.trim()
    if (!ISRAELI_PHONE_RE.test(trimmed)) {
      setError('Введите номер в формате +972XXXXXXXXX или 05XXXXXXXX')
      return
    }

    setError(null)
    clearError()

    // First select role, then send code
    setStep('role')
  }

  // After role selection, send the verification code
  const handleRoleSelect = async (selectedRole: UserRole) => {
    setRole(selectedRole)
    setError(null)
    clearError()

    // Convert role to UserType for API
    const userType: UserType = selectedRole === 'worker' ? 'WORKER' : 'EMPLOYER'

    // Send verification code via real API
    await sendCode(phone, userType)

    // Check fresh store state, NOT stale closure `authError`
    const fresh = useAuthStore.getState()
    if (!fresh.error && fresh.sessionId) {
      setStep('code')
    }
  }

  const handleCodeComplete = async (completedCode: string) => {
    setError(null)
    clearError()

    if (completedCode.length !== 6) {
      setError('Введите 6-значный код')
      setCodeLocal('')
      return
    }

    // Verify code via real API - this sets the auth cookie!
    await verifyCode(completedCode)

    // Check if verification was successful
    const state = useAuthStore.getState()
    if (state.isAuthenticated) {
      if (state.isNewUser) {
        // New user - go to profile setup
        setStep('profile')
      } else {
        // Existing user - redirect to role dashboard (or explicit ?redirect)
        setStep('complete')
        const explicit = searchParams.get('redirect')
        const target =
          explicit ||
          (state.userType === 'WORKER'
            ? '/worker'
            : state.userType === 'EMPLOYER'
              ? '/employer'
              : '/')
        setTimeout(() => router.push(target), 1500)
      }
    }
  }

  const handleProfileSubmit = () => {
    if (!name.trim()) {
      setError('Введите ваше имя')
      return
    }
    if (role === 'company' && !companyName.trim()) {
      setError('Введите название компании')
      return
    }

    setError(null)

    // Для работника - переход к выбору навыков
    if (role === 'worker') {
      setStep('skills')
    } else {
      // Для клиента/компании - завершаем регистрацию
      completeRegistration()
    }
  }

  const handleSkillToggle = (skillId: string) => {
    setSelectedSkills(prev =>
      prev.includes(skillId)
        ? prev.filter(s => s !== skillId)
        : [...prev, skillId]
    )
  }

  const handleSkillsSubmit = () => {
    if (selectedSkills.length === 0) {
      setError('Выберите хотя бы один навык')
      return
    }
    completeRegistration()
  }

  const completeRegistration = async () => {
    setStep('complete')

    // Persist the data collected by the wizard. Endpoint differs by role.
    // Best-effort: failures don't block the redirect because the user is
    // already authenticated and can edit the profile later.
    try {
      const token =
        typeof window !== 'undefined'
          ? localStorage.getItem('connector-auth-token')
          : null
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      }
      if (role === 'worker') {
        await fetch('/api/worker/me', {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            name: name.trim() || undefined,
            skills: selectedSkills.length ? selectedSkills : undefined,
          }),
        })
      } else if (role === 'client' || role === 'company') {
        await fetch('/api/employer/me', {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            companyName:
              role === 'company' && companyName.trim()
                ? companyName.trim()
                : undefined,
            contactName: name.trim() || undefined,
          }),
        })
      }
    } catch {
      // intentionally swallow — non-blocking
    }

    // Onboarding bridge: drop user into the mode-specific dashboard rather
    // than '/', so the bottom nav reflects their role from the first frame.
    const explicit = searchParams.get('redirect')
    const target =
      explicit ||
      (role === 'worker'
        ? '/worker'
        : role === 'company' || role === 'client'
          ? '/employer'
          : '/')
    setTimeout(() => router.push(target), 2000)
  }

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      const reader = new FileReader()
      reader.onloadend = () => {
        setPhotoPreview(reader.result as string)
      }
      reader.readAsDataURL(file)
    }
  }

  const handleBack = () => {
    setError(null)
    clearError()
    switch (step) {
      case 'role':
        // Go back to phone input
        setStep('phone')
        break
      case 'code':
        // Go back to role selection
        setStep('role')
        setCodeLocal('')
        break
      case 'profile':
        // Go back to code (user is already authenticated at this point)
        setStep('code')
        break
      case 'skills':
        setStep('profile')
        break
    }
  }

  // Прогресс бар
  const getProgress = () => {
    switch (step) {
      case 'phone': return 16
      case 'code': return 32
      case 'role': return 48
      case 'profile': return 64
      case 'skills': return 80
      case 'complete': return 100
    }
  }

  // Заголовки шагов
  const getStepTitle = () => {
    switch (step) {
      case 'phone': return 'Вход в Connector'
      case 'code': return 'Подтверждение'
      case 'role': return 'Кто вы?'
      case 'profile': return 'Ваш профиль'
      case 'skills': return 'Ваши навыки'
      case 'complete': return 'Готово!'
    }
  }

  const getStepSubtitle = () => {
    switch (step) {
      case 'phone': return 'Введите номер телефона для входа'
      case 'code': return `Код отправлен на ${phone}`
      case 'role': return 'Выберите как вы хотите использовать приложение'
      case 'profile': return role === 'company' ? 'Расскажите о вашей компании' : 'Расскажите о себе'
      case 'skills': return 'Выберите что вы умеете делать'
      case 'complete': return 'Добро пожаловать в Connector!'
    }
  }

  return (
    <div
      className="min-h-screen bg-gradient-to-b from-brand-primary/5 to-white"
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      {/* Header */}
      <Header
        showBack={step !== 'phone' && step !== 'complete'}
        onBack={handleBack}
        transparent
      />

      {/* Progress bar */}
      {step !== 'complete' && (
        <div className="px-6 mb-4">
          <div className="h-1 bg-neutral-200 rounded-full overflow-hidden">
            <motion.div
              className="h-full bg-gradient-brand"
              initial={{ width: 0 }}
              animate={{ width: `${getProgress()}%` }}
              transition={{ duration: 0.3 }}
            />
          </div>
        </div>
      )}

      <main className="px-6 py-4">
        {/* Title */}
        <motion.div
          key={step}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center mb-8"
        >
          {step !== 'complete' && (
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-brand mb-4">
              <Sparkles className="w-8 h-8 text-white" />
            </div>
          )}
          <h1 className="text-2xl font-bold text-neutral-900 mb-2">
            {getStepTitle()}
          </h1>
          <p className="text-neutral-600">
            {getStepSubtitle()}
          </p>
        </motion.div>

        {/* Steps content */}
        <AnimatePresence mode="wait">
          {/* Step 1: Phone */}
          {step === 'phone' && (
            <motion.div
              key="phone"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="space-y-6"
            >
              <PhoneInput
                value={phone}
                onChange={setPhoneLocal}
                error={error || undefined}
                disabled={isLoading}
              />

              <Button
                variant="primary"
                size="lg"
                fullWidth
                onClick={handlePhoneSubmit}
                isLoading={isLoading}
                rightIcon={!isLoading && <ArrowRight className="w-5 h-5" />}
              >
                Получить код
              </Button>

              <p className="text-xs text-center text-neutral-400 mt-4">
                Нажимая кнопку, вы соглашаетесь с условиями использования
              </p>
            </motion.div>
          )}

          {/* Step 2: Code verification */}
          {step === 'code' && (
            <motion.div
              key="code"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <CodeInput
                value={code}
                onChange={setCodeLocal}
                onComplete={handleCodeComplete}
                error={error || undefined}
                disabled={isLoading}
              />

              {devCode && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-center">
                  <p className="text-xs uppercase tracking-wide text-amber-700">
                    Dev mode — Twilio not configured
                  </p>
                  <p className="mt-1 text-lg font-mono font-bold text-amber-900">
                    {devCode}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setCodeLocal(devCode)
                      handleCodeComplete(devCode)
                    }}
                    className="mt-2 text-xs text-amber-700 underline"
                  >
                    Use this code
                  </button>
                </div>
              )}

              <Button
                variant="primary"
                size="lg"
                fullWidth
                onClick={() => handleCodeComplete(code)}
                isLoading={isLoading}
                disabled={code.length < 6}
              >
                Подтвердить
              </Button>
            </motion.div>
          )}

          {/* Step 3: Role selection */}
          {step === 'role' && (
            <motion.div
              key="role"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-4"
            >
              <RoleCard
                icon={<Briefcase className="w-8 h-8" />}
                title="Хочу выполнять задания"
                description="Найти работу, подработку или разовые задания"
                onClick={() => handleRoleSelect('worker')}
                color="purple"
              />

              <RoleCard
                icon={<User className="w-8 h-8" />}
                title="Хочу выложить задание"
                description="Найти исполнителя для своих задач"
                onClick={() => handleRoleSelect('client')}
                color="blue"
              />

              <RoleCard
                icon={<Building2 className="w-8 h-8" />}
                title="Я компания"
                description="Размещать вакансии и управлять командой"
                onClick={() => handleRoleSelect('company')}
                color="green"
              />
            </motion.div>
          )}

          {/* Step 4: Profile */}
          {step === 'profile' && (
            <motion.div
              key="profile"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              {/* Photo upload */}
              <div className="flex justify-center">
                <label className="relative cursor-pointer">
                  <div className={cn(
                    "w-24 h-24 rounded-full flex items-center justify-center relative",
                    "border-2 border-dashed border-neutral-300",
                    "bg-neutral-50 overflow-hidden",
                    "hover:border-brand-primary transition-colors"
                  )}>
                    {photoPreview ? (
                      <Image src={photoPreview} alt="Photo" fill unoptimized sizes="96px" className="w-full h-full object-cover" />
                    ) : (
                      <Camera className="w-8 h-8 text-neutral-400" />
                    )}
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handlePhotoUpload}
                  />
                  <span className="absolute -bottom-1 -right-1 w-8 h-8 bg-brand-primary rounded-full flex items-center justify-center text-white">
                    <Camera className="w-4 h-4" />
                  </span>
                </label>
              </div>

              {/* Name input */}
              <div>
                <label className="block text-sm font-medium text-neutral-700 mb-2">
                  {role === 'company' ? 'Контактное лицо' : 'Ваше имя'}
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Введите имя"
                  className={cn(
                    "w-full px-4 py-3 rounded-xl border",
                    "focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary",
                    error ? "border-red-300" : "border-neutral-200"
                  )}
                />
              </div>

              {/* Company name (only for company role) */}
              {role === 'company' && (
                <div>
                  <label className="block text-sm font-medium text-neutral-700 mb-2">
                    Название компании
                  </label>
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="ООО Компания"
                    className={cn(
                      "w-full px-4 py-3 rounded-xl border",
                      "focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary",
                      error ? "border-red-300" : "border-neutral-200"
                    )}
                  />
                </div>
              )}

              {error && (
                <p className="text-sm text-red-500 text-center">{error}</p>
              )}

              <Button
                variant="primary"
                size="lg"
                fullWidth
                onClick={handleProfileSubmit}
                rightIcon={<ArrowRight className="w-5 h-5" />}
              >
                Продолжить
              </Button>
            </motion.div>
          )}

          {/* Step 5: Skills (only for worker) */}
          {step === 'skills' && (
            <motion.div
              key="skills"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div className="grid grid-cols-3 gap-3">
                {WORKER_SKILLS.map((skill) => {
                  const Icon = skill.icon
                  const isSelected = selectedSkills.includes(skill.id)
                  const label = skill.label[language as keyof typeof skill.label] || skill.label.en

                  return (
                    <motion.button
                      key={skill.id}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => handleSkillToggle(skill.id)}
                      className={cn(
                        "flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all",
                        isSelected
                          ? "border-brand-primary bg-brand-primary/5 text-brand-primary"
                          : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300"
                      )}
                    >
                      <div className={cn(
                        "w-12 h-12 rounded-full flex items-center justify-center",
                        isSelected ? "bg-brand-primary/10" : "bg-neutral-100"
                      )}>
                        <Icon className="w-6 h-6" />
                      </div>
                      <span className="text-xs font-medium text-center leading-tight">
                        {label}
                      </span>
                      {isSelected && (
                        <div className="absolute top-2 right-2 w-5 h-5 bg-brand-primary rounded-full flex items-center justify-center">
                          <Check className="w-3 h-3 text-white" />
                        </div>
                      )}
                    </motion.button>
                  )
                })}
              </div>

              {error && (
                <p className="text-sm text-red-500 text-center">{error}</p>
              )}

              <Button
                variant="primary"
                size="lg"
                fullWidth
                onClick={handleSkillsSubmit}
                rightIcon={<ArrowRight className="w-5 h-5" />}
              >
                Завершить регистрацию
              </Button>
            </motion.div>
          )}

          {/* Step 6: Complete */}
          {step === 'complete' && (
            <motion.div
              key="complete"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="text-center py-12"
            >
              {/* Success animation */}
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", delay: 0.2 }}
                className="w-24 h-24 mx-auto mb-6 rounded-full bg-green-100 flex items-center justify-center"
              >
                <motion.div
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", delay: 0.4 }}
                >
                  <Check className="w-12 h-12 text-green-600" />
                </motion.div>
              </motion.div>

              <motion.h2
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.5 }}
                className="text-xl font-bold text-neutral-900 mb-2"
              >
                Регистрация завершена!
              </motion.h2>

              <motion.p
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.6 }}
                className="text-neutral-600 mb-8"
              >
                {role === 'worker'
                  ? 'Теперь вы можете находить задания на карте'
                  : 'Теперь вы можете размещать задания'
                }
              </motion.p>

              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.8 }}
              >
                <div className="flex items-center justify-center gap-2 text-sm text-neutral-500">
                  <div className="w-2 h-2 rounded-full bg-brand-primary animate-pulse" />
                  Переход на карту...
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  )
}

// Компонент карточки выбора роли
function RoleCard({
  icon,
  title,
  description,
  onClick,
  color
}: {
  icon: React.ReactNode
  title: string
  description: string
  onClick: () => void
  color: 'purple' | 'blue' | 'green'
}) {
  const colorClasses = {
    purple: 'from-purple-500 to-purple-600 shadow-purple-200',
    blue: 'from-blue-500 to-blue-600 shadow-blue-200',
    green: 'from-green-500 to-green-600 shadow-green-200'
  }

  return (
    <motion.button
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      onClick={onClick}
      className="w-full p-4 bg-white rounded-2xl shadow-card hover:shadow-card-hover transition-all text-left flex items-center gap-4"
    >
      <div className={cn(
        "w-14 h-14 rounded-xl bg-gradient-to-br flex items-center justify-center text-white shadow-lg",
        colorClasses[color]
      )}>
        {icon}
      </div>
      <div className="flex-1">
        <h3 className="font-semibold text-neutral-900">{title}</h3>
        <p className="text-sm text-neutral-500 mt-0.5">{description}</p>
      </div>
      <ArrowRight className="w-5 h-5 text-neutral-400" />
    </motion.button>
  )
}
