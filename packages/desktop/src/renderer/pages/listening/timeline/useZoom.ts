import { useCallback, useRef, useState } from 'react';
import type React from 'react';

export const ZOOM = { MIN_PX_PER_SEC: 2, MAX_PX_PER_SEC: 400, DEFAULT_PX_PER_SEC: 40 } as const;

const clamp = (value: number): number => Math.min(ZOOM.MAX_PX_PER_SEC, Math.max(ZOOM.MIN_PX_PER_SEC, value));

/** Timeline scale in pixels per second; Ctrl/⌘ + wheel zooms, plain wheel is left to scrolling. */
export function useZoom(): {
  pxPerSec: number;
  setPxPerSec: (value: number) => void;
  fit: (width: number, duration: number) => void;
  onWheel: (event: React.WheelEvent) => void;
} {
  const manual = useRef(false);
  const [pxPerSec, setValue] = useState<number>(ZOOM.DEFAULT_PX_PER_SEC);
  const setPxPerSec = useCallback((value: number) => {
    manual.current = true;
    setValue(clamp(value));
  }, []);
  const fit = useCallback((width: number, duration: number) => {
    if (!manual.current && width > 0 && duration > 0)
      setValue(clamp(Math.max(ZOOM.DEFAULT_PX_PER_SEC, (width - 2) / duration)));
  }, []);
  const onWheel = useCallback((event: React.WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    manual.current = true;
    setValue((current) => clamp(current * Math.exp(-event.deltaY / 300)));
  }, []);
  return { fit, pxPerSec, setPxPerSec, onWheel };
}
