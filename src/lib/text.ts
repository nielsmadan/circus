import type { CircusError, TerminalLaunch } from '../api/types';

export const quote = (label: string): string => `“${label}”`;

export const errorDetail = (error: CircusError): string =>
  error.stderr_tail === null || error.stderr_tail === ''
    ? error.message
    : `${error.message}\n${error.stderr_tail}`;

export function launchedText(launch: TerminalLaunch, what: string): string {
  if (!launch.launched) return `Dry run — would open ${what}`;
  return `Opened ${what} in ${launch.via === 'iterm2' ? 'iTerm2' : 'the terminal'}`;
}
