import { screen } from '@testing-library/react';
import type { CircusApi } from '../api/client';
import { AccountsSection } from '../usage/AccountsSection';
import type { AccountsKind } from '../usage/accountStore';
import { useAccounts } from '../usage/useAccounts';

export function AccountsSectionHost({
  api,
  kind,
  visible = true,
}: {
  readonly api: CircusApi;
  readonly kind: AccountsKind;
  readonly visible?: boolean;
}) {
  const accounts = useAccounts(api, true);
  return <AccountsSection kind={kind} api={api} accounts={accounts} visible={visible} />;
}

export const card = (label: string) => screen.getByRole('article', { name: label });
