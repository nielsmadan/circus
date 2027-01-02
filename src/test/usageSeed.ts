import type { Account, AccountRef, ProviderSetup } from '../api/types';

export const CLAUDE_ID = 'claude-3f9a1c2b7d10';

export function accountRef(entry: Account): AccountRef {
  return { id: entry.id, label: entry.label, provider: entry.provider, origin: entry.origin };
}

export function makeProviderSetups(): ProviderSetup[] {
  return [
    {
      provider: 'codex',
      scope: 'subscription',
      display_name: 'Codex',
      credential: 'codex_home',
      fields: [],
      url: null,
    },
    {
      provider: 'droid',
      scope: 'subscription',
      display_name: 'Droid (Factory)',
      credential: 'token',
      fields: [{ name: 'api_key', label: 'Factory API key', optional: false }],
      url: 'https://app.factory.ai/settings/api-keys',
    },
    {
      provider: 'opencode-go',
      scope: 'subscription',
      display_name: 'OpenCode Go',
      credential: 'token',
      fields: [{ name: 'api_key', label: 'OpenCode API key', optional: false }],
      url: 'https://opencode.ai/auth',
    },
    {
      provider: 'vercel-token-pass',
      scope: 'subscription',
      display_name: 'Vercel Token Pass',
      credential: 'token',
      fields: [{ name: 'api_key', label: 'Vercel AI Gateway API key', optional: false }],
      url: 'https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys',
    },
    {
      provider: 'openrouter',
      scope: 'token',
      display_name: 'OpenRouter',
      credential: 'token',
      fields: [
        { name: 'api_key', label: 'API key', optional: true },
        { name: 'management_key', label: 'Management key', optional: true },
      ],
      url: 'https://openrouter.ai/settings/keys',
    },
  ];
}
