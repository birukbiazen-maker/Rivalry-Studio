// A stand-in Telegram for rehearsals: signs one made-up person in with a really signed token, and
// prints the messages it is asked to send. Never part of a real site.
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';

const issuer = 'http://telegram:8080';
const [client, secret, token] = ['4200', 'rehearsal-login-secret', '4200:rehearsal-bot-token'];
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const part = (json) => Buffer.from(JSON.stringify(json)).toString('base64url');
const idToken = () => {
  const now = Math.floor(Date.now() / 1000);
  const body = `${part({ alg: 'RS256', kid: 'one' })}.${part({ iss: issuer, aud: client, sub: 'rehearsal', iat: now, exp: now + 600, id: 77001, name: 'Rehearsal Fan', given_name: 'Rehearsal' })}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`;
};

createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const reply = (status, json) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));
    if (req.url === '/.well-known/jwks.json') return reply(200, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'one', alg: 'RS256', use: 'sig' }] });
    if (req.url === '/token') {
      if (req.headers.authorization !== `Basic ${Buffer.from(`${client}:${secret}`).toString('base64')}`) return reply(401, { error: 'invalid_client' });
      // The rehearsal hands in the challenge as the code, so only the browser that asked can use it.
      const form = new URLSearchParams(body);
      const mine = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') === form.get('code');
      return mine ? reply(200, { id_token: idToken() }) : reply(400, { error: 'invalid_grant' });
    }
    if (!req.url.startsWith(`/bot${token}/`)) return reply(401, { ok: false, error_code: 401, description: 'Unauthorized' });
    if (req.url.endsWith('/getMe')) return reply(200, { ok: true, result: { id: Number(client), is_bot: true, username: 'rehearsal_bot' } });
    console.log(`message ${body}`);
    return reply(200, { ok: true, result: { message_id: 1 } });
  });
}).listen(8080);
