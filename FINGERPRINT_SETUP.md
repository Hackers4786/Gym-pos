# Fingerprint attendance integration

The POS accepts signed, verified match events from a trusted local scanner adapter. A scanner-specific SDK adapter is required to enroll and identify fingerprints. The POS and bridge do not capture fingerprints or store biometric templates. A browser alone cannot identify gym members from an arbitrary USB fingerprint reader.

## Setup

1. Obtain the scanner model and its vendor SDK. Enroll consenting members on the scanner using their POS **Member #** as the device identity. Provide a manual check-in option for members who do not consent or cannot use the scanner. Follow applicable privacy and retention requirements.
2. Set `GYM_FINGERPRINT_GYM_ID` on the POS server to the Gym ID shown in Settings. Generate a unique random `GYM_FINGERPRINT_SECRET` of at least 32 characters and securely set the same value on the trusted bridge computer. Keep it out of Git and browser code.
3. For Supabase, run `supabase/migrations/004_fingerprint_checkin.sql` after 003. Set `SUPABASE_SERVICE_ROLE_KEY` on the server only. This key is privileged and must never use a `NEXT_PUBLIC_` name or be sent to the scanner computer.
4. Set `GYM_FINGERPRINT_URL` on the bridge computer to the POS URL ending in `/api/fingerprint/check-in`. Use HTTPS for remote connections. Local HTTP is allowed only for localhost.
5. Configure the vendor SDK adapter to emit one JSON line per successful biometric match, for example `{"result":"matched","member_code":1025}`. Pipe its output into `node scripts/fingerprint-bridge.mjs`. The adapter must emit only after the scanner verifies a match. The bridge signs each event and submits it to the POS.
6. Check Attendance in the POS after a real scan. A member already checked in is not checked in twice. Use the existing Check out action before their next visit.

The bridge is transport only. The exact SDK adapter depends on the scanner model and is not included. Test with the actual hardware before relying on it. A manually typed member number is not proof of a biometric match. The server validates signatures, event age and gym membership and deduplicates events.
