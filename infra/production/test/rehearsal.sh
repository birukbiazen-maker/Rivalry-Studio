#!/usr/bin/env bash
# Plays the owner's whole journey with the real ./sceneai command, on this computer: setup, start,
# a visitor's video over HTTPS, the first admin, backup, restore, update, rollback, stop.
#   infra/production/test/rehearsal.sh
# Uses https://sceneai.localhost, stand-ins for storage and AI, and its own Docker project, which it
# deletes afterwards. Needs Docker, git, curl and jq, and ports 80 and 443 free.
# SCENEAI_SKIP_BUILD=1 uses the sceneai-api:current and sceneai-web:current images already here.
set -euo pipefail
repo=$(cd "$(dirname "$0")/../../.." && pwd)
work=$(mktemp -d)
site=$work/site
domain=sceneai.localhost
port=${REHEARSAL_S3_PORT:-9595}
export SCENEAI_PROJECT=sceneai-rehearsal SCENEAI_EXTRA_STACK=infra/production/test/stand-ins.yml
export SCENEAI_SETTINGS=$work/settings
stack() { (cd "$site" && docker compose --env-file "$SCENEAI_SETTINGS" -f infra/production/docker-compose.yml -f "$SCENEAI_EXTRA_STACK" "$@"); }
export SCENEAI_EXTRA_MONITORING=infra/production/test/monitoring.yml REHEARSAL_CERTIFICATE=$work/certificate
monitoring() { (cd "$site" && docker compose -p "$SCENEAI_PROJECT-monitoring" --env-file "$SCENEAI_SETTINGS" -f infra/monitoring/docker-compose.yml -f infra/production/monitoring.yml -f "$SCENEAI_EXTRA_MONITORING" "$@"); }

# Another program on port 443, on an address of its own: a visit to 127.0.0.1 doesn't find it.
take_port() { docker run -d --name "$SCENEAI_PROJECT-other-program" --network host node:22-bookworm-slim node -e "require('net').createServer().listen(443, '127.0.0.2')" > /dev/null; }
free_port() { docker rm -f "$SCENEAI_PROJECT-other-program" > /dev/null 2>&1 || true; }

finish() {
  local code=$?
  if [ $code -ne 0 ]; then
    echo "REHEARSAL FAILED"
    stack ps -a 2> /dev/null || true
    # Which program holds a port can only be seen as root; GitHub's machines allow it.
    sudo -n ss -Htlnp 'sport = :80 or sport = :443' 2> /dev/null || true
    stack logs --no-color --tail 40 api worker setup proxy backup backup-copies 2> /dev/null | cut -c1-400 || true
  fi
  if [ -n "${REHEARSAL_MONITORING:-}" ]; then monitoring down -v > /dev/null 2>&1 || true; fi
  free_port
  stack down -v --remove-orphans > /dev/null 2>&1 || true
  rm -rf "$work"
  exit $code
}
trap finish EXIT

started=$SECONDS
part() { printf '\n######## %s (%s s)\n' "$*" "$((SECONDS - started))"; }
pass() { printf 'ok   %s\n' "$*"; }
bad() { printf 'BAD  %s\n' "$*"; exit 1; }
is() { [ "$2" = "$3" ] || bad "$1: expected '$3', got '$2'"; pass "$1"; }
has() { grep -qE -- "$3" <<< "$2" || bad "$1: no '$3' in: $(head -c 1500 <<< "$2")"; pass "$1"; }
sceneai() { (cd "$site" && ./sceneai "$@"); }
sql() { stack exec -T postgres psql -U sceneai -d "$1" -Atc "$2"; }
web() { curl -sS --insecure --max-time 30 --resolve "$domain:443:127.0.0.1" --resolve "$domain:80:127.0.0.1" "$@"; }
# api JAR METHOD PATH [JSON] [extra curl arguments]
api() {
  local jar=$1 method=$2 path=$3 data=${4:-}
  shift $(($# < 4 ? $# : 4))
  web --fail-with-body -b "$jar" -c "$jar" -X "$method" -H 'X-Requested-With: sceneai' ${data:+-H 'Content-Type: application/json' -d "$data"} "$@" "https://$domain/api$path"
}
finished() { # JAR JOB: waits for a job to succeed
  local job
  for _ in $(seq 1 90); do
    job=$(api "$1" GET "/jobs/$2")
    case $(jq -r .status <<< "$job") in SUCCEEDED) return 0 ;; FAILED | CANCELLED) bad "job $2: $job" ;; esac
    sleep 1
  done
  bad "job $2 took too long: $job"
}

part "A copy of the code, as on a server"
git init -q --bare -b main "$work/origin.git"
git init -q -b main "$site"
(cd "$repo" && git ls-files -co --exclude-standard -z | xargs -0 sh -c 'for f; do [ ! -e "$f" ] || printf "%s\0" "$f"; done' _ | tar --null -T - -c) | tar -x -C "$site"
commit() { git -C "$site" -c user.name=rehearsal -c user.email=rehearsal@localhost commit -qam "$1"; }
git -C "$site" add -A
commit "The site"
git -C "$site" remote add origin "$work/origin.git"
git -C "$site" push -q -u origin main

part "Setup"
# Address (with mistakes people make), email, AI service 3 with address, key and model, football 1
# with key, email key and sender, Telegram 2 with a wrong ID, the ID, its secret, another bot's
# token and the right one, storage 3 with address, region, buckets and keys, pictures, voice.
answers=$(printf '%s\n' "not a domain" "https://SceneAi.localhost/" "owner" "owner@example.com" \
  3 http://ai:8080/v1 rehearsal-ai-key stand-in 1 rehearsal-football-key rehearsal-mail-key "" \
  2 @my_bot 4200 rehearsal-login-secret 5300:rehearsal-other-bot 4200:rehearsal-bot-token \
  3 http://s3:5000/media "" media rehearsal-id rehearsal-storage-secret media copies 1 1)
out=$(sceneai setup <<< "$answers")
has "setup finishes" "$out" "Next: ./sceneai start"
has "a wrong domain is asked again" "$out" "That is not a domain name"
has "one bucket for both is refused" "$out" "must be a different bucket"
has "it says what Telegram must know" "$out" "https://sceneai.localhost/api/auth/telegram/callback"
has "a token of another bot is asked again" "$out" "not this bot's"
if grep -qE 'rehearsal-(ai-key|football-key|mail-key|storage-secret|login-secret|bot-token|other-bot)' <<< "$out"; then bad "setup showed a key"; fi
pass "no key is shown"
is "only this user can read the settings" "$(stat -c %a "$SCENEAI_SETTINGS")" 600
has "the address is tidied" "$(cat "$SCENEAI_SETTINGS")" "^SCENEAI_DOMAIN='sceneai.localhost'"
has "so is the storage address" "$(cat "$SCENEAI_SETTINGS")" "^S3_ENDPOINT='http://s3:5000'"
cp "$SCENEAI_SETTINGS" "$work/first"
printf '\n%.0s' {1..40} | sceneai setup > /dev/null
cmp "$SCENEAI_SETTINGS" "$work/first" && pass "running setup again with Enter changes nothing"
# Characters that shells and Compose treat specially must reach the app as they are.
sceneai set MAIL_FROM 'Scene$Ai "Et" #1 <no-reply@example.com>' > /dev/null
sceneai set TELEGRAM_OAUTH_URL http://telegram:8080 > /dev/null
sceneai set TELEGRAM_API_URL http://telegram:8080 > /dev/null
if sceneai set CHAPA_SECRT_KEY x 2> /dev/null; then bad "a misspelt setting was accepted"; fi
pass "a misspelt setting is refused"

part "Start"
stack up -d --quiet-pull s3 ai telegram
for bucket in media copies; do curl -s --retry 20 --retry-connrefused --retry-delay 1 --retry-all-errors --fail -o /dev/null -X PUT "http://127.0.0.1:$port/$bucket"; done
sceneai set RESEND_API_KEY "" > /dev/null
if out=$(sceneai start 2>&1); then bad "it started without an email key"; fi
has "a missing setting is named before anything starts" "$out" "RESEND_API_KEY: required"
is "and nothing was started" "$(stack ps -q api | wc -l | tr -d ' ')" 0
sceneai set RESEND_API_KEY <<< rehearsal-mail-key > /dev/null
if command -v ss > /dev/null; then
  take_port
  for _ in $(seq 1 20); do [ -z "$(ss -Htln 'sport = :443')" ] || break; sleep 0.5; done
  if out=$(sceneai start 2>&1); then bad "it started while another program used port 443"; fi
  has "a port in use is named before anything starts" "$out" "already uses port 443"
  free_port
fi
# The port is taken once more, after that check, until the start has noticed.
(
  for _ in $(seq 1 600); do [ -z "$(stack ps -aq proxy)" ] || break; sleep 0.2; done
  take_port
  for _ in $(seq 1 120); do ! grep -q "Trying again" "$work/start" || break; sleep 0.5; done
  free_port
) &
sceneai start 2>&1 | tee "$work/start"
wait $!
has "a port that is taken for a moment doesn't stop the start" "$(cat "$work/start")" "a port that SceneAi needs was taken"

part "The front door"
head=$(web -I "https://$domain/")
has "the landing page answers" "$head" "^HTTP/[0-9.]+ 200"
has "browsers are told to stay on https" "$(tr '[:upper:]' '[:lower:]' <<< "$head")" "^strict-transport-security: max-age=31536000"
is "http leads to https" "$(web -o /dev/null -w '%{http_code} %{redirect_url}' "http://$domain/")" "308 https://$domain/"
is "monitoring numbers are not public" "$(web -o /dev/null -w '%{http_code}' "https://$domain/api/metrics")" 404
is "only the front door is open to the outside" "$(stack ps --format '{{.Service}} {{.Ports}}' | grep -E '(0\.0\.0\.0|\[::\]):' | cut -d' ' -f1 | sort -u | xargs)" proxy
is "no demo accounts" "$(sql sceneai "select count(*) from users where email like '%@sceneai.local'")" 0
is "settings arrive unchanged" "$(stack exec -T api printenv MAIL_FROM)" 'Scene$Ai "Et" #1 <no-reply@example.com>'

for piece in api worker web; do
  is "$piece has no rights on the server and can gain none" "$(stack exec -T "$piece" sh -c "grep -E '^(CapBnd|NoNewPrivs):' /proc/1/status" | tr -d '\t\n')" "CapBnd:0000000000000000NoNewPrivs:1"
done

part "Service checks"
out=$(sceneai check text storage backups telegram) || bad "$out"
has "the AI is checked in Amharic" "$out" "OK +AI text +stand-in answered in English and Amharic"
has "storage is checked" "$out" "File storage +Works for this rehearsal"
has "the Telegram bot is checked" "$out" "NOTE +Telegram +@rehearsal_bot answers"
if out=$(sceneai check mail); then bad "a blocked email service passed: $out"; fi
has "a service that can't be reached fails the check" "$out" "FAIL +Email"

part "A visitor makes a video"
jar=$work/visitor
# A made-up address in the header must not get a visitor past the per-address limits.
api "$jar" POST /auth/guest '{}' -H 'X-Forwarded-For: 6.6.6.6' > /dev/null
ip=$(sql sceneai "select ip from sessions order by \"createdAt\" desc limit 1")
gateway=$(docker network inspect "${SCENEAI_PROJECT}_default" -f '{{(index .IPAM.Config 0).Gateway}}')
is "the API sees the visitor's own address" "${ip#::ffff:}" "$gateway"
made=$(api "$jar" POST /video/projects '{"idea":"My rival celebrates a goal that was offside","format":"derby_roast","durationSec":15,"language":"en","humorStyle":"funny","aspectRatio":"9:16","clubId":null,"rivalClubId":null,"fixtureId":null}' -H 'Idempotency-Key: rehearsal-script')
project=$(jq -r .project.id <<< "$made")
finished "$jar" "$(jq -r .job.id <<< "$made")"
third=$(api "$jar" GET "/video/projects/$project" | jq -r '.scenes[2].id')
api "$jar" DELETE "/video/projects/$project/scenes/$third" > /dev/null
render=$(api "$jar" POST "/video/projects/$project/render" '{}' -H 'Idempotency-Key: rehearsal-render' | jq -r .id)
# Progress must arrive as it happens, not all at the end.
first=$(web -N -b "$jar" --max-time 4 "https://$domain/api/jobs/$render/events" 2> /dev/null | head -1 || true)
has "progress is streamed" "$first" '^data: \{'
finished "$jar" "$render"
pass "the video is made"
url=$(api "$jar" GET "/video/projects/$project/renders" | jq -r '[.. | strings | select(startswith("http://s3:5000/"))][0]')
curl -sS --fail --connect-to "s3:5000:127.0.0.1:$port" -o "$work/video.mp4" "$url"
has "and plays" "$(stack exec -T worker sh -c 'cat > /tmp/v.mp4 && ffprobe -v error -show_entries stream=codec_name,width,height -of csv=p=0 /tmp/v.mp4' < "$work/video.mp4" | xargs)" "h264,720,1280 aac"

part "Joining with Telegram"
jar=$work/telegram
has "the button is on the sign-up page" "$(web "https://$domain/signup")" "Continue with Telegram"
to=$(api "$jar" POST /auth/telegram/start '{"next":"/battles"}' | jq -r .url)
asked() { jq -nr --arg u "$to" --arg k "$1" '$u | split("?")[1] | split("&")[] | split("=") | select(.[0] == $k)[1]'; }
is "Telegram is told where to send people back" "$(asked redirect_uri)" "https%3A%2F%2F$domain%2Fapi%2Fauth%2Ftelegram%2Fcallback"
is "someone new chooses a name" "$(web -o /dev/null -w '%{redirect_url}' -b "$jar" -c "$jar" "https://$domain/api/auth/telegram/callback?code=$(asked code_challenge)&state=$(asked state)")" "https://$domain/signup/telegram"
api "$jar" POST /auth/telegram/sign-up '{"displayName":"Rehearsal Fan","username":"telegram_fan","messages":true,"acceptTerms":true}' > /dev/null
is "and is in, without an email or a password" "$(api "$jar" GET /me | jq -c '[.username, .email, .hasPassword, .telegram.messages]')" '["telegram_fan",null,false,true]'
for _ in $(seq 1 30); do [ -z "$(stack logs --no-log-prefix telegram | grep '^message')" ] || break; sleep 0.5; done
has "the bot says hello" "$(stack logs --no-log-prefix telegram)" '^message .*"chat_id":"?77001'
if stack logs api worker 2>&1 | grep -q rehearsal-bot-token; then bad "the bot's token is in the log"; fi
pass "the bot's token is in no log"

part "The first admin"
jar=$work/owner
api "$jar" POST /auth/register '{"email":"owner@example.com","username":"the_owner","displayName":"The Owner","password":"Derby-day-2026","acceptTerms":true}' > /dev/null
if out=$(sceneai admin owner@example.com); then bad "an unconfirmed address became admin"; fi
has "an unconfirmed address can't become admin" "$out" "has not been confirmed yet"
# The emailed link can't arrive in a rehearsal.
sql sceneai "update users set \"emailVerifiedAt\" = now() where email = 'owner@example.com'" > /dev/null
sceneai admin owner@example.com
api "$jar" POST /auth/login '{"email":"owner@example.com","password":"Derby-day-2026"}' > /dev/null
# Admin opens with a code from a phone as well as the password.
code() { # KEY [PERIODS AHEAD]: what an authenticator app shows
  local key mac at
  key=$(base32 -d <<< "$1" | od -An -v -tx1 | tr -d ' \n')
  # shellcheck disable=SC2059
  mac=$(printf "$(printf '%016x' $(($(date +%s) / 30 + ${2:-0})) | sed 's/../\\x&/g')" | openssl dgst -sha1 -mac HMAC -macopt "hexkey:$key" | sed 's/.* //')
  at=$((0x${mac:39:1} * 2))
  printf '%06d' $(((0x${mac:at:8} & 0x7fffffff) % 1000000))
}
second_step() { # JAR: sets it up; the key is left in $key
  key=$(api "$1" POST /auth/second-step/setup '{"password":"Derby-day-2026"}' | jq -r .key)
  api "$1" POST /auth/second-step/confirm "{\"code\":\"$(code "$key")\"}" > /dev/null
}
if out=$(api "$jar" GET /admin/stats 2>&1); then bad "a password alone opened Admin"; fi
has "a password alone doesn't open Admin" "$out" second_step_needed
second_step "$jar"
has "the owner can open Admin" "$(api "$jar" GET /admin/stats)" '"providers"'
phone=$work/phone
api "$phone" POST /auth/login '{"email":"owner@example.com","password":"Derby-day-2026"}' > /dev/null
if api "$phone" GET /admin/stats > /dev/null 2>&1; then bad "another browser opened Admin without a code"; fi
api "$phone" POST /auth/second-step/open "{\"code\":\"$(code "$key" 1)\"}" > /dev/null
has "in another browser it asks for a code" "$(api "$phone" GET /admin/stats)" '"providers"'
has "a lost phone is dealt with on the server" "$(sceneai second-step-reset owner@example.com)" "signed out everywhere"
if api "$jar" GET /me > /dev/null 2>&1; then bad "still signed in after the reset"; fi
api "$jar" POST /auth/login '{"email":"owner@example.com","password":"Derby-day-2026"}' > /dev/null
second_step "$jar"
has "and set up again" "$(api "$jar" GET /admin/stats)" '"providers"'

part "Script check"
out=$(sceneai script-check --limit 6 --label rehearsal) || bad "$out"
has "the AI writes test scripts" "$out" "stand-in writes 6 scripts"
has "a judge that reads nothing is not believed" "$out" "Its scores in this language say nothing"
has "Admin shows the run" "$(api "$jar" GET /admin/script-check)" '"label":"rehearsal"'

part "Backup and restore"
out=$(sceneai backup)
echo "$out"
name=$(grep -oE 'sceneai-[0-9TZ]+\.dump' <<< "$out" | head -1)
has "the backup is here and in the second bucket" "$(sceneai backups)" "$name .*this server \+ backup bucket"
(sceneai save-backup "$name" > /dev/null) && is "it can be downloaded, by this user only" "$(stat -c %a "$site/$name")" 600
sql sceneai "update users set \"displayName\" = 'Changed later' where username = 'the_owner'" > /dev/null
if sceneai restore "$name" <<< "no" > /dev/null 2>&1; then bad "restored without being told to"; fi
# A damaged file must leave the site as it was.
head -c 2000 "$site/$name" > "$work/sceneai-20200101T000000Z.dump"
if out=$(sceneai restore "$work/sceneai-20200101T000000Z.dump" <<< restore 2>&1); then bad "restored a damaged backup"; fi
has "a damaged backup is refused" "$out" "The site is running again as it was"
is "and the site is as it was, with nothing left over" "$(api "$jar" GET /me | jq -r .displayName) $(sql sceneai "select count(*) from pg_database where datname like 'sceneai%'")" "Changed later 1"
# As on a new server: no copy left here, only the one in the bucket.
mv "$site/$name" "$site/$name.sha256" "$work/"
stack exec -T backup sh -c "rm /backups/$name /backups/$name.sha256"
sceneai restore "$name" <<< restore
db=$(sed -n "s/^SCENEAI_DB='\(.*\)'/\1/p" "$SCENEAI_SETTINGS")
is "the site is back to the backup (fetched from the bucket)" "$(api "$jar" GET /me | jq -r .displayName)" "The Owner"
is "the database from before is kept" "$(sql sceneai "select \"displayName\" from users where username = 'the_owner'")" "Changed later"
is "the restored one is in use" "$(stack exec -T api printenv DATABASE_URL | sed 's#.*/##')" "$db"

part "Update and rollback"
git clone -q "$work/origin.git" "$work/developer"
printf '\n# A newer version of the script itself.\n' >> "$work/developer/sceneai"
sed -i 's/^\theader -Server$/&\n\theader X-Rehearsal newer/' "$work/developer/infra/production/caddy/Caddyfile"
git -C "$work/developer" -c user.name=rehearsal -c user.email=rehearsal@localhost commit -qam "A newer version"
git -C "$work/developer" push -q
old=$(git -C "$site" rev-parse HEAD)
stack stop postgres > /dev/null 2>&1
if out=$(sceneai update 2>&1); then bad "updated without a backup"; fi
has "without a backup, nothing is updated" "$out" "the backup failed, so nothing was updated"
is "and the files are still the old ones" "$(git -C "$site" rev-parse HEAD)" "$old"
is "a failed backup leaves nothing behind" "$(stack exec -T backup find /backups -name '*.partial')" ""
stack up -d --no-build --wait postgres > /dev/null 2>&1
printf 'services:\n  api: { build: { dockerfile: nowhere } }\n  web: { build: { dockerfile: nowhere } }\n' > "$work/no-build.yml"
if out=$(SCENEAI_SKIP_BUILD='' SCENEAI_EXTRA_STACK=$work/no-build.yml sceneai update 2>&1); then bad "updated without a build"; fi
has "a failed build is reported" "$out" "the build failed"
is "and the site still runs" "$(web -o /dev/null -w '%{http_code}' "https://$domain/api/health/ready")" 200
# Trying again must carry on, not say that the newest version is already here.
sceneai update
is "the new version is here" "$(git -C "$site" log -1 --format=%s)" "A newer version"
has "the front door took the new configuration" "$(web -I "https://$domain/" | tr '[:upper:]' '[:lower:]')" "^x-rehearsal: newer"
has "updating again says so" "$(sceneai update)" "already the newest version"
# The version before must run on a database that a newer one has already changed.
stack exec -T postgres psql -U sceneai -d "$(sed -n "s/^SCENEAI_DB='\(.*\)'/\1/p" "$SCENEAI_SETTINGS")" -qc "insert into _prisma_migrations (id, checksum, migration_name, finished_at, applied_steps_count) values ('rehearsal', 'x', '29991231000000_from_the_future', now(), 1)"
# Someone keeps visiting while the versions are switched.
(while [ ! -e "$work/switched" ]; do
  for path in / /api/health/ready; do web -o /dev/null -w "%{http_code} %{time_total} $path\n" "https://$domain$path" 2> /dev/null || echo "none 0 $path"; done
  sleep 0.2
done > "$work/visits") &
since=$(date +%s)
sceneai rollback
touch "$work/switched"
wait
grep -v '^200' "$work/visits" || true
is "no visit failed during the switch ($(wc -l < "$work/visits") visits, the slowest took $(sort -k2 -n "$work/visits" | tail -1 | cut -d' ' -f2) s)" "$(grep -vc '^200' "$work/visits" || true)" 0
# Whatever doesn't stop when told to is killed ten seconds later (137), and everyone waits that long.
is "every part of the old version stopped by itself" "$(docker events --since "$since" --until "$(date +%s)" --filter event=die --filter "label=com.docker.compose.project=$SCENEAI_PROJECT" --format '{{index .Actor.Attributes "exitCode"}} {{index .Actor.Attributes "com.docker.compose.service"}}' | grep '^137' || true)" ""
is "the previous version runs" "$(docker inspect -f '{{.Config.Image}}' "$(stack ps -q api)")" sceneai-api:previous
out=$(sceneai status)
echo "$out"
has "status shows it" "$out" "running the previous one"
is "accounts survived all of it" "$(api "$jar" GET /me | jq -r .username)" the_owner

if [ -n "${REHEARSAL_MONITORING:-}" ]; then
  part "Monitoring and alerts by email"
  mkdir "$REHEARSAL_CERTIFICATE"
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=smtp.resend.com -addext subjectAltName=DNS:smtp.resend.com \
    -keyout "$REHEARSAL_CERTIFICATE/key.pem" -out "$REHEARSAL_CERTIFICATE/cert.pem" 2> /dev/null
  chmod -R a+rX "$work/certificate"
  chmod a+x "$work"
  has "status says that nobody is told yet" "$(sceneai status)" "Alerts by email: off"
  sceneai set RESEND_API_KEY <<< a-wrong-key > /dev/null
  if out=$(sceneai monitoring 2>&1); then bad "a refused test alert went unnoticed"; fi
  has "a wrong key is noticed" "$out" "could not be sent.*535 API key is invalid"
  sceneai set RESEND_API_KEY <<< rehearsal-mail-key > /dev/null
  sceneai monitoring
  mails=$(monitoring logs --no-color --no-log-prefix mail)
  has "the test alert arrives" "$mails" "^Subject: \[$domain\] Test: alerts reach you here"
  has "at the owner's address" "$mails" "^To: $(sed -n "s/^SCENEAI_CONTACT_EMAIL='\(.*\)'/\1/p" "$SCENEAI_SETTINGS")"
  is "and only that one" "$(grep -c '^Subject:' <<< "$mails")" 1
  for _ in $(seq 1 60); do
    up=$(curl -s 'http://127.0.0.1:9090/api/v1/query?query=up' | jq -r '[.data.result[] | select(.value[1] == "1") | .metric.job] | unique | join(" ")' || true)
    if [[ $up == *api*worker* ]]; then break; fi
    sleep 1
  done
  has "it sees the API and the worker" "$up" "api.*worker"
  ask() { curl -s --get http://127.0.0.1:9090/api/v1/query --data-urlencode "query=$1" | jq -r '.data.result[0].value[1] // "nothing"'; }
  is "it knows of the backups here and in the bucket" "$(ask 'count(backup_age_seconds < 3600)')" 2
  is "and of the disk" "$(ask 'count(disk_free_ratio > 0)')" 1
  is "alerts are passed on" "$(curl -s http://127.0.0.1:9090/api/v1/alertmanagers | jq '.data.activeAlertmanagers | length')" 1
  has "status says who is told" "$(sceneai status)" "Alerts by email: to "
fi

part "Stop and start again"
before=$(sceneai backups | grep -c "this server")
sceneai backup --then-stop
if web -o /dev/null "https://$domain/" 2> /dev/null; then bad "still answering after stop"; fi
if [ -n "${REHEARSAL_MONITORING:-}" ]; then is "the alerts stop with it" "$(monitoring ps -q --status running)" ""; fi
if out=$(SCENEAI_SETTINGS=$work/lost sceneai setup < /dev/null 2>&1); then bad "setup started over beside a database"; fi
has "without its settings file, the database is not replaced" "$out" "already has a SceneAi database"
sceneai start > /dev/null
is "back, with everything in place" "$(api "$jar" GET /me | jq -r .displayName)" "The Owner"
if [ -n "${REHEARSAL_MONITORING:-}" ]; then
  is "and so are the alerts" "$(monitoring ps -q --status running alertmanager prometheus grafana | wc -l)" 3
  is "starting again is no reason for an email" "$(monitoring logs --no-color --no-log-prefix mail | grep -c '^Subject:' || true)" 0
fi
# The stand-in storage has lost its buckets by now, as if the account were gone.
is "a last backup was made before stopping, and is listed without the bucket" "$(sceneai backups | grep -c "this server")" "$((before + 1))"

part "The rehearsal went well"
