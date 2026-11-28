import { act } from '@testing-library/react';

const ROUNDS = 8;

export async function settle(): Promise<void> {
  for (let round = 0; round < ROUNDS; round += 1) await act(async () => {});
}

export async function flushMicrotasks(): Promise<void> {
  for (let round = 0; round < ROUNDS; round += 1) await Promise.resolve();
}
