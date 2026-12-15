import React from 'react';
import { Button } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import type { ListeningState } from '@/common/types/platform/listeningProject';
import type { AudioTaskView } from '@/common/types/platform/audioTools';
import { AudioPlayer } from '@/renderer/pages/conversation/Messages/components/MessageText/OpenUIComponents/AudioPlayer';
import { trackFile, formatTimestamp } from '@/renderer/pages/listening/data/status';
import styles from '@/renderer/pages/listening/ListeningPage.module.css';

/** Review current cached lines without treating missing or incomplete QA as a pass. */
export function QaPanel({
  state,
  disabled,
  onJump,
  onAccept,
  current,
  fileUrl,
  onDecision,
}: {
  state: ListeningState;
  disabled: boolean;
  onJump: (id: string) => void;
  current?: AudioTaskView;
  fileUrl?: (path: string) => string | undefined;
  onDecision?: (taskId: string, index: number, decision: 'confirmed' | 'dismissed' | 'reset') => void;
  onAccept: (id: string, accepted: boolean) => void;
}): React.ReactElement {
  const { t } = useTranslation();
  const track = trackFile(current);
  const url = track && fileUrl?.(track);
  const issues = Object.entries(state.segments).filter(
    ([, segment]) => segment.qa && !segment.qa.accepted && segment.qa.similarity < state.qaThreshold
  );
  const segments = state.project?.sections.flatMap((section) => section.segments) ?? [];
  return (
    <div className={styles.qaPanel}>
      {!!current?.findings?.length && (
        <>
          <strong>{t('messages.listening.review.title')}</strong>
          {current.findings.map((finding, index) => (
            <div key={current.id + '-' + index} className={styles.qaIssue} data-decision={finding.decision}>
              <span>
                {formatTimestamp(finding.start)}–{formatTimestamp(finding.end)} · {finding.detail}
              </span>
              <span>{finding.suggestion}</span>
              {url && (
                <AudioPlayer
                  url={url}
                  compact
                  start={Math.max(0, finding.start - 1)}
                  end={Math.min(current.durationSeconds ?? Infinity, finding.end + 1)}
                  label={formatTimestamp(finding.start)}
                />
              )}
              {finding.segmentId && (
                <Button size='mini' onClick={() => onJump(finding.segmentId!)}>
                  {t('messages.listening.actions.jump')}
                </Button>
              )}
              {finding.decision ? (
                <>
                  <span>{t(`messages.listening.review.${finding.decision}`)}</span>
                  <Button size='mini' disabled={disabled} onClick={() => onDecision?.(current.id, index, 'reset')}>
                    {t('messages.listening.qa.unaccept')}
                  </Button>
                </>
              ) : (
                <>
                  <Button size='mini' disabled={disabled} onClick={() => onDecision?.(current.id, index, 'confirmed')}>
                    {t('messages.listening.review.confirm')}
                  </Button>
                  <Button size='mini' disabled={disabled} onClick={() => onDecision?.(current.id, index, 'dismissed')}>
                    {t('messages.listening.review.dismiss')}
                  </Button>
                </>
              )}
            </div>
          ))}
        </>
      )}
      <strong>{t('messages.listening.export.qa')}</strong>
      {!issues.length && <span className={styles.qaMuted}>{t('messages.listening.export.noQaIssues')}</span>}
      {issues.map(([id, segment]) => {
        const speech = segments.find((item) => item.id === id);
        return (
          <div key={id} className={styles.qaIssue}>
            <span>{speech?.type === 'speech' ? speech.text : id}</span>
            <span>{segment.qa?.heard}</span>
            <Button size='mini' onClick={() => onJump(id)}>
              {t('messages.listening.actions.jump')}
            </Button>
            <Button size='mini' disabled={disabled} onClick={() => onAccept(id, true)}>
              {t('messages.listening.qa.accept')}
            </Button>
          </div>
        );
      })}
    </div>
  );
}
