import type { ComponentChildren } from 'preact';

export interface ButtonProps {
  readonly children: ComponentChildren;
  readonly variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  readonly type?: 'button' | 'submit';
  readonly disabled?: boolean;
  readonly busy?: boolean;
  readonly onClick?: () => void;
  readonly ariaLabel?: string;
  readonly describedBy?: string | undefined;
}

/** Bouton web standard : `<button>`, cible tactile de 44 px, état occupé annoncé. */
export function Button(props: ButtonProps) {
  const { variant = 'primary', type = 'button', disabled = false, busy = false } = props;
  return (
    <button
      class={`btn btn--${variant}`}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy ? 'true' : undefined}
      aria-label={props.ariaLabel}
      aria-describedby={props.describedBy}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}
