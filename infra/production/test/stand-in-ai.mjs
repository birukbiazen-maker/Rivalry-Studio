// A stand-in AI text service for rehearsals (OpenAI's chat API): it knows three answers, one per
// thing SceneAi asks for. Never part of a real site.
import { createServer } from 'node:http';

const scene = (narration, caption, pitchMoment = null, fanScene = null) => ({
  narration, caption, visualPrompt: 'Cartoon fans at a derby', durationSec: 5, motion: 'zoom_in', transition: 'cut', pitchMoment, fanScene, lines: null, chant: null,
});
const answers = {
  ideas: { en: 'Welcome to derby day!', am: 'እንኳን ወደ ደርቢ ቀን በደህና መጡ!' },
  moderation: { verdict: 'allow', categories: [], rationale: 'Friendly banter.' },
  storyboard: {
    title: 'The rehearsal derby',
    logline: 'A goal that was never a goal.',
    scenes: [
      scene('He shoots, and the whole stadium holds its breath.', 'HE SHOOTS', 'screamer'),
      scene('Offside. The celebration is over before it began.', 'OFFSIDE', 'var_offside'),
      scene('See you at the next derby.', 'NEXT TIME'),
    ],
    hashtags: ['derby'],
    factRefs: [],
  },
  // The same scores for every script, so the script check must find that this judge can't be believed.
  judge: { why: 'A stand-in read nothing.', bestLine: '', problems: [], funny: 4, natural: 4, onBrief: 4, story: 4, respectful: true, madeUpFacts: false },
};

createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const reply = (status, json) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));
    if (req.headers.authorization !== 'Bearer rehearsal-ai-key') return reply(401, { error: { message: 'Incorrect API key provided' } });
    const answer = answers[JSON.parse(body || '{}').response_format?.json_schema?.name];
    if (!answer) return reply(400, { error: { message: 'unknown question' } });
    return reply(200, { model: 'stand-in', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  });
}).listen(8080);
