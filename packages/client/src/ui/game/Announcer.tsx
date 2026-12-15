import { useEffect, useRef, useState } from 'preact/hooks';
import type { PlayerView } from '@wolfsona/shared';
import { announcementsFor, formatAnnouncement, spokenEvents } from '../../core/gameView.js';
import { formatEvent } from '../../core/i18n/i18n.js';
import { useApp } from '../app-context.js';

/**
 * Seule région `aria-live` de la partie : changement de phase, « c'est ton tour », mort, puis
 * les nouveaux événements du journal. Toujours montée, y compris quand l'onglet Journal est
 * fermé sur mobile (un panneau masqué ne serait pas annoncé). Rien à la première vue.
 */
export function Announcer(props: { readonly view: PlayerView }) {
  const { state } = useApp().snapshot;
  const { view } = props;
  const previous = useRef<PlayerView | null>(null);
  const [text, setText] = useState('');
  useEffect(() => {
    const before = previous.current;
    previous.current = view;
    if (before === null) return;
    const lines = [
      ...announcementsFor(before, view).map((a) => formatAnnouncement(state.locale, a)),
      ...spokenEvents(view.events, before.events.length).map((e) =>
        formatEvent(state.locale, e, state.lobby, view.you.id),
      ),
    ];
    // Une même phrase n'est lue qu'une fois (ex. mort du joueur : annonce + journal).
    if (lines.length > 0) setText([...new Set(lines)].join(' '));
  }, [view, state.locale, state.lobby]);
  return (
    <div class="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {text}
    </div>
  );
}
