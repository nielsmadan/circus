import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Modal } from './Modal';

function Dialog() {
  return (
    <Modal labelledBy="title" panelClassName="">
      <h2 id="title">Pick one</h2>
      <div style={{ display: 'none' }}>
        <button type="button">CSS hidden</button>
      </div>
      <button type="button" disabled>
        Disabled
      </button>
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
    expect(selected).toHaveFocus();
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

function DialogExample({
  open,
  opener = 'enabled',
  other = false,
}: {
  readonly open: boolean;
  readonly opener?: 'enabled' | 'disabled' | 'removed';
  readonly other?: boolean;
}) {
  return (
    <>
      <div data-focus-return="fallback">
        {opener !== 'removed' && (
          <button type="button" disabled={opener === 'disabled'}>
            More
          </button>
        )}
      </div>
      <input id="fallback" aria-label="Search" />
      {open && <Dialog />}
      {other && (
        <Modal labelledBy="other-title" panelClassName="">
          <h2 id="other-title">Other dialog</h2>
          <button type="button">Done</button>
        </Modal>
      )}
    </>
  );
}

describe('Modal focus restoration', () => {
  it('returns to the enabled opener', () => {
    const { rerender } = render(<DialogExample open={false} />);
    const button = screen.getByRole('button', { name: 'More' });
    button.focus();
    rerender(<DialogExample open />);
    rerender(<DialogExample open={false} />);
    expect(button).toHaveFocus();
  });

  it.each(['removed', 'disabled'] as const)('uses the fallback when the opener is %s', (opener) => {
    const { rerender } = render(<DialogExample open={false} />);
    screen.getByRole('button', { name: 'More' }).focus();
    rerender(<DialogExample open />);
    rerender(<DialogExample open={false} opener={opener} />);
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveFocus();
  });

  it('preserves focus in a different active dialog', () => {
    const { rerender } = render(<DialogExample open={false} />);
    screen.getByRole('button', { name: 'More' }).focus();
    rerender(<DialogExample open />);
    rerender(<DialogExample open other />);
    rerender(<DialogExample open={false} opener="removed" other />);
    expect(screen.getByRole('button', { name: 'Done' })).toHaveFocus();
  });
});
