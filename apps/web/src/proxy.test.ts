import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it } from 'vitest';
import { proxy } from './proxy';

const directive = (name: string) => {
  const csp = proxy(new NextRequest('http://localhost:3000/home')).headers.get('Content-Security-Policy') ?? '';
  return csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? '';
};

afterEach(() => {
  delete process.env.MEDIA_PUBLIC_ORIGIN;
});

describe('page security policy: media sources', () => {
  it('allows only this site and https media by default', () => {
    expect(directive('media-src')).toBe("media-src 'self' blob: https:");
    expect(directive('img-src')).toBe("img-src 'self' data: blob: https:");
  });

  it('adds the storage address it is given (Docker: http://localhost:9010)', () => {
    process.env.MEDIA_PUBLIC_ORIGIN = 'http://localhost:9010';
    expect(directive('media-src')).toBe("media-src 'self' blob: https: http://localhost:9010");
    expect(directive('img-src')).toBe("img-src 'self' data: blob: https: http://localhost:9010");
  });

  it('uses only the origin, and ignores anything that is not an http(s) address', () => {
    process.env.MEDIA_PUBLIC_ORIGIN = 'http://localhost:9010/sceneai-media/x?y=1';
    expect(directive('media-src')).toBe("media-src 'self' blob: https: http://localhost:9010");
    for (const bad of ["http://x; script-src 'unsafe-inline'", 'javascript:alert(1)', 'not a url', '*']) {
      process.env.MEDIA_PUBLIC_ORIGIN = bad;
      expect(directive('media-src')).toBe("media-src 'self' blob: https:");
      expect(directive('script-src')).not.toContain('unsafe-inline');
    }
  });
});
