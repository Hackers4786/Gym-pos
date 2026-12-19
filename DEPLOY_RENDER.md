# Deploy on Render

## Free setup with Supabase

Render Free does not support persistent disks. Use Supabase Free for the database and owner login. Render's local files, including WhatsApp linked-device sessions, can disappear on restart or redeploy. Use the manual click-to-chat option if the link is lost. Free services may also sleep, so automatic reminders are not reliable while the service is asleep. Chromium can exceed the Free instance's memory limit.

1. Create a Free project at [Supabase](https://supabase.com/dashboard). Disable public sign-ups in Authentication settings and keep email/password sign-in enabled.
2. Run the three files in `supabase/migrations` in numerical order in the SQL Editor. Create and confirm the owner in Authentication → Users, then use the UUID and SQL in the README's **Connect Supabase** section to create the gym and settings.
3. In Render create a Free Web Service with Docker, branch `main`, and an empty root directory if the Dockerfile is at the repository root. Add the environment variables below using your project's URL and publishable key. Do not use a secret or service-role key.

   ```text
   GYM_BACKEND=supabase
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
   ```

4. Deploy or redeploy after setting these variables so the Docker build receives the public values. Render supplies `PORT`; no disk or shell command is needed for this setup.
5. Set the Supabase Auth Site URL to the deployed HTTPS Render URL. Sign in with the owner account created in Supabase.

Render Free and Supabase Free have usage limits. Supabase may pause an inactive project. Keep backups of important gym records.

## Persistent disk setup

This deployment uses the local SQLite backend and a Chromium browser for the optional WhatsApp Web link. The Docker image contains Chromium. WhatsApp Web integration is unofficial and may lead to account restrictions.

## Create the service

1. In the Render Dashboard select **New → Web Service** and connect this GitHub repository.
2. Select the **main** branch and **Docker** runtime. Leave the root directory blank if the project files are at the repository root.
3. Choose a paid compute plan and add a persistent disk under **Advanced**. Set the mount path to `/var/data`. Choose a size appropriate for the database and Chromium profile. Review the price before deploying.
4. Deploy. The Dockerfile sets `GYM_BACKEND=local`, `GYM_DATA_PATH=/var/data/gym.sqlite`, `GYM_WHATSAPP_DATA_PATH=/var/data/whatsapp` and `GYM_BROWSER_PATH=/usr/bin/chromium`. Render supplies the HTTP port through `PORT`.
5. After the first successful deploy, open the service's **Shell**. Run `gosu node npm run owner:create` and enter your owner email, gym name and a strong password of at least 12 characters. Sign in at the service URL.
6. If using WhatsApp, open **WhatsApp Reminders** and link the account using the QR code. Review the unofficial integration warning first.

The disk is required to retain the SQLite database and WhatsApp credentials across deploys. A disk is available on paid services and limits the service to one instance. Keep it private and maintain backups. Do not upload your local `.data`, browser session or environment files to GitHub. A new deployment starts with an empty database unless you securely migrate your data. Link WhatsApp again on Render if needed.

For optional Supabase use, set `GYM_BACKEND=supabase`, `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in Render's environment before building. Apply the SQL migrations in order and provision the owner in Supabase as described in README.md. The WhatsApp disk is still required for saved links.

Render documentation

- [Web services](https://render.com/docs/web-services)
- [Docker](https://render.com/docs/docker)
- [Persistent disks](https://render.com/docs/disks)
- [Shell access](https://render.com/docs/ssh)
