import { describe, expect, expectTypeOf, it } from 'vitest';
import handoffGolden from '../test/golden/contract-handoff.json';
import listGolden from '../test/golden/contract-list.json';
import outcomeOkGolden from '../test/golden/contract-outcome-ok.json';
import outcomeRefusedGolden from '../test/golden/contract-outcome-refused.json';
import tailsGolden from '../test/golden/contract-tails.json';
import usageAccountGolden from '../test/golden/contract-usage-account.json';
import usageAccountsGolden from '../test/golden/contract-usage-accounts.json';
import usageLocalGolden from '../test/golden/contract-usage-local.json';
import usageSubscriptionGolden from '../test/golden/contract-usage-subscription.json';
import usageTokenGolden from '../test/golden/contract-usage-token.json';
import {
  ACCOUNT_KEYS,
  ACCOUNT_REF_KEYS,
  ACTIVITY_DATA_KEYS,
  ACTIVITY_ROW_KEYS,
  AGENT_INFO_KEYS,
  CREDITS_DATA_KEYS,
  DECIDE_OUTCOME_KEYS,
  HANDOFF_RESPONSE_KEYS,
  HOME_COUNT_KEYS,
  HOME_KEYS,
  HOME_PROJECT_KEYS,
  KEY_SPEND_KEYS,
  NEXT_STEP_KEYS,
  LIST_RESPONSE_KEYS,
  PROVIDER_RESULT_KEYS,
  PROVIDER_SETUP_KEYS,
  QUOTA_WINDOW_KEYS,
  REMOTE_REPORT_KEYS,
  SESSION_ROW_KEYS,
  SETUP_FIELD_KEYS,
  SUBSCRIPTION_DATA_KEYS,
  TAIL_ITEM_KEYS,
  TAILS_RESPONSE_KEYS,
  USAGE_ACCOUNT_OUTCOME_KEYS,
  USAGE_ACCOUNTS_KEYS,
  USAGE_DIAGNOSTIC_KEYS,
  USAGE_LOCAL_KEYS,
  USAGE_LOCAL_ROW_KEYS,
  type Account,
  type AccountRef,
  type ActivityData,
  type ActivityRow,
  type AgentInfo,
  type CreditsData,
  type KeySpendData,
  type ProviderResult,
  type ProviderSetup,
  type QuotaWindow,
  type RemoteReport,
  type SetupField,
  type SubscriptionData,
  type UsageAccountOutcome,
  type UsageAccounts,
  type UsageDiagnostic,
  type UsageLocal,
  type UsageLocalRow,
  type DecideOutcome,
  type HandoffResponse,
  type Home,
  type HomeCounts,
  type HomeProject,
  type NextStep,
  type ListResponse,
  type SessionRow,
  type TailItem,
  type TailsResponse,
} from './types';

function keysOf(value: object): string[] {
  return Object.keys(value).sort();
}

describe('golden documents', () => {
  it('pins the list document and every session row', () => {
    expect(listGolden.kind).toBe('list');
    expect(listGolden.version).toBe(1);
    expect(keysOf(listGolden)).toEqual(LIST_RESPONSE_KEYS);
    expect(keysOf(listGolden.presence)).toEqual(['code', 'problem', 'state']);
    expect(keysOf(listGolden.roundup)).toEqual(['age_human', 'last_at', 'stale', 'stale_hours']);
    expect(listGolden.scan).toBeNull();
    const rows = [
      ...listGolden.sessions,
      ...(listGolden.kept ?? []),
      ...(listGolden.snoozed ?? []),
    ];
    expect(listGolden.sessions.length).toBeGreaterThanOrEqual(1);
    expect(listGolden.kept?.length).toBeGreaterThanOrEqual(1);
    expect(listGolden.snoozed?.length).toBeGreaterThanOrEqual(1);
    rows.forEach((row) => expect(keysOf(row)).toEqual([...SESSION_ROW_KEYS]));
  });

  it('pins the home block, its rows and the agents', () => {
    const { home, agents } = listGolden;
    expect(keysOf(home)).toEqual([...HOME_KEYS]);
    expect(keysOf(home.counts)).toEqual([...HOME_COUNT_KEYS]);
    expect(home.projects.length).toBeGreaterThanOrEqual(1);
    home.projects.forEach((project) => expect(keysOf(project)).toEqual([...HOME_PROJECT_KEYS]));
    expect(home.next_steps.map((step) => step.kind)).toEqual(
      expect.arrayContaining(['roundup', 'woke', 'recent']),
    );
    home.next_steps.forEach((step) => expect(keysOf(step)).toEqual([...NEXT_STEP_KEYS]));
    home.rows.forEach((row) => expect(keysOf(row)).toEqual([...SESSION_ROW_KEYS]));
    expect(agents.length).toBeGreaterThanOrEqual(1);
    agents.forEach((agent) => expect(keysOf(agent)).toEqual([...AGENT_INFO_KEYS]));
  });

  it('pins the handoff document', () => {
    expect(handoffGolden.kind).toBe('handoff');
    expect(handoffGolden.version).toBe(1);
    expect(handoffGolden.status).toBe('ok');
    expect(keysOf(handoffGolden)).toEqual([...HANDOFF_RESPONSE_KEYS]);
  });

  it('pins both outcome documents', () => {
    expect(keysOf(outcomeOkGolden)).toEqual([...DECIDE_OUTCOME_KEYS]);
    expect(keysOf(outcomeRefusedGolden)).toEqual([...DECIDE_OUTCOME_KEYS]);
    expect(outcomeOkGolden.status).toBe('ok');
    expect(outcomeRefusedGolden.status).toBe('refused');
    expect(outcomeRefusedGolden.reason).toBe('changed since you looked');
  });

  it('pins the tails document and its items', () => {
    expect(tailsGolden.kind).toBe('tails');
    expect(keysOf(tailsGolden)).toEqual([...TAILS_RESPONSE_KEYS]);
    expect(tailsGolden.items).toHaveLength(3);
    tailsGolden.items.forEach((item) => {
      expect(keysOf(item)).toEqual([...TAIL_ITEM_KEYS]);
    });
    expect(tailsGolden.items[2]?.unavailable).toBe('no longer in the registry');
  });

  it('pins the local usage document and its rows', () => {
    expect(usageLocalGolden.kind).toBe('usage_local');
    expect(usageLocalGolden.version).toBe(1);
    expect(keysOf(usageLocalGolden)).toEqual([...USAGE_LOCAL_KEYS]);
    expect(usageLocalGolden.rows.length).toBeGreaterThanOrEqual(1);
    usageLocalGolden.rows.forEach((row) => {
      expect(USAGE_LOCAL_ROW_KEYS).toEqual(expect.arrayContaining(keysOf(row)));
      expect(keysOf(row)).toEqual(expect.arrayContaining(['key', 'tokens', 'records']));
    });
    expect(keysOf(usageLocalGolden.rows[0] ?? {})).toEqual([...USAGE_LOCAL_ROW_KEYS]);
  });

  it('pins the account list and the provider setups', () => {
    expect(usageAccountsGolden.kind).toBe('usage_accounts');
    expect(keysOf(usageAccountsGolden)).toEqual([...USAGE_ACCOUNTS_KEYS]);
    expect(usageAccountsGolden.accounts.length).toBeGreaterThanOrEqual(1);
    usageAccountsGolden.accounts.forEach((account) => {
      expect(keysOf(account)).toEqual([...ACCOUNT_KEYS]);
    });
    expect(usageAccountsGolden.providers.length).toBeGreaterThanOrEqual(1);
    usageAccountsGolden.providers.forEach((setup) => {
      expect(keysOf(setup)).toEqual([...PROVIDER_SETUP_KEYS]);
      setup.fields.forEach((field) => expect(keysOf(field)).toEqual([...SETUP_FIELD_KEYS]));
    });
  });

  it('pins the account outcome document', () => {
    expect(usageAccountGolden.kind).toBe('usage_account');
    expect(usageAccountGolden.status).toBe('ok');
    expect(keysOf(usageAccountGolden)).toEqual([...USAGE_ACCOUNT_OUTCOME_KEYS]);
    expect(keysOf(usageAccountGolden.account)).toEqual([...ACCOUNT_KEYS]);
  });

  it('pins the subscription report, its result and its windows', () => {
    expect(usageSubscriptionGolden.kind).toBe('subscription');
    expect(keysOf(usageSubscriptionGolden)).toEqual([...REMOTE_REPORT_KEYS]);
    expect(keysOf(usageSubscriptionGolden.account)).toEqual([...ACCOUNT_REF_KEYS]);
    expect(usageSubscriptionGolden.results.length).toBeGreaterThanOrEqual(1);
    usageSubscriptionGolden.results.forEach((result) => {
      expect(keysOf(result)).toEqual([...PROVIDER_RESULT_KEYS]);
      expect(keysOf(result.account)).toEqual([...ACCOUNT_REF_KEYS]);
      expect(keysOf(result.data)).toEqual([...SUBSCRIPTION_DATA_KEYS]);
      expect(result.data.windows.length).toBeGreaterThanOrEqual(1);
      result.data.windows.forEach((window) => {
        expect(keysOf(window)).toEqual([...QUOTA_WINDOW_KEYS]);
      });
    });
  });

  it('pins the token report and each of its three results', () => {
    expect(usageTokenGolden.kind).toBe('token');
    expect(keysOf(usageTokenGolden)).toEqual([...REMOTE_REPORT_KEYS]);
    expect(usageTokenGolden.results.map((result) => result.scope)).toEqual([
      'key',
      'activity',
      'credits',
    ]);
    usageTokenGolden.results.forEach((result) => {
      expect(keysOf(result)).toEqual([...PROVIDER_RESULT_KEYS]);
    });
    const [key, activity, credits] = usageTokenGolden.results;
    expect(keysOf(key?.data ?? {})).toEqual([...KEY_SPEND_KEYS]);
    expect(keysOf(activity?.data ?? {})).toEqual([...ACTIVITY_DATA_KEYS]);
    expect(keysOf(credits?.data ?? {})).toEqual([...CREDITS_DATA_KEYS]);
    const rows = (activity?.data as { rows: object[] }).rows;
    expect(rows.length).toBeGreaterThanOrEqual(1);
    rows.forEach((row) => expect(keysOf(row)).toEqual([...ACTIVITY_ROW_KEYS]));
  });

  it('declares every key of each usage type in its key array', () => {
    expectTypeOf<(typeof USAGE_LOCAL_KEYS)[number]>().toEqualTypeOf<keyof UsageLocal>();
    expectTypeOf<(typeof USAGE_LOCAL_ROW_KEYS)[number]>().toEqualTypeOf<keyof UsageLocalRow>();
    expectTypeOf<(typeof ACCOUNT_REF_KEYS)[number]>().toEqualTypeOf<keyof AccountRef>();
    expectTypeOf<(typeof ACCOUNT_KEYS)[number]>().toEqualTypeOf<keyof Account>();
    expectTypeOf<(typeof SETUP_FIELD_KEYS)[number]>().toEqualTypeOf<keyof SetupField>();
    expectTypeOf<(typeof PROVIDER_SETUP_KEYS)[number]>().toEqualTypeOf<keyof ProviderSetup>();
    expectTypeOf<(typeof USAGE_ACCOUNTS_KEYS)[number]>().toEqualTypeOf<keyof UsageAccounts>();
    expectTypeOf<(typeof USAGE_ACCOUNT_OUTCOME_KEYS)[number]>().toEqualTypeOf<
      keyof UsageAccountOutcome
    >();
    expectTypeOf<(typeof REMOTE_REPORT_KEYS)[number]>().toEqualTypeOf<keyof RemoteReport>();
    expectTypeOf<(typeof PROVIDER_RESULT_KEYS)[number]>().toEqualTypeOf<keyof ProviderResult>();
    expectTypeOf<(typeof USAGE_DIAGNOSTIC_KEYS)[number]>().toEqualTypeOf<keyof UsageDiagnostic>();
    expectTypeOf<(typeof SUBSCRIPTION_DATA_KEYS)[number]>().toEqualTypeOf<keyof SubscriptionData>();
    expectTypeOf<(typeof QUOTA_WINDOW_KEYS)[number]>().toEqualTypeOf<keyof QuotaWindow>();
    expectTypeOf<(typeof KEY_SPEND_KEYS)[number]>().toEqualTypeOf<keyof KeySpendData>();
    expectTypeOf<(typeof ACTIVITY_DATA_KEYS)[number]>().toEqualTypeOf<keyof ActivityData>();
    expectTypeOf<(typeof ACTIVITY_ROW_KEYS)[number]>().toEqualTypeOf<keyof ActivityRow>();
    expectTypeOf<(typeof CREDITS_DATA_KEYS)[number]>().toEqualTypeOf<keyof CreditsData>();
  });

  it('declares every key of each type in its key array', () => {
    expectTypeOf<(typeof SESSION_ROW_KEYS)[number]>().toEqualTypeOf<keyof SessionRow>();
    expectTypeOf<(typeof LIST_RESPONSE_KEYS)[number]>().toEqualTypeOf<keyof ListResponse>();
    expectTypeOf<(typeof DECIDE_OUTCOME_KEYS)[number]>().toEqualTypeOf<keyof DecideOutcome>();
    expectTypeOf<(typeof TAILS_RESPONSE_KEYS)[number]>().toEqualTypeOf<keyof TailsResponse>();
    expectTypeOf<(typeof TAIL_ITEM_KEYS)[number]>().toEqualTypeOf<keyof TailItem>();
    expectTypeOf<(typeof HOME_KEYS)[number]>().toEqualTypeOf<keyof Home>();
    expectTypeOf<(typeof HOME_COUNT_KEYS)[number]>().toEqualTypeOf<keyof HomeCounts>();
    expectTypeOf<(typeof HOME_PROJECT_KEYS)[number]>().toEqualTypeOf<keyof HomeProject>();
    expectTypeOf<(typeof NEXT_STEP_KEYS)[number]>().toEqualTypeOf<keyof NextStep>();
    expectTypeOf<(typeof AGENT_INFO_KEYS)[number]>().toEqualTypeOf<keyof AgentInfo>();
    expectTypeOf<(typeof HANDOFF_RESPONSE_KEYS)[number]>().toEqualTypeOf<keyof HandoffResponse>();
  });
});
