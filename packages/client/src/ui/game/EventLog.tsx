import { useEffect, useRef } from 'preact/hooks';
import type { PlayerView } from '@wolfsona/shared';
import { formatEvent } from '../../core/i18n/i18n.js';
import { useApp, useT } from '../app-context.js';

/**
 * Journal : les événements de la vue dans l'ordre reçu. Les nouveaux sont marqués d'un mot et
 * d'un cadre. L'annonce vocale est faite par `Announcer` (toujours monté).
 */
export function EventLog(props: { readonly view: PlayerView; readonly freshFrom: number }) {
  const { state } = useApp().snapshot;
  const t = useT();
  const { events } = props.view;
  const selfId = props.view.you.id;
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = list.current;
    if (element !== null) element.scrollTop = element.scrollHeight;
  }, [events.length]);
  return (
    <section class="log" aria-labelledby="log-title">
      <h2 class="log__title" id="log-title">
        {t('log.title')}
      </h2>
      <div class="log__scroll" ref={list} tabIndex={0} role="region" aria-labelledby="log-title">
        {events.length === 0 ? (
          <p class="log__empty">{t('log.empty')}</p>
        ) : (
          <ol class="log__list">
            {events.map((event, index) => {
              const fresh = index >= props.freshFrom;
              return (
                <li key={index} class={fresh ? 'log__item log__item--new' : 'log__item'}>
                  {fresh ? <span class="tag tag--new">{t('log.new')}</span> : null}
                  <span>{formatEvent(state.locale, event, state.lobby, selfId)}</span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
