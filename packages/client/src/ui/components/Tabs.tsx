import type { ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';

export interface TabItem {
  readonly id: string;
  readonly label: string;
}

export interface TabsProps {
  readonly label: string;
  readonly tabs: readonly TabItem[];
  readonly selected: string;
  readonly onSelect: (id: string) => void;
  /** Contenu du panneau de l'onglet sélectionné. */
  readonly children: ComponentChildren;
}

/** Onglets standard (`tablist`), navigation aux flèches, Début et Fin. */
export function Tabs(props: TabsProps) {
  const base = useId();
  const { tabs, selected } = props;
  const move = (from: number, step: number): void => {
    const next = tabs[(from + step + tabs.length) % tabs.length];
    if (next === undefined) return;
    props.onSelect(next.id);
    document.getElementById(`${base}-tab-${next.id}`)?.focus();
  };
  return (
    <div class="tabs">
      <div class="tabs__list" role="tablist" aria-label={props.label}>
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            id={`${base}-tab-${tab.id}`}
            class="tabs__tab"
            type="button"
            role="tab"
            aria-selected={tab.id === selected}
            aria-controls={`${base}-panel`}
            tabIndex={tab.id === selected ? 0 : -1}
            onClick={() => {
              props.onSelect(tab.id);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight') move(index, 1);
              else if (event.key === 'ArrowLeft') move(index, -1);
              else if (event.key === 'Home') move(0, 0);
              else if (event.key === 'End') move(tabs.length - 1, 0);
              else return;
              event.preventDefault();
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div
        class="tabs__panel"
        id={`${base}-panel`}
        role="tabpanel"
        aria-labelledby={`${base}-tab-${selected}`}
      >
        {props.children}
      </div>
    </div>
  );
}
