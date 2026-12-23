# Render capacity

_Measured 2026-12-22 with `node dist/scripts/render-bench.js`._

The benchmark renders real videos through the production pipeline: procedural scene art, espeak-ng Amharic voice-over (time-fitted), a synthesised music bed with ducking, libass captions in Noto Sans Ethiopic, and the default **Matchday look**: every picture is a sticker that pops in and floats over the club colours, and animated scenes (a pitch moment, drawn frame by frame by the simulation engine on worker threads) play through the sticker. Encoded to H.264/AAC. It needs no database, so you can run it inside the API image on the machine type you plan to use:

```bash
docker compose run --rm worker node dist/scripts/render-bench.js --levels 1,2,4 --seconds 60 --res 1080
```

Options: `--look matchday|classic` (default matchday) and `--sims N`, how many of the 8 scenes are animated (default 3). Every output was checked with `ffprobe` (60.0 s). Numbers from one machine don't transfer to another; re-run before sizing production.

## Results — 4 vCPU (Intel Xeon), 16 GB RAM

60-second vertical video, 8 scenes, Amharic, Matchday look, **3 scenes animated (24 s of animation, 40 % of the video)**. That is more animation than a typical video (one pitch moment is 8.8 s), so these are cautious numbers. "Animating" is the part of the time spent drawing animated scenes before the final encode; drawing CPU is the frames drawn in the worker's threads.

**1080 × 1920**

| Concurrent renders | Time per video | of which animating | Videos / hour | Machine CPU | FFmpeg CPU per video | Drawing CPU per video | Peak FFmpeg memory |
|---|---|---|---|---|---|---|---|
| 1 | 48 s | 14 s | 75 | 51 % | 73 CPU-s | 26 CPU-s | 1.0 GB |
| 2 | 59 s | 15 s | 122 | 78 % | 70 CPU-s | 22 CPU-s | 2.0 GB |
| 4 | 98 s | 29 s | 146 | 97 % | 71 CPU-s | 23 CPU-s | 3.9 GB |

**720 × 1280**

| Concurrent renders | Time per video | of which animating | Videos / hour | Machine CPU | FFmpeg CPU per video | Drawing CPU per video | Peak FFmpeg memory |
|---|---|---|---|---|---|---|---|
| 1 | 23 s | 7 s | 155 | 48 % | 33 CPU-s | 12 CPU-s | 0.5 GB |
| 2 | 30 s | 8 s | 236 | 75 % | 34 CPU-s | 11 CPU-s | 1.0 GB |
| 4 | 49 s | 14 s | 290 | 95 % | 35 CPU-s | 12 CPU-s | 2.0 GB |

**With sound effects** (now on by default, as in this benchmark since 2026-12-23): 60.5 s per video and 119 an hour at 1080p two at a time, against 59 s and 122 before them; the effects track costs about a second.

**Full-frame animations** (since 2026-12-23, the matchday look no longer puts an animation in a sticker card): animated scenes now render at the full frame size but skip the card's per-frame compositing. A 20 s 1080×1920 video of six animated fan scenes rendered in **20.1 s** (25.6 and 26.0 s with the card) and **21.0 and 23.0 s with a fan banner** (26.0 and 27.2 s with the card). The 60 s benchmark above ran with the card and has not been re-run since: re-run it for current figures.

**Without animation** (`--sims 0`, pictures only), 1080 × 1920: 26 s per video alone (47 FFmpeg CPU-s), 30 s and 241 videos an hour two at a time. The classic look: 22 s alone, 49 CPU-s, the same as before the Matchday look. Moving stickers cost about as much as the classic look's camera moves.

## What this means

- **CPU is the limit.** A 60 s 1080p video with this much animation costs about 95 CPU-seconds (70 in FFmpeg, 23 drawing), one without animation about 50; 720p about half. Throughput tops out near `vCPUs × 3600 / 95` videos an hour at 1080p (≈ 150 on 4 vCPU) for animation-heavy videos.
- **`RENDER_CONCURRENCY = vCPUs / 2` is still right.** Two at a time gives most of the throughput (122 an hour at 1080p); four adds 20 % but makes each fan wait 1.7 times longer. The default of 2 suits a 4 vCPU worker.
- **Animation never blocks the worker.** Frames are drawn on worker threads (two animated scenes of a video at a time), so queue heartbeats, progress and cancellation keep running, and two renders draw on separate cores.
- **Memory:** budget about 1 GB per concurrent 1080p render (0.5 GB at 720p), plus about 300 MB for Node and 100 MB per drawing thread. A 4 vCPU / 4 GB worker at concurrency 2 has headroom.
- **Fans wait about a minute** for a minute of 1080p with lots of animation at the recommended setting (half that at 720p); a typical 15–30 s video takes proportionally less. AI asset generation with real providers (images, Azure voices) adds its own time before rendering starts; this benchmark does not include it.
- **What keeps movement affordable** (each measured): a picture card is tilted once, not every frame (rotating every frame cost nearly three times the CPU: 10.6 against 3.7 CPU-s per 10 s of a moving sticker); pictures are decoded once and repeated, not decoded again for every frame (13 % off the encode of a 14 s sample video); animations are drawn at the sticker's size, not the whole frame (26 ms a frame instead of 99 ms).

## Scaling the worker

Scale on **queue age**, not CPU: `queue_oldest_waiting_seconds{queue="render"}` on the worker's `/metrics` (and the API's `/api/metrics`).

- Add a worker when it stays above **60 s for 5 minutes** (renders are arriving faster than they finish).
- Remove one when it has been **0 for 20 minutes** and `queue_jobs{queue="render",state="active"}` is below the fleet's total concurrency.
- Each worker is independent (BullMQ distributes jobs through Redis), so scaling out needs no coordination. Workers finish their active jobs on SIGTERM; give them a termination grace period of at least 2 minutes.

The `RenderQueueBacklog` alert in `infra/monitoring/alerts.yml` fires at 5 minutes of queue age, as a backstop if autoscaling isn't keeping up.

## Not covered

- Animated scenes in the classic look are drawn full-frame (about 60 ms a frame at 1080 × 1920, 1.7 × real time); not benchmarked.
- Real generative images and Azure voices (need credentials); they change asset time, not render time.
- 16:9 and 1:1 outputs (similar pixel counts to 9:16 at the same resolution; 1:1 is about 56 % of the pixels).
- Burst behaviour of the API under many simultaneous render requests (the API only enqueues; rate limits and credits apply first).
