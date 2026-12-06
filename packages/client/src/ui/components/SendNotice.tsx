import { useT } from '../app-context.js';

export interface SendNoticeProps {
  /** Identifiant à référencer par `aria-describedby` des boutons grisés. */
  readonly id: string;
  /** L'envoi est impossible : explique pourquoi les boutons sont grisés. */
  readonly blocked: boolean;
  /** Un envoi vient d'échouer malgré tout (connexion tombée entre le clic et l'envoi). */
  readonly failed?: boolean;
}

/** Raison écrite d'un bouton d'envoi grisé ; n'affiche rien quand tout va bien. */
export function SendNotice(props: SendNoticeProps) {
  const t = useT();
  const shown = props.blocked || props.failed === true;
  if (!shown) return null;
  return (
    <p class="send-notice" id={props.id} role={props.blocked ? undefined : 'alert'}>
      {t('connection.sendImpossible')}
    </p>
  );
}
