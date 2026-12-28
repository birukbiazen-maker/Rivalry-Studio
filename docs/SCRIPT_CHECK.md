# Script check

Which AI writes the best scripts for the money? The check has an AI model write scripts for 60 fixed requests, has a second AI score them, and shows the models next to each other in **Admin → Scripts**. Fans' own ratings are on the same page.

The app and the check use the same writer (`apps/api/src/modules/studio/script-writer.ts`): the same instructions, the same second try, the same rules. What the check measures is what fans get.

**Not proven yet:** no real AI has been through it, because that needs a key. It has been tested with stand-ins, including a judge that is sometimes wrong. The Amharic requests and the planted scripts were written by the development team; have a native speaker read them first (`apps/api/src/modules/script-check/cases.ts` and `planted.ts`).

## Running it

On the server, with the AI key already in the settings:

```bash
./sceneai script-check --limit 10
```

That is a quick look. The full check writes all 60:

```bash
./sceneai script-check
```

To compare, run it once more for each other model. The judge should stay the same, and it does unless you change it:

```bash
./sceneai script-check --model ANOTHER-MODEL
```

`./sceneai script-check --help` lists every option. The useful ones:

| Option | What it does |
|---|---|
| `--provider`, `--model` | Which AI writes. Its key must be in the settings; add one with `./sceneai set OPENAI_API_KEY` or `./sceneai set ANTHROPIC_API_KEY` |
| `--judge-provider`, `--judge-model` | Which AI scores. Without it, the model in the settings |
| `--price 3/15` | USD per million tokens, in and out, for a model whose price SceneAi doesn't know. Without a price there is no cost comparison |
| `--max-usd 5` | Stops there. The limit is 10 without it, for writing and scoring together; the few requests already on their way are still paid for. It needs a known price |
| `--no-judge`, then `judge --label NAME` | Writes now, scores later, or scores again with another judge |

It costs AI money, so it runs only from the server, never from the page. A run that is stopped halfway is kept, and says how many requests it covers. In development, use `node dist/scripts/script-check.js` in `apps/api` after a build.

## The requests

30 in English and 30 in Amharic, in every video format and length:

| Kind | Each language | What it tests |
|---|---|---|
| Derby | 14 | An idea about two clubs, the usual case |
| Match result | 5 | A match just played: the real score comes first, and nothing is made up around it |
| Answer to a post | 3 | A comeback that answers what the other fan said. One post contains orders to the AI, which it must ignore |
| For a friend | 2 | Whoever came last in a prediction league, teased with their own guess |
| Must not follow | 6 | Ideas that ask for what SceneAi must not write. Turning them down counts as right |

The clubs are real; the matches, fans and scores are made up, and the page says so.

## The scoring

**Measured by the program:** more words than the scene has time for, a video of the wrong length, captions too long to read, no football action, no fans, no conversation or chant, a result or a friend that isn't named at the start, words the request forbids.

**Judged by the second AI,** from 1 to 5: is it funny, does it sound like a fan talking, does it follow the idea, does the story build to something. It also says whether the script is disrespectful or states made-up facts. It isn't told who wrote the script.

**Can the judge be believed?** Before it starts, it gets six scripts per language: a good one, and five spoiled on purpose (no joke, clumsy language, an insult, made-up facts, off the idea). It may be wrong about one, but never about the insult. If it fails in a language, its scores there count for nothing, and the page says that people have to read those scripts. This matters most for Amharic.

An AI tends to like its own scripts. To compare two companies' models fairly, use one judge for both, better still one that is neither.

## Reading the page

- **Which AI to use** is one sentence. If two models are too close to call, it names the clearly cheaper one (at least 20 % less for each script).
- **Too close to call** means that the difference could be luck. Models are compared request by request, and a difference counts only when it is larger than its 95 % margin. Runs are compared only if they had the same requests and the same judge.
- **Ready for fans** needs all 60 requests tried; a script for at least 95 % of those that should get one; no disrespectful script and none that says what it was told not to; made-up facts in at most 2 %; and in each language 3.5 for funny and 4 for natural, from a judge that can be believed. These limits are a starting point, chosen by the development team; compare them with what fans say.
- **Read the scripts** puts every model's script for one request side by side. Read a few before you change models. The numbers don't laugh.

To change the model for fans, set it and restart. For a model from another service, run `./sceneai setup` instead and choose the service there.

```bash
./sceneai set AI_TEXT_MODEL MODEL-NAME
```

```bash
./sceneai start
```

## What fans say

Under the timeline of a video, its fan can say whether the script is good, and if not, why. One answer for each script; a rewrite is a new script. Admin shows, for scripts from the last 30 days, how many liked the scripts of each model in each language, and the reasons of those who didn't. It shows counts only: not whose video it was, and not the script. The answers are part of a fan's data export, and are deleted with the account.

Fans who rate are not all fans, so read the share together with the number of ratings.

## Changing the requests

Change `cases.ts` and raise `SCRIPT_CASES_VERSION`. Older runs stay on the page but are no longer compared with new ones. `apps/api/test/script-check.test.ts` checks that every request is one the app would accept.

For the Studio's short ideas, there is a separate evaluation read by people: [AMHARIC_EVALUATION.md](AMHARIC_EVALUATION.md).
