import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_BASE_URL, loadConfig } from '../../src/config.js';

describe('loadConfig', () => {
  it('requires an API key', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({ KSENSE_API_KEY: '   ' })).toThrow(ConfigError);
  });

  it('applies defaults', () => {
    expect(loadConfig({ KSENSE_API_KEY: 'k' })).toEqual({
      apiKey: 'k',
      baseUrl: DEFAULT_BASE_URL,
      pageSize: 20,
      timeoutMs: 10_000,
      maxRetries: 6,
    });
  });

  it('validates numeric overrides', () => {
    expect(loadConfig({ KSENSE_API_KEY: 'k', KSENSE_PAGE_SIZE: '5' }).pageSize).toBe(5);
    expect(() => loadConfig({ KSENSE_API_KEY: 'k', KSENSE_PAGE_SIZE: '50' })).toThrow(/between 1 and 20/);
    expect(() => loadConfig({ KSENSE_API_KEY: 'k', KSENSE_TIMEOUT_MS: 'fast' })).toThrow(ConfigError);
  });

  it('rejects a base URL with a query string or fragment, which would swallow request paths', () => {
    const withQuery = { KSENSE_API_KEY: 'k', KSENSE_BASE_URL: 'https://assessment.ksensetech.com/api?env=x' };
    const withFragment = { KSENSE_API_KEY: 'k', KSENSE_BASE_URL: 'https://assessment.ksensetech.com/api#top' };
    expect(() => loadConfig(withQuery)).toThrow(/must not contain a query string or fragment/);
    expect(() => loadConfig(withFragment)).toThrow(ConfigError);
  });

  it('rejects a bare trailing "?" or "#", which the URL parser would otherwise hide', () => {
    for (const suffix of ['?', '#']) {
      const env = { KSENSE_API_KEY: 'k', KSENSE_BASE_URL: `https://assessment.ksensetech.com/api${suffix}` };
      expect(() => loadConfig(env)).toThrow(/must not contain a query string or fragment/);
    }
  });

  it('allows plain http only for localhost, so the API key is never sent unencrypted', () => {
    expect(() => loadConfig({ KSENSE_API_KEY: 'k', KSENSE_BASE_URL: 'http://assessment.ksensetech.com/api' })).toThrow(
      /must use https:\/\//,
    );
    for (const host of ['localhost:3000', '127.0.0.1:8080', '[::1]:9000']) {
      expect(loadConfig({ KSENSE_API_KEY: 'k', KSENSE_BASE_URL: `http://${host}/api` }).baseUrl).toBe(
        `http://${host}/api`,
      );
    }
  });

  it('accepts only http and https base URLs', () => {
    expect(() => loadConfig({ KSENSE_API_KEY: 'k', KSENSE_BASE_URL: 'ftp://example.com/api' })).toThrow(
      /must start with https:\/\/ or http:\/\//,
    );
    expect(() => loadConfig({ KSENSE_API_KEY: 'k', KSENSE_BASE_URL: 'file:///C:/api' })).toThrow(ConfigError);
    expect(loadConfig({ KSENSE_API_KEY: 'k', KSENSE_BASE_URL: 'http://127.0.0.1:8080/api' }).baseUrl).toBe(
      'http://127.0.0.1:8080/api',
    );
  });

  it('never includes the key in error messages', () => {
    try {
      loadConfig({ KSENSE_API_KEY: 'secret-key', KSENSE_BASE_URL: 'not a url' });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).not.toContain('secret-key');
    }
  });
});
