import { describe, expect, it } from 'vitest';
import { makeAccount, makeDiagnostic, makeResult } from '../test/fixtures';
import {
  displayName,
  isKnownAccount,
  isValidLabel,
  momentText,
  refusalText,
  reportProblem,
  resultProblem,
  shownDiagnostic,
  tokenPartProblem,
  windowReset,
} from './diagnostics';

const NOW = Date.UTC(2026, 10, 28, 12);
const FACTORY = makeAccount({
  id: 'a1b2c3d4e5f60718',
  label: 'Work',
  provider: 'droid',
  origin: 'added',
  credential: 'token',
});
const ENV = makeAccount({
  id: 'openrouter-5c7e90ab1d34',
  label: 'OpenRouter (environment)',
  provider: 'openrouter',
  scope: 'token',
  credential: 'environment',
});

describe('resultProblem', () => {
  it.each([
    ['not_signed_in', 'This Codex profile isn’t signed in.', 'sign_in'],
    ['missing_key', 'This account has no key for this report.', 'replace_key'],
    ['busy', 'Factory is busy with another check. Try again in a moment.', null],
    ['credential_unreadable', 'Couldn’t read the stored key from the Keychain.', 'replace_key'],
    ['credential_store_unavailable', 'The macOS Keychain isn’t available.', null],
    [
      'credential_store_failed',
      'The macOS Keychain couldn’t be read. Try again in a moment.',
      'refresh',
    ],
    ['unknown_account', 'This account no longer exists.', null],
    ['list_unreadable', 'Couldn’t read your accounts.', null],
    ['list_failed', 'Circus couldn’t save account data on this Mac. Try again.', 'refresh'],
    ['auth_denied', 'Factory didn’t accept this key.', 'replace_key'],
    ['scope_denied', 'This key isn’t allowed to read usage.', 'replace_key'],
    ['http_timeout', 'Factory took too long to answer.', 'refresh'],
    ['http_redirect', 'Couldn’t reach Factory.', 'refresh'],
    ['codex_protocol', 'Codex couldn’t report its limits.', 'refresh'],
    ['cache_read', 'Saved usage couldn’t be read.', 'refresh'],
    ['period_changed', 'The day changed while fetching.', 'refresh'],
    ['invalid_payload', 'Factory sent usage Circus couldn’t read.', null],
    ['not_configured', 'Codex isn’t installed on this Mac.', null],
    ['wrong_scope', 'Couldn’t get usage for this account.', 'refresh'],
    ['brand_new_code', 'Couldn’t get usage for this account.', 'refresh'],
  ])('words %s in circus terms', (code, text, action) => {
    expect(resultProblem(makeDiagnostic(code), FACTORY, NOW)).toEqual({
      text,
      action,
      detail: `${code} message (${code})`,
    });
  });

  it('keeps the detail out of a plain cache miss and offers no key action on a detected account', () => {
    expect(resultProblem(makeDiagnostic('cache_miss'), FACTORY, NOW)).toEqual({
      text: 'No usage fetched yet.',
      action: 'refresh',
      detail: null,
    });
    expect(resultProblem(makeDiagnostic('auth_denied'), ENV, NOW)).toMatchObject({
      text: 'OpenRouter didn’t accept this key.',
      action: null,
    });
  });

  it('says when to try again after a rate limit', () => {
    const retryAt = new Date(NOW + 3_600_000).toISOString();
    expect(
      resultProblem(makeDiagnostic('rate_limited', { retry_at: retryAt }), FACTORY, NOW).text,
    ).toBe(`Factory asked Circus to slow down. Try again after ${momentText(retryAt, NOW)}.`);
  });

  it('names an unknown provider’s service generically', () => {
    const stranger = makeAccount({ provider: 'cursor', credential: 'token' });
    expect(resultProblem(makeDiagnostic('http_timeout'), stranger, NOW).text).toBe(
      'The provider took too long to answer.',
    );
  });

  it('uses Vercel Token Pass as display name and Vercel as service name', () => {
    const vercel = makeAccount({
      id: 'b2c3d4e5f6071829',
      label: 'Vercel key',
      provider: 'vercel-token-pass',
      origin: 'added',
      credential: 'token',
    });
    expect(isKnownAccount(vercel)).toBe(true);
    expect(displayName('vercel-token-pass', [])).toBe('Vercel Token Pass');
    expect(resultProblem(makeDiagnostic('auth_denied'), vercel, NOW)).toMatchObject({
      text: 'Vercel didn’t accept this key.',
      action: 'replace_key',
    });
  });
});

describe('reportProblem', () => {
  it.each([
    ['unknown_account', 'This account no longer exists.'],
    ['invalid_account_id', 'This account no longer exists.'],
    ['list_unreadable', 'Couldn’t read your accounts.'],
    ['wrong_scope', 'This account doesn’t report this kind of usage.'],
    ['invalid_config', 'Usage settings outside Circus couldn’t be read.'],
    ['brand_new_code', 'Couldn’t get usage for this account.'],
  ])('words the top-level %s without a card action', (code, text) => {
    expect(reportProblem(makeDiagnostic(code))).toEqual({
      text,
      action: null,
      detail: `${code} message (${code})`,
    });
  });
});

describe('tokenPartProblem', () => {
  it('says a missing key is not set up and a scope denial needs a management key', () => {
    const team = { ...ENV, origin: 'added', credential: 'token' };
    expect(tokenPartProblem('credits', makeDiagnostic('missing_key'), team, NOW)).toEqual({
      text: 'Not set up. Add a management key to see your credits and balance.',
      action: 'replace_key',
      detail: null,
    });
    expect(tokenPartProblem('activity', makeDiagnostic('scope_denied'), team, NOW).text).toBe(
      'This key isn’t a management key, so it can’t read your account’s activity.',
    );
    expect(tokenPartProblem('key', makeDiagnostic('busy'), team, NOW).text).toBe(
      'OpenRouter is busy with another check. Try again in a moment.',
    );
  });
});

describe('refusalText', () => {
  it.each([
    ['unknown_provider', 'add', 'Circus can’t add accounts for this provider.'],
    [
      'invalid_label',
      'add',
      'Use 1 to 64 characters for the label, with no leading “-” and no spaces at either end.',
    ],
    ['duplicate_label', 'add', 'Another Droid (Factory) account already has that label.'],
    ['invalid_input', 'update', 'Droid (Factory) doesn’t take those key fields.'],
    ['input_too_large', 'add', 'That key is too long.'],
    ['missing_secret', 'add', 'Enter a key.'],
    ['missing_secret', 'update', 'Enter a new key.'],
    ['unknown_account', 'remove', 'This account no longer exists.'],
    ['not_updatable', 'update', 'This account’s key can’t be replaced.'],
    ['credential_store_failed', 'add', 'The Keychain didn’t accept the key.'],
    [
      'credential_store_failed',
      'remove',
      'The account is gone, but some of its stored data couldn’t be deleted. Circus will try again.',
    ],
    ['credential_unreadable', 'add', 'Circus couldn’t read the key back from the Keychain.'],
    ['list_failed', 'unhide', 'Couldn’t save your accounts.'],
    ['list_unreadable', 'remove', 'Couldn’t read your accounts.'],
    ['brand_new_code', 'unhide', 'Couldn’t show the account again.'],
  ] as const)('words %s on %s', (code, verb, text) => {
    expect(refusalText(code, verb, 'Droid (Factory)')).toBe(text);
  });
});

describe('isValidLabel', () => {
  it('follows the label rules, counting characters by code point', () => {
    expect(isValidLabel('Work key: €')).toBe(true);
    expect(isValidLabel('😀'.repeat(64))).toBe(true);
    expect(isValidLabel('😀'.repeat(65))).toBe(false);
    expect(isValidLabel('-dash')).toBe(false);
    expect(isValidLabel(' lead')).toBe(false);
    expect(isValidLabel('trail ')).toBe(false);
    expect(isValidLabel('a\u0007b')).toBe(false);
    expect(isValidLabel('')).toBe(false);
  });
});

describe('cards and windows', () => {
  it('treats only known providers with known credentials as known accounts', () => {
    expect(isKnownAccount(FACTORY)).toBe(true);
    expect(isKnownAccount({ ...FACTORY, provider: 'cursor' })).toBe(false);
    expect(isKnownAccount({ ...FACTORY, credential: 'cursor_profile' })).toBe(false);
  });

  it('counts down to a reset and marks one that has passed', () => {
    const window = {
      key: 'five_hour',
      label: '5-hour',
      used_percent: 10,
      duration_minutes: 300,
      resets_at: new Date(NOW + 90 * 60_000).toISOString(),
    };
    expect(windowReset(window, NOW)).toMatchObject({ state: 'pending', countdown: 'in 1h 30m' });
    expect(windowReset({ ...window, resets_at: new Date(NOW - 1).toISOString() }, NOW).state).toBe(
      'elapsed',
    );
    expect(windowReset({ ...window, resets_at: null }, NOW)).toEqual({ state: 'none' });
  });

  it('formats a moment given as milliseconds the same as one given as ISO text', () => {
    const at = NOW - 60_000;
    expect(momentText(at, NOW)).toBe(momentText(new Date(at).toISOString(), NOW));
  });

  it('keeps a cache warning on an ok result out of the card', () => {
    const warned = makeResult(FACTORY, { diagnostic: makeDiagnostic('cache_write') });
    expect(shownDiagnostic(warned)).toBeNull();
    const failed = makeResult(FACTORY, {
      status: 'error',
      diagnostic: makeDiagnostic('cache_write'),
    });
    expect(shownDiagnostic(failed)?.code).toBe('cache_write');
  });
});
