import React, { useEffect, useRef, useState } from 'react';
import { Button, Spin } from '@arco-design/web-react';
import { AudioFile, FileText, PauseOne, PlayOne } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import type { StudioProject } from '@/common/types/platform/audioStudio';
import { listeningApi } from '@/renderer/pages/listening/data/api';
import { formatTimestamp } from '@/renderer/pages/listening/data/status';
import { parsePeaks } from '@/renderer/pages/listening/timeline/peaks';
import styles from './StudioPage.module.css';

// Each uncached waveform can require an FFmpeg decode. Keep only a thumbnail in memory.
let nextCover = Promise.resolve();
const BARS = 56;
async function thumbnail(url: string, signal: AbortSignal): Promise<number[]> {
  const response = await fetch(url, { credentials: 'include', signal });
  if (!response.ok) throw new Error('AUDIO_PEAKS_FAILED');
  const { min, max } = parsePeaks(await response.arrayBuffer());
  const step = max.length / BARS;
  return Array.from({ length: BARS }, (_, i) => {
    let peak = 0;
    for (let j = Math.floor(i * step); j < Math.min(max.length, Math.ceil((i + 1) * step)); j++)
      peak = Math.max(peak, max[j], -min[j]);
    return Math.max(2, Math.round((42 * peak) / 128));
  });
}

/** Show the actual current mix, or a file icon when a waveform is unavailable. */
export function ProjectCover({
  project,
  playing,
  onPlay,
}: {
  project: StudioProject;
  playing: boolean;
  onPlay: () => void;
}): React.ReactElement {
  const { t } = useTranslation();
  const element = useRef<HTMLDivElement>(null);
  const [bars, setBars] = useState<number[]>([]);
  const preview = project.preview;
  const url = preview && listeningApi.peaksUrl({ project_id: project.id }, preview.path);
  useEffect(() => {
    if (!url || !element.current || typeof IntersectionObserver === 'undefined') return;
    const controller = new AbortController();
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      nextCover = nextCover
        .then(async () => {
          if (controller.signal.aborted) return;
          const heights = await thumbnail(url, controller.signal);
          if (!controller.signal.aborted) setBars(heights);
        })
        .catch((): void => {
          // A missing waveform should not block playback or subsequent previews.
        });
    });
    observer.observe(element.current);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [url]);
  return (
    <div className={styles.cover} ref={element} data-mix={!!preview}>
      {project.rendering ? (
        <>
          <Spin size={16} />
          <span role='status'>
            {project.rendering.total
              ? t('messages.listening.status.running', project.rendering)
              : t('messages.listening.status.queued')}
          </span>
        </>
      ) : preview ? (
        <>
          <Button
            shape='circle'
            type='primary'
            className={styles.previewButton}
            aria-label={
              t(playing ? 'messages.listening.player.pause' : 'messages.listening.player.play') + ' · ' + project.title
            }
            icon={playing ? <PauseOne fill='currentColor' /> : <PlayOne fill='currentColor' />}
            onClick={onPlay}
          />
          <div className={styles.wave} aria-hidden='true'>
            {bars.length ? (
              bars.map((height, i) => <i key={i} style={{ height }} />)
            ) : (
              <AudioFile fill='currentColor' size={24} />
            )}
          </div>
          <span className={styles.duration}>{formatTimestamp(preview.durationSeconds)}</span>
        </>
      ) : (
        <>
          <FileText size={24} fill='currentColor' />
          <span>{t('messages.studio.library.draft')}</span>
        </>
      )}
    </div>
  );
}
