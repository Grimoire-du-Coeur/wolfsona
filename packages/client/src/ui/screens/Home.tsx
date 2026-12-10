import { useState } from 'preact/hooks';
import { ARCANA, ROLES, ROLE_IDS } from '@wolfsona/shared';
import { errorMessage } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';
import { ArcanaCard } from '../components/ArcanaCard.js';
import { Button } from '../components/Button.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { Field } from '../components/Field.js';
import { Header } from '../components/Header.js';

/** Accueil : le titre en collage, et d'emblée les deux gestes de travail (créer, rejoindre). */
export function Home() {
  const { controller, snapshot } = useApp();
  const t = useT();
  const { state, busy, localError } = snapshot;
  const [name, setName] = useState(snapshot.name);
  const [code, setCode] = useState(state.prefillCode ?? '');

  const errorCode = state.lastError?.code ?? localError;
  const message =
    errorCode === null
      ? null
      : errorCode === 'BAD_TOKEN'
        ? t('home.sessionExpired')
        : errorMessage(state.locale, errorCode);
  // Le champ fautif est marqué en plus du message (jamais la couleur seule : le bandeau le dit).
  const nameInvalid = errorCode === 'NAME_INVALID' || errorCode === 'NAME_TAKEN';
  const codeInvalid =
    errorCode === 'ROOM_NOT_FOUND' ||
    errorCode === 'ROOM_FULL' ||
    errorCode === 'GAME_ALREADY_STARTED';

  return (
    <div class="home">
      <a class="skip" href="#entree">
        {t('home.skipToForm')}
      </a>
      <span class="home__numeral" aria-hidden="true">
        {ARCANA[ROLES.MOON.arcana].numeral}
      </span>
      <Header />
      <main class="home__main">
        <div class="home__intro">
          <h1 class="collage">
            <span class="collage__band collage__band--paper">{t('home.bandOne')}</span>
            <br />
            <span class="collage__band collage__band--ink">{t('home.bandTwo')}</span>
          </h1>
          <p class="home__pitch">{t('home.pitch')}</p>
        </div>
        <form
          id="entree"
          class="deal"
          onSubmit={(event) => {
            event.preventDefault();
            if (code.trim() === '') void controller.createRoom(name);
            else void controller.joinRoom(code, name);
          }}
        >
          <h2 class="deal__title">{t('home.panelTitle')}</h2>
          {message === null ? null : (
            <ErrorBanner
              message={message}
              onDismiss={() => {
                controller.dismissError();
              }}
            />
          )}
          <Field
            label={t('home.nameLabel')}
            value={name}
            placeholder={t('home.namePlaceholder')}
            name="name"
            autoComplete="nickname"
            maxLength={24}
            invalid={nameInvalid}
            autoFocus={state.prefillCode !== null}
            onInput={setName}
          />
          <Button
            busy={busy}
            onClick={() => {
              void controller.createRoom(name);
            }}
          >
            {busy ? t('home.creating') : t('home.create')}
          </Button>
          <p class="deal__or">{t('home.or')}</p>
          <Field
            label={t('home.codeLabel')}
            value={code}
            placeholder={t('home.codePlaceholder')}
            hint={t('home.codeHint')}
            name="code"
            maxLength={8}
            invalid={codeInvalid}
            capitalize
            onInput={(value) => {
              setCode(value.toUpperCase());
            }}
          />
          <Button type="submit" variant="secondary" busy={busy}>
            {busy ? t('home.joining') : t('home.join')}
          </Button>
          <p class="deal__rules">{t('home.rules')}</p>
        </form>
      </main>
      <section class="hand" aria-labelledby="hand-title">
        <h2 class="hand__title" id="hand-title">
          {t('home.hand')}
        </h2>
        <ul class="hand__cards">
          {ROLE_IDS.map((role) => (
            <li key={role}>
              <ArcanaCard role={role} variant="thumb" />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
