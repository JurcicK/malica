# Malica App

Next.js app za narocanje malic z uporabniskim pogledom, admin pregledom in vecjezicnim prikazom.

## Lokalni razvoj

Zazeni development server:

```bash
npm run dev -- --hostname 0.0.0.0 --port 3000
```

Odpri `http://localhost:3000` ali omrezni IP racunalnika.

## Okoljske spremenljivke

Skopiraj `.env.example` v `.env.local` in nastavi vrednosti.

Pomembne spremenljivke:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `MYMEMORY_EMAIL`
- `ALLOWED_DEV_ORIGINS`
- `SUPABASE_ALLOW_INSECURE_TLS`

## Prevodi jedi

App za samodejni prevod novih jedi uporablja brezplacni MyMemory API.

- Admin vnese slovenski naziv ali opis.
- Ko admin zapusti slovensko polje, app samodejno pripravi `sl`, `en` in `uk` osnutek.
- Admin lahko angleski in ukrajinski prevod pred shranjevanjem rocno popravi.
- Ce API ni dosegljiv, app pade nazaj na lokalni fallback prevod.

Za vecjo brezplacno kvoto v MyMemory nastavi `MYMEMORY_EMAIL`.

Ce zelis lokalno testirati prek telefona na istem Wi-Fi, lahko v `.env.local` nastavis se:

```env
ALLOWED_DEV_ORIGINS=http://192.168.2.142:3000
```

## Vercel deployment

V Vercelu nastavi:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `MYMEMORY_EMAIL`

Na Vercelu ne nastavljaj `SUPABASE_ALLOW_INSECURE_TLS`, ker je ta lokalni workaround samo za razvojno okolje.

## SMS opomniki za neprijavljene

Vsak delovni dan ob 9.30 app poišče zaposlene, ki še nimajo dopoldanske malice, in jim pošlje SMS prek starega Android telefona z aplikacijo [SMS Gateway for Android](https://github.com/capcom6/android-sms-gateway) (način Cloud Server).

1. V Supabase SQL editorju zaženi `supabase/add_sms_reminders.sql` (doda stolpec `users.phone` in tabelo `sms_reminder_log`).
2. V tabeli `users` vpiši telefonske številke v obliki `+38641123456`.
3. Na Vercelu nastavi:
   - `CRON_SECRET` (poljubno dolgo naključno geslo)
   - `SMS_GATEWAY_USERNAME`, `SMS_GATEWAY_PASSWORD` (iz aplikacije na telefonu, razdelek Cloud Server)
   - `SMS_TEST_PHONE` (tvoja številka za test)
   - `REMINDER_MODE` = `dry-run`, `test` ali `live`
4. Ročni preizkus (ob katerikoli uri doda `force=1`):

```bash
curl -H "Authorization: Bearer $CRON_SECRET" "https://<domena>/api/reminders?force=1"            # samo seznam
curl -H "Authorization: Bearer $CRON_SECRET" "https://<domena>/api/reminders?force=1&mode=test"  # SMS samo na SMS_TEST_PHONE
```

5. Ko test deluje, nastavi `REMINDER_MODE=live` in v Supabase vključi urnik (zakomentiran del na koncu SQL datoteke).

Prisotnost iz Codeksa še ni povezana (`lib/presence.ts`), zato zdaj seznam vsebuje vse aktivne zaposlene brez prijave. Isti dan nihče ne dobi dveh SMS-ov.
