# Private backup pilot

More → Account is optional. Signing in enables automatic backup of progress, settings and saved levels, skins, loops and songs. Uncommitted editor changes are not part of a save. Guest play and file export still work offline. No leaderboard, uploads to the catalog or content license is involved.

Players do not register an app. Start in **Account → Sign in with GitHub**, or choose **Continue without backup**. GitHub asks for permission; declining returns to the game. The destination is the player's own private `com.royashbrook.dash` repository. With creation permission and no repository selected, the game requests it from `POST /user/repos`. If it already exists, select just that repo on GitHub. The game accepts an eligible existing repo without changing its description or touching other files.

Each device checks the owner's numeric ID and the dedicated private repository. It remembers the repo ID locally for up to a year, even after sign-out. With that marker present a renamed, deleted or substituted repo stops sync. A fresh browser or one with cookies cleared cannot recognize a former repo by ID. It checks the current grant and treats a different existing save as a restore decision, not permission to overwrite it.

Use [repository creation (write)](https://github.blog/changelog/2026-10-13-github-app-improvements-for-least-privilege-and-management/) and contents read/write, not administration or a classic OAuth repo scope. The server refuses blanket grants and selections containing unrelated repositories. Verify that GitHub's consent UI allows zero selected repos for automatic creation. If it doesn't, never pick an unrelated repo to get past it. A player who already has the private Dash repo can select it; guest play remains available.

The server checks the one pilot user on login and the one installation, repository ID, owner and visibility on file operations. It writes only `cube-dash.cdb` on the default branch. Git keeps the previous commits. This is not encryption against the repository owner, its collaborators, or a subsequent visibility change. Do not make the repo public. The player may export their save without GitHub at any time.

The client checks for changes every 30 seconds while connected, and at visibility changes. An app force-quit or offline device may not have uploaded its last change. Acknowledgement from GitHub is required to say it is backed up. The next session checks again. If the remote does not match the revision known to the device, pause for review. Restore replaces the device; it does not merge two games. Export local work first if needed. Signing out stops cloud saves and keeps both copies.

## Operator checklist

1. Register one GitHub App for the game. Use the game origin plus `/api/backup/callback` for OAuth and `/api/backup/installed` for the installation setup URL. Leave OAuth during installation off so the setup URL receives the installation return. Enable expiring user tokens; leave webhooks, device flow, account email, administration and organization permissions off. Keep the pilot private and allowlisted. Do not install it against an existing repo for the test. Use secure input for the client secret; no credentials or callback queries in logs or issues.
2. Store `PILOT_CLIENT_SECRET` and a separate random 32-byte `PILOT_SESSION_KEY` (64 hex digits) as service secrets. Configure `PILOT_CLIENT_ID`, `PILOT_USER_ID`, `PILOT_APP_SLUG`, and the exact HTTPS `PILOT_ORIGIN`. Missing configuration or a different host disables the API. No database, operator-supplied repo ID or server-side session record.
3. Run `npm run prepare`, then `node tests/backup-runtime.mjs` with the locked development dependencies. This runs the callback and cookie round-trip in local workerd with simulated GitHub endpoints. The unit tests also cover expiry and delayed refresh. Before enabling the pilot, review and check real GitHub consent, the OAuth return in an installed iOS PWA, private destination, two distinct browser sessions, conflict, logout and revocation.

## Session limits

The service handles OAuth and sees the backup contents in transit. GitHub stores the cloud copy. Do not log or cache credentials, cookies, callback queries or save bodies. The device holds an AES-GCM encrypted Secure HttpOnly session cookie for at most 30 days, bound to the origin, app, pilot user and a separate per-login marker. A refresh replaces only the encrypted cookie. Sign-out removes the login marker and credentials on that device, so a delayed refresh cannot sign it back in. Refresh races or losing the response can require a new sign-in.

This does not remotely invalidate a previously copied pair of cookies. Revoke the app on GitHub to withdraw access, or rotate the session key to invalidate all sessions. Do not widen the pilot before reviewing these limits.
