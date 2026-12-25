# SaaS Supabase setup

## Apply the database changes

For a fresh Supabase project, open **SQL Editor**, paste [SAAS_INITIAL_SETUP.sql](./SAAS_INITIAL_SETUP.sql), and run it once. It contains the five migrations below in order.

If the base schema already exists, run only the missing migration files in Supabase SQL Editor:

1. `migrations/001_init.sql`
2. `migrations/002_undo_reminder.sql`
3. `migrations/003_recurring_enrollment.sql`
4. `migrations/004_fingerprint_checkin.sql` (only if the fingerprint integration is configured)
5. `migrations/005_saas_platform.sql`

If migrations 001–004 are already installed, run only `005_saas_platform.sql`.

## Promote the platform owner

Create/sign in to the account that will be the platform super admin, then run this statement after replacing the email with that account's exact email:

```sql
update public.user_profiles
set role = 'super_admin'
where lower(email) = lower('YOUR-ADMIN-EMAIL@example.com');
```

Only two roles exist: `super_admin` and `gym_owner`. A gym owner cannot change their own role through the app.

## Set plan prices

The plan limits are seeded by migration 005. Prices are intentionally `NULL` until the owner chooses them. Before taking subscriptions, set the real monthly PKR prices in SQL Editor, for example:

```sql
update public.subscription_plans
set monthly_price_pkr = 1000
where slug = 'starter';
```

Replace `1000` with the chosen price, then repeat for `growth` and `business`.

## Environment variables

Set these in the SaaS Next.js server environment and local `.env.local` for development:

```env
GYM_BACKEND=supabase
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_OR_ANON_KEY
```

The publishable/anon key is intended for the app when Row Level Security is enabled. Never place the `service_role` key in a `NEXT_PUBLIC_*` variable or in an Electron renderer. A server-only service role key is needed only for the existing fingerprint endpoint.

## Current billing behavior

- New self-signups create an owner, gym, selected plan, and a `pending_payment` subscription.
- A super admin can add a gym for an existing owner account and can manually verify payment in `/admin`.
- Activating a subscription sets a four-day grace window after its paid-through date. Database policies and the app lock gym operations after that window; the owner can still sign in to `/billing`.
- The payment gateway and its webhook are not selected yet, so payment activation is currently manual. Automated WhatsApp/email expiry notices also need a messaging provider and scheduled job.
- The plan's cloud storage quota is stored, and the admin screen displays usage, but current MongoDB backup uploads do not yet report bytes to `gym_usage`. Do not sell storage enforcement as active until that metering is connected.
- `max_branches` is recorded as a plan limit. The existing POS data model still treats one gym as one workspace; multi-branch operations need a separate implementation before Business is sold for that feature.
