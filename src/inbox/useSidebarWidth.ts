import { useCallback, useLayoutEffect, useState } from 'react';
import { readStored, writeStored } from '../storage';
import { clampWidth, parseWidth } from './sidebarWidth';

const WIDTH_KEY = 'circus.sidebar.width';

export function useSidebarWidth(): readonly [number, (width: number) => void] {
  const [width, setWidth] = useState(() => parseWidth(readStored(WIDTH_KEY)));
  const commit = useCallback((next: number) => {
    const clamped = clampWidth(next);
    setWidth(clamped);
    writeStored(WIDTH_KEY, String(clamped));
  }, []);
  return [width, commit];
}

export function useViewportWidth(beforeResize: (width: number) => void): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useLayoutEffect(() => {
    const onResize = () => {
      const next = window.innerWidth;
      beforeResize(next);
      setWidth(next);
    };
    window.addEventListener('resize', onResize);
    onResize();
    return () => window.removeEventListener('resize', onResize);
  }, [beforeResize]);
  return width;
}
