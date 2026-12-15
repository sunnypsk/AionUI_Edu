import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import styles from '../ListeningPage.module.css';

type Side = 'media' | 'inspector';
function Divider({
  side,
  label,
  width,
  resize,
}: {
  side: Side;
  label: string;
  width: number;
  resize: (width: number) => void;
}) {
  const start = useRef<{ x: number; width: number } | undefined>(undefined);
  const min = side === 'media' ? 244 : 280;
  const max = side === 'media' ? 340 : 420;
  const sign = side === 'media' ? 1 : -1;
  const move = (value: number) => resize(Math.max(min, Math.min(max, value)));
  return (
    <div
      role='separator'
      tabIndex={0}
      aria-label={label}
      aria-orientation='vertical'
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      className={styles.divider}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { x: event.clientX, width };
      }}
      onPointerMove={(event) => {
        if (start.current && event.currentTarget.hasPointerCapture(event.pointerId))
          move(start.current.width + sign * (event.clientX - start.current.x));
      }}
      onLostPointerCapture={() => {
        start.current = undefined;
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          event.stopPropagation();
          move(width + sign * (event.key === 'ArrowRight' ? 16 : -16));
        }
      }}
    />
  );
}

/** Keep both panes mounted when collapsed so local forms and media selection survive. */
export function EditorPanes({
  media,
  inspector,
  children,
  panel,
  hideMedia,
  hideInspector,
  reviewing,
}: {
  media?: React.ReactNode;
  inspector: React.ReactNode;
  children: React.ReactNode;
  panel?: Side;
  hideMedia: boolean;
  hideInspector: boolean;
  reviewing: boolean;
}): React.ReactElement {
  const { t } = useTranslation();
  const [left, setLeft] = useState(252);
  const [right, setRight] = useState(320);
  return (
    <div className={styles.body} data-panel={panel}>
      {media && (
        <div className={styles.mediaPane} data-hidden={hideMedia} style={{ width: left }}>
          {media}
          <Divider side='media' label={t('messages.studio.media.title')} width={left} resize={setLeft} />
        </div>
      )}
      <div className={styles.main}>{children}</div>
      <div className={styles.rightPane} data-hidden={hideInspector} style={{ width: right }}>
        <Divider
          side='inspector'
          label={t(reviewing ? 'messages.listening.review.panel' : 'messages.listening.inspector.title')}
          width={right}
          resize={setRight}
        />
        {inspector}
      </div>
    </div>
  );
}
