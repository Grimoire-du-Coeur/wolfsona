import type { ComponentChildren } from 'preact';

/** Liste standard `<ul>` ; chaque ligne est un `<li>`. */
export function List(props: { readonly children: ComponentChildren; readonly label?: string }) {
  return (
    <ul class="list" aria-label={props.label}>
      {props.children}
    </ul>
  );
}

export function ListItem(props: {
  readonly children: ComponentChildren;
  readonly emphasis?: boolean;
}) {
  return (
    <li class={props.emphasis === true ? 'list__item list__item--self' : 'list__item'}>
      {props.children}
    </li>
  );
}
