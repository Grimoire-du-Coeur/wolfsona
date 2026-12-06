import { useId } from 'preact/hooks';
import type { Ref } from 'preact';

export interface FieldProps {
  readonly label: string;
  readonly value: string;
  readonly onInput?: (value: string) => void;
  readonly placeholder?: string;
  readonly hint?: string;
  readonly name?: string;
  readonly autoComplete?: string;
  readonly maxLength?: number;
  readonly readOnly?: boolean;
  readonly capitalize?: boolean;
  readonly invalid?: boolean;
  readonly inputRef?: Ref<HTMLInputElement>;
  readonly autoFocus?: boolean;
}

/** Libellé visible + champ texte standard (`<label for>`), aide liée par `aria-describedby`. */
export function Field(props: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div class="field">
      <label class="field__label" for={id}>
        {props.label}
      </label>
      <input
        id={id}
        class={props.capitalize === true ? 'field__input field__input--code' : 'field__input'}
        type="text"
        name={props.name}
        value={props.value}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        readOnly={props.readOnly}
        autoComplete={props.autoComplete}
        autoCapitalize={props.capitalize === true ? 'characters' : 'off'}
        autoFocus={props.autoFocus}
        spellcheck={false}
        aria-invalid={props.invalid === true ? 'true' : undefined}
        aria-describedby={props.hint === undefined ? undefined : hintId}
        {...(props.inputRef === undefined ? {} : { ref: props.inputRef })}
        onInput={(event) => props.onInput?.(event.currentTarget.value)}
      />
      {props.hint === undefined ? null : (
        <p class="field__hint" id={hintId}>
          {props.hint}
        </p>
      )}
    </div>
  );
}
