export type TurnRole = 'user' | 'assistant';

export interface Segment {
  readonly kind: 'prose' | 'code' | 'tools';
  readonly text: string;
}

export interface Turn {
  readonly role: TurnRole | null;
  readonly segments: readonly Segment[];
}

interface Line {
  readonly text: string;
  readonly fence: boolean;
  readonly code: boolean;
}

const ROLE_MARKERS: ReadonlyMap<string, TurnRole> = new Map([
  ['## USER', 'user'],
  ['## ASSISTANT', 'assistant'],
]);

const TOOL_NOTE = /^_\(tools: (.+)\)_$/;

const isFence = (line: string): boolean => line.trimStart().startsWith('```');

// A truncated tail can start inside a fence; its end never is, so odd parity means the first fence closes one.
function classify(texts: readonly string[], truncated: boolean): Line[] {
  const fences = texts.filter(isFence).length;
  let code = truncated && fences % 2 === 1;
  return texts.map((text) => {
    const fence = isFence(text);
    const line = { text, fence, code: code && !fence };
    if (fence) code = !code;
    return line;
  });
}

function trimBlankLines(lines: readonly string[]): string {
  const first = lines.findIndex((line) => line.trim() !== '');
  if (first < 0) return '';
  const last = lines.findLastIndex((line) => line.trim() !== '');
  return lines.slice(first, last + 1).join('\n');
}

function segmentsOf(lines: readonly Line[]): Segment[] {
  const segments: Segment[] = [];
  let buffer: string[] = [];
  let code = false;
  const flush = () => {
    const text = code ? buffer.join('\n') : trimBlankLines(buffer);
    if (text.trim() !== '') segments.push({ kind: code ? 'code' : 'prose', text });
    buffer = [];
  };
  for (const line of lines) {
    if (line.fence || line.code !== code) {
      flush();
      code = line.code;
      if (line.fence) continue;
    }
    const tools = line.code ? null : TOOL_NOTE.exec(line.text.trim());
    if (tools?.[1] !== undefined) {
      flush();
      segments.push({ kind: 'tools', text: tools[1] });
      continue;
    }
    buffer.push(line.text);
  }
  flush();
  return segments;
}

export function parseTurns(text: string, truncated: boolean): Turn[] {
  let current: { role: TurnRole | null; lines: Line[] } = { role: null, lines: [] };
  const groups = [current];
  for (const line of classify(text.split(/\r?\n/), truncated)) {
    const role = line.code || line.fence ? undefined : ROLE_MARKERS.get(line.text.trimEnd());
    if (role === undefined) {
      current.lines.push(line);
    } else {
      current = { role, lines: [] };
      groups.push(current);
    }
  }
  return groups
    .map((group) => ({ role: group.role, segments: segmentsOf(group.lines) }))
    .filter((turn) => turn.segments.length > 0);
}
