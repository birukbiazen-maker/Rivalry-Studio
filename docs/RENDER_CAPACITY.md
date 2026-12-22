# Render capacity

_Measured 2026-12-22 with `node dist/scripts/render-bench.js`._

The benchmark renders real videos through the production pipeline: procedural scene art, espeak-ng Amharic voice-over (time-fitted), a synthesised music bed with ducking, libass captions in Noto Sans Ethiopic, Ken Burns motion and crossfades, encoded to H.264/AAC. It needs no database, so you can run it inside the API image on the machine type you plan to use:

```bash
docker compose run --rm worker node dist/scripts/render-bench.js --levels 1,2,4 --seconds 60 --res 1080
```

Every output was checked with `ffprobe` (60.0 s). Numbers from one machine don't transfer to another; re-run before sizing production.

## Results — 4 vCPU (Intel Xeon), 16 GB RAM

60-second vertical video, 8 scenes, Amharic.

**1080 × 1920**

| Concurrent renders | Time per video | Videos / hour | Machine CPU | FFmpeg CPU per video | Peak FFmpeg memory |
|---|---|---|---|---|---|
| 1 | 23 s | 155 | 57 % | 52 CPU-s | 0.7 GB |
| 2 | 33 s | 216 | 85 % | 55 CPU-s | 1.4 GB |
| 4 | 58 s | 248 | 98 % | 56 CPU-s | 2.9 GB |

**720 × 1280**

| Concurrent renders | Time per video | Videos / hour | Machine CPU | FFmpeg CPU per video | Peak FFmpeg memory |
|---|---|---|---|---|---|
| 1 | 13 s | 286 | 52 % | 25 CPU-s | 0.4 GB |
| 2 | 16 s | 435 | 77 % | 25 CPU-s | 0.8 GB |
| 4 | 27 s | 534 | 97 % | 26 CPU-s | 1.5 GB |

## What this means

- **CPU is the limit.** A 60 s 1080p video costs about 55 CPU-seconds whatever the concurrency, and 720p about half. Throughput tops out near `vCPUs × 3600 / 55` videos an hour at 1080p (≈ 260 on 4 vCPU).
- **One render alone can't use the whole machine** (x264 and the filter graph use about 2 cores), so `RENDER_CONCURRENCY = vCPUs / 2` gives most of the throughput while keeping each render fast. Doubling it to `vCPUs` adds about 15 % throughput but almost doubles the wait for each fan. The default of 2 is right for a 4 vCPU worker.
- **Memory:** budget about 0.75 GB per concurrent 1080p render (0.4 GB at 720p), plus about 300 MB for Node. A 4 vCPU / 4 GB worker at concurrency 2 has comfortable headroom.
- **Videos are rendered in about a third to half of their length** at the recommended setting, so a fan waits about 30–40 s for a minute of 1080p, plus queue time. AI asset generation with real providers (images, Azure voices) adds its own time before rendering starts; this benchmark does not include it.

## Scaling the worker

Scale on **queue age**, not CPU: `queue_oldest_waiting_seconds{queue="render"}` on the worker's `/metrics` (and the API's `/api/metrics`).

- Add a worker when it stays above **60 s for 5 minutes** (renders are arriving faster than they finish).
- Remove one when it has been **0 for 20 minutes** and `queue_jobs{queue="render",state="active"}` is below the fleet's total concurrency.
- Each worker is independent (BullMQ distributes jobs through Redis), so scaling out needs no coordination. Workers finish their active jobs on SIGTERM; give them a termination grace period of at least 2 minutes.

The `RenderQueueBacklog` alert in `infra/monitoring/alerts.yml` fires at 5 minutes of queue age, as a backstop if autoscaling isn't keeping up.

## Not covered

- Real generative images and Azure voices (need credentials); they change asset time, not render time.
- 16:9 and 1:1 outputs (similar pixel counts to 9:16 at the same resolution; 1:1 is about 56 % of the pixels).
- Burst behaviour of the API under many simultaneous render requests (the API only enqueues; rate limits and credits apply first).
