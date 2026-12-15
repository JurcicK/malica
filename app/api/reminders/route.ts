import { NextResponse } from 'next/server'
import { getSupabaseServerClient } from '../../../lib/supabase-server'
import { getPresentUsernames } from '../../../lib/presence'
import { isSmsGatewayConfigured, sendSms } from '../../../lib/sms-gateway'
import type { CutoffOverrides, MealPeriod } from '../../../lib/mock-data'

// Dnevni SMS opomnik za tiste, ki se niso prijavljeni na dopoldansko malico.
//
// Nacini (REMINDER_MODE na Vercelu ali ?mode= v klicu):
// - dry-run (privzeto): nic ne poslje, samo vrne seznam, komu bi poslal.
// - test: poslje en SMS na SMS_TEST_PHONE s povzetkom, nikomur drugemu.
// - live: poslje SMS vsem na seznamu. Deluje samo, ce je REMINDER_MODE=live.

type ReminderMode = 'dry-run' | 'test' | 'live'

const timeZone = 'Europe/Ljubljana'
const mealPeriod: MealPeriod = 'morning'

function getLjubljanaNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date())
      .map((part) => [part.type, part.value])
  )

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  }
}

function normalizeDepartmentName(department: string | null | undefined) {
  const normalized = (department ?? '').trim().toLowerCase()
  if (normalized === 'delavnica') return 'Delavnica'
  if (normalized === 'pisarne' || normalized === 'pisarna') return 'Pisarne'
  return normalized || 'Ostalo'
}

function getCutoffMinutes(
  date: string,
  offer: { cutoff_hour: number; cutoff_minute: number | null; cutoff_overrides: CutoffOverrides | null }
) {
  const override = offer.cutoff_overrides?.[date]?.[mealPeriod]
  if (override) return override.hour * 60 + override.minute

  // Enako kot v app/page.tsx: sobota se zaklene ob 9:00.
  if (new Date(`${date}T12:00:00`).getDay() === 6) return 9 * 60

  return offer.cutoff_hour * 60 + (offer.cutoff_minute ?? 0)
}

function formatMinutes(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

function resolveMode(request: Request): ReminderMode {
  const envMode = process.env.REMINDER_MODE
  const requested = new URL(request.url).searchParams.get('mode') ?? envMode

  if (requested === 'live') {
    return envMode === 'live' ? 'live' : 'dry-run'
  }

  return requested === 'test' ? 'test' : 'dry-run'
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET

  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  }

  try {
    const url = new URL(request.url)
    const mode = resolveMode(request)
    const force = url.searchParams.get('force') === '1'
    const now = getLjubljanaNow()
    const serviceDate = url.searchParams.get('date') ?? now.date

    // Urnik klice ob 7:30 in 8:30 UTC; poslji samo, ko je v Ljubljani 9:xx.
    if (!force && Math.floor(now.minutes / 60) !== 9) {
      return NextResponse.json({ ok: true, skipped: 'Ni 9h po ljubljanskem casu.', mode })
    }

    const supabase = getSupabaseServerClient()

    const { data: offer, error: offerError } = await supabase
      .from('weekly_offers')
      .select('id,cutoff_hour,cutoff_minute,cutoff_overrides')
      .eq('is_active', true)
      .lte('starts_on', serviceDate)
      .gte('ends_on', serviceDate)
      .maybeSingle()

    if (offerError) throw offerError
    if (!offer) {
      return NextResponse.json({ ok: true, skipped: 'Za ta dan ni aktivne ponudbe.', mode, serviceDate })
    }

    const cutoffMinutes = getCutoffMinutes(serviceDate, offer)
    if (!force && serviceDate === now.date && now.minutes >= cutoffMinutes) {
      return NextResponse.json({ ok: true, skipped: 'Rok prijave je ze potekel.', mode, serviceDate })
    }

    const isSaturday = new Date(`${serviceDate}T12:00:00`).getDay() === 6
    let itemsQuery = supabase
      .from('meal_items')
      .select('id', { count: 'exact', head: true })
      .eq('offer_id', offer.id)
      .eq('meal_period', mealPeriod)

    itemsQuery = isSaturday
      ? itemsQuery.eq('service_date', serviceDate)
      : itemsQuery.or(`service_date.eq.${serviceDate},and(is_always_available.eq.true,service_date.is.null)`)

    const [{ count: itemCount, error: itemsError }, { data: users, error: usersError }, { data: orders, error: ordersError }, { data: alreadySent, error: logError }] =
      await Promise.all([
        itemsQuery,
        supabase
          .from('users')
          .select('id,username,full_name,department,phone')
          .eq('active', true)
          .eq('role', 'employee'),
        supabase
          .from('orders')
          .select('user_id,meal_period')
          .eq('service_date', serviceDate),
        supabase
          .from('sms_reminder_log')
          .select('user_id')
          .eq('service_date', serviceDate)
          .eq('meal_period', mealPeriod)
          .eq('status', 'sent'),
      ])

    if (itemsError) throw itemsError
    if (usersError) throw usersError
    if (ordersError) throw ordersError
    if (logError) throw logError

    if (!itemCount) {
      return NextResponse.json({ ok: true, skipped: 'Za ta dan ni malic v ponudbi.', mode, serviceDate })
    }

    const orderedUserIds = new Set(
      (orders ?? [])
        .filter((order) => (order.meal_period ?? 'morning') === mealPeriod)
        .map((order) => order.user_id)
    )
    const alreadySentUserIds = new Set((alreadySent ?? []).map((entry) => entry.user_id))
    const presentUsernames = await getPresentUsernames(serviceDate)

    const missing = (users ?? [])
      .filter((user) => !isSaturday || normalizeDepartmentName(user.department) === 'Delavnica')
      .filter((user) => !orderedUserIds.has(user.id))
      .filter((user) => !presentUsernames || presentUsernames.has(user.username))
      .map((user) => ({
        id: user.id,
        username: user.username,
        name: user.full_name || user.username,
        department: normalizeDepartmentName(user.department),
        phone: (user.phone as string | null)?.replace(/\s+/g, '') || null,
        alreadyReminded: alreadySentUserIds.has(user.id),
      }))

    const smsText = `Malica: za danes se nisi prijavljen. Prijava je odprta do ${formatMinutes(cutoffMinutes)}.`
    const summary = {
      ok: true,
      mode,
      serviceDate,
      cutoff: formatMinutes(cutoffMinutes),
      presenceSource: presentUsernames ? 'codeks' : 'ni povezano (vsi aktivni zaposleni)',
      smsText,
      missingCount: missing.length,
      withoutPhone: missing.filter((user) => !user.phone).map((user) => user.name),
      recipients: missing
        .filter((user) => user.phone && !user.alreadyReminded)
        .map(({ name, department, phone }) => ({ name, department, phone })),
    }

    if (mode === 'dry-run') {
      return NextResponse.json(summary)
    }

    if (!isSmsGatewayConfigured()) {
      return NextResponse.json({ ...summary, error: 'SMS gateway ni nastavljen.' }, { status: 500 })
    }

    if (mode === 'test') {
      const testPhone = process.env.SMS_TEST_PHONE
      if (!testPhone) {
        return NextResponse.json({ ...summary, error: 'Manjka SMS_TEST_PHONE.' }, { status: 500 })
      }

      const names = missing.map((user) => user.name).join(', ') || 'nihce'
      await sendSms(
        testPhone,
        `[TEST] ${smsText}\nPoslal bi ${summary.recipients.length} osebam. Brez prijave: ${names}`.slice(0, 600)
      )
      return NextResponse.json({ ...summary, testSentTo: testPhone })
    }

    const results: Array<{ name: string; status: 'sent' | 'failed'; error?: string }> = []

    for (const user of missing) {
      if (!user.phone || user.alreadyReminded) continue

      let status: 'sent' | 'failed' = 'sent'
      let errorText: string | null = null

      try {
        await sendSms(user.phone, smsText)
      } catch (error) {
        status = 'failed'
        errorText = error instanceof Error ? error.message : String(error)
      }

      await supabase.from('sms_reminder_log').upsert(
        {
          service_date: serviceDate,
          user_id: user.id,
          meal_period: mealPeriod,
          phone: user.phone,
          status,
          error: errorText,
        },
        { onConflict: 'service_date,user_id,meal_period' }
      )

      results.push({ name: user.name, status, ...(errorText ? { error: errorText } : {}) })
    }

    return NextResponse.json({ ...summary, results })
  } catch (error) {
    console.error('SMS reminder failed.', error)
    return NextResponse.json({ error: 'Opomnik ni uspel.' }, { status: 500 })
  }
}
