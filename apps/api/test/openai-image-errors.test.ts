import { describe, expect, it } from 'vitest';
import { imageError } from '../src/modules/ai/image/openai.provider';

const reply = (status: number, error?: { code?: string; message?: string }) => new Response(JSON.stringify(error ? { error } : {}), { status });

describe('OpenAI image errors', () => {
  it('a 403 logs OpenAI’s reason and what to check, and tells the fan it is a setup problem', async () => {
    const err = await imageError(reply(403, { message: 'Your organization must be verified to use the model `gpt-image-1`.' }), 'gpt-image-1');
    expect(err.message).toContain('openai 403: Your organization must be verified');
    expect(err.message).toContain('verify the organisation');
    expect(err.retryable).toBe(false);
    expect(err.userMessage).toBe('Image generation is not set up correctly yet. Please try again later.');
  });

  it('a 404 names the model setting; a 401 the key', async () => {
    expect((await imageError(reply(404, { message: 'The model `nope` does not exist.' }), 'nope')).message).toContain('model "nope" not found: check OPENAI_IMAGE_MODEL');
    expect((await imageError(reply(401, { message: 'Incorrect API key provided.' }), 'm')).message).toContain('check OPENAI_API_KEY');
  });

  it('keeps the safety message for declined prompts and retries busy or failing upstreams', async () => {
    const declined = await imageError(reply(400, { code: 'moderation_blocked', message: 'Rejected by the safety system.' }), 'm');
    expect(declined.userMessage).toBe('That image idea was declined by the image model. Try a different description.');
    expect((await imageError(reply(429, { message: 'Rate limit reached' }), 'm')).retryable).toBe(true);
    expect((await imageError(reply(503), 'm')).retryable).toBe(true);
    expect((await imageError(new Response('not json', { status: 403 }), 'm')).message).toContain('openai 403: (no message)');
  });
});
