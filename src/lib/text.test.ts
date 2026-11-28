import { describe, expect, it } from 'vitest';
import type { CircusError } from '../api/types';
import { errorDetail, launchedText, quote } from './text';

const failure = (stderrTail: string | null): CircusError => ({
  kind: 'failed',
  message: 'Could not turn on',
  exit_code: null,
  stderr_tail: stderrTail,
});

describe('errorDetail', () => {
  it('adds the stderr tail to the message when there is one', () => {
    expect(errorDetail(failure(null))).toBe('Could not turn on');
    expect(errorDetail(failure('claude: no hook'))).toBe('Could not turn on\nclaude: no hook');
    expect(errorDetail(failure(''))).toBe('Could not turn on');
  });
});

describe('launchedText', () => {
  it('names where the terminal opened, or says it would have', () => {
    expect(launchedText({ command: 'x', launched: true, via: 'iterm2' }, 'the sign-in')).toBe(
      'Opened the sign-in in iTerm2',
    );
    expect(launchedText({ command: 'x', launched: true, via: 'custom' }, 'the sign-in')).toBe(
      'Opened the sign-in in the terminal',
    );
    expect(launchedText({ command: 'x', launched: false, via: 'iterm2' }, 'the sign-in')).toBe(
      'Dry run — would open the sign-in',
    );
  });
});

describe('quote', () => {
  it('wraps a label in curly quotes', () => {
    expect(quote('Work')).toBe('“Work”');
  });
});
