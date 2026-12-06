import { useEffect, useRef, useState } from 'preact/hooks';
import type { ChatChannel } from '@wolfsona/protocol';
import { isChatError, phaseSignature, readOnlyReason } from '../../core/gameView.js';
import { CHANNEL_KEYS, errorMessage } from '../../core/i18n/i18n.js';
import { chatChannels, chatOf, defaultChannel } from '../../core/selectors.js';
import { useApp, useT } from '../app-context.js';
import { useCanSend, useSendAttempt } from '../hooks.js';
import { Button } from './Button.js';
import { SendNotice } from './SendNotice.js';
import { Tabs } from './Tabs.js';

/**
 * Chat à canaux (public, loups, morts) selon `chatChannels`. Pseudos et messages sont rendus en
 * texte (jamais en HTML). Les refus du serveur s'affichent ici, traduits.
 */
export function Chat() {
  const { controller, snapshot } = useApp();
  const t = useT();
  const { state } = snapshot;
  const channels = chatChannels(state);
  const [picked, setPicked] = useState<ChatChannel | null>(null);
  const signature = state.view === null ? '' : phaseSignature(state.view);
  useEffect(() => {
    setPicked(null);
  }, [signature]);
  const wanted = picked ?? defaultChannel(state.view);
  const current = channels.find((c) => c.channel === wanted) ??
    channels[0] ?? { channel: 'public' as const, canWrite: false };
  const messages = chatOf(state, current.channel);
  const [text, setText] = useState('');
  const canSend = useCanSend();
  const [failed, record] = useSendAttempt();
  const writable = current.canWrite && canSend;
  const log = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const element = log.current;
    if (element !== null) element.scrollTop = element.scrollHeight;
  }, [messages.length, current.channel]);

  const error =
    state.lastError !== null && isChatError(state.lastError.code) ? state.lastError : null;
  const inputId = 'chat-input';
  const reasonId = 'chat-reason';
  const noticeId = 'chat-send-notice';
  const describedBy = !current.canWrite ? reasonId : canSend && !failed ? undefined : noticeId;
  const body = (
    <section class="chat" aria-label={t('chat.title')}>
      <ul class="chat__log" role="log" ref={log} tabIndex={0}>
        {messages.length === 0 ? <li class="chat__empty">{t('chat.empty')}</li> : null}
        {messages.map((message) => (
          <li
            key={message.id}
            class={
              message.from === state.session?.playerId ? 'chat__msg chat__msg--self' : 'chat__msg'
            }
          >
            <span class="chat__name">{message.name}</span>
            <span class="chat__text">{message.text}</span>
          </li>
        ))}
      </ul>
      {error === null ? null : (
        <p class="chat__error" role="alert">
          {errorMessage(state.locale, error.code)}
        </p>
      )}
      <form
        class="chat__form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!writable || text.trim() === '') return;
          // Le texte n'est effacé que si l'envoi est parti : sinon on le garde pour réessayer.
          if (record(controller.sendChat(text, current.channel))) setText('');
        }}
      >
        <label class="sr-only" for={inputId}>
          {t('chat.title')}
        </label>
        <input
          id={inputId}
          class="field__input"
          type="text"
          value={text}
          maxLength={500}
          autoComplete="off"
          disabled={!writable}
          aria-describedby={describedBy}
          placeholder={t('chat.placeholder')}
          onInput={(event) => {
            setText(event.currentTarget.value);
          }}
        />
        <Button type="submit" variant="secondary" disabled={!writable} describedBy={describedBy}>
          {t('chat.send')}
        </Button>
      </form>
      <SendNotice id={noticeId} blocked={current.canWrite && !canSend} failed={failed} />
      {current.canWrite ? null : (
        <p class="chat__reason" id={reasonId}>
          {t(readOnlyReason(state.view, current.channel))}
        </p>
      )}
    </section>
  );

  if (channels.length < 2) return body;
  return (
    <Tabs
      label={t('chat.channelsLabel')}
      selected={current.channel}
      onSelect={(id) => {
        setPicked(id === 'wolves' || id === 'dead' ? id : 'public');
      }}
      tabs={channels.map((c) => ({ id: c.channel, label: t(CHANNEL_KEYS[c.channel]) }))}
    >
      {body}
    </Tabs>
  );
}
