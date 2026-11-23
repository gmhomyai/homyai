# Karaoke account prototype — local only

This is a separate experimental account service backed by the XAMPP MariaDB server, with its own `homyai_karaoke_accounts` database and no shared PalPanel accounts. Self-registration always creates `member`; an `admin` role exists in the schema but there is no promotion interface or default administrator account. Passwords are salted and hashed with Node's scrypt. Sessions are in memory and expire after 8 hours or a restart.

**Not production-ready and not connected to Karaoke Player.** It binds only to `127.0.0.1`; the existing server on port 8787 remains independently accessible and unprotected. Do not expose this prototype or the Karaoke server to the Internet. Secure HTTPS, durable sessions, account recovery, stronger brute-force protections, audit, proper database privileges, and protection for the existing API and secret files are still required.

The repository also contains a **staged** local-network integration in `player-access.mjs` and `karaoke-player/server.mjs`. Once that player server is restarted with the new code, it requires a separate player session at `/account`; membership records are shared with this prototype, but sessions are not. Protected player files use an explicit allowlist, and the YouTube-key and restart endpoints require the admin role. The running old server is unchanged until restarted; check the actual running process before claiming protection. This experimental gate still uses HTTP and is not safe to expose to the Internet. Mobile devices must sign in separately. No administrator promotion UI exists yet.

Personal playlists use `playlist-schema.sql` in the same separate Karaoke database. Each query checks ownership. The public-to-members top-20 list uses aggregate play-selection counts maintained by the player server, not individual listening histories. Apply the migration before starting the player with playlist support.

## Setup on the local development machine
1. Start XAMPP MariaDB. Review `schema.sql` and apply it only to the intended server: `C:\xampp\mysql\bin\mysql.exe -u root < schema.sql` (run from a shell that supports input redirection), or import via phpMyAdmin. It creates a separate database and table; it does not alter PalPanel.
2. In this directory run `npm install`, then `npm test` and `npm start`.
3. Open exactly `http://127.0.0.1:8788/` on this computer. `localhost` is not the configured same-origin address.

For local XAMPP development only, the service defaults to `root` with an empty password on `127.0.0.1`. Override `KARAOKE_DB_HOST`, `KARAOKE_DB_PORT`, `KARAOKE_DB_USER`, `KARAOKE_DB_PASSWORD`, `KARAOKE_DB_NAME`, and optionally `KARAOKE_AUTH_PORT` with environment variables. Do not commit credentials or put them in command history. Before production, create a separate restricted MariaDB account and remove root/empty-password assumptions.

If a user forgets their password, an operator with access to this Windows machine can run `powershell -ExecutionPolicy Bypass -File .\reset-password.ps1 -Username USERNAME` from this directory. The prompts hide input and require confirmation; no public self-service recovery is provided. Existing sessions are not automatically revoked by a password reset; restart the relevant server or log out those sessions to invalidate them.
