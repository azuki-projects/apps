# Zuki Letters

An animated, shareable letter app with optional passcode protection.

## Features
- Create letters with title, recipient, sender, message, and envelope theme
- Optional passcode protection (bcrypt-hashed on the server)
- Shareable `/L/:id` URLs with crawler-friendly Open Graph metadata
- Animated envelope-opening experience
- Per-device local history of letters created on that browser
- PostgreSQL persistence for cross-device sharing
- Responsive mobile-friendly UI

## Run locally
Requires Node.js 20+ and PostgreSQL.

```bash
npm install
cp .env.example .env
# Set DATABASE_URL in .env
npm start
```

Open http://localhost:3000

## Deploy to Render
Use Render's **New → Web Service** flow with this repository and set the service root directory to `zuki-letters`. For a database-backed deployment, create a PostgreSQL database in Singapore and set `DATABASE_URL` to its internal connection string. The Blueprint file is included in this folder for reference; Render Blueprints normally require the Blueprint file at the repository root.

## Notes
- Local history is stored in browser localStorage; it is not a user account or cloud dashboard.
- Anyone with an unprotected share URL can read that letter.
- Passcodes are not stored in plaintext.
- `DATABASE_URL` is required in production.
