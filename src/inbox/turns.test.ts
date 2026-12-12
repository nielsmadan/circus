import { describe, expect, it } from 'vitest';
import { parseTurns } from './turns';

describe('parseTurns', () => {
  it('splits rl tail markers into user and assistant turns', () => {
    const text = '## USER\n\nWhy is it slow?\n\n## ASSISTANT\n\nThe cache was cold.\n';
    expect(parseTurns(text, false)).toEqual([
      { role: 'user', segments: [{ kind: 'prose', text: 'Why is it slow?' }] },
      { role: 'assistant', segments: [{ kind: 'prose', text: 'The cache was cold.' }] },
    ]);
  });

  it('keeps text before the first marker as a turn without a role', () => {
    expect(parseTurns('…end of an earlier reply\n\n## USER\n\nNext', true)).toEqual([
      { role: null, segments: [{ kind: 'prose', text: '…end of an earlier reply' }] },
      { role: 'user', segments: [{ kind: 'prose', text: 'Next' }] },
    ]);
  });

  it('separates fenced code from prose and keeps its indentation', () => {
    const text = '## ASSISTANT\n\nRun this:\n\n```sh\n  just check\n```\n\nThen push.\n';
    expect(parseTurns(text, false)[0]?.segments).toEqual([
      { kind: 'prose', text: 'Run this:' },
      { kind: 'code', text: '  just check' },
      { kind: 'prose', text: 'Then push.' },
    ]);
  });

  it('reads a role marker inside a code fence as code', () => {
    const text = '## ASSISTANT\n\n```md\n## USER\n```\n';
    expect(parseTurns(text, false)).toEqual([
      { role: 'assistant', segments: [{ kind: 'code', text: '## USER' }] },
    ]);
  });

  it('keeps the turns of a truncated tail that starts inside a code fence', () => {
    const text = '  x = 1\n```\n\nDone.\n\n## USER\n\nThanks\n\n## ASSISTANT\n\n```sh\nls\n```\n';
    expect(parseTurns(text, true)).toEqual([
      {
        role: null,
        segments: [
          { kind: 'code', text: '  x = 1' },
          { kind: 'prose', text: 'Done.' },
        ],
      },
      { role: 'user', segments: [{ kind: 'prose', text: 'Thanks' }] },
      { role: 'assistant', segments: [{ kind: 'code', text: 'ls' }] },
    ]);
  });

  it('reads an unclosed fence in a complete transcript as code to the end', () => {
    const text = '## USER\n\n```\nstray\n\n## ASSISTANT\n\nreply\n';
    expect(parseTurns(text, false)).toEqual([
      { role: 'user', segments: [{ kind: 'code', text: 'stray\n\n## ASSISTANT\n\nreply\n' }] },
    ]);
  });

  it('turns tool notes into their own segment of tool names', () => {
    const text = '## ASSISTANT\n\nLooked around.\n_(tools: Read, Grep)_\n';
    expect(parseTurns(text, false)[0]?.segments).toEqual([
      { kind: 'prose', text: 'Looked around.' },
      { kind: 'tools', text: 'Read, Grep' },
    ]);
  });

  it('keeps a tool note inside a code fence as code', () => {
    const text = '## ASSISTANT\n\n```\n_(tools: Read)_\n```\n';
    expect(parseTurns(text, false)[0]?.segments).toEqual([
      { kind: 'code', text: '_(tools: Read)_' },
    ]);
  });

  it('reads a line naming an object property as text', () => {
    const text = '## USER\n\nhi\nconstructor\n__proto__\n';
    expect(parseTurns(text, false)).toEqual([
      { role: 'user', segments: [{ kind: 'prose', text: 'hi\nconstructor\n__proto__' }] },
    ]);
  });

  it('drops a marker with nothing under it', () => {
    expect(parseTurns('## USER\n\n## ASSISTANT\n\nx\n', false)).toEqual([
      { role: 'assistant', segments: [{ kind: 'prose', text: 'x' }] },
    ]);
  });

  it('reads CRLF line endings like LF', () => {
    const text = '## USER\r\n\r\n```\r\nls\r\n```\r\n';
    expect(parseTurns(text, false)).toEqual([
      { role: 'user', segments: [{ kind: 'code', text: 'ls' }] },
    ]);
  });

  it('returns plain text without markers as one prose turn', () => {
    expect(parseTurns('tail of claude-code:r0', false)).toEqual([
      { role: null, segments: [{ kind: 'prose', text: 'tail of claude-code:r0' }] },
    ]);
  });
});
