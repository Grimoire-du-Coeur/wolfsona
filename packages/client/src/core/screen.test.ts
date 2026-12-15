import { describe, expect, it } from 'vitest';
import { codeFromSearch, countdownFraction, inviteLink, screenOf } from './screen.js';
import { makeLobby, makeView, stateWith } from './fixtures.js';

const session = { code: 'ABCDE', playerId: 'p1', token: 't' };

describe('screenOf', () => {
  it('montre l’accueil sans session, même connecté ou en erreur', () => {
    expect(screenOf(stateWith({}))).toBe('home');
    expect(
      screenOf(stateWith({ connection: 'connected', lastError: { code: 'NAME_TAKEN' } })),
    ).toBe('home');
    expect(screenOf(stateWith({ session }))).toBe('home');
  });

  it('suit le statut du salon', () => {
    expect(screenOf(stateWith({ session, lobby: makeLobby() }))).toBe('lobby');
    expect(
      screenOf(stateWith({ session, lobby: makeLobby({ status: 'playing' }), view: makeView() })),
    ).toBe('game');
    // Le statut `ended` précède la vue finale : pas d'écran de fin sans elle.
    expect(screenOf(stateWith({ session, lobby: makeLobby({ status: 'ended' }) }))).toBe('game');
    expect(
      screenOf(stateWith({ session, lobby: makeLobby({ status: 'ended' }), view: makeView() })),
    ).toBe('game');
    expect(
      screenOf(
        stateWith({
          session,
          lobby: makeLobby({ status: 'playing' }),
          view: makeView({ phase: 'ended' }),
        }),
      ),
    ).toBe('end');
  });

  it('une fermeture l’emporte sur tout', () => {
    expect(screenOf(stateWith({ session, lobby: makeLobby(), closedCode: 'KICKED' }))).toBe(
      'closed',
    );
  });
});

describe('codeFromSearch', () => {
  it('lit et normalise le code', () => {
    expect(codeFromSearch('?code=ab cde')).toBe('ABCDE');
    expect(codeFromSearch('?code=abcde&x=1')).toBe('ABCDE');
  });
  it('refuse l’absent et l’invalide', () => {
    expect(codeFromSearch('')).toBeNull();
    expect(codeFromSearch('?code=')).toBeNull();
    expect(codeFromSearch('?code=../../x')).toBeNull();
  });
});

describe('inviteLink', () => {
  it('assemble origine et code', () => {
    expect(inviteLink('https://wolfsona.example/', 'abcde')).toBe(
      'https://wolfsona.example/?code=ABCDE',
    );
  });
});

describe('countdownFraction', () => {
  it('borne le résultat entre 0 et 1', () => {
    expect(countdownFraction(500, 1000)).toBe(0.5);
    expect(countdownFraction(2000, 1000)).toBe(1);
    expect(countdownFraction(-5, 1000)).toBe(0);
    expect(countdownFraction(10, 0)).toBe(0);
  });
});
