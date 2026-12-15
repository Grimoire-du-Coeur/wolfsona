import { render } from 'preact';
import { serverEndpoints } from './core/config.js';
import type { SocketHandlers } from './core/ports.js';
import { App } from './ui/App.js';
import { createController } from './ui/controller.js';

const root = document.getElementById('app');

if (root) {
  const controller = createController({
    endpoints: serverEndpoints(import.meta.env.VITE_SERVER_URL),
    openSocket(url: string, handlers: SocketHandlers) {
      const socket = new WebSocket(url);
      socket.addEventListener('open', () => {
        handlers.onOpen();
      });
      socket.addEventListener('message', (event: MessageEvent<unknown>) => {
        if (typeof event.data === 'string') handlers.onMessage(event.data);
      });
      socket.addEventListener('close', (event) => {
        handlers.onClose(event.code);
      });
      return {
        send: (data: string) => {
          if (socket.readyState === WebSocket.OPEN) socket.send(data);
        },
        close: (code?: number) => {
          socket.close(code);
        },
      };
    },
    storage: window.localStorage,
    clock: () => Date.now(),
    scheduler: {
      schedule: (callback, delayMs) => window.setTimeout(callback, delayMs),
      cancel: (handle) => {
        window.clearTimeout(handle as number);
      },
    },
    fetch: (url, init) => fetch(url, init),
    navigatorLanguage: navigator.language,
    origin: window.location.origin,
    search: window.location.search,
    setUrl: (url) => {
      window.history.replaceState(null, '', url);
    },
    setDocumentLanguage: (locale) => {
      document.documentElement.lang = locale;
    },
    copyText: async (text) => {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    },
  });
  render(<App controller={controller} />, root);
  controller.start();
}
