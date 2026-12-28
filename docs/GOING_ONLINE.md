# Going online

How to put SceneAi on the internet on your own server, with your own domain. You copy a few commands and answer questions; you don't need to know servers. Set aside an afternoon, most of it for opening accounts.

One script, `./sceneai`, does the work: it asks for your domain and keys, builds everything, sets up the database, gets the HTTPS certificate, starts the site, tests every key, backs up every night, and updates to new versions.

**Not proven yet:** the script is rehearsed from start to finish on every change (see [What has been tested](#what-has-been-tested)), but with stand-ins for the outside services, and not yet on a rented server with a real domain. `./sceneai check` is there to find what is wrong with a key before your fans do.

## 1. What you need

| | What for | Where |
|---|---|---|
| **A server** | Runs everything. Ubuntu 24.04, 4 processors, 8 GB memory, 80 GB disk, a public IPv4 address | Any hosting company |
| **A domain** | The address of the site, for example `sceneai.et` | Any domain seller |
| **AI text** | Writes the scripts and jokes, reads posts for abuse | [Claude](https://console.anthropic.com), [OpenAI](https://platform.openai.com), or a service with the same API as OpenAI |
| **Football data** | Real fixtures and tables; the site refuses to run on made-up ones | [API-Football](https://www.api-football.com) covers the Ethiopian and English Premier Leagues. SceneAi asks it about 580 times a day, and up to about 1,200 on a full match day (every two minutes while a league is playing). Its free plan allows 100, so take a paid plan. [football-data.org](https://www.football-data.org) has a free plan, but only the English league |
| **Email** | Sign-up links. Without it nobody can join | [Resend](https://resend.com): add your domain there and create the DNS records it shows |
| **File storage** | Videos and pictures | [Cloudflare R2](https://www.cloudflare.com/developer-platform/products/r2/), Amazon S3, or another S3-compatible service. Create **two private buckets**: one for media, one for backups |

**Worth having: a Telegram bot** (free). Fans then join with one tap, without an email or a password, and get their news in Telegram. How to make one is [below](#joining-with-telegram); you can add it on the first day or later.

These can wait: natural voices (Azure Speech, in every language but Afaan Oromo; until then a robot voice), richer pictures (OpenAI; until then simple drawings), and payments (Chapa, Stripe). SceneAi's animations need no key.

In our measurements a machine of this size made about 120 one-minute videos an hour when it did nothing else, and one processor served about 400 active fans ([details](SCALING.md)). When it gets too small, first move to a bigger one.

## 2. Point the domain at the server

In your domain's DNS settings, add one record:

| Type | Name | Value |
|---|---|---|
| A | `@` (or, for `app.sceneai.et`, `app`) | the server's IPv4 address |

- Don't add an AAAA (IPv6) record: visitors using it would all look like one person to the sign-in limits.
- With Cloudflare DNS, choose **DNS only** (the grey cloud) for this record, for the same reason.

In your hosting company's firewall, let in ports **22** (you), **80** and **443** (the site).

## 3. Prepare the server

Sign in to the server (`ssh root@YOUR-SERVER-ADDRESS`). Install Docker by following steps 1 and 2 of "Install using the apt repository" on [docs.docker.com](https://docs.docker.com/engine/install/ubuntu/#install-using-the-repository). Then:

```bash
apt-get install -y git curl
```

```bash
git clone https://github.com/birukbiazen-maker/Rivalry-Studio.git sceneai
```

```bash
cd sceneai
```

If you don't sign in as `root`, put `sudo` in front of every `./sceneai` command below.

## 4. Answer the questions

```bash
./sceneai setup
```

It asks for your domain, your email address and the keys from step 1. Keys are not shown while you paste them. You can run it again at any time; Enter keeps an answer.

Your answers are in `.env.production`. **Keep a copy in a password manager.** It holds every key, so don't mail it or put it in a chat. With it, moving to a new server takes minutes.

## 5. Start

```bash
./sceneai start
```

The first time takes 5 to 15 minutes. It ends with `SceneAi is online` and your address. If something is missing it stops and says what; correct it and run it again.

## 6. Test the keys

```bash
./sceneai check
```

It asks every service one small real question (well under a cent in total, and nothing is charged through Chapa or Stripe) and explains what is wrong:

```
 OK   AI text           The model answered in English and Amharic (3.1 s).
 OK   File storage      Saved, read back in parts, and deleted a test file. The bucket is private.
FAIL  Email             Resend refused to send from SceneAi <no-reply@sceneai.et>: mail provider 403: The sceneai.et domain is not verified. ...
```

`FAIL` must be fixed; `NOTE` is something to know. To correct a key, then put it to use:

```bash
./sceneai set RESEND_API_KEY
```

```bash
./sceneai start
```

If you use OpenAI for pictures, also run `./sceneai check --paid` once. It makes one real picture, which is the only way to see whether OpenAI still wants to verify your organisation.

## 7. Become the admin

Sign up on your site like any fan, with your email address, and open the link in the email. (If you joined with Telegram, first add your address in Settings → Email.) Then:

```bash
./sceneai admin YOUR-EMAIL
```

Reload the site: **Admin** is in the menu. It asks you to set up a second step first: install an authenticator app on your phone (Google Authenticator or any other), scan the picture, and type the six digits it shows. From then on, Admin asks for new digits every 12 hours, so a stolen password alone never opens it. Keep the ten backup codes on paper; one of them helps if the phone is lost. Moderators and other admins do the same on their own phones.

In Admin you change prices and credits, handle reports, and make others moderators or admins.

Now find out how good your AI's scripts are. It writes 60 test scripts, and a second AI scores them; the results are in **Admin → Scripts**. This uses your AI key and stops at about $10. Add `--limit 10` for a cheaper first look. [SCRIPT_CHECK.md](SCRIPT_CHECK.md) explains the page and how to compare models.

```bash
./sceneai script-check
```

## 8. Before you tell people

- Make a video on your phone, in Amharic, without signing in; then sign up from it, publish it, and open its link on another phone.
- Have a native speaker read the Amharic texts and a lawyer the terms ([open points](RELEASE_READINESS.md)).
- Set limits for what the AI may cost: a monthly limit in your AI service's own settings, and here how many visitors a day may make a video before signing up (200 unless you change it):

```bash
./sceneai set GUEST_VIDEOS_PER_DAY
```

- Turn on alerts. SceneAi then emails you when something is wrong (videos failing, the disk filling up, a missed backup, too much spent on AI) and again when it is solved. It starts by sending you a test:

```bash
./sceneai monitoring
```

- A server that is off can't send email. Use a free uptime service (for example UptimeRobot) to watch `https://YOUR-DOMAIN/api/health/ready` as well.

## Joining with Telegram

"Continue with Telegram" on the sign-up page, and messages such as "Sara answered you: your turn" in Telegram, need a bot of your own. It is free and takes a few minutes:

1. In Telegram, open [@BotFather](https://t.me/BotFather), send `/newbot`, and choose a name (fans see it) and a username ending in `bot`. Use an account you will keep: whoever has it owns the bot.
2. Open @BotFather's app (the button in its chat), choose your bot, then **Login Widget**. Under **Allowed URLs** add both of these, with your own domain:
   - `https://YOUR-DOMAIN`
   - `https://YOUR-DOMAIN/api/auth/telegram/callback`
3. Note the **Client ID** and **Client Secret** on that page, and the bot's **API token** on the bot's own page. Keep them as secret as a password.
4. Run `./sceneai setup` again, press Enter until it asks about Telegram, and answer yes. It asks for the three. Then:

```bash
./sceneai start
```

```bash
./sceneai check telegram
```

5. Open your site on your phone, tap **Continue with Telegram** and join. That is the only real test of the two addresses in step 2.

Good to know:

- Fans who join this way have no email address or password unless they add one. **Once fans have joined, don't turn Telegram off and don't change to another bot without care:** turning it off shuts them out, and a new bot can't write to anyone until they press Start in its chat.
- Fans choose whether they want messages, and turn them off in Settings → Telegram. The bot only sends; it doesn't read or answer what people write to it.
- Telegram allows about 30 messages a second. SceneAi sends at most 20, so after a big match the last fans get theirs a little later.

## Taking payments

**Chapa** (Birr): in the Chapa dashboard, set the webhook to `https://YOUR-DOMAIN/api/billing/webhooks/chapa` and choose a secret hash. Then give both to SceneAi:

```bash
./sceneai set CHAPA_SECRET_KEY
```

```bash
./sceneai set CHAPA_WEBHOOK_SECRET
```

```bash
./sceneai start
```

**Stripe** (dollars): the same with `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, and the webhook `https://YOUR-DOMAIN/api/billing/webhooks/stripe`. Stripe does not accept businesses in every country.

Start with the test keys and buy a plan yourself. `./sceneai check` says whether a key is a test key or a live one.

## Every day

| Command | |
|---|---|
| `./sceneai status` | What is running, the newest backup, free disk space |
| `./sceneai logs worker` | The last messages of one part (`api`, `worker`, `web`, `proxy`, `backup`) |
| `./sceneai stop` | Stops the site. Nothing is deleted; `start` brings it back |
| `./sceneai second-step-reset EMAIL` | An admin lost their phone and the backup codes: they set up the second step anew ([more](SECURITY.md)) |
| `./sceneai monitoring` | Turns on alerts by email and a dashboard ([more](MONITORING.md)), and prints how to open it; `monitoring off` stops both |

After the server restarts, the site comes back by itself.

### New versions

```bash
./sceneai update
```

It backs up, fetches the newest version, builds it while the old one keeps running, and switches over. Nobody sees an error; a visitor at that moment waits a few seconds. If the backup or the build fails, the old version simply stays; run `update` again once the cause is fixed. If the new version misbehaves:

```bash
./sceneai rollback
```

That brings back the program from before the update; what people did on the site since then is kept.

### Backups

The database is saved every night at 4 in the morning (Addis Ababa), kept on the server for two weeks and in your backup bucket for 30 days. `./sceneai backup` makes one now, `./sceneai backups` lists them, and `./sceneai save-backup NAME` puts one in the current folder to download. Videos and pictures are in the media bucket: turn on versioning there if your storage service offers it.

To put the site back to a backup:

```bash
./sceneai restore NAME
```

It never writes over the database in use: it restores into a new one, switches, and keeps the old one so you can go back.

### Moving to a new server, or losing the old one

1. Do step 3 on the new server, and put your saved `.env.production` in the `sceneai` folder.
2. Change the domain's A record to the new address and wait a few minutes.
3. Run `./sceneai start`, then `./sceneai backups`, then `./sceneai restore` with the newest name.

What happened after that backup is lost, at most a day. If you are moving by choice, run `./sceneai backup --then-stop` on the old server first: then nothing is.

## When something is wrong

| What you see | What to do |
|---|---|
| `... does not lead anywhere yet` | The A record (step 2) is missing, or minutes old. Wait and run `start` again |
| `SceneAi runs, but https://... does not answer yet` | The A record leads to another server, or ports 80 and 443 are closed in the hosting company's firewall. Certificates are limited to a few failed tries an hour: fix the cause before trying again |
| `another program on this server already uses port 80` (or 443) | Often a web server that came with it: `systemctl disable --now apache2` (or `nginx`) |
| The build stops without a clear reason | Usually too little memory: 8 GB is recommended |
| Sign-up emails don't arrive | `./sceneai check mail`, then the spam folder, then resend.com/emails |
| Telegram shows an error instead of asking to sign in | The two addresses in @BotFather's **Allowed URLs** must be exactly those of [Joining with Telegram](#joining-with-telegram) |
| `another program ... already uses port 443` although nothing should | The message says which address, and the program's name if it can be seen; `sudo ss -tlnp` shows all |
| Admin says the second step can't be read | `JWT_REFRESH_SECRET` is not the one it was set up with. Put the old one back, or `./sceneai second-step-reset EMAIL` |
| Videos stay at "waiting" | `./sceneai status` (is the worker healthy?), then `./sceneai logs worker` |
| The test alert can't be sent | The message says why. `./sceneai check mail` tests the same key; if only the alert fails, the hosting company may block port 2587 |
| The disk fills up | `docker builder prune` removes leftovers of old builds. It also clears those of other projects on the same server |

## How it is put together

```
visitors ─ 80/443 ─► proxy (Caddy, HTTPS) ─ /api/* ─► api ─► postgres, redis
                                          └ the rest ─► web
                                             worker ─► postgres, redis, AI services, storage
                                             backup ─► nightly copy ─► backup-copies ─► backup bucket
                                             monitoring (if turned on) ─► alerts by email
```

- Only the proxy can be reached from outside. The database password and the sign-in secrets are made on the server by `setup` and never shown.
- `infra/production/docker-compose.yml` is the whole stack, `infra/production/caddy/Caddyfile` the front door. Every setting is explained in `.env.example`, the few that only exist here in `infra/production/settings.txt`.
- The worker gives way to the site when the processor is busy, and is the first to be stopped (and restarted) if memory runs out, never the database.
- It is one server: while it is down, the site is down. [SCALING.md](SCALING.md) describes the next steps: a managed database first, then more workers.

## What has been tested

`infra/production/test/rehearsal.sh` runs the real script on every change (the `docker` check on GitHub): setup with typing mistakes, start, HTTPS, a visitor's video made and played, joining with Telegram, the first admin with a second step (set up, asked for in another browser, reset), a backup restored from the second bucket, a damaged backup refused, an update and a rollback with someone visiting all the time, a test alert by email, stop and start. Storage, the AI, Telegram and the mail server are stand-ins there, and the certificate is self-made.

Not tested: Let's Encrypt with a real domain, R2 or Amazon S3 themselves, Telegram itself, any real key, and a rented server.
