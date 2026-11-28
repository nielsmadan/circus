import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Modal } from './Modal';

function Dialog() {
  return (
    <Modal labelledBy="title" panelClassName="">
      <h2 id="title">Pick one</h2>
      <div role="radiogroup" aria-label="Provider">
        <button type="button" role="radio" aria-checked={false} tabIndex={-1}>
          First
        </button>
        <button type="button" role="radio" aria-checked tabIndex={0}>
          Second
        </button>
      </div>
      <button type="button">Cancel</button>
      <button type="button">Add</button>
    </Modal>
  );
}

describe('Modal focus trap', () => {
  it('wraps Shift+Tab from the first tab stop of a roving group to the last control', () => {
    render(<Dialog />);
    const selected = screen.getByRole('radio', { name: 'Second' });
    selected.focus();
    fireEvent.keyDown(selected, { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: 'Add' })).toHaveFocus();
  });

  it('wraps Tab from the last control to the selected radio, not an untabbable one', () => {
    render(<Dialog />);
    const last = screen.getByRole('button', { name: 'Add' });
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(screen.getByRole('radio', { name: 'Second' })).toHaveFocus();
  });
});
