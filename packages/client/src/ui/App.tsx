import { useEffect, useState } from 'preact/hooks';
import { screenOf } from '../core/screen.js';
import { AppContext } from './app-context.js';
import type { Controller } from './controller.js';
import { Closed } from './screens/Closed.js';
import { End } from './screens/End.js';
import { Game } from './screens/Game.js';
import { Home } from './screens/Home.js';
import { Lobby } from './screens/Lobby.js';

import './styles/index.css';

/** Choisit l'écran d'après l'état du store et se réabonne à chaque changement. */
export function App(props: { readonly controller: Controller }) {
  const { controller } = props;
  const [snapshot, setSnapshot] = useState(controller.getSnapshot());
  useEffect(() => {
    setSnapshot(controller.getSnapshot());
    return controller.subscribe(() => {
      setSnapshot(controller.getSnapshot());
    });
  }, [controller]);

  const screen = screenOf(snapshot.state);
  return (
    <AppContext.Provider value={{ controller, snapshot }}>
      {screen === 'home' ? <Home /> : null}
      {screen === 'lobby' ? <Lobby /> : null}
      {screen === 'game' ? <Game /> : null}
      {screen === 'end' ? <End /> : null}
      {screen === 'closed' ? <Closed /> : null}
    </AppContext.Provider>
  );
}
