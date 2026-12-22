# Pulse Gym Workspace

## Windows desktop installer

Run `npm run build:installer` on Windows to build the self-extracting setup app. The build host needs the Windows .NET Framework 4.x C# compiler. The generated `Pulse-Gym-POS-Setup-1.0.0.exe` is saved in `release/`. The app bundles Electron and the production Next.js server, so the customer does not need to install Node.js or run a terminal command; the setup launcher uses the Windows .NET Framework and PowerShell included with supported Windows versions.

The first launch asks for the gym name, owner email and password. Local data is stored under `%LOCALAPPDATA%\Hackershub\Gym POS\data`, and the WhatsApp linked-device session is stored under `%LOCALAPPDATA%\Hackershub\Gym POS\whatsapp`. Chrome or Microsoft Edge must be installed for the current WhatsApp Web worker. Uninstalling the app keeps this data folder so the owner can reinstall without losing records. Make a separate backup before moving the POS to another laptop. The installer is unsigned, so Windows may show its standard unknown-publisher warning until the company code-signing certificate is added.

For deployment instructions, see [Deploy on Render](./DEPLOY_RENDER.md).

For scanner integration, see [Fingerprint attendance setup](./FINGERPRINT_SETUP.md). A compatible device and vendor SDK adapter are required.

A single-owner gym operations application built with Next.js App Router, React, TypeScript and Tailwind CSS. It supports a custom Node.js backend with SQLite, or the optional Supabase Auth and PostgreSQL integration. The UI includes a responsive dashboard, member directory, plans, billing cycles, payments and receipts, attendance, expenses, reports and manual WhatsApp reminders.

## Custom backend setup

The custom backend is the default when Supabase credentials are absent. It stores records in a persistent SQLite file and provides owner authentication, server-side validation, owner-scoped queries, audit records, and transactional billing operations.

Use Node.js 24 and run the following from the project directory.

    npm install
    Copy-Item .env.example .env.local
    npm run owner:create
    npm run dev

The owner creation command prompts for an email, gym name and a hidden password of at least 12 characters. Sign in at http://localhost:3000/login. There is no public signup. The owner command and the app must use the same database path. By default this is .data/gym.sqlite. If you set GYM_DATA_PATH in .env.local, also set it in the shell when running the owner command, since the CLI does not load Next.js environment files.

Set GYM_BACKEND=local to select the custom backend explicitly. Set GYM_BACKEND=supabase to use the Supabase setup below. Without a selection, configured Supabase credentials take precedence.

The local database is intended for a single persistent server. Keep the database outside publicly served directories, restrict filesystem access, back it up using SQLite-aware tooling, and use HTTPS for production. Production session cookies require HTTPS. Ephemeral serverless filesystems and multiple independent instances are unsuitable for this backend. SQLite data is not encrypted by the application.

## Requirements

- Node.js 22.16+ (Node 24 recommended)
- npm
- A Supabase project with permission to run SQL and manage Auth users

## Install and run

From this directory:

    npm install
    cp .env.example .env.local
    npm run dev

On PowerShell use Copy-Item .env.example .env.local. Open http://localhost:3000. The app displays a configuration notice until Supabase is connected.

## Connect Supabase (optional)

1. Create a Supabase project. In Authentication settings disable public sign-ups. Keep email/password sign-in enabled.
2. In the SQL editor run supabase/migrations/001_init.sql, 002_undo_reminder.sql and 003_recurring_enrollment.sql in order on a fresh project. For an existing installation, run only the migrations not yet applied.
3. In Authentication → Users, create the owner account with a strong password using the dashboard. Confirm the email in the dashboard if required. Copy the user's UUID.
4. Run the following SQL after replacing the placeholders. Execute both inserts together in the SQL editor.

       with new_gym as (
         insert into public.gyms(owner_id, name)
         values ('OWNER_AUTH_UUID', 'Your Gym Name') returning id
       )
       insert into public.gym_settings(gym_id, currency, timezone)
       select id, 'PKR', 'Asia/Karachi' from new_gym;

5. Copy the project URL and publishable key (or legacy anon key) into .env.local.

       NEXT_PUBLIC_SUPABASE_URL=https://PROJECT.supabase.co
       NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY

6. Restart the development server and sign in with the provisioned owner. Never put a secret or service-role key in a NEXT_PUBLIC variable. This application does not need one.

## Operating the workspace

### Memberships and recurring payments

Add a member and choose an existing plan or a custom plan in the same form. Set the start date, discount and whether billing repeats. Renewal cycles appear in Payments three days before their start date. Monthly cycles retain the original day where possible and use the last day of shorter months. The Payments page offers cash collection, verified online payment and a manual WhatsApp reminder once per day for opted-in members. Payments can be partial. Recording the full balance removes the cycle from the outstanding list. Stop renewal from the member row to prevent future cycles from being generated. Existing cycles remain in the history.

Schedules are synchronized when workspace data is loaded. An open Payments page refreshes periodically. Existing memberships created before recurring enrollment was added can be set up through Assign or renew.

### Optional WhatsApp Web QR connection

The WhatsApp Reminders page includes a QR-linked device panel and a manual message composer. This integration uses the unofficial whatsapp-web.js library. WhatsApp warns that unofficial clients can lead to account restrictions. Use an account you own and review the risk before linking.

On the server, install Edge or Chrome. The app detects common Windows and Linux paths. Set GYM_BROWSER_PATH to the browser executable if needed. Start the app on a persistent single server, sign in as the owner, open WhatsApp Reminders, acknowledge the warning and select Connect WhatsApp with QR. On the phone, open WhatsApp → Linked devices → Link a device and scan the displayed code.

The session is stored in .data/whatsapp by default. GYM_WHATSAPP_DATA_PATH can point to another private persistent directory. Restrict access to it because it contains linked-device credentials. The server restores saved links and retries after browser interruptions. Log out WhatsApp removes the local link. WhatsApp can revoke a linked device or require a new QR scan. The message composer stays visible while disconnected and sending resumes when connected.

The QR browser runs in a separate local worker so Next.js development reloads do not close it. The worker listens only on 127.0.0.1 and uses a private key in the WhatsApp data directory. It defaults to port 38642 and stores an alternate port in worker.port if another service occupies the default. Set GYM_WHATSAPP_WORKER_PORT to choose a fixed free port. Run npm run whatsapp:stop to stop the worker while preserving the linked session. The worker writes sanitized lifecycle errors to worker.log in its private data directory.

Owners can send messages from the composer or enable automatic fee reminders for the current browser tab. Automatic reminders require an unpaid cycle and consent, exclude demo numbers, and run while the reminders page is open. Custom messages require an opted-in member and confirmation that the member agreed to the message. The outbox displays available status updates. A failed or unknown attempt must be checked in WhatsApp before clearing it for another try. The original click-to-chat workflow remains available.

Create a plan, add a member, then use the member row's Assign or renew action to create a billing cycle. A cycle snapshots its price and discount. Its end date is inclusive and calculated from the plan duration. Cycles for a member cannot overlap. Record full or partial payments against a cycle in Payments. The database locks the cycle while recording a payment, enforces the outstanding balance and accepts an idempotency key for retries. A unique reference is enforced when supplied.

Member deletion archives the member to preserve financial and attendance history. An active membership covers today's date in the gym's configured time zone. A member with only past cycles is expired. Members without a current or past cycle are pending.

WhatsApp numbers must include the international country code. Opt-in is required. The owner opens the click-to-chat link, reviews and sends the message in WhatsApp, then selects Confirm sent. Opening a link does not record a send or delivery. The app cannot verify delivery. Use Undo in reminder history to correct an accidental confirmation. A confirmed reminder is limited to one per billing cycle. Paying the balance removes the cycle from the eligible list. Seeded demo phone numbers are fictional and cannot receive messages.

Reports use inclusive date ranges. Revenue is based on payment dates and expenses on expense dates. Net profit is revenue minus expenses for the selected period. Member status reports show current status for members registered in the selected range. Excel exports use SpreadsheetML .xls. Print / PDF uses the browser print dialog.

## Security

All workspace pages and mutations verify the Supabase user and gym ownership on the server. Row Level Security scopes records to the gym owner. Composite foreign keys prevent cross-gym references. Payment, membership assignment and reminder confirmation use restricted database functions. Audit triggers record mutations without copying member details. Supabase Auth cookies are refreshed by the Next.js proxy. Use HTTPS in production and configure the Supabase Auth site URL and allowed redirect URLs for your deployment.

The schema includes gym_id for future tenant expansion. The current application chooses one owned gym and has no tenant switcher, public registration or staff roles. For large deployments, replace the current paginated full-data loading with server-side aggregation and per-module pagination.

## Commands

    npm run typecheck
    npm test
    npm run build
    npm start

For production, set the environment variables in your hosting provider before building and starting. Apply the migration and provision the owner before enabling access. Back up the database and monitor authentication and audit logs.

## Project structure

    app/
      (workspace)/[section]/   Protected workspace routes and loading states
      login/                   Owner sign-in
      globals.css              Responsive design system and print styles
      layout.tsx               Root layout
    components/
      shell.tsx                Navigation and account menu
      dashboard.tsx            Dashboard panels
      revenue-chart.tsx        Revenue chart
      workspace-view.tsx       Module tables and interactions
      editor.tsx               Validated forms and member profile
      reports.tsx              Date filters and exports
      ui.tsx                   Shared interface components
    lib/
      actions.ts               Server mutations and validation
      data.ts                  Owner checks and database reads
      domain.ts                Calculations and reminder eligibility
      types.ts                 Shared types
      supabase/server.ts       Server client
    proxy.ts                   Auth cookie refresh
    supabase/migrations/       Database schema and security
    tests/                     Domain tests

## Testing checklist

- [ ] An unauthenticated request to /dashboard redirects to /login.
- [ ] An unassigned user cannot access a gym. Public sign-up is disabled.
- [ ] Create plans with month and custom-day durations.
- [ ] Add, edit, search, filter and archive a member. Inspect profile history.
- [ ] Assign a cycle with a discount, then renew it without overlapping dates.
- [ ] Record partial and final payments. Verify balances, receipt and dashboard totals.
- [ ] Repeat the same payment request and verify it is counted once.
- [ ] Try an excessive payment or duplicate transaction reference.
- [ ] Opt in a member with an international number. Open WhatsApp, manually send, and mark as sent. Verify duplicate and opt-out suppression.
- [ ] Check in, reject a duplicate check-in, then check out.
- [ ] Add, edit and delete an expense. Verify monthly profit.
- [ ] Filter reports, export to Excel and print to PDF.
- [ ] Test a second owner against cross-gym reads and writes.
- [ ] Verify mobile navigation, keyboard focus and narrow-screen tables.

