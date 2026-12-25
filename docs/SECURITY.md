# Security

How SceneAi protects accounts, the site and the people on it, what to do when something goes wrong, and what has not been checked. For setting it up on a server see [GOING_ONLINE.md](GOING_ONLINE.md).

## The second sign-in step

Whoever can open **Admin** can suspend people, read reports, change prices and give refunds. A password alone, or a Telegram account alone, doesn't open it.

- **Who:** everyone who is an admin or a moderator. It can't be skipped, and there is no switch that turns it off, in development either.
- **What:** a code of six digits from an authenticator app (Google Authenticator, Microsoft Authenticator, Aegis, 1Password and others), which changes every 30 seconds. The code never comes by SMS or email.
- **When:** the first time staff tools are used in a browser, and again 12 hours later. Everything a fan can do works without it.
- **Backup codes:** ten, each works once, shown once. For a lost or broken phone.

**How it is enforced.** `AuthGuard` runs on every request. For someone on the team whose browser hasn't given a code in the last 12 hours, it hands the rest of the app the role `USER`. So every check there is, `@Roles` or inside a service, treats them as a fan until they give a code, whichever way they signed in; a new staff route can't forget it. Staff routes answer `403 second_step_needed`.

**How it is kept.** The key is encrypted (AES-256-GCM, with a key derived from `JWT_REFRESH_SECRET`); backup codes are stored only as keyed hashes. Every code counts once, also when two requests arrive at the same moment. Eight wrong codes in 15 minutes, or 40 in a day, and it stops accepting any for a while; the owner of the account gets an email.

| Situation | What to do |
|---|---|
| New phone, the old one still works | Admin → Second step → Move to a new phone |
| Lost phone, backup codes at hand | Give a backup code instead, then move to a new phone |
| A moderator lost both | An admin makes them a fan and then a moderator again (Admin → Users); they set it up anew |
| An admin lost both | On the server: `./sceneai second-step-reset THEIR-EMAIL`. It also signs them out everywhere |
| `JWT_REFRESH_SECRET` was changed | Everyone is signed out, and second steps can't be read any more: reset each one on the server. Keep the secret when you move |

## Accounts

| Protection | How |
|---|---|
| Passwords | argon2id; at least 10 characters with a letter and a number; 8 tries per address and 20 per network in a few minutes |
| Sessions | `httpOnly`, `SameSite=Lax` cookies; 15-minute access, renewed with a token that works once. A renewal token used twice ends the whole sign-in. Changing the password or email, "sign out everywhere" and suspension end access at once, also access that was renewed a moment before |
| Requests from other sites | Every change needs the `X-Requested-With` header, which another site can't send |
| Links in emails | Stored as hashes, work once, expire. A new password closes all others that are still open, and any pending change of email address |
| Is this address registered? | Sign-up, "forgot password" and email changes answer the same either way |
| Signing up with somebody else's address | The link confirms the sign-up it was sent for, with that sign-up's password and names. Whoever used the address first gets nothing |

**An account somebody took.** If a thief who knows the password moves an account to their own email address, the old address gets an email with a link that works for **7 days**. It brings the address back, signs everyone out, makes the known password useless, removes a Telegram or second step connected since then, and emails a link for a new password. After 7 days, or if another confirmed account has the address by then, the owner has to help by hand.

## Content and files

- **Other people's things.** Every route that takes an id checks who owns it. `test/strangers.test.ts` walks all of them from the app's own list of routes, so a new route is tested without anyone remembering to.
- **Penalty shootouts.** What a player has hidden is never sent to anyone before it is answered. A visitor without an account goes on with a random key in an `httpOnly` cookie that is sent to that one shootout only and stored here as a hash.
- **Uploads.** Pictures are decoded, limited in size and saved anew, which removes hidden data such as the place a photo was taken. Sound and voice recordings go through FFmpeg with a fixed list of formats and no network access. Files are reached by signed links that expire.
- **Videos creators add.** Accounts only, within the plan's size, length and storage. A file is read by what is in it, not by its name: only four formats, by FFmpeg with a fixed list of readers and no network, with time limits; playlists that point elsewhere are refused. Fans only ever get the copy made here. YouTube links are taken apart to the video's id: the server only asks YouTube's own fixed addresses, and shows pictures from there alone.
- **Typed text in drawings.** Memes and animations are SVG that pages show directly. Everything a fan types is escaped; `hostile-text.test.ts` tries to break out of every template and scene.
- **Scripts in pages.** A strict Content Security Policy with a new key for every page: scripts that aren't ours don't run.
- **Database.** All SQL takes its values as parameters.
- **Addresses fans can send.** The server only calls the ones in push subscriptions; only the real push services of the browsers are allowed, and redirects aren't followed.
- **Payments.** Nothing is credited because a browser or a message says so: the signature is checked, then the payment service is asked, and status, amount and currency must match.
- **Moderators** can't suspend an admin or another moderator, and can't handle a report about themselves. Nobody can suspend themselves.

## The server

- Only the front door (ports 80 and 443) can be reached from outside. The app's containers run without administrator rights and can't gain any.
- Secrets are made on the server by `./sceneai setup`, never shown and never in the code. The site refuses to start in production with one of the example secrets from this repository, or with the same secret in two places.
- Keep `.env.production` somewhere safe outside the server. Without it a backup can't bring everything back.
- `docker-compose.yml` in the main folder is for development on your own computer. Its database and storage listen on that computer only.

## Known weaknesses in other people's packages

The `Security` check on GitHub compares every package with the public list of known weaknesses: each day, and whenever packages change. It fails when something that runs on the site has any, or when a tool has a serious one; GitHub then emails whoever owns the repository. By hand:

```bash
pnpm audit
```

If a package that we use only through another has no fixed release there yet, `overrides` in `pnpm-workspace.yaml` asks for the fixed version. Remove an entry once the package itself asks for it. GitHub pauses scheduled checks in a public repository after 60 days without a change; it emails first, and one click under **Actions** turns them on again.

## If something happens

1. **Somebody has a password they shouldn't:** Admin → Users → suspend; that signs them out everywhere. For an admin account also `./sceneai second-step-reset THEIR-EMAIL`.
2. **A key of an outside service leaked:** make a new one there and delete the old one, then `./sceneai set NAME` and `./sceneai start`.
3. **The server itself may be compromised:** set up a new one with new keys and restore a backup from before ([moving](GOING_ONLINE.md#moving-to-a-new-server-or-losing-the-old-one)). Changing `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` signs everyone out.
4. Admin → Audit shows what staff did and when, and second steps set up, reset and refused.

## Not checked

- Nobody outside the project has tested it. Have a specialist do so before the site handles real payments or many people.
- It has run with stand-ins for Telegram, payments, email and storage, never with the real ones.
- Attacks with a flood of visitors need protection in front of the server (for example Cloudflare); the limits in the app don't replace it.
- The authenticator codes were tested against the published test values and by reading the QR code with an independent reader, not with each app on a real phone.
