import type { CircusError, ListResponse, SessionRow } from '../api/types';
import { parseMtime } from '../inbox/derive';
import type { MemoryApi } from './memoryApi';

const MINUTE = 60_000;
const WAKING_SOON_MS = 7 * 24 * 60 * MINUTE;
const STORIES = [
  {
    title: 'Keep keyboard focus when a report refreshes',
    project: 'field-notes',
    summary:
      'Preserve the selected report and its focus when a background refresh replaces the rows.',
    prompt:
      'Can you keep the selected report in view when the report list refreshes in the background?',
    reply:
      'The refresh kept the same report ID but rebuilt the list. I reused the selected ID and kept the list mounted, so refreshes preserve focus and scroll.',
    followup: 'What happens if the refreshed list loses the selected report?',
    result:
      'The next report takes its place. If the list is empty, the filter keeps focus available and the page explains that there are no reports. I checked the refresh with keyboard navigation and a report open.',
  },
  {
    title: 'Explain skipped uploads in the sync log',
    project: 'field-notes',
    summary: 'Differentiate files skipped by policy from uploads already confirmed by the server.',
    prompt: 'Show why a file was skipped when I review the sync log.',
    reply:
      'Each skipped row now names its reason. The summary distinguishes already uploaded files from files excluded by the current policy.',
    followup: 'Do the new messages include the full local path?',
    result:
      'The visible log shows the name relative to the project. I checked that nested files are distinguishable without exposing the full path.',
  },
  {
    title: 'Check the newsletter preview in dark mode',
    project: 'dispatch',
    summary: 'Review the preview links and quoted text against the dark reading surface.',
    prompt: 'Check the newsletter preview in dark mode, including quotes and visited links.',
    reply:
      'The preview used the editor token for quoted text. It now uses the reading token, and visited links retain a visible underline.',
    followup: 'Can you verify it at the smallest supported window?',
    result:
      'I verified the links and double-nested quote at the minimum window width. The preview no longer moves the page horizontally.',
  },
  {
    title: 'Sort warehouse exceptions by pickup time',
    project: 'operations',
    summary: 'Group upcoming pickups ahead of exceptions with no scheduled date.',
    prompt: 'Sort warehouse exceptions by pickup time and keep unscheduled cases at the end.',
    reply:
      'Dated pickups now sort by their actual timestamp. Exceptions without a date stay at the end in their original order.',
    followup: 'How are identical pickup times ordered?',
    result:
      'Ties retain the order returned by the service. I added a sample with two pickups at the same time and one unscheduled exception.',
  },
  {
    title: 'Add a retry message for failed imports',
    project: 'atlas',
    summary: 'Keep the chosen file on screen after a validation or network failure.',
    prompt: 'Let me retry an import without finding the source file again.',
    reply:
      'The import retains the file selection and reports whether the error came from validation or a connection failure.',
    followup: 'Can a retry submit the same file twice?',
    result:
      'The retry uses the same import key. I verified that pressing Retry twice while a request is pending leaves one import in the queue.',
  },
] as const;

const FAILURE: CircusError = {
  kind: 'rl_error',
  message: 'Synthetic list request failed.',
  exit_code: null,
  stderr_tail: null,
};

export function visualRows(
  rows: readonly SessionRow[],
  now: number,
  scene: string | null,
): SessionRow[] {
  return rows.map((row, index) => {
    const story = STORIES[index];
    if (story === undefined) return row;
    const age = 3 + index * 6;
    const ms = now - age * MINUTE;
    const project = `/u/wrksp/${story.project}/dev1`;
    const projectKey = `github.com/acme/${story.project}`;
    return {
      ...row,
      label: story.title,
      project,
      project_short: `…/${story.project}/dev1`,
      project_key: projectKey,
      git_project_key: projectKey,
      project_label: story.project,
      git_project_label: story.project,
      what_it_is: story.summary,
      last_prompt: story.prompt,
      status: index === 1 ? 'unclassified' : 'unfinished',
      mtime: new Date(ms).toISOString(),
      age_days: 0,
      age_human: `${age}m ago`,
      file:
        row.source === 'codex'
          ? row.file
          : `/u/.claude/projects/-u-wrksp-${story.project}-dev1/${row.session_id}.jsonl`,
      file_fingerprint: `1:${row.message_count}:${row.size_bytes ?? 0}:${ms}000000:${ms}000000`,
      snoozed_at: null,
      snoozed_until: null,
      running: false,
      in_recent: true,
      woke: false,
      ...(scene === 'long' && index === 0
        ? {
            label: `${story.title} across keyboard navigation, search and background refresh`,
            project_label: 'field-notes-reporting-and-accessibility-maintenance-without-spaces',
            last_prompt: story.prompt.repeat(14),
            file: `/u/.claude/projects/${'archive/'.repeat(20)}${row.session_id}.jsonl`,
            badges: ['drifted', 'harvested', 'abandoned', 'filtered'],
          }
        : {}),
    };
  });
}

function storyText(id: string): string | null {
  const index = Number(/:s(\d+)$/.exec(id)?.[1]);
  const story = STORIES[index];
  if (story === undefined) return null;
  return [
    '## USER',
    story.prompt,
    '## ASSISTANT',
    story.reply,
    '## USER',
    story.followup,
    '## ASSISTANT',
    story.result,
  ].join('\n\n');
}

function scenarioList(list: ListResponse, scene: string | null): ListResponse {
  if (scene === 'no-home') {
    const { home, ...rest } = list;
    return rest;
  }
  if (scene === 'legacy') {
    const { agents, kept, snoozed, home, ...rest } = list;
    if (home === undefined) return rest;
    const now = parseMtime(list.generated_at);
    const waking = [...(snoozed ?? []), ...(kept ?? [])]
      .flatMap((row) => {
        if (row.snoozed_at === null || row.snoozed_until === null) return [];
        const wake = parseMtime(row.snoozed_until);
        return wake > now && wake <= now + WAKING_SOON_MS ? [{ row, wake }] : [];
      })
      .sort((a, b) => a.wake - b.wake)
      .map(({ row }) => row);
    return {
      ...rest,
      home: { ...home, waking_soon: waking.map((row) => row.id), rows: waking },
    };
  }
  return list;
}

function holdStaleTail(): ((id: string) => boolean) | null {
  const list = document.querySelector('[role="listbox"][aria-label="Sessions"]');
  const attribute = 'aria-activedescendant';
  const initial = list?.getAttribute(attribute) ?? null;
  if (list === null || initial === null) return null;
  const rowId = document.getElementById(initial)?.dataset.rowId;
  const moved = (id: string | null) => id !== null && id !== initial;
  let holding = true;
  // Prefetch batches can omit the cursor, so observe selection on the list.
  const observer = new MutationObserver((records) => {
    if (!moved(list.getAttribute(attribute)) && !records.some(({ oldValue }) => moved(oldValue)))
      return;
    holding = false;
    observer.disconnect();
  });
  observer.observe(list, { attributeFilter: [attribute], attributeOldValue: true });
  return (id) => holding && id === rowId;
}

export function visualApi(api: MemoryApi, scene: string | null): MemoryApi {
  let listAttempts = 0;
  let staleTail: ((id: string) => boolean) | null = null;
  return {
    ...api,
    list: () => {
      listAttempts += 1;
      if (scene === 'error' && listAttempts === 1) return Promise.reject(FAILURE);
      return api.list().then((list) => scenarioList(list, scene));
    },
    scan: () =>
      scene === 'error' && listAttempts < 2
        ? Promise.reject(FAILURE)
        : api.scan().then((list) => scenarioList(list, scene)),
    cachedList: () =>
      api.cachedList().then((list) => (list === null ? null : scenarioList(list, scene))),
    tails: async (ids) => {
      if (scene === 'stale') staleTail ??= holdStaleTail();
      const response = await api.tails(ids);
      if (scene === 'tail-error')
        throw { ...FAILURE, message: 'Synthetic conversation request failed.' };
      return {
        ...response,
        items: response.items.map((item) => {
          if (item.unavailable !== null) return item;
          if (scene === 'tail-unavailable') {
            return { ...item, text: '', unavailable: 'Synthetic transcript is unreadable.' };
          }
          const text = storyText(item.id) ?? item.text;
          const limit = Math.min(500, text.length - 1);
          return {
            ...item,
            text,
            ...(staleTail?.(item.id) === true && item.mtime !== null
              ? { mtime: new Date(parseMtime(item.mtime) - MINUTE).toISOString() }
              : {}),
            ...(scene === 'truncated' && limit > 0
              ? { text: text.slice(-limit), max_chars: limit, truncated: true }
              : {}),
          };
        }),
      };
    },
  };
}
