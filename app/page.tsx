'use client'

import type { Dispatch, KeyboardEvent, SetStateAction } from 'react'
import { useEffect, useMemo, useState } from 'react'
import {
  defaultWeeklyOffer,
  demoUsers,
  type CutoffTime,
  type MealPeriod,
  type MenuCategory,
  type MenuItem,
  type OrdersByDay,
  type UserProfile,
  type WeeklyOffer,
} from '../lib/mock-data'
import {
  autoTranslateText,
  getLocalizedText,
  type LocalizedText,
} from '../lib/meal-localization'
import { formatTranslation, translations, type Language } from '../lib/translations'

const weeklyCategories: MenuCategory[] = ['bodi fit', 'vege', 'ali pa..', 'na hitro...']
const mealPeriods: MealPeriod[] = ['morning', 'afternoon']
const defaultMealPeriod: MealPeriod = 'morning'
const adminIdleLogoutMs = 30 * 60 * 1000
const adminIdleWarningMs = 2 * 60 * 1000
const mealPeriodLabels: Record<MealPeriod, { sl: string; en: string; uk: string; bs: string }> = {
  morning: {
    sl: 'Dopoldanska malica',
    en: 'Morning meal',
    uk: 'ÄÂ ÄÂ°ÄËťÄĹźÄÄľÄË›ÄÂ° Ĺâ€”ÄÂ¶ÄÂ°',
    bs: 'Jutarnji obrok',
  },
  afternoon: {
    sl: 'Popoldanska malica',
    en: 'Afternoon meal',
    uk: 'ÄĹşĹâ€“ĹÂÄÂ»ĹĹąÄÄľÄÂ±Ĺâ€“ÄÂ´ÄËťĹĹą Ĺâ€”ÄÂ¶ÄÂ°',
    bs: 'Popodnevni obrok',
  },
}
const emptyLocalizedText = (): LocalizedText => ({ sl: '', en: '', uk: '', bs: '' })

type WeeklyDraftCell = LocalizedText
type WeeklyDraft = Record<string, Record<MenuCategory, WeeklyDraftCell>>
type WeeklyDraftByPeriod = Record<MealPeriod, WeeklyDraft>
type PrintDepartment = 'Pisarne' | 'Delavnica'
type AdminSection = 'overview' | 'weekly' | 'always' | 'cutoffs' | 'week' | 'users'
type AdminOrderRemoval = {
  userId: string
  userName: string
  mealPeriod: MealPeriod
  date: string
  mealTitle: string
  step: 1 | 2
}
type ParsedWeeklyMenuDay = {
  date: string
  items: Array<{
    category: MenuCategory
    title: string
    allergens?: string
  }>
}
type AlwaysAvailableDraftItem = {
  id: string
  mealPeriod: MealPeriod
  serviceDate?: string
  title: LocalizedText
  description: LocalizedText
  allergens: string
  isEditing: boolean
}

function formatDate(dateString: string, language: Language) {
  const localeMap: Record<Language, string> = {
    sl: 'sl-SI',
    en: 'en-US',
    uk: 'uk-UA',
    bs: 'bs-BA',
  }

  return new Intl.DateTimeFormat(localeMap[language], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(`${dateString}T12:00:00`))
}

function getWeekday(dateString: string) {
  return new Date(`${dateString}T12:00:00`).getDay()
}

function getCutoffTimeForDay(dateString: string, mealPeriod: MealPeriod, offer: WeeklyOffer): CutoffTime {
  const override = offer.cutoffOverrides?.[dateString]?.[mealPeriod]

  if (override) {
    return override
  }

  const weekday = getWeekday(dateString)

  if (weekday === 6) {
    return { hour: 9, minute: 0 }
  }

  if (weekday === 1 && mealPeriod === 'afternoon') {
    return { hour: 15, minute: 30 }
  }

  return { hour: offer.cutoffHour, minute: offer.cutoffMinute ?? 0 }
}

function formatCutoffTime(cutoff: CutoffTime) {
  return `${String(cutoff.hour).padStart(2, '0')}:${String(cutoff.minute).padStart(2, '0')}`
}

function parseCutoffTime(value: string): CutoffTime | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value)

  if (!match) {
    return null
  }

  const hour = Number(match[1])
  const minute = Number(match[2])

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null
  }

  return { hour, minute }
}

function isLocked(dateString: string, cutoff: CutoffTime, now: Date) {
  return now >= new Date(`${dateString}T${formatCutoffTime(cutoff)}:00`)
}

function isPastDay(dateString: string, now: Date) {
  return dateString < now.toISOString().slice(0, 10)
}

function isSaturday(dateString: string) {
  return getWeekday(dateString) === 6
}

function normalizeDepartmentName(department: string) {
  const normalized = department.trim().toLowerCase()

  if (normalized === 'delavnica') {
    return 'Delavnica'
  }

  if (normalized === 'pisarne' || normalized === 'pisarna') {
    return 'Pisarne'
  }

  return department.trim() || 'Ostalo'
}

function canAdminEditNickname(user: UserProfile) {
  return user.username.toLowerCase().includes('delavec')
}

function canSeeOfferDay(dateString: string, user: UserProfile | null) {
  if (!isSaturday(dateString)) {
    return true
  }

  if (!user || user.role === 'admin') {
    return true
  }

  return normalizeDepartmentName(user.department) === 'Delavnica'
}

function getDepartmentMealPeriods(user: UserProfile | null): MealPeriod[] {
  if (!user || user.role === 'admin') {
    return mealPeriods
  }

  return normalizeDepartmentName(user.department) === 'Delavnica' ? mealPeriods : [defaultMealPeriod]
}

function getAvailableMealPeriods(dateString: string, user: UserProfile | null): MealPeriod[] {
  if (isSaturday(dateString)) {
    return [defaultMealPeriod]
  }

  return getDepartmentMealPeriods(user)
}

function getInitialSelectedDay(offer: WeeklyOffer) {
  const today = new Date()
  const todayIso = today.toISOString().slice(0, 10)

  return (
    offer.days.find((day) => day.date === todayIso)?.date ??
    offer.days.find((day) =>
      !isLocked(day.date, getCutoffTimeForDay(day.date, defaultMealPeriod, offer), today)
    )?.date ??
    offer.days[0].date
  )
}

function normalizeLocalizedValue(value: string | Partial<LocalizedText> | undefined) {
  if (!value) {
    return undefined
  }

  if (typeof value === 'string') {
    return autoTranslateText(value)
  }

  const sl = value.sl ?? ''
  const en = value.en ?? sl
  const uk = value.uk ?? sl
  const bs = value.bs ?? sl

  return { sl, en, uk, bs }
}

function normalizeCutoffOverrides(value: WeeklyOffer['cutoffOverrides'] | undefined): WeeklyOffer['cutoffOverrides'] {
  if (!value) {
    return {}
  }

  return Object.fromEntries(
    Object.entries(value).map(([date, periods]) => [
      date,
      Object.fromEntries(
        Object.entries(periods)
          .map(([period, cutoff]) => {
            if (
              (period !== 'morning' && period !== 'afternoon') ||
              !cutoff ||
              cutoff.hour < 0 ||
              cutoff.hour > 23 ||
              cutoff.minute < 0 ||
              cutoff.minute > 59
            ) {
              return null
            }

            return [period, { hour: cutoff.hour, minute: cutoff.minute }] as const
          })
          .filter((entry): entry is readonly [MealPeriod, CutoffTime] => entry !== null)
      ),
    ])
  )
}

function normalizeWeeklyOffer(offer: WeeklyOffer): WeeklyOffer {
  return {
    ...offer,
    weekLabel: normalizeLocalizedValue(offer.weekLabel) ?? defaultWeeklyOffer.weekLabel,
    sourceLabel: normalizeLocalizedValue(offer.sourceLabel) ?? defaultWeeklyOffer.sourceLabel,
    cutoffHour: offer.cutoffHour ?? defaultWeeklyOffer.cutoffHour,
    cutoffMinute: offer.cutoffMinute ?? defaultWeeklyOffer.cutoffMinute,
    cutoffOverrides: normalizeCutoffOverrides(offer.cutoffOverrides),
    editVersions: offer.editVersions ?? {},
    days: offer.days.map((day, index) => ({
      ...day,
      label:
        normalizeLocalizedValue(day.label) ??
        defaultWeeklyOffer.days[index]?.label ??
        defaultWeeklyOffer.days[0].label,
      items: day.items.map((item) => ({
        ...item,
        mealPeriod: item.mealPeriod ?? defaultMealPeriod,
        title: normalizeLocalizedValue(item.title) ?? autoTranslateText('Unknown meal'),
        description: normalizeLocalizedValue(item.description),
      })),
    })),
    alwaysAvailable: offer.alwaysAvailable.map((item) => ({
      ...item,
      mealPeriod: item.mealPeriod ?? defaultMealPeriod,
      title: normalizeLocalizedValue(item.title) ?? autoTranslateText('Unknown meal'),
      description: normalizeLocalizedValue(item.description),
    })),
  }
}

function buildWeeklyDraft(offer: WeeklyOffer): WeeklyDraftByPeriod {
  return Object.fromEntries(
    mealPeriods.map((period) => [
      period,
      Object.fromEntries(
        offer.days.map((day) => [
          day.date,
          Object.fromEntries(
            weeklyCategories.map((category) => [
              category,
              (() => {
                const item = day.items.find(
                  (entry) => entry.category === category && entry.mealPeriod === period
                )
                return {
                  sl: getLocalizedText(item?.title, 'sl'),
                  en: getLocalizedText(item?.title, 'en'),
                  uk: getLocalizedText(item?.title, 'uk'),
                  bs: getLocalizedText(item?.title, 'bs'),
                }
              })(),
            ])
          ),
        ])
      ) as WeeklyDraft,
    ])
  ) as WeeklyDraftByPeriod
}

function buildAlwaysAvailableDraft(offer: WeeklyOffer) {
  return offer.alwaysAvailable.map((item): AlwaysAvailableDraftItem => ({
    id: item.id,
    mealPeriod: item.mealPeriod ?? defaultMealPeriod,
    serviceDate: item.serviceDate,
    title: {
      sl: getLocalizedText(item.title, 'sl'),
      en: getLocalizedText(item.title, 'en'),
      uk: getLocalizedText(item.title, 'uk'),
      bs: getLocalizedText(item.title, 'bs'),
    },
    description: {
      sl: getLocalizedText(item.description, 'sl'),
      en: getLocalizedText(item.description, 'en'),
      uk: getLocalizedText(item.description, 'uk'),
      bs: getLocalizedText(item.description, 'bs'),
    },
    allergens: item.allergens ?? '',
    isEditing: false,
  }))
}

function localizedDraftFromSlovenian(value: string) {
  const translated = autoTranslateText(value)
  return {
    sl: value,
    en: translated.en,
    uk: translated.uk,
    bs: translated.bs,
  }
}

function addDaysToIsoDate(dateString: string, days: number) {
  const next = new Date(`${dateString}T12:00:00`)
  next.setDate(next.getDate() + days)
  return next.toISOString().slice(0, 10)
}

function getMealPeriodLabel(period: MealPeriod, language: Language) {
  return mealPeriodLabels[period][language]
}

function getAdminCategoryLabel(category: MenuCategory, language: Language, t: (typeof translations)[Language]) {
  const baseLabel = t.categoryLabels[category]
  const menuNumbers: Partial<Record<MenuCategory, string>> = {
    'bodi fit': '1. meni',
    vege: '2. meni',
    'ali pa..': '3. meni',
    'na hitro...': '4. meni',
  }

  const menuNumber = menuNumbers[category]

  if (!menuNumber) {
    return baseLabel
  }

  if (language === 'en') {
    return `${baseLabel} (${menuNumber.replace('meni', 'menu')})`
  }

  if (language === 'uk') {
    return `${baseLabel} (${menuNumber.replace('meni', 'меню')})`
  }

  if (language === 'bs') {
    return `${baseLabel} (${menuNumber})`
  }

  return `${baseLabel} (${menuNumber})`
}

function getAlwaysAvailableScopeDate(dateString: string) {
  return isSaturday(dateString) ? dateString : undefined
}

function getWeekKey(offer: WeeklyOffer) {
  return offer.id ?? offer.days[0]?.date ?? getLocalizedText(offer.weekLabel, 'sl')
}

function formatIsoDateCompact(dateString: string) {
  const [year, month, day] = dateString.split('-')
  return `${day}.${month}.${year}`
}

function formatWeekRange(offer: WeeklyOffer) {
  const firstDay = offer.days[0]?.date
  const lastDay = offer.days[offer.days.length - 1]?.date

  if (!firstDay || !lastDay) {
    return getLocalizedText(offer.weekLabel, 'sl')
  }

  return `${formatIsoDateCompact(firstDay)}-${formatIsoDateCompact(lastDay)}`
}

function getPeriodOrders(orders: OrdersByDay, date: string, period: MealPeriod) {
  return Object.entries(orders[date] ?? {})
    .map(([userId, userOrders]) => ({ userId, order: userOrders[period] }))
    .filter((entry): entry is { userId: string; order: NonNullable<typeof entry.order> } =>
      Boolean(entry.order)
    )
}

function getEditScopeKey(
  editScope:
    | { kind: 'weekly'; mealPeriod: MealPeriod; serviceDates: string[] }
    | { kind: 'always'; mealPeriod: MealPeriod; serviceDate?: string }
    | undefined
) {
  if (!editScope) {
    return null
  }

  if (editScope.kind === 'weekly') {
    return `weekly:${editScope.mealPeriod}`
  }

  return `always:${editScope.serviceDate ?? 'global'}:${editScope.mealPeriod}`
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

export default function Home() {
  const [isReady, setIsReady] = useState(false)
  const [language, setLanguage] = useState<Language>('sl')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [loggedInUser, setLoggedInUser] = useState<UserProfile | null>(null)
  const [users, setUsers] = useState<UserProfile[]>(demoUsers)
  const [orders, setOrders] = useState<OrdersByDay>({})
  const [weeklyOffers, setWeeklyOffers] = useState<WeeklyOffer[]>([defaultWeeklyOffer])
  const [weeklyOffer, setWeeklyOffer] = useState<WeeklyOffer>(defaultWeeklyOffer)
  const [selectedWeekKey, setSelectedWeekKey] = useState(getWeekKey(defaultWeeklyOffer))
  const [selectedDay, setSelectedDay] = useState(defaultWeeklyOffer.days[0].date)
  const [selectedMealPeriod, setSelectedMealPeriod] = useState<MealPeriod | null>(null)
  const [now, setNow] = useState(new Date())
  const [pendingMeal, setPendingMeal] = useState<MenuItem | null>(null)
  const [pendingMealNote, setPendingMealNote] = useState('')
  const [pendingOrderRemoval, setPendingOrderRemoval] = useState<{ date: string; period: MealPeriod } | null>(null)
  const [pendingAdminOrderRemoval, setPendingAdminOrderRemoval] = useState<AdminOrderRemoval | null>(null)
  const [isSavingOrder, setIsSavingOrder] = useState(false)
  const [isConfirmingNewWeek, setIsConfirmingNewWeek] = useState(false)
  const [isCreatingNewWeek, setIsCreatingNewWeek] = useState(false)
  const [newWeekStart, setNewWeekStart] = useState(addDaysToIsoDate(new Date().toISOString().slice(0, 10), 7))
  const [newWeekSource, setNewWeekSource] = useState('')
  const [copyAlwaysAvailableToNewWeek, setCopyAlwaysAvailableToNewWeek] = useState(true)
  const [weeklyDraft, setWeeklyDraft] = useState<WeeklyDraftByPeriod>(() => buildWeeklyDraft(defaultWeeklyOffer))
  const [alwaysAvailableDraft, setAlwaysAvailableDraft] = useState<AlwaysAvailableDraftItem[]>(() =>
    buildAlwaysAvailableDraft(defaultWeeklyOffer)
  )
  const [editingCells, setEditingCells] = useState<Record<string, boolean>>({})
  const [isSavingOffer, setIsSavingOffer] = useState(false)
  const [isImportingWeeklyMenu, setIsImportingWeeklyMenu] = useState(false)
  const [printDepartment, setPrintDepartment] = useState<PrintDepartment>('Pisarne')
  const [adminSection, setAdminSection] = useState<AdminSection>('overview')
  const [manualOrderUserId, setManualOrderUserId] = useState('')
  const [manualOrderMealItemId, setManualOrderMealItemId] = useState('')
  const [manualOrderNote, setManualOrderNote] = useState('')
  const [userNameDrafts, setUserNameDrafts] = useState<Record<string, string>>({})
  const [isSavingUserProfile, setIsSavingUserProfile] = useState(false)
  const [newUserUsername, setNewUserUsername] = useState('')
  const [newUserPassword, setNewUserPassword] = useState('')
  const [newUserFullName, setNewUserFullName] = useState('')
  const [newUserDepartment, setNewUserDepartment] = useState<'Delavnica' | 'Pisarne'>('Delavnica')
  const [isCreatingUser, setIsCreatingUser] = useState(false)
  const [lastAdminActivityAt, setLastAdminActivityAt] = useState(() => Date.now())
  const [adminIdleSecondsLeft, setAdminIdleSecondsLeft] = useState<number | null>(null)

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      const normalizedOffer = normalizeWeeklyOffer(defaultWeeklyOffer)

      setOrders({})
      setWeeklyOffers([normalizedOffer])
      setWeeklyOffer(normalizedOffer)
      setSelectedWeekKey(getWeekKey(normalizedOffer))
      setSelectedDay(getInitialSelectedDay(normalizedOffer))
      setWeeklyDraft(buildWeeklyDraft(normalizedOffer))
      setAlwaysAvailableDraft(buildAlwaysAvailableDraft(normalizedOffer))
      const savedMealPeriod = window.localStorage.getItem('malica:selectedMealPeriod')
      if (savedMealPeriod === 'morning' || savedMealPeriod === 'afternoon') {
        setSelectedMealPeriod(savedMealPeriod)
      }
      setIsReady(true)
    }, 0)

    return () => window.clearTimeout(timeoutId)
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (selectedMealPeriod) {
      window.localStorage.setItem('malica:selectedMealPeriod', selectedMealPeriod)
    }
  }, [selectedMealPeriod])

  useEffect(() => {
    setUserNameDrafts(
      Object.fromEntries(users.map((user) => [user.id, user.fullName]))
    )
  }, [users])

  useEffect(() => {
    if (loggedInUser?.role !== 'admin') {
      setAdminIdleSecondsLeft(null)
      return
    }

    const markActivity = () => {
      setLastAdminActivityAt(Date.now())
      setAdminIdleSecondsLeft(null)
    }
    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'scroll']

    markActivity()
    activityEvents.forEach((eventName) => window.addEventListener(eventName, markActivity, { passive: true }))

    return () => {
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, markActivity))
    }
  }, [loggedInUser])

  useEffect(() => {
    if (loggedInUser?.role !== 'admin') {
      return
    }

    const timer = window.setInterval(() => {
      const idleMs = Date.now() - lastAdminActivityAt
      const remainingMs = adminIdleLogoutMs - idleMs

      if (remainingMs <= 0) {
        setLoggedInUser(null)
        setUsername('')
        setPassword('')
        setPendingMeal(null)
        setPendingMealNote('')
        setPendingOrderRemoval(null)
        setIsConfirmingNewWeek(false)
        setAdminIdleSecondsLeft(null)
        setMessage('Admin seja je potekla zaradi neaktivnosti. Prijavi se ponovno.')
        return
      }

      setAdminIdleSecondsLeft(
        remainingMs <= adminIdleWarningMs ? Math.ceil(remainingMs / 1000) : null
      )
    }, 1000)

    return () => window.clearInterval(timer)
  }, [lastAdminActivityAt, loggedInUser])

  const t = translations[language]
  type AdminOrderPerson = { user: UserProfile; note: string | undefined }
  const switchWeeklyOffer = (offer: WeeklyOffer) => {
    setWeeklyOffer(offer)
    setSelectedWeekKey(getWeekKey(offer))
    setSelectedDay(getInitialSelectedDay(offer))
    setWeeklyDraft(buildWeeklyDraft(offer))
    setAlwaysAvailableDraft(buildAlwaysAvailableDraft(offer))
    setEditingCells({})
    setMessage('')
  }
  const removeMealModal = {
    sl: {
      title: 'Potrdi odjavo',
      body: 'Ali res zelis odjaviti malico za ta dan?',
    },
    en: {
      title: 'Confirm cancellation',
      body: 'Do you really want to cancel your meal for this day?',
    },
    uk: {
      title: 'ĐźŃ–Đ´Ń‚Đ˛ĐµŃ€Đ´Đ¸Ń‚Đ¸ ŃĐşĐ°ŃŃĐ˛Đ°Đ˝Đ˝ŃŹ',
      body: 'Đ’Đ¸ ŃĐżŃ€Đ°Đ˛Đ´Ń– Ń…ĐľŃ‡ĐµŃ‚Đµ ŃĐşĐ°ŃŃĐ˛Đ°Ń‚Đ¸ Đ·Đ°ĐĽĐľĐ˛Đ»ĐµĐ˝Đ˝ŃŹ Đ˝Đ° Ń†ĐµĐą Đ´ĐµĐ˝ŃŚ?',
    },
    bs: {
      title: 'Potvrdi odjavu',
      body: 'Da li stvarno ĹľeliĹˇ odjaviti obrok za ovaj dan?',
    },
  } satisfies Record<Language, { title: string; body: string }>

  const visibleOfferDays = useMemo(
    () =>
      loggedInUser?.role === 'employee'
        ? weeklyOffer.days.filter((day) => !isPastDay(day.date, now) && canSeeOfferDay(day.date, loggedInUser))
        : weeklyOffer.days.filter((day) => canSeeOfferDay(day.date, loggedInUser)),
    [loggedInUser, now, weeklyOffer.days]
  )
  const activeSelectedDay = useMemo(() => {
    const selectedStillVisible = visibleOfferDays.some((day) => day.date === selectedDay)
    return selectedStillVisible ? selectedDay : visibleOfferDays[0]?.date ?? selectedDay
  }, [selectedDay, visibleOfferDays])
  const selectedOfferDay = useMemo(
    () => visibleOfferDays.find((day) => day.date === activeSelectedDay) ?? visibleOfferDays[0] ?? weeklyOffer.days[0],
    [activeSelectedDay, visibleOfferDays, weeklyOffer.days]
  )
  const selectedDayAlwaysAvailableScopeDate = getAlwaysAvailableScopeDate(selectedOfferDay.date)
  const departmentMealPeriods = useMemo(() => getDepartmentMealPeriods(loggedInUser), [loggedInUser])
  const availableMealPeriods = useMemo(
    () => getAvailableMealPeriods(selectedOfferDay.date, loggedInUser),
    [loggedInUser, selectedOfferDay.date]
  )
  const activeMealPeriod =
    selectedMealPeriod && availableMealPeriods.includes(selectedMealPeriod) ? selectedMealPeriod : defaultMealPeriod
  const shouldChooseMealPeriod =
    loggedInUser?.role === 'employee' && departmentMealPeriods.length > 1 && !selectedMealPeriod

  const getVisibleItemsForDay = (day: WeeklyOffer['days'][number], mealPeriod: MealPeriod) => {
    const scopeDate = getAlwaysAvailableScopeDate(day.date)

    return [
      ...day.items.filter((item) => item.mealPeriod === mealPeriod),
      ...weeklyOffer.alwaysAvailable.filter(
        (item) => item.mealPeriod === mealPeriod && (item.serviceDate ?? undefined) === scopeDate
      ),
    ]
  }

  useEffect(() => {
    if (!loggedInUser || loggedInUser.role !== 'employee') {
      return
    }

    if (!departmentMealPeriods.includes(selectedMealPeriod ?? defaultMealPeriod)) {
      setSelectedMealPeriod(defaultMealPeriod)
      return
    }

    if (!selectedMealPeriod && departmentMealPeriods.length === 1) {
      setSelectedMealPeriod(departmentMealPeriods[0])
    }
  }, [departmentMealPeriods, loggedInUser, selectedMealPeriod])

  const mergedItems = getVisibleItemsForDay(selectedOfferDay, activeMealPeriod)

  const selectedOrder = loggedInUser ? orders[activeSelectedDay]?.[loggedInUser.id]?.[activeMealPeriod] : undefined
  const selectedOrderId = selectedOrder?.mealItemId
  const selectedDayCutoff = getCutoffTimeForDay(selectedOfferDay.date, activeMealPeriod, weeklyOffer)
  const selectedDayCutoffOverride = weeklyOffer.cutoffOverrides[selectedOfferDay.date]?.[activeMealPeriod]
  const defaultCutoffTime = { hour: weeklyOffer.cutoffHour, minute: weeklyOffer.cutoffMinute ?? 0 }
  const isSelectedDayLocked = isLocked(selectedOfferDay.date, selectedDayCutoff, now)
  const adminBreakdown = mergedItems
    .map((item) => {
      const people = getPeriodOrders(orders, selectedOfferDay.date, activeMealPeriod)
        .filter(({ order }) => order.mealItemId === item.id)
        .map(({ userId, order }) => {
          const user = users.find((candidate) => candidate.id === userId)
          return user ? { user, note: order.note } : null
        })
        .filter((entry): entry is AdminOrderPerson => Boolean(entry))

      return { item, people }
    })
    .filter(({ people }) => people.length > 0)
  const adminByDepartment = Object.entries(
    adminBreakdown.reduce<
      Record<
        string,
        Array<{
          item: (typeof adminBreakdown)[number]['item']
          people: AdminOrderPerson[]
        }>
      >
    >((acc, entry) => {
      const groupedPeople = entry.people.reduce<Record<string, AdminOrderPerson[]>>((grouped, person) => {
        const department = normalizeDepartmentName(person.user.department)
        grouped[department] = [...(grouped[department] ?? []), person]
        return grouped
      }, {})

      for (const [department, people] of Object.entries(groupedPeople)) {
        acc[department] = [
          ...(acc[department] ?? []),
          {
            item: entry.item,
            people,
          },
        ]
      }

      return acc
    }, {})
  ).sort(([a], [b]) => {
    const order = ['Delavnica', 'Pisarne', 'Ostalo']
    const aIndex = order.indexOf(a)
    const bIndex = order.indexOf(b)
    const safeA = aIndex === -1 ? order.length : aIndex
    const safeB = bIndex === -1 ? order.length : bIndex

    if (safeA !== safeB) {
      return safeA - safeB
    }

    return a.localeCompare(b, 'sl')
  })
  const adminDepartmentSummary = adminByDepartment.map(([department, meals]) => ({
    department,
    total: meals.reduce((sum, meal) => sum + meal.people.length, 0),
  }))
  const adminEligibleEmployees = users.filter(
    (user) =>
      user.role === 'employee' &&
      canSeeOfferDay(selectedOfferDay.date, user) &&
      getAvailableMealPeriods(selectedOfferDay.date, user).includes(activeMealPeriod)
  )
  const adminTotalOrders = getPeriodOrders(orders, selectedOfferDay.date, activeMealPeriod).length
  const adminPendingOrders = Math.max(adminEligibleEmployees.length - adminTotalOrders, 0)
  const adminTopMeal = [...adminBreakdown].sort((a, b) => b.people.length - a.people.length)[0]
  const adminScopeLabel = `${getLocalizedText(selectedOfferDay.label, language)} - ${getMealPeriodLabel(activeMealPeriod, language)}`
  const adminManualOrderUsers = adminEligibleEmployees.filter((user) => user.id !== loggedInUser?.id)
  const adminMissingEmployees = adminEligibleEmployees
    .filter((user) => !orders[selectedOfferDay.date]?.[user.id]?.[activeMealPeriod])
    .sort((a, b) => {
      const departmentCompare = normalizeDepartmentName(a.department).localeCompare(
        normalizeDepartmentName(b.department),
        'sl'
      )
      return departmentCompare || a.fullName.localeCompare(b.fullName, 'sl')
    })
  const employeeMissingOrders =
    loggedInUser?.role === 'employee'
      ? visibleOfferDays.flatMap((day) =>
          getAvailableMealPeriods(day.date, loggedInUser)
            .filter((period) => {
              const cutoff = getCutoffTimeForDay(day.date, period, weeklyOffer)
              return (
                !isLocked(day.date, cutoff, now) &&
                getVisibleItemsForDay(day, period).length > 0 &&
                !orders[day.date]?.[loggedInUser.id]?.[period]
              )
            })
            .map((period) => ({
              date: day.date,
              label: day.label,
              period,
              cutoff: getCutoffTimeForDay(day.date, period, weeklyOffer),
            }))
        )
      : []
  const selectedManualOrder = manualOrderUserId
    ? orders[selectedOfferDay.date]?.[manualOrderUserId]?.[activeMealPeriod]
    : undefined
  const usersForAdminEdit = users.filter((user) => user.role === 'employee' && canAdminEditNickname(user))
  const printOrdersCard = (department: PrintDepartment) => {
    setPrintDepartment(department)
    const departmentMeals = adminByDepartment.find(([name]) => name === department)?.[1] ?? []
    const total = departmentMeals.reduce((sum, meal) => sum + meal.people.length, 0)
    const title = `${t.whoOrdered} - ${getLocalizedText(selectedOfferDay.label, language)} - ${getMealPeriodLabel(activeMealPeriod, language)}`
    const dateLabel = formatDate(selectedOfferDay.date, language)
    const mealRows = departmentMeals.length
      ? departmentMeals
          .map(
            ({ item, people }) => `
              <section class="meal">
                <div class="meal-head">
                  <div>
                    <p class="category">${escapeHtml(getAdminCategoryLabel(item.category, language, t))}</p>
                    <h2>${escapeHtml(getLocalizedText(item.title, language))}</h2>
                  </div>
                  <strong>${people.length}</strong>
                </div>
                <div class="people">
                  ${people
                    .map(({ user, note }) =>
                      `<span>${escapeHtml(user.fullName)}${note ? ` (${escapeHtml(note)})` : ''}</span>`
                    )
                    .join('')}
                </div>
              </section>
            `
          )
          .join('')
      : '<p class="empty">Za izbran oddelek ni naročil.</p>'

    const printWindow = window.open('', '_blank', 'width=900,height=700')

    if (!printWindow) {
      window.print()
      return
    }

    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>${escapeHtml(title)}</title>
          <style>
            @page { margin: 14mm; }
            * { box-sizing: border-box; }
            body {
              margin: 0;
              color: #1d1d1b;
              font-family: Arial, sans-serif;
              background: white;
            }
            .card {
              width: 100%;
              border: 1px solid #ddd3c4;
              border-radius: 14px;
              padding: 22px;
            }
            .eyebrow {
              margin: 0 0 6px;
              color: #b45309;
              font-size: 11px;
              font-weight: 700;
              letter-spacing: .16em;
              text-transform: uppercase;
            }
            h1 {
              margin: 0;
              font-size: 26px;
              line-height: 1.2;
            }
            .meta {
              display: grid;
              grid-template-columns: repeat(3, minmax(0, 1fr));
              gap: 10px;
              margin: 18px 0;
            }
            .meta div {
              border: 1px solid #eadfce;
              border-radius: 10px;
              padding: 10px 12px;
              background: #fffaf1;
            }
            .meta p {
              margin: 0 0 4px;
              color: #675d4f;
              font-size: 12px;
              font-weight: 700;
            }
            .meta strong {
              font-size: 18px;
            }
            .meal {
              break-inside: avoid;
              border: 1px solid #eadfce;
              border-radius: 12px;
              padding: 14px;
              margin-top: 12px;
            }
            .meal-head {
              display: flex;
              justify-content: space-between;
              gap: 16px;
            }
            .category {
              margin: 0;
              color: #b45309;
              font-size: 11px;
              font-weight: 700;
              letter-spacing: .14em;
              text-transform: uppercase;
            }
            h2 {
              margin: 5px 0 0;
              font-size: 18px;
            }
            .meal-head strong {
              border: 1px solid #eadfce;
              border-radius: 999px;
              min-width: 38px;
              height: 30px;
              display: inline-flex;
              align-items: center;
              justify-content: center;
              background: #fff0df;
              color: #9a3412;
            }
            .people {
              display: flex;
              flex-wrap: wrap;
              gap: 8px;
              margin-top: 12px;
            }
            .people span {
              border: 1px solid #eadfce;
              border-radius: 999px;
              padding: 6px 10px;
            }
            .empty {
              margin: 18px 0 0;
              color: #675d4f;
            }
          </style>
        </head>
        <body>
          <main class="card">
            <p class="eyebrow">Admin pregled</p>
            <h1>${escapeHtml(title)}</h1>
            <section class="meta">
              <div>
                <p>Datum</p>
                <strong>${escapeHtml(dateLabel)}</strong>
              </div>
              <div>
                <p>Oddelek</p>
                <strong>${escapeHtml(department)}</strong>
              </div>
              <div>
                <p>Skupaj</p>
                <strong>${total}</strong>
              </div>
            </section>
            ${mealRows}
          </main>
          <script>
            window.addEventListener('load', () => {
              window.print();
              window.setTimeout(() => window.close(), 250);
            });
          </script>
        </body>
      </html>
    `)
    printWindow.document.close()
  }

  const translateLocalizedText = async (value: string) => {
    if (!value.trim()) {
      return emptyLocalizedText()
    }

    try {
      const response = await fetch('/api/translate-meal', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: value,
        }),
      })

      if (!response.ok) {
        return localizedDraftFromSlovenian(value)
      }

      const data = (await response.json()) as {
        translation?: LocalizedText
      }

      return data.translation
        ? {
            sl: value,
            en: data.translation.en,
            uk: data.translation.uk,
            bs: data.translation.bs,
          }
        : localizedDraftFromSlovenian(value)
    } catch {
      return localizedDraftFromSlovenian(value)
    }
  }

  const autoTranslateWeeklyCell = async (
    period: MealPeriod,
    date: string,
    category: MenuCategory,
    value: string
  ) => {
    const translation = await translateLocalizedText(value)

    setWeeklyDraft((current) => ({
      ...current,
      [period]: {
        ...current[period],
        [date]: {
          ...(current[period]?.[date] ?? {}),
          [category]: translation,
        } as Record<MenuCategory, WeeklyDraftCell>,
      },
    }))
  }

  const autoTranslateAlwaysAvailableField = async (
    id: string,
    field: 'title' | 'description',
    value: string
  ) => {
    const translation = await translateLocalizedText(value)

    setAlwaysAvailableDraft((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              [field]: translation,
            }
          : item
      )
    )
  }

  const login = async () => {
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          username,
          password,
        }),
      })

      if (!response.ok) {
        setMessage(t.badLogin)
        return
      }

      const data = (await response.json()) as {
        user?: UserProfile
        users?: UserProfile[]
        weeklyOffer?: WeeklyOffer
        weeklyOffers?: WeeklyOffer[]
        orders?: OrdersByDay
      }

      if (!data.user || !data.users || !data.weeklyOffer || !data.orders) {
        setMessage(t.badLogin)
        return
      }

      setUsers(data.users)
      const normalizedOffers = (data.weeklyOffers?.length ? data.weeklyOffers : [data.weeklyOffer]).map(normalizeWeeklyOffer)
      const normalizedOffer = normalizeWeeklyOffer(data.weeklyOffer)
      const selectedOffer =
        normalizedOffers.find((offer) => getWeekKey(offer) === getWeekKey(normalizedOffer)) ??
        normalizedOffers[0] ??
        normalizedOffer

      setWeeklyOffers(normalizedOffers)
      setWeeklyOffer(selectedOffer)
      setSelectedWeekKey(getWeekKey(selectedOffer))
      setWeeklyDraft(buildWeeklyDraft(selectedOffer))
      setAlwaysAvailableDraft(buildAlwaysAvailableDraft(selectedOffer))
      setOrders(data.orders)
      setSelectedDay(getInitialSelectedDay(selectedOffer))
      setLoggedInUser(data.user)
      setMessage('')
    } catch {
      setMessage(t.badLogin)
    }
  }

  const logout = () => {
    setLoggedInUser(null)
    setUsername('')
    setPassword('')
    setAdminIdleSecondsLeft(null)
    setMessage('')
  }

  const handleLogin = async () => {
    await login()
  }

  const placeOrder = async (itemId: string) => {
    if (!loggedInUser || loggedInUser.role !== 'employee' || isSavingOrder) return

    const orderMealPeriod = activeMealPeriod

    if (isSelectedDayLocked) {
      setMessage(
        formatTranslation(t.dayLockedMessage, {
          day: getLocalizedText(selectedOfferDay.label, language),
          hour: formatCutoffTime(selectedDayCutoff),
        })
      )
      return
    }

    setIsSavingOrder(true)

    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          serviceDate: selectedOfferDay.date,
          userId: loggedInUser.id,
          mealItemId: itemId,
          mealPeriod: orderMealPeriod,
          note: pendingMeal?.isAlwaysAvailable ? pendingMealNote : '',
        }),
      })

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null
        setMessage(data?.error ?? 'Shranjevanje naročila v bazo ni uspelo.')
        setIsSavingOrder(false)
        return
      }
    } catch {
      setMessage('Shranjevanje naročila v bazo ni uspelo.')
      setIsSavingOrder(false)
      return
    }

    setOrders((current) => ({
      ...current,
      [selectedOfferDay.date]: {
        ...(current[selectedOfferDay.date] ?? {}),
        [loggedInUser.id]: {
          ...(current[selectedOfferDay.date]?.[loggedInUser.id] ?? {}),
          [orderMealPeriod]: {
            mealItemId: itemId,
            note: pendingMeal?.isAlwaysAvailable ? pendingMealNote.trim() || undefined : undefined,
          },
        },
      },
    }))

    setMessage(
      formatTranslation(t.orderSaved, {
        day: `${getLocalizedText(selectedOfferDay.label, language).toLowerCase()} (${getMealPeriodLabel(orderMealPeriod, language)})`,
      })
    )
    setPendingMeal(null)
    setPendingMealNote('')
    setIsSavingOrder(false)
  }

  const removeOrder = async (dayDate: string, mealPeriod: MealPeriod) => {
    if (!loggedInUser || loggedInUser.role !== 'employee') return

    const day = weeklyOffer.days.find((entry) => entry.date === dayDate)

    if (!day) {
      return
    }

    const dayCutoff = getCutoffTimeForDay(dayDate, mealPeriod, weeklyOffer)

    if (isLocked(dayDate, dayCutoff, now)) {
      setMessage(
        formatTranslation(t.dayLockedMessage, {
          day: getLocalizedText(day.label, language),
          hour: formatCutoffTime(dayCutoff),
        })
      )
      return
    }

    try {
      const response = await fetch('/api/orders', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          serviceDate: dayDate,
          userId: loggedInUser.id,
          mealPeriod,
        }),
      })

      if (!response.ok) {
        setMessage('Odjava malice iz baze ni uspela.')
        return
      }
    } catch {
      setMessage('Odjava malice iz baze ni uspela.')
      return
    }

    setOrders((current) => ({
      ...current,
      [dayDate]: Object.fromEntries(
        Object.entries(current[dayDate] ?? {}).map(([userId, userOrders]) => [
          userId,
          userId === loggedInUser.id
            ? Object.fromEntries(
                Object.entries(userOrders).filter(([period]) => period !== mealPeriod)
              )
            : userOrders,
        ])
      ),
    }))

    setMessage(
      `${t.remove}: ${getLocalizedText(day.label, language).toLowerCase()} (${getMealPeriodLabel(mealPeriod, language)})`
    )
  }

  const saveAdminManualOrder = async () => {
    if (!loggedInUser || loggedInUser.role !== 'admin') return

    if (!manualOrderUserId || !manualOrderMealItemId) {
      setMessage('Najprej izberi uporabnika in malico.')
      return
    }

    setIsSavingOrder(true)

    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          serviceDate: selectedOfferDay.date,
          userId: manualOrderUserId,
          mealItemId: manualOrderMealItemId,
          mealPeriod: activeMealPeriod,
          note: manualOrderNote,
          actorUserId: loggedInUser.id,
        }),
      })

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null
        setMessage(data?.error ?? 'Ročni vnos prijave ni uspel.')
        setIsSavingOrder(false)
        return
      }
    } catch {
      setMessage('Ročni vnos prijave ni uspel.')
      setIsSavingOrder(false)
      return
    }

    setOrders((current) => ({
      ...current,
      [selectedOfferDay.date]: {
        ...(current[selectedOfferDay.date] ?? {}),
        [manualOrderUserId]: {
          ...(current[selectedOfferDay.date]?.[manualOrderUserId] ?? {}),
          [activeMealPeriod]: {
            mealItemId: manualOrderMealItemId,
            note: manualOrderNote.trim() || undefined,
          },
        },
      },
    }))

    const targetUser = users.find((user) => user.id === manualOrderUserId)
    const targetMeal = mergedItems.find((item) => item.id === manualOrderMealItemId)
    setMessage(
      `Ročno dodana prijava: ${targetUser?.fullName ?? 'uporabnik'} - ${targetMeal ? getLocalizedText(targetMeal.title, language) : 'malica'}`
    )
    setManualOrderNote('')
    setIsSavingOrder(false)
  }

  const saveUserDisplayName = async (userId: string) => {
    if (!loggedInUser || loggedInUser.role !== 'admin') return

    setIsSavingUserProfile(true)

    try {
      const response = await fetch('/api/users', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          actorUserId: loggedInUser.id,
          adminPassword: loggedInUser.password,
          targetUserId: userId,
          fullName: userNameDrafts[userId] ?? '',
        }),
      })

      const data = (await response.json().catch(() => null)) as
        | { user?: Pick<UserProfile, 'id' | 'username' | 'fullName' | 'role' | 'department'>; error?: string }
        | null

      if (!response.ok || !data?.user) {
        setMessage(data?.error ?? 'Shranjevanje imena ni uspelo.')
        setIsSavingUserProfile(false)
        return
      }

      setUsers((current) =>
        current.map((user) =>
          user.id === userId
            ? {
                ...user,
                fullName: data.user!.fullName,
                username: data.user!.username,
                role: data.user!.role,
                department: data.user!.department,
              }
            : user
        )
      )
      if (loggedInUser.id === userId) {
        setLoggedInUser((current) =>
          current
            ? {
                ...current,
                fullName: data.user!.fullName,
                username: data.user!.username,
                role: data.user!.role,
                department: data.user!.department,
              }
            : current
        )
      }
      setMessage(`Prikazno ime posodobljeno za ${data.user.username}.`)
    } catch {
      setMessage('Shranjevanje imena ni uspelo.')
    } finally {
      setIsSavingUserProfile(false)
    }
  }

  const createAdminUser = async () => {
    if (!loggedInUser || loggedInUser.role !== 'admin') return

    if (!newUserUsername.trim() || !newUserPassword.trim() || !newUserFullName.trim()) {
      setMessage('Vnesi username, password in ime uporabnika.')
      return
    }

    setIsCreatingUser(true)

    try {
      const response = await fetch('/api/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          actorUserId: loggedInUser.id,
          adminPassword: loggedInUser.password,
          username: newUserUsername,
          password: newUserPassword,
          fullName: newUserFullName,
          department: newUserDepartment,
        }),
      })

      const data = (await response.json().catch(() => null)) as
        | { user?: Pick<UserProfile, 'id' | 'username' | 'fullName' | 'role' | 'department'>; error?: string }
        | null

      if (!response.ok || !data?.user) {
        setMessage(data?.error ?? 'Dodajanje uporabnika ni uspelo.')
        setIsCreatingUser(false)
        return
      }

      const createdUser = data.user

      setUsers((current) => [
        ...current,
        {
          id: createdUser.id,
          username: createdUser.username,
          fullName: createdUser.fullName,
          role: createdUser.role,
          department: createdUser.department,
          password: newUserPassword,
        },
      ])
      setNewUserUsername('')
      setNewUserPassword('')
      setNewUserFullName('')
      setNewUserDepartment('Delavnica')
      setMessage(`Uporabnik ${createdUser.username} je dodan.`)
    } catch {
      setMessage('Dodajanje uporabnika ni uspelo.')
    } finally {
      setIsCreatingUser(false)
    }
  }

  const removeAdminOrder = async (removal: AdminOrderRemoval) => {
    if (!loggedInUser || loggedInUser.role !== 'admin') return

    setIsSavingOrder(true)

    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'remove',
          serviceDate: removal.date,
          userId: removal.userId,
          mealPeriod: removal.mealPeriod,
          actorUserId: loggedInUser.id,
        }),
      })

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null
        setMessage(data?.error ?? 'Odstranjevanje prijave ni uspelo.')
        setIsSavingOrder(false)
        return
      }

      setOrders((current) => ({
        ...current,
        [removal.date]: Object.fromEntries(
          Object.entries(current[removal.date] ?? {}).map(([userId, userOrders]) => [
            userId,
            userId === removal.userId
              ? Object.fromEntries(Object.entries(userOrders).filter(([period]) => period !== removal.mealPeriod))
              : userOrders,
          ])
        ),
      }))

      setMessage(`Odstranjena prijava: ${removal.userName} za ${removal.mealTitle}.`)
      setPendingAdminOrderRemoval(null)
    } catch {
      setMessage('Odstranjevanje prijave ni uspelo.')
    } finally {
      setIsSavingOrder(false)
    }
  }

  const createNewWeek = async () => {
    if (isCreatingNewWeek) {
      return
    }

    setIsCreatingNewWeek(true)
    setIsConfirmingNewWeek(false)

    try {
      const response = await fetch('/api/weekly-offer', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'createWeek',
          startsOn: newWeekStart,
          cutoffHour: weeklyOffer.cutoffHour,
          cutoffMinute: weeklyOffer.cutoffMinute,
          cutoffOverrides: {},
          actorUserId: loggedInUser?.id,
          copyAlwaysAvailable: copyAlwaysAvailableToNewWeek,
          sourceLabel: newWeekSource.trim()
            ? localizedDraftFromSlovenian(newWeekSource)
            : undefined,
        }),
      })

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null
        setMessage(data?.error ?? 'Ustvarjanje novega tedna ni uspelo.')
        return
      }

      const data = (await response.json()) as {
        weeklyOffer?: WeeklyOffer
        weeklyOffers?: WeeklyOffer[]
        orders?: OrdersByDay
      }

      if (!data.weeklyOffer) {
        setMessage('Ustvarjanje novega tedna ni uspelo.')
        return
      }

      const nextOffers = (data.weeklyOffers?.length ? data.weeklyOffers : [data.weeklyOffer]).map(normalizeWeeklyOffer)
      const createdOffer =
        nextOffers.find((offer) => offer.days[0]?.date === newWeekStart) ??
        normalizeWeeklyOffer(data.weeklyOffer)

      setWeeklyOffers(nextOffers)
      setWeeklyOffer(createdOffer)
      setSelectedWeekKey(getWeekKey(createdOffer))
      setWeeklyDraft(buildWeeklyDraft(createdOffer))
      setAlwaysAvailableDraft(buildAlwaysAvailableDraft(createdOffer))
      setOrders(data.orders ?? {})
      setSelectedDay(getInitialSelectedDay(createdOffer))
      setEditingCells({})
      setMessage('Novi teden je ustvarjen in objavljen. Trenutni teden ostane viden, dokler ne poteče.')
    } catch {
      setMessage('Ustvarjanje novega tedna ni uspelo.')
    } finally {
      setIsCreatingNewWeek(false)
    }
  }

  const importMorningMenuFromExcel = async (file: File | undefined) => {
    if (!file) {
      return
    }

    setIsImportingWeeklyMenu(true)
    setMessage('')

    try {
      const formData = new FormData()
      formData.append('file', file)

      const response = await fetch('/api/parse-weekly-menu', {
        method: 'POST',
        body: formData,
      })

      const data = (await response.json()) as {
        days?: ParsedWeeklyMenuDay[]
        error?: string
      }

      if (!response.ok || !data.days) {
        setMessage(data.error ?? 'Branje Excel ponudbe ni uspelo.')
        return
      }

      const offerDates = new Set(weeklyOffer.days.map((day) => day.date))
      const missingDates = data.days.filter((day) => !offerDates.has(day.date))

      if (missingDates.length > 0) {
        setMessage('Excel ponudba ne ustreza izbranemu tednu. Najprej izberi ali ustvari pravi teden.')
        return
      }

      const translatedTitles = new Map<string, LocalizedText>()
      const getTranslatedTitle = async (title: string) => {
        const cachedTitle = translatedTitles.get(title)

        if (cachedTitle) {
          return cachedTitle
        }

        const translatedTitle = await translateLocalizedText(title)
        translatedTitles.set(title, translatedTitle)
        return translatedTitle
      }

      type TranslatedImportedDay = {
        date: string
        items: Array<{
          category: MenuCategory
          title: LocalizedText
          allergens?: string
        }>
      }

      const importedDays = new Map<string, TranslatedImportedDay>(
        await Promise.all(
          data.days.map(async (day) => [
            day.date,
            {
              ...day,
              items: await Promise.all(
                day.items.map(async (item) => ({
                  ...item,
                  title: await getTranslatedTitle(item.title),
                }))
              ),
            },
          ] as const)
        )
      )

      const nextOffer: WeeklyOffer = {
        ...weeklyOffer,
        days: weeklyOffer.days.map((day) => {
          const importedDay = importedDays.get(day.date)

          if (!importedDay) {
            return day
          }

          const otherItems = day.items.filter((item) => item.mealPeriod !== 'morning')
          const importedItems = importedDay.items.map((item) => {
            const existingItem = day.items.find(
              (candidate) => candidate.category === item.category && candidate.mealPeriod === 'morning'
            )

            return {
              id: existingItem?.id ?? `${day.date}-${item.category}-morning`,
              category: item.category,
              mealPeriod: 'morning' as const,
              title: item.title,
              allergens: item.allergens,
              description: existingItem?.description,
            } satisfies MenuItem
          })

          return {
            ...day,
            items: [...otherItems, ...importedItems],
          }
        }),
      }

      setSelectedMealPeriod('morning')
      setWeeklyOffer(nextOffer)
      setWeeklyDraft(buildWeeklyDraft(nextOffer))
      setAlwaysAvailableDraft(buildAlwaysAvailableDraft(nextOffer))
      if (loggedInUser?.role === 'admin') {
        void writeDraftAuditLog('excel_import_morning_menu', {
          weekKey: getWeekKey(nextOffer),
          importedDays: data.days.map((day) => day.date),
          itemCount: data.days.reduce((sum, day) => sum + day.items.length, 0),
        })
      }
      setMessage('Excel ponudba je uvožena v dopoldansko ponudbo. Preglej in klikni Dodaj v ponudbo.')
    } catch {
      setMessage('Branje Excel ponudbe ni uspelo.')
    } finally {
      setIsImportingWeeklyMenu(false)
    }
  }

  const updateDefaultCutoffTime = (value: string) => {
    const cutoff = parseCutoffTime(value)

    if (!cutoff) {
      return
    }

    setWeeklyOffer((current) => ({
      ...current,
      cutoffHour: cutoff.hour,
      cutoffMinute: cutoff.minute,
    }))
  }

  const updateSelectedDayCutoffOverride = (value: string) => {
    const cutoff = parseCutoffTime(value)

    if (!cutoff) {
      return
    }

    setWeeklyOffer((current) => ({
      ...current,
      cutoffOverrides: {
        ...current.cutoffOverrides,
        [selectedOfferDay.date]: {
          ...(current.cutoffOverrides[selectedOfferDay.date] ?? {}),
          [activeMealPeriod]: cutoff,
        },
      },
    }))
  }

  const removeSelectedDayCutoffOverride = () => {
    setWeeklyOffer((current) => {
      const currentDayOverrides = current.cutoffOverrides[selectedOfferDay.date]

      if (!currentDayOverrides?.[activeMealPeriod]) {
        return current
      }

      const nextDayOverrides = { ...currentDayOverrides }
      delete nextDayOverrides[activeMealPeriod]

      const nextOverrides = { ...current.cutoffOverrides }

      if (Object.keys(nextDayOverrides).length > 0) {
        nextOverrides[selectedOfferDay.date] = nextDayOverrides
      } else {
        delete nextOverrides[selectedOfferDay.date]
      }

      return {
        ...current,
        cutoffOverrides: nextOverrides,
      }
    })
  }

  const saveCutoffSettings = async () => {
    setIsSavingOffer(true)

    try {
      const response = await fetch('/api/weekly-offer', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'saveCutoffs',
          weeklyOffer,
          actorUserId: loggedInUser?.id,
        }),
      })

      if (!response.ok) {
        setMessage('Shranjevanje rokov prijave ni uspelo.')
        setIsSavingOffer(false)
        return
      }

      const data = (await response.json()) as {
        weeklyOffer?: WeeklyOffer
        weeklyOffers?: WeeklyOffer[]
        orders?: OrdersByDay
      }

      const nextOffers = data.weeklyOffers?.length
        ? data.weeklyOffers.map(normalizeWeeklyOffer)
        : weeklyOffers.map((offer) => (getWeekKey(offer) === getWeekKey(weeklyOffer) ? weeklyOffer : offer))
      const savedOffer =
        nextOffers.find((offer) => getWeekKey(offer) === getWeekKey(weeklyOffer)) ??
        data.weeklyOffer ??
        weeklyOffer

      setWeeklyOffers(nextOffers)
      setWeeklyOffer(savedOffer)
      setSelectedWeekKey(getWeekKey(savedOffer))
      setOrders(data.orders ?? orders)
      setMessage('Roki prijave so shranjeni.')
      setIsSavingOffer(false)
    } catch {
      setMessage('Shranjevanje rokov prijave ni uspelo.')
      setIsSavingOffer(false)
    }
  }

  const saveWeeklyOffer = async () => {
    const hasAnyMeal = Object.values(weeklyDraft[activeMealPeriod]).some((dayDraft) =>
      weeklyCategories.some((category) => dayDraft[category]?.sl?.trim())
    )

    if (!hasAnyMeal) {
      setMessage(t.enterMealTitle)
      return
    }

    setIsSavingOffer(true)

    const nextDays = await Promise.all(
      weeklyOffer.days.map(async (day) => {
        const otherPeriodItems = day.items.filter((item) => item.mealPeriod !== activeMealPeriod)
        const nextItems = await Promise.all(
          weeklyCategories.map(async (category) => {
            const title = weeklyDraft[activeMealPeriod][day.date]?.[category]
            const existingItem = day.items.find(
              (item) => item.category === category && item.mealPeriod === activeMealPeriod
            )

            if (!title?.sl?.trim()) {
              return null
            }

            return {
              id: existingItem?.id ?? `${day.date}-${category}`,
              category,
              mealPeriod: activeMealPeriod,
              title,
              allergens: existingItem?.allergens,
              description: existingItem?.description,
            } satisfies MenuItem
          })
        )

        return {
          ...day,
          items: [
            ...otherPeriodItems,
            ...nextItems.filter((item): item is NonNullable<typeof item> => item !== null),
          ],
        }
      })
    )

    const nextOffer = {
      ...weeklyOffer,
      days: nextDays,
      alwaysAvailable: weeklyOffer.alwaysAvailable,
    }

    await saveOfferToSupabase(nextOffer, t.mealAdded, {
      kind: 'weekly',
      mealPeriod: activeMealPeriod,
      serviceDates: weeklyOffer.days.map((day) => day.date),
    })
  }

  const saveAlwaysAvailable = async () => {
    const scopeDate = selectedDayAlwaysAvailableScopeDate
    const nonEmptyItems = alwaysAvailableDraft.filter(
      (item) =>
        item.mealPeriod === activeMealPeriod &&
        (item.serviceDate ?? undefined) === scopeDate &&
        item.title.sl.trim()
    )

    if (nonEmptyItems.length === 0) {
      setMessage(t.enterMealTitle)
      return
    }

    setIsSavingOffer(true)

    const alwaysAvailable = nonEmptyItems.map((item) => {
      const existingItem = weeklyOffer.alwaysAvailable.find((candidate) => candidate.id === item.id)

      return {
        id: existingItem?.id ?? item.id,
        category: 'stalna ponudba' as const,
        mealPeriod: activeMealPeriod,
        serviceDate: scopeDate,
        title: item.title,
        description: item.description.sl.trim() ? item.description : undefined,
        allergens: item.allergens.trim() || undefined,
        isAlwaysAvailable: true,
      } satisfies MenuItem
    })

    const nextOffer = {
      ...weeklyOffer,
      alwaysAvailable: [
        ...weeklyOffer.alwaysAvailable.filter(
          (item) => item.mealPeriod !== activeMealPeriod || (item.serviceDate ?? undefined) !== scopeDate
        ),
        ...alwaysAvailable,
      ],
    }

    await saveOfferToSupabase(nextOffer, t.mealAdded, {
      kind: 'always',
      mealPeriod: activeMealPeriod,
      serviceDate: scopeDate,
    })
  }

  const saveOfferToSupabase = async (
    nextOffer: WeeklyOffer,
    successMessage = t.mealAdded,
    editScope?: {
      kind: 'weekly'
      mealPeriod: MealPeriod
      serviceDates: string[]
    } | {
      kind: 'always'
      mealPeriod: MealPeriod
      serviceDate?: string
    }
  ) => {
    try {
      const editScopeKey = getEditScopeKey(editScope)
      const response = await fetch('/api/weekly-offer', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          weeklyOffer: nextOffer,
          editScope,
          expectedEditVersion: editScopeKey ? weeklyOffer.editVersions[editScopeKey] ?? 0 : undefined,
          actorUserId: loggedInUser?.id,
        }),
      })

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null
        setMessage(data?.error ?? 'Shranjevanje ponudbe v Supabase ni uspelo.')
        setIsSavingOffer(false)
        return
      }

      const data = (await response.json()) as {
        weeklyOffer?: WeeklyOffer
        weeklyOffers?: WeeklyOffer[]
        orders?: OrdersByDay
      }

      const nextOffers = data.weeklyOffers?.length
        ? data.weeklyOffers.map(normalizeWeeklyOffer)
        : weeklyOffers.map((offer) => (getWeekKey(offer) === getWeekKey(nextOffer) ? nextOffer : offer))
      const savedOffer =
        nextOffers.find((offer) => getWeekKey(offer) === getWeekKey(nextOffer)) ??
        data.weeklyOffer ??
        nextOffer
      const savedOrders = data.orders ?? orders

      setWeeklyOffers(nextOffers)
      setWeeklyOffer(savedOffer)
      setSelectedWeekKey(getWeekKey(savedOffer))
      setWeeklyDraft(buildWeeklyDraft(savedOffer))
      setAlwaysAvailableDraft(buildAlwaysAvailableDraft(savedOffer))
      setOrders(savedOrders)
      setEditingCells({})
      setMessage(successMessage)
      setIsSavingOffer(false)
    } catch {
      setMessage('Shranjevanje ponudbe v Supabase ni uspelo.')
      setIsSavingOffer(false)
    }
  }

  const writeDraftAuditLog = async (action: string, metadata: Record<string, unknown>) => {
    if (!loggedInUser || loggedInUser.role !== 'admin') {
      return
    }

    await fetch('/api/audit-log', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        actorUserId: loggedInUser.id,
        action,
        metadata,
      }),
    }).catch(() => undefined)
  }

  const removeMeal = (itemId: string, date?: string) => {
    const hasOrders = Object.values(orders).some((dailyOrders) =>
      Object.values(dailyOrders).some((userOrders) =>
        Object.values(userOrders).some((order) => order?.mealItemId === itemId)
      )
    )

    if (hasOrders) {
      setMessage('Jedi, na katero je nekdo ze prijavljen, ni mogoce izbrisati.')
      return
    }

    void writeDraftAuditLog('remove_meal_draft', {
      mealItemId: itemId,
      serviceDate: date ?? null,
      mealPeriod: activeMealPeriod,
      selectedDay: activeSelectedDay,
    })

    setWeeklyOffer((current) => ({
      ...current,
      alwaysAvailable: current.alwaysAvailable.filter((item) => item.id !== itemId),
      days: current.days.map((day) =>
        date && day.date !== date
          ? day
          : { ...day, items: day.items.filter((item) => item.id !== itemId) }
      ),
    }))

    setOrders((current) =>
      Object.fromEntries(
        Object.entries(current).map(([dateKey, dailyOrders]) => [
          dateKey,
          Object.fromEntries(
            Object.entries(dailyOrders).map(([userId, userOrders]) => [
              userId,
              Object.fromEntries(
                Object.entries(userOrders).filter(([, order]) => order?.mealItemId !== itemId)
              ),
            ])
          ),
        ])
      )
    )

    if (date) {
      setWeeklyDraft((current) => {
        const nextDraft = { ...current }
        const dayDraft = { ...(nextDraft[activeMealPeriod]?.[date] ?? {}) }
        for (const category of weeklyCategories) {
          const matchingItem = weeklyOffer.days
            .find((day) => day.date === date)
            ?.items.find(
              (item) =>
                item.id === itemId &&
                item.category === category &&
                item.mealPeriod === activeMealPeriod
            )

          if (matchingItem) {
            dayDraft[category] = emptyLocalizedText()
          }
        }
        nextDraft[activeMealPeriod][date] = dayDraft as Record<MenuCategory, WeeklyDraftCell>
        return nextDraft
      })
    }
  }

  const addAlwaysAvailableDraftRow = () => {
    setAlwaysAvailableDraft((current) => [
      ...current,
      {
        id: `always-draft-${Date.now()}`,
        mealPeriod: activeMealPeriod,
        serviceDate: selectedDayAlwaysAvailableScopeDate,
        title: emptyLocalizedText(),
        description: emptyLocalizedText(),
        allergens: '',
        isEditing: true,
      },
    ])
  }

  const updateAlwaysAvailableDraft = (
    id: string,
    field: 'title' | 'description' | 'allergens',
    value: string,
    fieldLanguage?: Language
  ) => {
    setAlwaysAvailableDraft((current) =>
      current.map((item) => {
        if (item.id !== id) {
          return item
        }

        if (field === 'allergens') {
          return { ...item, allergens: value }
        }

        if (!fieldLanguage) {
          return item
        }

        if (fieldLanguage === 'sl') {
          return {
            ...item,
            [field]: localizedDraftFromSlovenian(value),
          }
        }

        return {
          ...item,
          [field]: {
            ...item[field],
            [fieldLanguage]: value,
          },
        }
      })
    )
  }

  const setAlwaysAvailableEditing = (id: string, isEditing: boolean) => {
    setAlwaysAvailableDraft((current) =>
      current.map((item) => (item.id === id ? { ...item, isEditing } : item))
    )
  }

  const removeAlwaysAvailableDraft = (id: string) => {
    setAlwaysAvailableDraft((current) => current.filter((item) => item.id !== id))
  }

  if (!isReady) {
    return (
      <main className="page-shell warm-grid flex min-h-screen items-center justify-center px-4 py-10 sm:px-6 lg:px-8">
        <div className="glass-panel relative z-10 w-full max-w-xl rounded-[2rem] p-8 text-center">
          <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
            {t.appName}
          </p>
          <h1 className="mt-4 font-[var(--font-display)] text-3xl font-bold">{t.loading}</h1>
        </div>
      </main>
    )
  }

  if (!loggedInUser) {
    return (
      <main className="page-shell warm-grid flex min-h-screen items-center justify-center px-4 py-10 sm:px-6 lg:px-8">
        <div className="relative z-10 w-full max-w-xl">
          <section className="glass-panel rounded-[2rem] p-6 sm:p-8 lg:p-10">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                {t.appName}
              </p>
              <LanguageSwitcher language={language} setLanguage={setLanguage} />
            </div>
            <h1 className="mt-4 font-[var(--font-display)] text-4xl font-bold leading-tight sm:text-5xl">
              {t.heroTitle}
            </h1>
            <p className="mt-5 text-base leading-7 text-[var(--muted)] sm:text-lg">
              {t.heroBody}
            </p>
            <h2 className="mt-8 font-[var(--font-display)] text-3xl font-bold">{t.loginTitle}</h2>
            <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{t.loginSubtitle}</p>
            <div className="mt-8 space-y-4">
              <Field label={t.username} value={username} onChange={setUsername} placeholder="npr. admin" />
              <Field
                label={t.password}
                value={password}
                onChange={setPassword}
                placeholder={t.password}
                type="password"
                onEnter={handleLogin}
              />
              <button
                type="button"
                onClick={handleLogin}
                onTouchEnd={handleLogin}
                className="relative z-10 w-full cursor-pointer rounded-2xl bg-[var(--accent)] px-4 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.99]"
              >
                {t.loginButton}
              </button>
            </div>
            {message ? <MessageBox message={message} className="mt-6 bg-[var(--accent-soft)]" /> : null}
          </section>
        </div>
      </main>
    )
  }

  if (loggedInUser.role === 'admin') {
    const adminMenuItems: Array<{ id: AdminSection; label: string; description: string }> = [
      { id: 'overview', label: 'Pregled prijav', description: 'Kdo je prijavljen in po oddelkih.' },
      { id: 'weekly', label: 'Tedenska ponudba', description: 'Glavni tedenski meniji in Excel uvoz.' },
      { id: 'always', label: 'Stalna ponudba', description: 'Vedno vidne jedi in sobotne izjeme.' },
      { id: 'cutoffs', label: 'Roki prijave', description: 'Uredi splošne in dnevne roke.' },
      { id: 'week', label: 'Novi teden', description: 'Ustvari naslednji teden ponudbe.' },
      { id: 'users', label: 'Uporabniki', description: 'Ročni vnosi in prikazna imena.' },
    ]

    return (
      <main className="page-shell warm-grid min-h-screen px-4 py-6 sm:px-6 lg:px-8">
        <div className="relative z-10 mx-auto flex w-full max-w-[1680px] flex-col gap-6">
          <section className="glass-panel rounded-[2rem] p-5 sm:p-6 lg:p-8">
            <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                  Admin center
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <h1 className="font-[var(--font-display)] text-3xl font-bold sm:text-4xl">
                    Upravljanje malic
                  </h1>
                  <LanguageSwitcher language={language} setLanguage={setLanguage} />
                </div>
                <p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--muted)] sm:text-base">
                  Tukaj urejaš ponudbo, roke prijave in spremljaš prijave po oddelkih brez preklapljanja med uporabniškimi pogledi.
                </p>
                <p className="mt-2 text-sm text-[var(--muted)]">
                  Aktivni teden: {formatWeekRange(weeklyOffer)}
                </p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="rounded-2xl border border-[var(--line)] bg-white/70 px-4 py-3 text-sm">
                  <p className="font-semibold">{loggedInUser.department}</p>
                  <p className="text-[var(--muted)]">
                    {now.toLocaleDateString(
                      language === 'uk' ? 'uk-UA' : language === 'en' ? 'en-US' : language === 'bs' ? 'bs-BA' : 'sl-SI'
                    )}{' '}
                    {language === 'sl' ? 'ob' : language === 'uk' ? 'о' : 'at'}{' '}
                    {now.toLocaleTimeString('sl-SI', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
                <button
                  onClick={logout}
                  className="rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm font-semibold transition hover:bg-orange-50"
                >
                  {t.logout}
                </button>
              </div>
            </div>
          </section>

          {adminIdleSecondsLeft !== null ? (
            <div className="rounded-[1.5rem] border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
              Admin seja bo zaradi neaktivnosti potekla cez {Math.ceil(adminIdleSecondsLeft / 60)} min.
            </div>
          ) : null}

          <section className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
            <aside className="glass-panel self-start rounded-[2rem] p-5 sm:p-6">
              <div className="rounded-[1.4rem] border border-[var(--line)] bg-white/80 p-4">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                  Kontekst
                </p>
                <p className="mt-2 font-[var(--font-display)] text-xl font-semibold">{adminScopeLabel}</p>
                <p className="mt-2 text-sm text-[var(--muted)]">{formatDate(selectedOfferDay.date, language)}</p>
              </div>

              <div className="mt-4 rounded-[1.4rem] border border-[var(--line)] bg-white/80 p-4">
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-[var(--muted)]">Teden</span>
                  <select
                    value={selectedWeekKey}
                    onChange={(event) => {
                      const nextOffer = weeklyOffers.find((offer) => getWeekKey(offer) === event.target.value)
                      if (nextOffer) {
                        switchWeeklyOffer(nextOffer)
                      }
                    }}
                    className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm font-semibold outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                  >
                    {weeklyOffers.map((offer) => (
                      <option key={getWeekKey(offer)} value={getWeekKey(offer)}>
                        {formatWeekRange(offer)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="mt-4 rounded-[1.4rem] border border-[var(--line)] bg-white/80 p-4">
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-[var(--muted)]">Termin ponudbe</span>
                  <select
                    value={activeMealPeriod}
                    onChange={(event) => setSelectedMealPeriod(event.target.value as MealPeriod)}
                    className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm font-semibold outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                  >
                    {availableMealPeriods.map((period) => (
                      <option key={period} value={period}>
                        {getMealPeriodLabel(period, language)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="mt-4">
                <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                  Admin meni
                </p>
                <div className="mt-3 space-y-2">
                  {adminMenuItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setAdminSection(item.id)}
                      className={`w-full rounded-[1.2rem] border px-4 py-3 text-left transition ${
                        adminSection === item.id
                          ? 'border-orange-300 bg-orange-50'
                          : 'border-[var(--line)] bg-white/75 hover:bg-white'
                      }`}
                    >
                      <p className="font-semibold">{item.label}</p>
                      <p className="mt-1 text-sm text-[var(--muted)]">{item.description}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-5">
                <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                  Dnevi
                </p>
                <div className="mt-3 space-y-2">
                  {visibleOfferDays.map((day) => {
                    const dayCutoff = getCutoffTimeForDay(day.date, activeMealPeriod, weeklyOffer)
                    const locked = isLocked(day.date, dayCutoff, now)
                    const dayOrders = getPeriodOrders(orders, day.date, activeMealPeriod).length

                    return (
                      <button
                        key={day.date}
                        type="button"
                        onClick={() => setSelectedDay(day.date)}
                        className={`w-full rounded-[1.2rem] border px-4 py-3 text-left transition ${
                          activeSelectedDay === day.date
                            ? 'border-orange-300 bg-orange-50'
                            : 'border-[var(--line)] bg-white/75 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-semibold">{getLocalizedText(day.label, language)}</p>
                            <p className="mt-1 text-sm text-[var(--muted)]">{formatDate(day.date, language)}</p>
                          </div>
                          <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] ${locked ? 'bg-stone-200 text-stone-700' : 'bg-emerald-100 text-emerald-700'}`}>
                            {locked ? t.locked : t.open}
                          </span>
                        </div>
                        <p className="mt-2 text-sm text-[var(--muted)]">{dayOrders} {t.registrationsForDay}</p>
                      </button>
                    )
                  })}
                </div>
              </div>
            </aside>

            <div className="space-y-6">
              {adminSection === 'overview' ? (
                <section className="space-y-6">
                  <div className="glass-panel rounded-[2rem] p-5 sm:p-6">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div>
                        <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                          Pregled prijav
                        </p>
                        <h2 className="mt-2 font-[var(--font-display)] text-3xl font-bold">{adminScopeLabel}</h2>
                        <p className="mt-2 text-sm text-[var(--muted)]">{formatDate(selectedOfferDay.date, language)}</p>
                      </div>
                      <div className="rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm font-semibold text-orange-900">
                        Rok prijave: {formatCutoffTime(selectedDayCutoff)}
                      </div>
                    </div>

                    <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                      <div className="rounded-[1.2rem] border border-[var(--line)] bg-white px-4 py-4">
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">Skupaj prijav</p>
                        <p className="mt-2 font-[var(--font-display)] text-3xl font-semibold">{adminTotalOrders}</p>
                      </div>
                      <div className="rounded-[1.2rem] border border-[var(--line)] bg-white px-4 py-4">
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">Brez prijave</p>
                        <p className="mt-2 font-[var(--font-display)] text-3xl font-semibold">{adminPendingOrders}</p>
                        <p className="mt-1 text-sm text-[var(--muted)]">Od {adminEligibleEmployees.length} možnih</p>
                      </div>
                      <div className="rounded-[1.2rem] border border-[var(--line)] bg-white px-4 py-4">
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">Meniji v ponudbi</p>
                        <p className="mt-2 font-[var(--font-display)] text-3xl font-semibold">{mergedItems.length}</p>
                      </div>
                      <div className="rounded-[1.2rem] border border-[var(--line)] bg-white px-4 py-4">
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">Najbolj izbrano</p>
                        <p className="mt-2 line-clamp-2 font-semibold">
                          {adminTopMeal ? getLocalizedText(adminTopMeal.item.title, language) : 'Ni prijav'}
                        </p>
                      </div>
                    </div>

                    <div className="mt-5 rounded-[1.2rem] border border-rose-200 bg-rose-50/70 p-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-rose-800">
                          Še niso prijavljeni ({adminMissingEmployees.length})
                        </p>
                        <p className="text-xs text-rose-800/80">
                          Klik na ime ga izbere za ročni vnos prijave.
                        </p>
                      </div>
                      {adminMissingEmployees.length === 0 ? (
                        <p className="mt-3 text-sm text-emerald-800">Vsi so prijavljeni za ta dan in termin.</p>
                      ) : (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {adminMissingEmployees.map((user) => (
                            <button
                              key={user.id}
                              type="button"
                              onClick={() => setManualOrderUserId(user.id)}
                              className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition ${
                                manualOrderUserId === user.id
                                  ? 'border-rose-400 bg-white text-rose-900'
                                  : 'border-rose-200 bg-white/80 text-rose-800 hover:bg-white'
                              }`}
                            >
                              {user.fullName}
                              <span className="ml-1.5 text-xs font-medium text-rose-700/70">
                                {normalizeDepartmentName(user.department)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <section className="grid gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
                    <div className="glass-panel rounded-[1.8rem] p-5">
                      <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                        Oddelki
                      </p>
                      <div className="mt-4 space-y-2">
                        {(['Pisarne', 'Delavnica'] as PrintDepartment[]).map((department) => {
                          const total = adminDepartmentSummary.find((entry) => entry.department === department)?.total ?? 0

                          return (
                            <button
                              key={department}
                              type="button"
                              onClick={() => setPrintDepartment(department)}
                              className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left text-sm font-semibold transition ${
                                printDepartment === department
                                  ? 'border-orange-300 bg-orange-50 text-orange-900'
                                  : 'border-[var(--line)] bg-white text-[var(--foreground)] hover:bg-orange-50'
                              }`}
                            >
                              <span>{department}</span>
                              <span className="rounded-full bg-white/90 px-2.5 py-1 text-xs">{total}</span>
                            </button>
                          )
                        })}
                      </div>
                      <button
                        type="button"
                        onClick={() => printOrdersCard(printDepartment)}
                        className="mt-4 w-full rounded-2xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[var(--accent-strong)]"
                      >
                        Tiskaj izbrani oddelek
                      </button>

                      <div className="mt-5 rounded-[1.2rem] border border-[var(--line)] bg-[var(--accent-soft)]/45 p-4">
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                          Ročni vnos prijave
                        </p>
                        <p className="mt-2 text-sm text-[var(--muted)]">
                          Če se nekdo pozabi prijaviti, ga tukaj dodaš za izbran dan in termin.
                        </p>
                        <div className="mt-4 space-y-3">
                          <label className="block">
                            <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                              Uporabnik
                            </span>
                            <select
                              value={manualOrderUserId}
                              onChange={(event) => setManualOrderUserId(event.target.value)}
                              className="w-full rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                            >
                              <option value="">Izberi uporabnika</option>
                              {adminManualOrderUsers.map((user) => (
                                <option key={user.id} value={user.id}>
                                  {user.fullName} ({user.username})
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="block">
                            <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                              Malica
                            </span>
                            <select
                              value={manualOrderMealItemId}
                              onChange={(event) => setManualOrderMealItemId(event.target.value)}
                              className="w-full rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                            >
                              <option value="">Izberi malico</option>
                              {mergedItems.map((item) => (
                                <option key={item.id} value={item.id}>
                                  {getAdminCategoryLabel(item.category, language, t)} - {getLocalizedText(item.title, language)}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="block">
                            <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                              Opomba
                            </span>
                            <input
                              value={manualOrderNote}
                              onChange={(event) => setManualOrderNote(event.target.value)}
                              placeholder="npr. brez zelja"
                              className="w-full rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                            />
                          </label>

                          {selectedManualOrder ? (
                            <div className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900">
                              Uporabnik je že prijavljen. Novi vnos bo prepisal obstoječo izbiro.
                            </div>
                          ) : null}

                          <button
                            type="button"
                            onClick={() => void saveAdminManualOrder()}
                            disabled={isSavingOrder}
                            className="w-full rounded-2xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[var(--accent-strong)] disabled:cursor-not-allowed disabled:bg-stone-300"
                          >
                            {isSavingOrder ? 'Shranjujem...' : 'Dodaj prijavo'}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="glass-panel rounded-[1.8rem] p-5">
                      {adminByDepartment.length === 0 ? (
                        <div className="rounded-[1.2rem] border border-[var(--line)] bg-white/75 p-5 text-sm text-[var(--muted)]">
                          {t.noOrders}
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {adminByDepartment.map(([department, meals]) => (
                            <div
                              key={department}
                              className={department === printDepartment ? '' : 'hidden'}
                            >
                              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">Oddelek</p>
                                  <h3 className="mt-1 font-[var(--font-display)] text-2xl font-semibold">{department}</h3>
                                </div>
                                <div className="rounded-2xl border border-orange-200 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-900">
                                  {meals.reduce((sum, meal) => sum + meal.people.length, 0)} prijav
                                </div>
                              </div>
                              <div className="mt-4 grid gap-3">
                                {meals.map(({ item, people }) => (
                                  <div key={`${department}-${item.id}`} className="rounded-[1rem] border border-[var(--line)] bg-white p-4">
                                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                                      <div>
                                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                                          {getAdminCategoryLabel(item.category, language, t)}
                                        </p>
                                        <p className="mt-2 font-[var(--font-display)] text-lg font-semibold">
                                          {getLocalizedText(item.title, language)}
                                        </p>
                                      </div>
                                      <div className="rounded-full border border-[var(--line)] bg-orange-50 px-3 py-1 text-sm font-semibold text-orange-800">
                                        {people.length} prijav
                                      </div>
                                    </div>
                                    <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                                      {people.map(({ user, note }) => (
                                        <div key={user.id} className="rounded-2xl border border-[var(--line)] bg-[var(--accent-soft)] px-3 py-2 text-sm">
                                          <p className="font-semibold">{user.fullName}</p>
                                          <p className="text-[var(--muted)]">{user.username}</p>
                                          {note ? <p className="mt-1 text-xs text-[var(--muted)]">Opomba: {note}</p> : null}
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setPendingAdminOrderRemoval({
                                                userId: user.id,
                                                userName: user.fullName,
                                                mealPeriod: activeMealPeriod,
                                                date: selectedOfferDay.date,
                                                mealTitle: getLocalizedText(item.title, language),
                                                step: 1,
                                              })
                                            }
                                            className="mt-2 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
                                          >
                                            Odstrani prijavo
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </section>
                </section>
              ) : null}

              {adminSection === 'weekly' ? (
                <section className="space-y-6">
                  <section className="glass-panel rounded-[1.8rem] p-5 sm:p-6">
                    <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                      Tedenska ponudba
                    </p>
                    <h2 className="mt-2 font-[var(--font-display)] text-3xl font-bold">
                      {t.addMeal} - {getMealPeriodLabel(activeMealPeriod, language)}
                    </h2>
                    <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{t.addMealHint}</p>
                    <div className="mt-5 rounded-[1rem] border border-[var(--line)] bg-white/70 p-4">
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div>
                          <p className="text-sm font-semibold text-[var(--foreground)]">Uvoz dopoldanske ponudbe iz Excela</p>
                          <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
                            Izberi tedensko predlogo. Uvoz napolni ponedeljek-petek za dopoldansko malico.
                          </p>
                        </div>
                        <label className="inline-flex cursor-pointer items-center justify-center rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm font-semibold transition hover:bg-orange-50">
                          {isImportingWeeklyMenu ? 'Uvažam...' : 'Izberi Excel'}
                          <input
                            type="file"
                            accept=".xlsx"
                            disabled={isImportingWeeklyMenu}
                            onChange={(event) => {
                              void importMorningMenuFromExcel(event.target.files?.[0])
                              event.target.value = ''
                            }}
                            className="sr-only"
                          />
                        </label>
                      </div>
                    </div>
                    <div className="mt-6">
                      <div className="w-full">
                        <div
                          className="grid gap-3"
                          style={{ gridTemplateColumns: `130px repeat(${weeklyOffer.days.length}, minmax(0, 1fr))` }}
                        >
                          <div className="rounded-2xl bg-white/60 px-4 py-3 text-sm font-semibold text-[var(--muted)]">
                            {t.category}
                          </div>
                          {weeklyOffer.days.map((day) => (
                            <div key={day.date} className="rounded-2xl bg-white/60 px-4 py-3">
                              <p className="text-sm font-semibold">{getLocalizedText(day.label, language)}</p>
                              <p className="mt-1 text-xs text-[var(--muted)]">{formatDate(day.date, language)}</p>
                            </div>
                          ))}
                          {weeklyCategories.map((category) => (
                            <GridRow
                              key={category}
                              categoryLabel={t.categoryLabels[category]}
                              category={category}
                              days={weeklyOffer.days}
                              period={activeMealPeriod}
                              draft={weeklyDraft[activeMealPeriod]}
                              editingCells={editingCells}
                              setEditingCells={setEditingCells}
                              setWeeklyDraft={setWeeklyDraft}
                              onAutoTranslate={autoTranslateWeeklyCell}
                              t={t}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="mt-5 flex justify-end">
                      <button
                        onClick={saveWeeklyOffer}
                        disabled={isSavingOffer}
                        className="relative z-10 rounded-2xl bg-[var(--accent)] px-5 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-stone-300"
                      >
                        {isSavingOffer ? t.addingMeal : t.addToOffer}
                      </button>
                    </div>
                  </section>
                </section>
              ) : null}

              {adminSection === 'cutoffs' ? (
                <section className="glass-panel rounded-[1.8rem] p-5 sm:p-6">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                      <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">Roki prijave</p>
                      <h2 className="mt-1 font-[var(--font-display)] text-2xl font-bold">
                        {getLocalizedText(selectedOfferDay.label, language)} - {getMealPeriodLabel(activeMealPeriod, language)}
                      </h2>
                      <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
                        Splošni rok velja za dneve brez izjeme. Izjema spodaj velja samo za trenutno izbran dan in termin.
                      </p>
                    </div>
                    <div className="rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm font-semibold text-orange-900">
                      Trenutno velja: {formatCutoffTime(selectedDayCutoff)}
                    </div>
                  </div>

                  <div className="mt-5 grid gap-4 md:grid-cols-2">
                    <label className="block rounded-[1rem] border border-[var(--line)] bg-white/70 p-4">
                      <span className="block text-sm font-semibold text-[var(--foreground)]">Splošni rok za teden</span>
                      <span className="mt-1 block text-sm leading-6 text-[var(--muted)]">
                        Uporabi se za vse dni in termine, ki nimajo svoje izjeme.
                      </span>
                      <input
                        type="time"
                        value={formatCutoffTime(defaultCutoffTime)}
                        onChange={(event) => updateDefaultCutoffTime(event.target.value)}
                        className="mt-3 w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-base font-semibold outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                      />
                    </label>

                    <div className="rounded-[1rem] border border-[var(--line)] bg-white/70 p-4">
                      <label className="block">
                        <span className="block text-sm font-semibold text-[var(--foreground)]">Izjema za izbran dan</span>
                        <span className="mt-1 block text-sm leading-6 text-[var(--muted)]">
                          Nastavi, če želiš ta dan odpreti dlje ali ga zapreti prej.
                        </span>
                        <input
                          type="time"
                          value={formatCutoffTime(selectedDayCutoff)}
                          onChange={(event) => updateSelectedDayCutoffOverride(event.target.value)}
                          className="mt-3 w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-base font-semibold outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                        />
                      </label>
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
                          {selectedDayCutoffOverride ? 'Ročna izjema' : 'Brez ročne izjeme'}
                        </span>
                        {selectedDayCutoffOverride ? (
                          <button
                            type="button"
                            onClick={removeSelectedDayCutoffOverride}
                            className="rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm font-semibold transition hover:bg-orange-50"
                          >
                            Odstrani izjemo
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex justify-end">
                    <button
                      type="button"
                      onClick={saveCutoffSettings}
                      disabled={isSavingOffer}
                      className="rounded-2xl bg-[var(--accent)] px-5 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] disabled:cursor-not-allowed disabled:bg-stone-300"
                    >
                      {isSavingOffer ? 'Shranjujem...' : 'Shrani roke prijave'}
                    </button>
                  </div>
                </section>
              ) : null}

              {adminSection === 'always' ? (
                <section className="glass-panel rounded-[1.8rem] p-5 sm:p-6">
                  <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                    {t.categoryLabels['stalna ponudba']}
                  </p>
                  <h2 className="mt-1 font-[var(--font-display)] text-2xl font-bold">
                    {t.manualEntry} - {getMealPeriodLabel(activeMealPeriod, language)}
                    {selectedDayAlwaysAvailableScopeDate ? ` - ${getLocalizedText(selectedOfferDay.label, language)}` : ''}
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                    {selectedDayAlwaysAvailableScopeDate
                      ? 'Ločeno upravljanje sobotne stalne ponudbe. Te jedi so prikazane samo za izbrano soboto.'
                      : 'Ločeno upravljanje stalne ponudbe za izbran termin. Te jedi so vedno prikazane uporabnikom znotraj tega termina.'}
                  </p>
                  <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {alwaysAvailableDraft
                      .filter(
                        (item) =>
                          item.mealPeriod === activeMealPeriod &&
                          (item.serviceDate ?? undefined) === selectedDayAlwaysAvailableScopeDate
                      )
                      .map((item) => (
                        <div key={item.id} className="rounded-[1.1rem] border border-[var(--line)] bg-white/75 p-4">
                          {item.isEditing ? (
                            <div className="space-y-4">
                              <LocalizedFieldsEditor
                                label={t.mealTitle}
                                value={item.title}
                                placeholder={t.mealPlaceholder}
                                t={t}
                                onAutoTranslate={(nextValue) => autoTranslateAlwaysAvailableField(item.id, 'title', nextValue)}
                                onChange={(fieldLanguage, nextValue) =>
                                  updateAlwaysAvailableDraft(item.id, 'title', nextValue, fieldLanguage)
                                }
                              />
                              <LocalizedFieldsEditor
                                label={t.description}
                                value={item.description}
                                placeholder={t.optional}
                                t={t}
                                onAutoTranslate={(nextValue) =>
                                  autoTranslateAlwaysAvailableField(item.id, 'description', nextValue)
                                }
                                onChange={(fieldLanguage, nextValue) =>
                                  updateAlwaysAvailableDraft(item.id, 'description', nextValue, fieldLanguage)
                                }
                              />
                              <input
                                value={item.allergens}
                                onChange={(event) => updateAlwaysAvailableDraft(item.id, 'allergens', event.target.value)}
                                placeholder={t.allergens}
                                className="w-full rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                              />
                            </div>
                          ) : (
                            <div className="space-y-4">
                              <LocalizedFieldsPreview label={t.mealTitle} value={item.title} t={t} />
                              {item.description.sl || item.description.en || item.description.uk || item.description.bs ? (
                                <LocalizedFieldsPreview label={t.description} value={item.description} t={t} />
                              ) : null}
                              {item.allergens ? (
                                <p className="text-sm text-[var(--muted)]">
                                  {t.allergens}: {item.allergens}
                                </p>
                              ) : null}
                            </div>
                          )}
                          <div className="mt-4 flex gap-3">
                            <button
                              onClick={() => setAlwaysAvailableEditing(item.id, !item.isEditing)}
                              className="rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm font-semibold transition hover:bg-orange-50"
                            >
                              {item.isEditing ? t.saveDraft : t.edit}
                            </button>
                            <button
                              onClick={() => removeAlwaysAvailableDraft(item.id)}
                              className="rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm font-semibold transition hover:bg-orange-50"
                            >
                              {t.remove}
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                  <div className="mt-5 flex flex-wrap gap-3">
                    <button
                      onClick={addAlwaysAvailableDraftRow}
                      className="rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm font-semibold transition hover:bg-orange-50"
                    >
                      Dodaj vrstico
                    </button>
                    <button
                      onClick={saveAlwaysAvailable}
                      disabled={isSavingOffer}
                      className="rounded-2xl bg-[var(--accent)] px-5 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] disabled:cursor-not-allowed disabled:bg-stone-300"
                    >
                      {isSavingOffer ? 'Shranjujem...' : 'Shrani stalno ponudbo'}
                    </button>
                  </div>
                </section>
              ) : null}

              {adminSection === 'week' ? (
                <section className="glass-panel rounded-[1.8rem] p-5 sm:p-6">
                  <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">Novi teden</p>
                  <h2 className="mt-1 font-[var(--font-display)] text-2xl font-bold">Priprava naslednjega tedna</h2>
                  <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                    Ustvari nov aktiven teden. Prejsnji ostane shranjen v arhivu, uporabniki pa bodo videli samo novega.
                  </p>
                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    <label className="block">
                      <span className="mb-2 block text-sm font-medium text-[var(--muted)]">Zacetek tedna</span>
                      <input
                        type="date"
                        value={newWeekStart}
                        onChange={(event) => setNewWeekStart(event.target.value)}
                        className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-2 block text-sm font-medium text-[var(--muted)]">Vir ponudbe</span>
                      <input
                        value={newWeekSource}
                        onChange={(event) => setNewWeekSource(event.target.value)}
                        placeholder="npr. Excel ponudba 6.4.-10.4.2026"
                        className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                      />
                    </label>
                  </div>
                  <label className="mt-4 flex items-center gap-3 rounded-2xl border border-[var(--line)] bg-white/70 px-4 py-3 text-sm">
                    <input
                      type="checkbox"
                      checked={copyAlwaysAvailableToNewWeek}
                      onChange={(event) => setCopyAlwaysAvailableToNewWeek(event.target.checked)}
                    />
                    <span>Prenesi stalno ponudbo v novi teden</span>
                  </label>
                  <div className="mt-5">
                    <button
                      onClick={() => setIsConfirmingNewWeek(true)}
                      className="rounded-2xl bg-[var(--accent)] px-5 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)]"
                    >
                      Ustvari nov teden
                    </button>
                  </div>
                </section>
              ) : null}

              {adminSection === 'users' ? (
                <section className="glass-panel rounded-[1.8rem] p-5 sm:p-6">
                  <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                    Uporabniki
                  </p>
                  <h2 className="mt-1 font-[var(--font-display)] text-2xl font-bold">
                    Prikazna imena in nicki
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                    Username ostane enak za prijavo. Tukaj mu dodaš ime ali nickname, ki se potem kaže v admin pregledu in v aplikaciji.
                  </p>
                  <div className="mt-5 rounded-[1.2rem] border border-[var(--line)] bg-[var(--accent-soft)]/40 p-4">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                      Nov uporabnik
                    </p>
                    <div className="mt-4 grid gap-3 lg:grid-cols-2">
                      <label className="block">
                        <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                          Username
                        </span>
                        <input
                          value={newUserUsername}
                          onChange={(event) => setNewUserUsername(event.target.value)}
                          className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                          Password
                        </span>
                        <input
                          value={newUserPassword}
                          onChange={(event) => setNewUserPassword(event.target.value)}
                          className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                          Ime
                        </span>
                        <input
                          value={newUserFullName}
                          onChange={(event) => setNewUserFullName(event.target.value)}
                          className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                          Oddelek
                        </span>
                        <select
                          value={newUserDepartment}
                          onChange={(event) => setNewUserDepartment(event.target.value as 'Delavnica' | 'Pisarne')}
                          className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                        >
                          <option value="Delavnica">Delavnica</option>
                          <option value="Pisarne">Pisarne</option>
                        </select>
                      </label>
                    </div>
                    <div className="mt-4">
                      <button
                        type="button"
                        onClick={() => void createAdminUser()}
                        disabled={isCreatingUser}
                        className="rounded-2xl bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[var(--accent-strong)] disabled:cursor-not-allowed disabled:bg-stone-300"
                      >
                        {isCreatingUser ? 'Dodajam...' : 'Dodaj uporabnika'}
                      </button>
                    </div>
                  </div>
                  <div className="mt-5 grid gap-3">
                    <div className="rounded-[1.2rem] border border-[var(--line)] bg-white/75 px-4 py-3 text-sm text-[var(--muted)]">
                      Urejanje prikaznega imena je omogočeno za vse uporabnike, ki imajo v username `delavec`.
                    </div>
                    {usersForAdminEdit.map((user) => (
                      <div key={user.id} className="rounded-[1.2rem] border border-[var(--line)] bg-white/80 p-4">
                        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,420px)_auto] lg:items-end">
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                              Username
                            </p>
                            <p className="mt-1 font-semibold">{user.username}</p>
                            <p className="mt-1 text-sm text-[var(--muted)]">{normalizeDepartmentName(user.department)}</p>
                          </div>
                          <label className="block">
                            <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                              Prikazno ime / nickname
                            </span>
                            <input
                              value={userNameDrafts[user.id] ?? ''}
                              onChange={(event) =>
                                setUserNameDrafts((current) => ({
                                  ...current,
                                  [user.id]: event.target.value,
                                }))
                              }
                              placeholder={user.username}
                              className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => void saveUserDisplayName(user.id)}
                            disabled={isSavingUserProfile}
                            className="rounded-2xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[var(--accent-strong)] disabled:cursor-not-allowed disabled:bg-stone-300"
                          >
                            Shrani
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          </section>

          {message ? <MessageBox message={message} className="glass-panel rounded-[1.5rem]" /> : null}
          {pendingAdminOrderRemoval?.step === 1 ? (
            <ConfirmModal
              title="Potrdi odstranitev prijave"
              body={`Ali res želiš odstraniti ${pendingAdminOrderRemoval.userName} iz malice "${pendingAdminOrderRemoval.mealTitle}" za ta dan?`}
              cancelLabel={t.cancel}
              confirmLabel="Da, nadaljuj"
              onCancel={() => setPendingAdminOrderRemoval(null)}
              onConfirm={() =>
                setPendingAdminOrderRemoval((current) =>
                  current ? { ...current, step: 2 } : current
                )
              }
            />
          ) : null}
          {pendingAdminOrderRemoval?.step === 2 ? (
            <ConfirmModal
              title="Res odstranim prijavo?"
              body={`Zadnja potrditev: odstranim ${pendingAdminOrderRemoval.userName} iz malice za ${formatDate(pendingAdminOrderRemoval.date, language)}?`}
              cancelLabel={t.cancel}
              confirmLabel={isSavingOrder ? 'Odstranjujem...' : 'Da, odstrani'}
              isConfirming={isSavingOrder}
              onCancel={() => setPendingAdminOrderRemoval(null)}
              onConfirm={() => void removeAdminOrder(pendingAdminOrderRemoval)}
            />
          ) : null}
          {isConfirmingNewWeek ? (
            <ConfirmModal
              title="Potrdi nov teden"
              body={`To bo ustvarilo nov aktiven teden od ${newWeekStart} do ${addDaysToIsoDate(newWeekStart, 5)}. Trenutni teden se bo skril uporabnikom. Nadaljujem?`}
              cancelLabel={t.cancel}
              confirmLabel={isCreatingNewWeek ? 'Ustvarjam...' : 'Ustvari nov teden'}
              isConfirming={isCreatingNewWeek}
              onCancel={() => setIsConfirmingNewWeek(false)}
              onConfirm={() => {
                void createNewWeek()
              }}
            />
          ) : null}
        </div>
      </main>
    )
  }

  return (
    <main className="page-shell warm-grid min-h-screen px-4 py-6 sm:px-6 lg:px-8">
      <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-col gap-6">
        <section className="glass-panel rounded-[2rem] p-5 sm:p-6 lg:p-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                {getLocalizedText(weeklyOffer.weekLabel, language)}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="mt-3 font-[var(--font-display)] text-3xl font-bold sm:text-4xl">
                  {t.welcome}, {loggedInUser.fullName}
                </h1>
                <LanguageSwitcher language={language} setLanguage={setLanguage} />
              </div>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--muted)] sm:text-base">
                {t.employeeIntro}
              </p>
              <p className="mt-2 text-sm text-[var(--muted)]">
                {t.weekSourceIntro}: {getLocalizedText(weeklyOffer.sourceLabel, language)}
              </p>
              <label className="mt-4 block max-w-sm">
                <span className="mb-2 block text-sm font-medium text-[var(--muted)]">Teden</span>
                <select
                  value={selectedWeekKey}
                  onChange={(event) => {
                    const nextOffer = weeklyOffers.find((offer) => getWeekKey(offer) === event.target.value)
                    if (nextOffer) {
                      switchWeeklyOffer(nextOffer)
                    }
                  }}
                  className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm font-semibold outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                >
                  {weeklyOffers.map((offer) => (
                    <option key={getWeekKey(offer)} value={getWeekKey(offer)}>
                      {formatWeekRange(offer)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="rounded-2xl border border-[var(--line)] bg-white/70 px-4 py-3 text-sm">
                <p className="font-semibold">{loggedInUser.department}</p>
                <p className="text-[var(--muted)]">
                  {now.toLocaleDateString(language === 'uk' ? 'uk-UA' : language === 'en' ? 'en-US' : 'sl-SI')} {' '}
                  {language === 'sl' ? 'ob' : language === 'uk' ? 'Đľ' : 'at'}{' '}
                  {now.toLocaleTimeString('sl-SI', { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
              <button onClick={logout} className="rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm font-semibold transition hover:bg-orange-50">
                {t.logout}
              </button>
            </div>
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-[0.42fr_0.58fr]">
          {shouldChooseMealPeriod ? (
            <section className="glass-panel rounded-[2rem] p-5 sm:p-6 lg:col-span-2">
              <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                Termin naročanja
              </p>
              <h2 className="mt-2 font-[var(--font-display)] text-3xl font-bold">
                Najprej izberi termin malice
              </h2>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted)]">
                Dnevi in ponudba se prikaĹľejo po izbiri termina. Izbira ostane shranjena, zato lahko potem naroÄŤiĹˇ cel teden brez vraÄŤanja na ta korak.
              </p>
              <div className="mt-6 max-w-md">
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-[var(--muted)]">
                    Termin malice
                  </span>
                  <select
                    value=""
                    onChange={(event) => setSelectedMealPeriod(event.target.value as MealPeriod)}
                    className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-base font-semibold outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                  >
                    <option value="" disabled>
                      Izberi dopoldansko ali popoldansko malico
                    </option>
                    {availableMealPeriods.map((period) => (
                      <option key={period} value={period}>
                        {getMealPeriodLabel(period, language)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </section>
          ) : (
          <>
          <aside className="glass-panel self-start rounded-[2rem] p-5 sm:p-6">
            <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
              {t.days}
            </p>
            <div className="mt-4 space-y-3">
              {visibleOfferDays.map((day) => {
                const dayCutoff = getCutoffTimeForDay(day.date, activeMealPeriod, weeklyOffer)
                const locked = isLocked(day.date, dayCutoff, now)
                const dayOrders = getPeriodOrders(orders, day.date, activeMealPeriod).length
                const availableItemsCount = getVisibleItemsForDay(day, activeMealPeriod).length
                const userOrder = loggedInUser ? orders[day.date]?.[loggedInUser.id]?.[activeMealPeriod] : undefined
                const userOrderId = userOrder?.mealItemId
                const chosenItem = userOrderId
                  ? [...day.items, ...weeklyOffer.alwaysAvailable].find(
                      (item) => item.id === userOrderId && item.mealPeriod === activeMealPeriod
                    )
                  : undefined
                const needsAttention = loggedInUser.role === 'employee' && !chosenItem
                const dayCardClass = `w-full rounded-[1.5rem] border px-4 py-4 text-left transition ${
                  activeSelectedDay === day.date
                    ? 'border-orange-300 bg-orange-50'
                    : needsAttention
                      ? 'border-rose-200 bg-rose-50/90 hover:bg-rose-50'
                      : 'border-[var(--line)] bg-white/70 hover:bg-white'
                }`

                return (
                  <div key={day.date} className={dayCardClass}>
                    <button type="button" onClick={() => setSelectedDay(day.date)} className="w-full text-left">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="font-[var(--font-display)] text-lg font-semibold">
                            {getLocalizedText(day.label, language)}
                          </p>
                          <p className="mt-1 text-sm text-[var(--muted)]">{formatDate(day.date, language)}</p>
                        </div>
                        <span className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] ${locked ? 'bg-stone-200 text-stone-700' : 'bg-emerald-100 text-emerald-700'}`}>
                          {locked ? t.locked : t.open}
                        </span>
                      </div>
                      <p className="mt-3 text-sm text-[var(--muted)]">
                        {availableItemsCount} {t.availableMeals}
                      </p>
                      <p className="mt-1 text-sm text-[var(--muted)]">
                        {dayOrders} {t.registrationsForDay}
                      </p>
                    </button>
                    {loggedInUser.role === 'employee' ? (
                      <div className={`mt-4 flex items-center justify-between gap-3 rounded-2xl px-3 py-2 text-sm ${
                        chosenItem ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-100 text-rose-800'
                      }`}>
                        <span className="min-w-0 flex-1 pr-2">
                          {chosenItem
                            ? `${t.selectedForDay} ${getLocalizedText(chosenItem.title, language)}`
                            : t.nothingSelected}
                        </span>
                        {chosenItem && !locked ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation()
                              setPendingOrderRemoval({ date: day.date, period: activeMealPeriod })
                            }}
                            className="shrink-0 rounded-xl border border-emerald-200 bg-white/90 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-800 transition hover:bg-white"
                          >
                            {t.remove}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </aside>

          <div className="space-y-6">
            {employeeMissingOrders.length > 0 ? (
              <section className="rounded-[1.6rem] border border-rose-200 bg-rose-50 p-4 sm:p-5">
                <p className="text-sm font-semibold text-rose-900">{t.missingOrdersReminder}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {employeeMissingOrders.map((entry) => (
                    <button
                      key={`${entry.date}-${entry.period}`}
                      type="button"
                      onClick={() => {
                        setSelectedDay(entry.date)
                        setSelectedMealPeriod(entry.period)
                      }}
                      className="rounded-full border border-rose-200 bg-white px-3 py-1.5 text-sm font-semibold text-rose-800 transition hover:border-rose-400"
                    >
                      {getLocalizedText(entry.label, language)}
                      {departmentMealPeriods.length > 1 ? ` - ${getMealPeriodLabel(entry.period, language)}` : ''}
                      <span className="ml-1.5 text-xs font-medium text-rose-700/80">
                        {t.cutoffAt} {formatCutoffTime(entry.cutoff)}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            <section className="glass-panel rounded-[2rem] p-5 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                    {getLocalizedText(selectedOfferDay.label, language)}
                  </p>
                  <h2 className="mt-2 font-[var(--font-display)] text-3xl font-bold">
                    {formatDate(selectedOfferDay.date, language)}
                  </h2>
                  <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
                    <label className="block w-full sm:max-w-xs">
                      <span className="mb-2 block text-sm font-medium text-[var(--muted)]">
                        Termin naročanja
                      </span>
                      <select
                        value={activeMealPeriod}
                        onChange={(event) => setSelectedMealPeriod(event.target.value as MealPeriod)}
                        className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm font-semibold outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                      >
                        {availableMealPeriods.map((period) => (
                          <option key={period} value={period}>
                            {getMealPeriodLabel(period, language)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm font-semibold text-orange-900">
                      Naročaš: {getMealPeriodLabel(activeMealPeriod, language)}
                    </div>
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--line)] bg-white/70 px-4 py-3 text-sm">
                  <p className="font-semibold">
                    {t.cutoffAt} {formatCutoffTime(selectedDayCutoff)}
                  </p>
                  <p className="text-[var(--muted)]">
                    {isSelectedDayLocked ? t.orderingClosed : t.orderingOpen}
                  </p>
                </div>
              </div>

              <div className="mt-6 grid gap-4">
                {mergedItems.map((item) => {
                  const selected = selectedOrderId === item.id
                  const count = getPeriodOrders(orders, activeSelectedDay, activeMealPeriod).filter(
                    ({ order }) => order.mealItemId === item.id
                  ).length

                  return (
                    <article key={item.id} className={`rounded-[1.6rem] border p-5 transition ${selected ? 'border-orange-300 bg-orange-50' : 'border-[var(--line)] bg-white/75'}`}>
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="max-w-2xl">
                          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                            {t.categoryLabels[item.category]}
                          </p>
                          <h3 className="mt-2 font-[var(--font-display)] text-xl font-semibold">
                            {getLocalizedText(item.title, language)}
                          </h3>
                          {item.description ? (
                            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                              {getLocalizedText(item.description, language)}
                            </p>
                          ) : null}
                          {item.allergens ? (
                            <p className="mt-3 text-sm text-[var(--muted)]">
                              {t.allergens}: {item.allergens}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex flex-col items-start gap-3 sm:items-end">
                          <span className="rounded-full border border-[var(--line)] bg-white px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
                            {count} {t.registrationsForDay}
                          </span>
                          {loggedInUser.role === 'employee' ? (
                            <button
                              onClick={() => {
                                setPendingMeal(item)
                                setPendingMealNote(selected && selectedOrder?.note ? selectedOrder.note : '')
                              }}
                              disabled={isSelectedDayLocked}
                              className="relative z-10 rounded-2xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-stone-300"
                            >
                              {selected ? t.selected : `${t.chooseMealButton} (${getMealPeriodLabel(activeMealPeriod, language)})`}
                            </button>
                          ) : (
                            <button
                              onClick={() => removeMeal(item.id, item.isAlwaysAvailable ? undefined : activeSelectedDay)}
                              className="rounded-2xl border border-[var(--line)] bg-white px-4 py-2.5 text-sm font-semibold transition hover:bg-orange-50"
                            >
                              {t.remove}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>

            {false ? (
              <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
                <div className="printable-order-card glass-panel rounded-[1.5rem] p-4 sm:p-5 xl:col-span-2">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                      <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                        {t.adminOverview}
                      </p>
                      <h3 className="mt-1 font-[var(--font-display)] text-2xl font-bold">Nadzorna plošča prijav</h3>
                      <p className="mt-2 text-sm font-semibold text-[var(--foreground)]">{adminScopeLabel}</p>
                      <p className="mt-1 text-sm text-[var(--muted)]">
                        {formatDate(selectedOfferDay.date, language)}
                      </p>
                    </div>
                    <div className="print-hide rounded-[1.2rem] border border-[var(--line)] bg-white/80 px-4 py-3 text-sm">
                      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                        Rok prijave
                      </p>
                      <p className="mt-1 font-semibold">{formatCutoffTime(selectedDayCutoff)}</p>
                      <p className="mt-1 text-[var(--muted)]">
                        {isSelectedDayLocked ? t.orderingClosed : t.orderingOpen}
                      </p>
                    </div>
                  </div>

                  <div className="print-hide mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-[1.2rem] border border-[var(--line)] bg-white px-4 py-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                        Skupaj prijav
                      </p>
                      <p className="mt-2 font-[var(--font-display)] text-3xl font-semibold">{adminTotalOrders}</p>
                      <p className="mt-1 text-sm text-[var(--muted)]">Za izbran dan in termin</p>
                    </div>
                    <div className="rounded-[1.2rem] border border-[var(--line)] bg-white px-4 py-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                        Brez prijave
                      </p>
                      <p className="mt-2 font-[var(--font-display)] text-3xl font-semibold">{adminPendingOrders}</p>
                      <p className="mt-1 text-sm text-[var(--muted)]">Od {adminEligibleEmployees.length} možnih uporabnikov</p>
                    </div>
                    <div className="rounded-[1.2rem] border border-[var(--line)] bg-white px-4 py-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                        Meniji v ponudbi
                      </p>
                      <p className="mt-2 font-[var(--font-display)] text-3xl font-semibold">{mergedItems.length}</p>
                      <p className="mt-1 text-sm text-[var(--muted)]">Vidne izbire za ta pregled</p>
                    </div>
                    <div className="rounded-[1.2rem] border border-[var(--line)] bg-white px-4 py-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                        Najbolj izbrano
                      </p>
                      <p className="mt-2 line-clamp-2 font-semibold">
                        {adminTopMeal ? getLocalizedText(adminTopMeal.item.title, language) : 'Ni prijav'}
                      </p>
                      <p className="mt-1 text-sm text-[var(--muted)]">
                        {adminTopMeal ? `${adminTopMeal.people.length} prijav` : 'Trenutno brez naročil'}
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 grid gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
                    <div className="print-hide space-y-4">
                      <div className="rounded-[1.2rem] border border-[var(--line)] bg-white/80 p-4">
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                          Oddelki
                        </p>
                        <div className="mt-3 space-y-2">
                          {(['Pisarne', 'Delavnica'] as PrintDepartment[]).map((department) => {
                            const total = adminDepartmentSummary.find((entry) => entry.department === department)?.total ?? 0

                            return (
                              <button
                                key={department}
                                type="button"
                                onClick={() => setPrintDepartment(department)}
                                className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left text-sm font-semibold transition ${
                                  printDepartment === department
                                    ? 'border-orange-300 bg-orange-50 text-orange-900'
                                    : 'border-[var(--line)] bg-white text-[var(--foreground)] hover:bg-orange-50'
                                }`}
                              >
                                <span>{department}</span>
                                <span className="rounded-full bg-white/90 px-2.5 py-1 text-xs">{total}</span>
                              </button>
                            )
                          })}
                        </div>
                        <button
                          type="button"
                          onClick={() => printOrdersCard(printDepartment)}
                          className="mt-4 w-full rounded-2xl bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[var(--accent-strong)]"
                        >
                          Tiskaj izbrani oddelek
                        </button>
                      </div>

                      <div className="rounded-[1.2rem] border border-[var(--line)] bg-white/80 p-4">
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                          Povzetek oddelkov
                        </p>
                        <div className="mt-3 space-y-2">
                          {adminDepartmentSummary.length > 0 ? (
                            adminDepartmentSummary.map(({ department, total }) => (
                              <div key={department} className="flex items-center justify-between rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm">
                                <span className="font-semibold">{department}</span>
                                <span className="rounded-full bg-orange-100 px-2.5 py-1 text-xs font-semibold text-orange-800">
                                  {total}
                                </span>
                              </div>
                            ))
                          ) : (
                            <div className="rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm text-[var(--muted)]">
                              Zaenkrat ni prijav.
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="max-h-[620px] space-y-4 overflow-y-auto pr-1 print:max-h-none print:overflow-visible print:pr-0">
                      {adminByDepartment.length === 0 ? (
                        <div className="rounded-[1.2rem] border border-[var(--line)] bg-white/75 p-5 text-sm text-[var(--muted)]">
                          {t.noOrders}
                        </div>
                      ) : (
                        adminByDepartment.map(([department, meals]) => (
                          <div
                            key={department}
                            className={`rounded-[1.2rem] border border-[var(--line)] bg-white/80 p-4 ${
                              department === printDepartment ? '' : 'print-department-hidden'
                            }`}
                          >
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                              <div>
                                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                                  Oddelek
                                </p>
                                <h4 className="mt-1 font-[var(--font-display)] text-2xl font-semibold">{department}</h4>
                              </div>
                              <div className="rounded-2xl border border-orange-200 bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-900">
                                {meals.reduce((sum, meal) => sum + meal.people.length, 0)} prijav
                              </div>
                            </div>

                            <div className="mt-4 grid gap-3">
                              {meals.map(({ item, people }) => (
                                <div key={`${department}-${item.id}`} className="rounded-[1rem] border border-[var(--line)] bg-white p-4">
                                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                                    <div>
                                      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                                        {t.categoryLabels[item.category]}
                                      </p>
                                      <p className="mt-2 font-[var(--font-display)] text-lg font-semibold">
                                        {getLocalizedText(item.title, language)}
                                      </p>
                                    </div>
                                    <div className="rounded-full border border-[var(--line)] bg-orange-50 px-3 py-1 text-sm font-semibold text-orange-800">
                                      {people.length} prijav
                                    </div>
                                  </div>
                                  <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                                    {people.map(({ user, note }) => (
                                      <div key={user.id} className="rounded-2xl border border-[var(--line)] bg-[var(--accent-soft)] px-3 py-2 text-sm">
                                        <p className="font-semibold">{user.fullName}</p>
                                        <p className="text-[var(--muted)]">{user.username}</p>
                                        {note ? <p className="mt-1 text-xs text-[var(--muted)]">Opomba: {note}</p> : null}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div className="glass-panel rounded-[1.5rem] p-4 sm:p-5">
                  <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                    Novi teden
                  </p>
                  <h3 className="mt-1 font-[var(--font-display)] text-2xl font-bold">Priprava naslednjega tedna</h3>
                  <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                    Ustvari nov aktiven teden. Prejsnji ostane shranjen v arhivu, uporabniki pa bodo videli samo novega.
                  </p>
                  <div className="mt-4 grid gap-3">
                    <label className="block">
                      <span className="mb-2 block text-sm font-medium text-[var(--muted)]">Zacetek tedna</span>
                      <input
                        type="date"
                        value={newWeekStart}
                        onChange={(event) => setNewWeekStart(event.target.value)}
                        className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-2 block text-sm font-medium text-[var(--muted)]">Vir ponudbe</span>
                      <input
                        value={newWeekSource}
                        onChange={(event) => setNewWeekSource(event.target.value)}
                        placeholder="npr. Excel ponudba 6.4.-10.4.2026"
                        className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                      />
                    </label>
                    <label className="flex items-center gap-3 rounded-2xl border border-[var(--line)] bg-white/70 px-4 py-3 text-sm">
                      <input
                        type="checkbox"
                        checked={copyAlwaysAvailableToNewWeek}
                        onChange={(event) => setCopyAlwaysAvailableToNewWeek(event.target.checked)}
                      />
                      <span>Prenesi stalno ponudbo v novi teden</span>
                    </label>
                  </div>
                  <div className="mt-5">
                    <button
                      onClick={() => setIsConfirmingNewWeek(true)}
                      className="rounded-2xl bg-[var(--accent)] px-5 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)]"
                    >
                      Ustvari nov teden
                    </button>
                  </div>
                </div>

                <div className="glass-panel rounded-[1.5rem] p-4 sm:p-5 xl:col-span-2">
                  <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                    {t.manualEntry}
                  </p>
                  <h3 className="mt-1 font-[var(--font-display)] text-2xl font-bold">
                    {t.addMeal} - {getMealPeriodLabel(activeMealPeriod, language)}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{t.addMealHint}</p>
                  <div className="mt-5 rounded-[1rem] border border-[var(--line)] bg-white/70 p-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div>
                        <p className="text-sm font-semibold text-[var(--foreground)]">
                          Uvoz dopoldanske ponudbe iz Excela
                        </p>
                        <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
                          Izberi tedensko predlogo. Uvoz napolni ponedeljek-petek za dopoldansko malico.
                        </p>
                      </div>
                      <label className="inline-flex cursor-pointer items-center justify-center rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm font-semibold transition hover:bg-orange-50">
                        {isImportingWeeklyMenu ? 'Uvažam...' : 'Izberi Excel'}
                        <input
                          type="file"
                          accept=".xlsx"
                          disabled={isImportingWeeklyMenu}
                          onChange={(event) => {
                            void importMorningMenuFromExcel(event.target.files?.[0])
                            event.target.value = ''
                          }}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>
                  <div className="mt-6 overflow-x-auto">
                    <div className="min-w-[860px]">
                      <div
                        className="grid gap-3"
                        style={{
                          gridTemplateColumns: `160px repeat(${weeklyOffer.days.length}, minmax(0, 1fr))`,
                        }}
                      >
                        <div className="rounded-2xl bg-white/60 px-4 py-3 text-sm font-semibold text-[var(--muted)]">
                          {t.category}
                        </div>
                        {weeklyOffer.days.map((day) => (
                          <div
                            key={day.date}
                            className="rounded-2xl bg-white/60 px-4 py-3 text-sm font-semibold"
                          >
                            {getLocalizedText(day.label, language)}
                          </div>
                        ))}

                        {weeklyCategories.map((category) => (
                          <GridRow
                            key={category}
                            categoryLabel={t.categoryLabels[category]}
                            category={category}
                            days={weeklyOffer.days}
                            period={activeMealPeriod}
                            draft={weeklyDraft[activeMealPeriod]}
                            editingCells={editingCells}
                            setEditingCells={setEditingCells}
                            setWeeklyDraft={setWeeklyDraft}
                            onAutoTranslate={autoTranslateWeeklyCell}
                            t={t}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="mt-5 flex justify-end">
                    <button
                      onClick={saveWeeklyOffer}
                      disabled={isSavingOffer}
                      className="relative z-10 rounded-2xl bg-[var(--accent)] px-5 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-stone-300"
                    >
                      {isSavingOffer ? t.addingMeal : t.addToOffer}
                    </button>
                  </div>
                </div>
              </section>
            ) : null}
          </div>
          </>
          )}
        </section>

        {selectedMealPeriod ? (
          <div className="space-y-6">
            {false ? (
              <section className="glass-panel rounded-[1.5rem] p-4 sm:p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                      Termin ponudbe
                    </p>
                    <h3 className="mt-1 font-[var(--font-display)] text-2xl font-bold">
                      Urejaš: {getMealPeriodLabel(activeMealPeriod, language)}
                    </h3>
                    <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
                      Tedenska ponudba, stalna ponudba in admin pregled so vezani na izbran termin.
                    </p>
                  </div>
                  <label className="block w-full sm:max-w-xs">
                    <span className="mb-2 block text-sm font-medium text-[var(--muted)]">
                      Izberi termin za urejanje
                    </span>
                    <select
                      value={activeMealPeriod}
                      onChange={(event) => setSelectedMealPeriod(event.target.value as MealPeriod)}
                      className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm font-semibold outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                    >
                      {availableMealPeriods.map((period) => (
                        <option key={period} value={period}>
                          {getMealPeriodLabel(period, language)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </section>
            ) : null}

            {false ? (
              <section className="glass-panel rounded-[1.5rem] p-4 sm:p-5">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                      Roki prijave
                    </p>
                    <h3 className="mt-1 font-[var(--font-display)] text-2xl font-bold">
                      {getLocalizedText(selectedOfferDay.label, language)} - {getMealPeriodLabel(activeMealPeriod, language)}
                    </h3>
                    <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
                      Splošni rok velja za dneve brez izjeme. Izjema spodaj velja samo za trenutno izbran dan in termin.
                    </p>
                  </div>
                  <div className="rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm font-semibold text-orange-900">
                    Trenutno velja: {formatCutoffTime(selectedDayCutoff)}
                  </div>
                </div>

                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  <label className="block rounded-[1rem] border border-[var(--line)] bg-white/70 p-4">
                    <span className="block text-sm font-semibold text-[var(--foreground)]">
                      Splošni rok za teden
                    </span>
                    <span className="mt-1 block text-sm leading-6 text-[var(--muted)]">
                      Uporabi se za vse dni in termine, ki nimajo svoje izjeme.
                    </span>
                    <input
                      type="time"
                      value={formatCutoffTime(defaultCutoffTime)}
                      onChange={(event) => updateDefaultCutoffTime(event.target.value)}
                      className="mt-3 w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-base font-semibold outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                    />
                  </label>

                  <div className="rounded-[1rem] border border-[var(--line)] bg-white/70 p-4">
                    <label className="block">
                      <span className="block text-sm font-semibold text-[var(--foreground)]">
                        Izjema za izbran dan
                      </span>
                      <span className="mt-1 block text-sm leading-6 text-[var(--muted)]">
                        Nastavi, če želiš ta dan odpreti dlje ali ga zapreti prej.
                      </span>
                      <input
                        type="time"
                        value={formatCutoffTime(selectedDayCutoff)}
                        onChange={(event) => updateSelectedDayCutoffOverride(event.target.value)}
                        className="mt-3 w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-base font-semibold outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
                      />
                    </label>
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
                        {selectedDayCutoffOverride ? 'Ročna izjema' : 'Brez ročne izjeme'}
                      </span>
                      {selectedDayCutoffOverride ? (
                        <button
                          type="button"
                          onClick={removeSelectedDayCutoffOverride}
                          className="rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm font-semibold transition hover:bg-orange-50"
                        >
                          Odstrani izjemo
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex justify-end">
                  <button
                    type="button"
                    onClick={saveCutoffSettings}
                    disabled={isSavingOffer}
                    className="rounded-2xl bg-[var(--accent)] px-5 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] disabled:cursor-not-allowed disabled:bg-stone-300"
                  >
                    {isSavingOffer ? 'Shranjujem...' : 'Shrani roke prijave'}
                  </button>
                </div>
              </section>
            ) : null}

            {false ? (
              <section className="glass-panel rounded-[1.5rem] p-4 sm:p-5">
                <p className="text-sm font-semibold uppercase tracking-[0.22em] text-[var(--accent-strong)]">
                  {t.categoryLabels['stalna ponudba']}
                </p>
                <h3 className="mt-1 font-[var(--font-display)] text-2xl font-bold">
                  {t.manualEntry} - {getMealPeriodLabel(activeMealPeriod, language)}
                  {selectedDayAlwaysAvailableScopeDate
                    ? ` - ${getLocalizedText(selectedOfferDay.label, language)}`
                    : ''}
                </h3>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                  {selectedDayAlwaysAvailableScopeDate
                    ? 'Ločeno upravljanje sobotne stalne ponudbe. Te jedi so prikazane samo za izbrano soboto.'
                    : 'Ločeno upravljanje stalne ponudbe za izbran termin. Te jedi so vedno prikazane uporabnikom znotraj tega termina.'}
                </p>
                <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {alwaysAvailableDraft
                    .filter(
                      (item) =>
                        item.mealPeriod === activeMealPeriod &&
                        (item.serviceDate ?? undefined) === selectedDayAlwaysAvailableScopeDate
                    )
                    .map((item) => (
                    <div key={item.id} className="rounded-[1.1rem] border border-[var(--line)] bg-white/75 p-4">
                      {item.isEditing ? (
                        <div className="space-y-4">
                          <LocalizedFieldsEditor
                            label={t.mealTitle}
                            value={item.title}
                            placeholder={t.mealPlaceholder}
                            t={t}
                            onAutoTranslate={(nextValue) =>
                              autoTranslateAlwaysAvailableField(item.id, 'title', nextValue)
                            }
                            onChange={(fieldLanguage, nextValue) =>
                              updateAlwaysAvailableDraft(item.id, 'title', nextValue, fieldLanguage)
                            }
                          />
                          <LocalizedFieldsEditor
                            label={t.description}
                            value={item.description}
                            placeholder={t.optional}
                            t={t}
                            onAutoTranslate={(nextValue) =>
                              autoTranslateAlwaysAvailableField(item.id, 'description', nextValue)
                            }
                            onChange={(fieldLanguage, nextValue) =>
                              updateAlwaysAvailableDraft(item.id, 'description', nextValue, fieldLanguage)
                            }
                          />
                          <input
                            value={item.allergens}
                            onChange={(event) =>
                              updateAlwaysAvailableDraft(item.id, 'allergens', event.target.value)
                            }
                            placeholder={t.allergens}
                            className="w-full rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                          />
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <LocalizedFieldsPreview label={t.mealTitle} value={item.title} t={t} />
                          {item.description.sl || item.description.en || item.description.uk ? (
                            <LocalizedFieldsPreview label={t.description} value={item.description} t={t} />
                          ) : null}
                          {item.allergens ? (
                            <p className="text-sm text-[var(--muted)]">
                              {t.allergens}: {item.allergens}
                            </p>
                          ) : null}
                        </div>
                      )}

                      <div className="mt-4 flex gap-3">
                        <button
                          onClick={() => setAlwaysAvailableEditing(item.id, !item.isEditing)}
                          className="rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm font-semibold transition hover:bg-orange-50"
                        >
                          {item.isEditing ? t.saveDraft : t.edit}
                        </button>
                        <button
                          onClick={() => removeAlwaysAvailableDraft(item.id)}
                          className="rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm font-semibold transition hover:bg-orange-50"
                        >
                          {t.remove}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-5 flex flex-wrap gap-3">
                  <button
                    onClick={addAlwaysAvailableDraftRow}
                    className="rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm font-semibold transition hover:bg-orange-50"
                  >
                    {t.addMeal}
                  </button>
                  <button
                    onClick={saveAlwaysAvailable}
                    disabled={isSavingOffer}
                    className="rounded-2xl bg-[var(--accent)] px-5 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] disabled:cursor-not-allowed disabled:bg-stone-300"
                  >
                    {isSavingOffer ? t.addingMeal : t.addToOffer}
                  </button>
                </div>
              </section>
            ) : null}
          </div>
        ) : null}

        {message ? <MessageBox message={message} className="glass-panel rounded-[1.5rem]" /> : null}
        {pendingMeal ? (
          <ConfirmModal
            title={t.chooseMealTitle}
            body={`${t.chooseMealText} ${getLocalizedText(pendingMeal.title, language)}`}
            noteLabel={pendingMeal.isAlwaysAvailable ? 'Opomba' : undefined}
            notePlaceholder={pendingMeal.isAlwaysAvailable ? 'npr. brez paradiĹľnika' : undefined}
            noteValue={pendingMealNote}
            onNoteChange={setPendingMealNote}
            cancelLabel={t.cancel}
            confirmLabel={isSavingOrder ? 'Shranjujem...' : t.confirm}
            onCancel={() => {
              if (isSavingOrder) return
              setPendingMeal(null)
              setPendingMealNote('')
            }}
            onConfirm={() => void placeOrder(pendingMeal.id)}
            isConfirming={isSavingOrder}
          />
        ) : null}
        {pendingOrderRemoval ? (
          <ConfirmModal
            title={removeMealModal[language].title}
            body={removeMealModal[language].body}
            cancelLabel={t.cancel}
            confirmLabel={t.confirm}
            onCancel={() => setPendingOrderRemoval(null)}
            onConfirm={() => {
              void removeOrder(pendingOrderRemoval.date, pendingOrderRemoval.period)
              setPendingOrderRemoval(null)
            }}
          />
        ) : null}
        {pendingAdminOrderRemoval?.step === 1 ? (
          <ConfirmModal
            title="Potrdi odstranitev prijave"
            body={`Ali res želiš odstraniti ${pendingAdminOrderRemoval.userName} iz malice "${pendingAdminOrderRemoval.mealTitle}" za ta dan?`}
            cancelLabel={t.cancel}
            confirmLabel="Da, nadaljuj"
            onCancel={() => setPendingAdminOrderRemoval(null)}
            onConfirm={() =>
              setPendingAdminOrderRemoval((current) =>
                current ? { ...current, step: 2 } : current
              )
            }
          />
        ) : null}
        {pendingAdminOrderRemoval?.step === 2 ? (
          <ConfirmModal
            title="Res odstranim prijavo?"
            body={`Zadnja potrditev: odstranim ${pendingAdminOrderRemoval.userName} iz malice za ${formatDate(pendingAdminOrderRemoval.date, language)}?`}
            cancelLabel={t.cancel}
            confirmLabel={isSavingOrder ? 'Odstranjujem...' : 'Da, odstrani'}
            isConfirming={isSavingOrder}
            onCancel={() => setPendingAdminOrderRemoval(null)}
            onConfirm={() => void removeAdminOrder(pendingAdminOrderRemoval)}
          />
        ) : null}
        {isConfirmingNewWeek ? (
          <ConfirmModal
            title="Potrdi nov teden"
              body={`To bo ustvarilo nov aktiven teden od ${newWeekStart} do ${addDaysToIsoDate(newWeekStart, 5)}. Trenutni teden se bo skril uporabnikom. Nadaljujem?`}
            cancelLabel={t.cancel}
              confirmLabel={isCreatingNewWeek ? 'Ustvarjam...' : 'Ustvari nov teden'}
              isConfirming={isCreatingNewWeek}
            onCancel={() => setIsConfirmingNewWeek(false)}
            onConfirm={() => {
              void createNewWeek()
            }}
          />
        ) : null}
      </div>
    </main>
  )
}

function LanguageSwitcher({
  language,
  setLanguage,
}: {
  language: Language
  setLanguage: (language: Language) => void
}) {
  const t = translations[language]

  return (
    <label className="flex items-center gap-2 rounded-2xl border border-[var(--line)] bg-white/80 px-3 py-2 text-sm">
      <span className="text-[var(--muted)]">{t.languageLabel}</span>
      <select
        value={language}
        onChange={(event) => setLanguage(event.target.value as Language)}
        className="bg-transparent outline-none"
      >
        <option value="sl">{t.languages.sl}</option>
        <option value="en">{t.languages.en}</option>
        <option value="uk">{t.languages.uk}</option>
        <option value="bs">{t.languages.bs}</option>
      </select>
    </label>
  )
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
  onEnter,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  type?: 'text' | 'password'
  onEnter?: () => void
}) {
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && onEnter) {
      event.preventDefault()
      onEnter()
    }
  }

  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-[var(--muted)]">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        type={type}
        className="w-full rounded-2xl border border-[var(--line)] bg-white px-4 py-3 outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
      />
    </label>
  )
}

function GridRow({
  categoryLabel,
  category,
  period,
  days,
  draft,
  editingCells,
  setEditingCells,
  setWeeklyDraft,
  onAutoTranslate,
  t,
}: {
  categoryLabel: string
  category: MenuCategory
  period: MealPeriod
  days: WeeklyOffer['days']
  draft: WeeklyDraft
  editingCells: Record<string, boolean>
  setEditingCells: Dispatch<SetStateAction<Record<string, boolean>>>
  setWeeklyDraft: Dispatch<SetStateAction<WeeklyDraftByPeriod>>
  onAutoTranslate: (period: MealPeriod, date: string, category: MenuCategory, value: string) => void | Promise<void>
  t: (typeof translations)[Language]
}) {
  return (
    <>
      <div className="rounded-2xl bg-white/70 px-4 py-4 text-sm font-semibold">
        {categoryLabel}
      </div>
      {days.map((day) => {
        const cellKey = `${period}:${day.date}:${category}`
        const value = draft[day.date]?.[category] ?? emptyLocalizedText()
        const isEditing = editingCells[cellKey] ?? !value.sl

        return (
          <div key={cellKey} className="flex min-w-0 flex-col rounded-2xl border border-[var(--line)] bg-white/75 p-3">
            {isEditing ? (
              <LocalizedFieldsEditor
                label={categoryLabel}
                value={value}
                placeholder={t.mealPlaceholder}
                t={t}
                onAutoTranslate={(nextValue) =>
                  onAutoTranslate(period, day.date, category, nextValue)
                }
                onChange={(fieldLanguage, nextValue) => {
                  setEditingCells((current) => ({
                    ...current,
                    [cellKey]: true,
                  }))
                  setWeeklyDraft((current) => ({
                    ...current,
                    [period]: {
                      ...current[period],
                      [day.date]: {
                        ...(current[period]?.[day.date] ?? {}),
                        [category]:
                          fieldLanguage === 'sl'
                            ? localizedDraftFromSlovenian(nextValue)
                            : {
                                ...(current[period]?.[day.date]?.[category] ?? emptyLocalizedText()),
                                [fieldLanguage]: nextValue,
                              },
                      } as Record<MenuCategory, WeeklyDraftCell>,
                    },
                  }))
                }}
              />
            ) : (
              <LocalizedFieldsPreview label={categoryLabel} value={value} t={t} />
            )}

            <div className="mt-3 flex justify-end border-t border-[var(--line)] pt-3">
              {isEditing ? (
                <button
                  onClick={() =>
                    setEditingCells((current) => ({
                      ...current,
                      [cellKey]: false,
                    }))
                  }
                  className="rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm font-semibold transition hover:bg-orange-50"
                >
                  {t.saveDraft}
                </button>
              ) : (
                <button
                  onClick={() =>
                    setEditingCells((current) => ({
                      ...current,
                      [cellKey]: true,
                    }))
                  }
                  className="rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm font-semibold transition hover:bg-orange-50"
                >
                  {t.edit}
                </button>
              )}
            </div>
          </div>
        )
      })}
    </>
  )
}

function LocalizedFieldsEditor({
  label,
  value,
  placeholder,
  t,
  onAutoTranslate,
  onChange,
}: {
  label: string
  value: LocalizedText
  placeholder: string
  t: (typeof translations)[Language]
  onAutoTranslate?: (value: string) => void | Promise<void>
  onChange: (language: Language, value: string) => void
}) {
  const translationLanguages: Language[] = ['en', 'uk', 'bs']

  return (
    <div className="min-w-0 space-y-3">
      <p className="text-sm font-semibold text-[var(--foreground)]">{label}</p>
      <label className="block">
        <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
          {t.languages.sl}
        </span>
        <textarea
          value={value.sl}
          onChange={(event) => onChange('sl', event.target.value)}
          onBlur={(event) => {
            if (onAutoTranslate) {
              void onAutoTranslate(event.target.value)
            }
          }}
          rows={4}
          className="min-h-[96px] w-full resize-y rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm leading-6 outline-none focus:border-[var(--accent)]"
          placeholder={placeholder}
        />
      </label>
      <details className="rounded-xl border border-[var(--line)] bg-[var(--accent-soft)]/40 px-3 py-3">
        <summary className="cursor-pointer text-sm font-semibold text-[var(--foreground)]">
          Tuji jeziki
        </summary>
        <div className="mt-3 grid gap-3">
          {translationLanguages.map((language) => (
            <label key={language} className="block">
              <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                {t.languages[language]}
              </span>
              <textarea
                value={value[language]}
                onChange={(event) => onChange(language, event.target.value)}
                rows={2}
                className="min-h-[72px] w-full resize-y rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-sm leading-6 outline-none focus:border-[var(--accent)]"
                placeholder={placeholder}
              />
            </label>
          ))}
        </div>
      </details>
    </div>
  )
}

function LocalizedFieldsPreview({
  label,
  value,
  t,
}: {
  label: string
  value: LocalizedText
  t: (typeof translations)[Language]
}) {
  const translationLanguages: Language[] = ['en', 'uk', 'bs']
  const hasTranslations = translationLanguages.some((language) => value[language])

  return (
    <div className="min-h-[112px] min-w-0 space-y-3">
      <p className="text-sm font-semibold text-[var(--foreground)]">{label}</p>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
          {t.languages.sl}
        </p>
        <p className="mt-1 break-words text-sm leading-6">{value.sl || '-'}</p>
      </div>
      {hasTranslations ? (
        <details className="rounded-xl border border-[var(--line)] bg-[var(--accent-soft)]/35 px-3 py-3">
          <summary className="cursor-pointer text-sm font-semibold text-[var(--foreground)]">
            Prikaži prevode
          </summary>
          <div className="mt-3 space-y-3">
            {translationLanguages.map((language) =>
              value[language] ? (
                <div key={language}>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent-strong)]">
                    {t.languages[language]}
                  </p>
                  <p className="mt-1 break-words text-sm leading-6">{value[language]}</p>
                </div>
              ) : null
            )}
          </div>
        </details>
      ) : null}
    </div>
  )
}

function MessageBox({ message, className }: { message: string; className: string }) {
  return (
    <section className={`${className} border border-[var(--line)] px-5 py-4 text-sm text-[var(--foreground)]`}>
      {message}
    </section>
  )
}

function ConfirmModal({
  title,
  body,
  noteLabel,
  notePlaceholder,
  noteValue,
  onNoteChange,
  cancelLabel,
  confirmLabel,
  isConfirming = false,
  onCancel,
  onConfirm,
}: {
  title: string
  body: string
  noteLabel?: string
  notePlaceholder?: string
  noteValue?: string
  onNoteChange?: (value: string) => void
  cancelLabel: string
  confirmLabel: string
  isConfirming?: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/35 px-4">
      <div className="glass-panel w-full max-w-md rounded-[2rem] p-6">
        <h3 className="font-[var(--font-display)] text-2xl font-bold">{title}</h3>
        <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{body}</p>
        {noteLabel && onNoteChange ? (
          <label className="mt-4 block">
            <span className="mb-2 block text-sm font-medium text-[var(--muted)]">{noteLabel}</span>
            <textarea
              value={noteValue ?? ''}
              onChange={(event) => onNoteChange(event.target.value)}
              rows={3}
              placeholder={notePlaceholder}
              className="w-full resize-y rounded-2xl border border-[var(--line)] bg-white px-4 py-3 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-orange-100"
            />
          </label>
        ) : null}
        <div className="mt-6 flex gap-3">
          <button
            onClick={onCancel}
            disabled={isConfirming}
            className="flex-1 rounded-2xl border border-[var(--line)] bg-white px-4 py-3 font-semibold disabled:cursor-not-allowed"
          >
            {cancelLabel}
          </button>
          <button
            onClick={onConfirm}
            disabled={isConfirming}
            className="flex-1 rounded-2xl bg-[var(--accent)] px-4 py-3 font-semibold text-white disabled:cursor-wait disabled:bg-[var(--accent-strong)]"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
