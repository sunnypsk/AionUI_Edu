import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { Waveform } from '@/renderer/pages/listening/timeline/Waveform';
import { useZoom, ZOOM } from '@/renderer/pages/listening/timeline/useZoom';
import { parsePeaks } from '@/renderer/pages/listening/timeline/peaks';
import { listeningApi } from '@/renderer/pages/listening/data/api';

describe('Waveform', () => {
  afterEach(cleanup);

  it('draws one bar per visible pixel column of the selected source window', () => {
    const fillRect = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(),
      fillRect,
      set fillStyle(_value: string) {},
    } as unknown as CanvasRenderingContext2D);
    const peaks = { bucketMs: 10, min: new Int8Array(1000).fill(-64), max: new Int8Array(1000).fill(64) };
    render(<Waveform peaks={peaks} start={2} end={4} width={50} height={20} />);
    expect(fillRect).toHaveBeenCalledTimes(50);
    // Half-scale peaks fill half the height, centred.
    expect(fillRect.mock.calls[0].slice(1)).toEqual([5, 1, 10]);
  });

  it('draws nothing until peaks arrive', () => {
    const fillRect = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(),
      fillRect,
    } as unknown as CanvasRenderingContext2D);
    render(<Waveform start={0} end={1} width={50} height={20} />);
    expect(fillRect).not.toHaveBeenCalled();
  });
});

describe('useZoom', () => {
  it('fits short recordings until the user chooses a zoom level', () => {
    const { result } = renderHook(() => useZoom());
    act(() => result.current.fit(802, 10));
    expect(result.current.pxPerSec).toBe(80);
    act(() => result.current.setPxPerSec(25));
    act(() => result.current.fit(902, 10));
    expect(result.current.pxPerSec).toBe(25);
  });
  it('zooms with Ctrl or Cmd and the wheel, clamped to the allowed range', () => {
    const { result } = renderHook(() => useZoom());
    expect(result.current.pxPerSec).toBe(ZOOM.DEFAULT_PX_PER_SEC);
    const wheel = (deltaY: number, modifier: boolean) =>
      act(() =>
        result.current.onWheel({ deltaY, ctrlKey: modifier, metaKey: false, preventDefault: vi.fn() } as never)
      );
    wheel(-100, false);
    expect(result.current.pxPerSec).toBe(ZOOM.DEFAULT_PX_PER_SEC);
    wheel(-100, true);
    expect(result.current.pxPerSec).toBeGreaterThan(ZOOM.DEFAULT_PX_PER_SEC);
    act(() => result.current.setPxPerSec(10000));
    expect(result.current.pxPerSec).toBe(ZOOM.MAX_PX_PER_SEC);
    act(() => result.current.setPxPerSec(0));
    expect(result.current.pxPerSec).toBe(ZOOM.MIN_PX_PER_SEC);
  });
});

const buffer = (magic: string, pairs: number[]) => {
  const bytes = new Uint8Array(16 + pairs.length);
  const view = new DataView(bytes.buffer);
  [...magic].forEach((char, index) => view.setUint8(index, char.charCodeAt(0)));
  view.setUint32(4, 10, true);
  view.setUint32(8, pairs.length / 2, true);
  pairs.forEach((value, index) => view.setInt8(16 + index, value));
  return bytes.buffer;
};

describe('waveform peaks', () => {
  it('reads bucket size and min/max pairs', () => {
    const peaks = parsePeaks(buffer('LPK1', [-5, 7, -128, 127, 0, 0]));
    expect(peaks.bucketMs).toBe(10);
    expect([...peaks.min]).toEqual([-5, -128, 0]);
    expect([...peaks.max]).toEqual([7, 127, 0]);
  });

  it('rejects data that is not a peaks file', () => {
    expect(() => parsePeaks(buffer('NOPE', [0, 0]))).toThrow();
    expect(() => parsePeaks(new ArrayBuffer(4))).toThrow();
  });

  it('builds preview URLs for the project and source', () => {
    const target = { conversation_id: 'c1', path: 'listening/unit.listening.json' };
    expect(listeningApi.peaksUrl(target, 'audio/a b.mp3')).toMatch(
      /\/api\/edu\/audio\/listening\/peaks\?conversation_id=c1&path=listening%2Funit\.listening\.json&source=audio%2Fa\+b\.mp3$/
    );
    expect(listeningApi.rangeUrl(target, 'a.mp3', 1.5, 3)).toContain('&source=a.mp3&start=1.5&end=3');
  });
});
