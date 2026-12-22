  # Pulse Gym backup API
  
  This service is deployed separately from the Windows app. It receives compressed SQLite snapshots over HTTPS and stores them in MongoDB Atlas GridFS. The MongoDB connection string stays in the hosted service environment and is never included in the Electron installer.
  
  ## Deploy on Render
  
  Create a Node web service from this repository with the service root directory set to `backup-api`.
  
  - Build command: `npm ci`
  - Start command: `npm start`
  - Set `MONGODB_URI` to the Atlas connection string in Render's environment settings.
  - Optionally set `BACKUP_DB_NAME` to a database name. The default is `pulse_gym_backup`.
  - Set `NODE_VERSION` to a supported Node 24 release, at least `24.24.0`.
  
  Keep `MONGODB_URI` in the service's secret environment settings. Do not put it in the Git repository, the Windows installer, or the POS settings screen. Configure the Atlas network access list for the backup service's outbound network and use a database user limited to this backup database.
  
  After deployment, copy the service's HTTPS address into **Settings → Cloud backup** in the Windows POS. Choose **Create backup account** on the first laptop. Later installs can use the same backup email and password to restore the latest backup before making a new local owner account.
  
  The service retains the newest 30 backups per gym. The POS keeps the working database on the laptop and creates an upload after local database activity, plus a periodic backup. It needs internet access to upload. The UI shows the latest successful backup time.
  
  The API exposes `GET /health`, `POST /v1/auth/register`, `POST /v1/auth/login`, `POST /v1/backups`, and `GET /v1/backups/latest`. Login and backup calls are rate limited by source address. Access tokens are random and only their SHA-256 hashes are stored in MongoDB. The desktop app stores its access token encrypted with Windows secure storage.
