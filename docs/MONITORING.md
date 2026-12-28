# Monitoring

SceneAi's API and worker each publish metrics; `infra/monitoring/` runs **Prometheus** (collects them and evaluates the alert rules), **Alertmanager** (sends alerts on) and **Grafana** (the "SceneAi" dashboard) with one command.

## Start it (on your computer)

With the API and worker running (`pnpm dev`, `node dist/main.js` + `node dist/worker.js`, or the full `docker compose up`), from the repository root:

```bash
docker compose -f infra/monitoring/docker-compose.yml --env-file .env up -d
```

| Open | For |
|---|---|
| http://localhost:3001 | **Grafana** — the SceneAi dashboard opens as the home page. First sign-in: `admin` / `admin` (Grafana then asks for a new password), or set `GRAFANA_ADMIN_PASSWORD` in `.env` first. |
| http://localhost:9090 | **Prometheus** — *Status → Targets* shows whether the API and worker are reachable; *Alerts* shows every rule. |
| http://localhost:9093 | **Alertmanager** — alerts that are firing now. |

The ports are bound to your computer only. Stop with `docker compose -f infra/monitoring/docker-compose.yml down` (add `-v` to delete the stored history). If `METRICS_TOKEN` is set in `.env`, Prometheus sends it automatically.

## The dashboard

| Section | Shows |
|---|---|
| At a glance | API and worker up/down, requests per second, share of server errors, response time of the slowest 5%, alerts firing |
| API traffic | Requests by result (2xx/3xx/4xx/5xx); median, 95th and 99th percentile response time |
| Videos and AI jobs | Jobs waiting and running per queue, longest wait, renders and AI jobs per hour by result, average durations |
| AI and safety | Estimated AI spend over 24 h, text-model requests by how they ended, Studio ideas accepted/rejected, moderation decisions |
| Money and messages | Payments, payment webhooks (errors, bad signatures), notification emails, push notifications and Telegram messages |
| Football data | Time since each fixtures/table update, update results |
| Processes | Memory, CPU, event-loop lag and uptime of each API and worker process |
| Server | Free disk space, age of the newest database backup (here and in the bucket) |

Every panel has a short explanation behind its ⓘ. Panels for things that haven't happened yet say "None in this period" (for example payments before providers are configured).

## Alerts

15 rules in `infra/monitoring/alerts.yml`, each unit-tested in `alerts.test.yml` (both run in CI). **page** = act now; **ticket** = next working day.

| Alert | Fires when | Severity |
|---|---|---|
| SceneAiTargetDown | API or worker not answering for 2 min | page |
| SceneAiApiErrorRate | over 2% of requests fail with 5xx for 10 min | page |
| SceneAiApiSlow | the slowest 5% of requests take over 2 s for 10 min | ticket |
| SceneAiEventLoopBlocked | a process is stalled over 0.5 s for 5 min | page |
| RenderFailureRate / GenerationFailureRate | over 10% of renders / AI jobs failing | page / ticket |
| RenderQueueBacklog / MediaQueueBacklog | a render waits over 5 min / an AI job over 10 min | page / ticket |
| PaymentWebhookErrors / PaymentWebhookBadSignatures | webhook errors, or 5+ bad signatures in an hour | page / ticket |
| AiDailySpendHigh | estimated AI spend over $50 in 24 h | ticket |
| FootballDataStale | no successful fixtures/table update for 3 h | ticket |
| NotificationEmailsFailing | an email failed after all retries | ticket |
| DiskAlmostFull | under 10% of the server's disk is free for 10 min | page |
| BackupTooOld | the newest database backup, on the server or in the backup bucket, is over 26 h old | ticket |

Thresholds are starting points; adjust them in `alerts.yml` once real traffic exists.

### Getting told

**On a server run with `./sceneai`:** `./sceneai monitoring` emails every alert to the address given at setup, through Resend with the site's own key (`infra/production/alertmanager.sh`): at once, again every 2 hours (page) or every day (ticket) while it lasts, and once more when it is solved. It sends a test first and says so if Resend refuses it. Restarts, updates and `./sceneai stop` don't cause emails.

**Elsewhere:** Without a receiver, firing alerts are only visible in Alertmanager, Prometheus and the dashboard. To be notified, uncomment one of the examples in `infra/monitoring/alertmanager.yml` — email (any SMTP server), Telegram or Slack — put the secret (SMTP password, bot token or webhook URL) in a file next to it rather than in the YAML, mount that file in `docker-compose.yml`, and restart: `docker compose -f infra/monitoring/docker-compose.yml restart alertmanager`. Check the file with `amtool check-config alertmanager.yml`.

## On a server

With `./sceneai`: `./sceneai monitoring` does all of this, sends the alerts by email, and prints how to open the dashboard through SSH. Otherwise:

Run the same compose file where Prometheus can reach the API and worker by name, with `PROMETHEUS_CONFIG=prometheus.yml` (targets `api:4000` and `worker:9464`; add one worker target per replica), `METRICS_TOKEN` set (required in production), and Grafana behind your normal sign-in or VPN rather than on a public port. Keep at least 15 days of history (the default here). For video workers, scale on the **Longest wait in queue** signal (`queue_oldest_waiting_seconds{queue="render"}`), about one concurrent 60 s render per two CPU cores (docs/RENDER_CAPACITY.md).

## Metrics reference

From the API at `/api/metrics` and the worker at `:9464/metrics` (Prometheus text format, Bearer `METRICS_TOKEN`):

- Traffic: `http_requests_total{method,status}`, `http_request_duration_seconds` (histogram; buckets 5 ms–30 s).
- Queues: `queue_jobs{queue,state}`, `queue_oldest_waiting_seconds{queue}`.
- Jobs: `render_jobs_total{result}`, `render_job_duration_seconds_sum/_count`, `generation_jobs_total{type,result}`, `generation_job_duration_seconds_sum/_count`.
- AI and safety: `ai_cost_usd_24h`, `ai_text_requests_total{provider,task,stop}`, `ai_generations_total{type,provider,result}`, `ai_ideas_rejected_total{reason}`, `moderation_decisions_total{action,layer,surface}`.
- Money and messages: `payments_succeeded_total{provider,product}`, `payment_webhooks_total{provider,result}`, `notification_emails_total{result}`, `push_notifications_total{result}`, `telegram_messages_total{result}`, `telegram_sign_ins_total{result}`.
- Finding videos: `youtube_searches_total{result}`, `result` = `asked`, `kept` (answered from memory), `none_left` or `error`.
- Football: `football_sync_total{provider,result}`, `football_sync_last_success_age_seconds{provider,resource}`.
- Process: `process_resident_memory_bytes`, `nodejs_heap_used_bytes`, `nodejs_heap_total_bytes`, `process_cpu_seconds_total`, `process_uptime_seconds`, `nodejs_eventloop_lag_p99_seconds`, `nodejs_eventloop_lag_mean_seconds`.
- Server (worker only): `disk_free_ratio`; `backup_age_seconds{place}`, `place` = `server` (when `BACKUP_DIR` exists) or `bucket` (when `BACKUP_S3_BUCKET` is set; looked up every 10 minutes).

Counters start when the first event happens, so a fresh process shows fewer series. `apps/api/test/monitoring.test.ts` fails if the dashboard or an alert uses a metric the code doesn't produce.
