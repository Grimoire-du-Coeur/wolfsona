import { describe, expect, it } from 'vitest';
import { DEFAULT_SERVER_URL, serverEndpoints } from './config.js';

describe('serverEndpoints', () => {
  it('utilise localhost:3000 par défaut', () => {
    expect(serverEndpoints(undefined)).toEqual({
      http: DEFAULT_SERVER_URL,
      ws: 'ws://localhost:3000',
    });
    expect(serverEndpoints('  ').http).toBe(DEFAULT_SERVER_URL);
  });

  it('dérive wss depuis https', () => {
    expect(serverEndpoints('https://api.example.com')).toEqual({
      http: 'https://api.example.com',
      ws: 'wss://api.example.com',
    });
  });

  it('retire la barre finale et garde le chemin', () => {
    expect(serverEndpoints('http://exemple.test:8080/base/')).toEqual({
      http: 'http://exemple.test:8080/base',
      ws: 'ws://exemple.test:8080/base',
    });
  });

  it('refuse une adresse invalide', () => {
    expect(() => serverEndpoints('pas une url')).toThrow();
  });
});
