import React, { memo } from 'react';
import { Slider } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import type { ListeningTarget } from '../data/api';
import type { Speakers } from '../script/speakers';
import { formatTimestamp } from '../data/status';
import { usePeaks } from '../timeline/peaks';
import { Waveform } from '../timeline/Waveform';
import type { PlayableEntry } from './scheduler';
import type { Player } from './usePlayer';
import styles from '../ListeningPage.module.css';

function waveformSource({ source }: PlayableEntry) {
  if (source.kind === 'clip') return source.path;
  if (source.kind === 'speech' && source.generated && source.key) return 'listening/.segments/' + source.key + '.mp3';
  return undefined;
}

function Strip({
  target,
  entry,
  tone,
  width,
}: {
  target?: ListeningTarget;
  entry: PlayableEntry;
  tone?: number;
  width: number;
}) {
  const source = entry.source;
  const { peaks } = usePeaks(target, waveformSource(entry));
  return (
    <div
      className={styles.strip}
      data-tone={tone}
      data-source={source.kind}
      style={{ width: String(width * 100) + '%' }}
    >
      {peaks && (
        <Waveform
          key={tone}
          peaks={peaks}
          start={source.kind === 'clip' ? source.start : 0}
          end={source.kind === 'clip' ? source.end : entry.end - entry.start}
          width={Math.ceil(width * 1600)}
          height={32}
        />
      )}
    </div>
  );
}

type TrackProps = { entries: PlayableEntry[]; duration: number; target?: ListeningTarget; speakers?: Speakers };
const Strips = memo(function Strips({ entries, duration, target, speakers }: TrackProps) {
  // Do not start a waveform job for every recording in large libraries.
  const sources = new Set<string>();
  return (
    <div className={styles.strips} aria-hidden='true'>
      {entries.map((entry, index) => {
        const path = waveformSource(entry);
        if (path && sources.size < 4) sources.add(path);
        return (
          <Strip
            key={index}
            entry={entry}
            tone={speakers?.get(entry.segmentId ?? '')?.tone}
            width={(entry.end - entry.start) / duration}
            target={path && sources.has(path) ? target : undefined}
          />
        );
      })}
    </div>
  );
});

/** Seek in full playback order, including every repeat and pause. */
export function Overview({
  player,
  target,
  speakers,
  onSeek,
}: {
  player: Player;
  target?: ListeningTarget;
  speakers?: Speakers;
  onSeek: (time: number) => void;
}): React.ReactElement | null {
  const { t } = useTranslation();
  if (!player.duration) return null;
  return (
    <div className={styles.overview}>
      <Strips entries={player.entries} duration={player.duration} target={target} speakers={speakers} />
      <Slider
        aria-label={t('messages.listening.review.position')}
        min={0}
        max={player.duration}
        value={player.time}
        step={0.01}
        formatTooltip={(value) => formatTimestamp(value)}
        onChange={(value) => {
          if (typeof value === 'number') onSeek(value);
        }}
      />
    </div>
  );
}
