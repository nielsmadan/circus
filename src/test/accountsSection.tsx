import { fireEvent, screen, within } from '@testing-library/react';
import type { Account } from '../api/types';
import type { FakeApi } from './fakeApi';
import { makeUsageAccounts } from './fixtures';
import type { CircusApi } from '../api/client';
import { AccountsSection } from '../usage/AccountsSection';
import type { AccountsKind } from '../usage/accountStore';
import { useAccountStore } from '../usage/useAccountStore';

export function AccountsSectionHost({
  api,
  kind,
  visible = true,
}: {
  readonly api: CircusApi;
  readonly kind: AccountsKind;
  readonly visible?: boolean;
}) {
  const store = useAccountStore(api);
  return <AccountsSection kind={kind} api={api} store={store} visible={visible} />;
}

export const card = (label: string) => screen.getByRole('article', { name: label });

export function withAccounts(api: FakeApi, accounts: readonly Account[]): void {
  api.setDefault('usageAccounts', () => Promise.resolve(makeUsageAccounts([...accounts])));
}

export function menu(label: string, item: string): void {
  fireEvent.click(within(card(label)).getByRole('button', { name: `Actions for ${label}` }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
}

export const providerNames = (dialog: ReturnType<typeof within>): (string | null)[] =>
  within(dialog.getByRole('radiogroup', { name: 'Provider' }))
    .getAllByRole('radio')
    .map((radio) => radio.textContent);
