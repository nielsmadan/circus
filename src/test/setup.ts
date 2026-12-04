import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440, writable: true });

afterEach(cleanup);
