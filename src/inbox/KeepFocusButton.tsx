import type { ButtonHTMLAttributes, ReactElement } from 'react';

export type KeepFocusButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'type' | 'tabIndex' | 'onMouseDown'
>;

export function KeepFocusButton(props: KeepFocusButtonProps): ReactElement {
  return <button {...props} type="button" onMouseDown={(event) => event.preventDefault()} />;
}
