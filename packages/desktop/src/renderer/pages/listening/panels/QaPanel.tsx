import React from 'react';
import { Button } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import type { ListeningState } from '@/common/types/platform/listeningProject';
import type { AudioFinding, AudioTaskView } from '@/common/types/platform/audioTools';
import { AudioPlayer } from '@/renderer/pages/conversation/Messages/components/MessageText/OpenUIComponents/AudioPlayer';
import { trackFile, formatTimestamp } from '@/renderer/pages/listening/data/status';
import styles from '@/renderer/pages/listening/ListeningPage.module.css';

// Tokenize words, individual CJK characters and punctuation without splitting surrogate pairs.
const tokens = (text: string) =>
  text.match(
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{Script=Latin}\p{Script=Cyrillic}\p{N}]+|[\s\S]/gu
  ) ?? [];
function Comparison({ expected, heard }: { expected: string; heard: string }) {
  const { t } = useTranslation();
  const a = tokens(expected),
    b = tokens(heard);
  let first = 0,
    last = 0;
  while (first < a.length && a[first] === b[first]) first++;
  while (last < Math.min(a.length, b.length) - first && a.at(-last - 1) === b.at(-last - 1)) last++;
  const highlight = (words: string[]) =>
    expected === heard ? (
      <div>{words.join('') || '…'}</div>
    ) : (
      <div>
        {words.slice(0, first).join('')}
        <mark>{words.slice(first, words.length - last).join('') || '…'}</mark>
        {words.slice(words.length - last).join('')}
      </div>
    );
  return (
    <div className={styles.words}>
      <div>
        <small>{t('messages.listening.review.expected')}</small>
        {highlight(a)}
      </div>
      <div>
        <small>{t('messages.listening.review.heard')}</small>
        {highlight(b)}
      </div>
    </div>
  );
}

/** Review current cached lines without treating missing or incomplete QA as a pass. */
export function QaPanel({
  state,
  disabled,
  onJump,
  onAccept,
  current,
  fileUrl,
  onDecision,
  onReplace,
  focus,
}: {
  onReplace?: (finding: AudioFinding) => void;
  focus?: { index: number };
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
  const pending = (current?.findings ?? []).filter((item) => !item.decision).length + issues.length;
  const incomplete = current?.warnings.includes('AUDIO_QA_INCOMPLETE');
  const skipped = current?.warnings.includes('AUDIO_QA_SKIPPED');
  const active = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (focus) active.current?.scrollIntoView?.({ block: 'nearest' });
  }, [focus]);
  return (
    <aside className={styles.inspector} aria-label={t('messages.listening.review.panel')}>
      <div className={styles.qaPanel}>
        <div className={styles.reviewTitle}>
          <strong>{t('messages.listening.review.panel')}</strong>
          <span role='status'>{t('messages.listening.review.pending', { count: pending })}</span>
        </div>
        {incomplete ? (
          <span className={styles.qaWarning}>{t('messages.listening.qa.incomplete')}</span>
        ) : skipped || current?.qaIssues === undefined ? (
          <span className={styles.qaMuted}>
            {t(skipped ? 'messages.listening.qa.skipped' : 'messages.listening.qa.notChecked')}
          </span>
        ) : (
          !current.findings?.length &&
          !issues.length &&
          current.qaIssues === 0 && <span className={styles.qaClean}>{t('messages.listening.qa.clean')}</span>
        )}
        {!!current?.findings?.length && (
          <>
            <strong>{t('messages.listening.review.title')}</strong>
            {current.findings.map((finding, index) => (
              <div
                ref={focus?.index === index ? active : undefined}
                data-focused={focus?.index === index}
                key={current.id + '-' + index}
                className={styles.qaIssue}
                data-decision={finding.decision}
              >
                <div className={styles.excerpt}>
                  <strong>
                    {index + 1} · {formatTimestamp(finding.start)}–{formatTimestamp(finding.end)}
                  </strong>
                  {url && (
                    <AudioPlayer
                      url={url}
                      compact
                      start={Math.max(0, finding.start - 2)}
                      end={Math.min(current.durationSeconds ?? Infinity, finding.end + 2)}
                      label={formatTimestamp(finding.start)}
                    />
                  )}
                </div>
                {finding.expected && finding.heard !== undefined && (
                  <Comparison expected={finding.expected} heard={finding.heard} />
                )}
                <div>{finding.detail}</div>
                <div className={styles.suggestion}>{finding.suggestion}</div>
                {finding.segmentId && (
                  <Button size='mini' onClick={() => onJump(finding.segmentId!)}>
                    {t('messages.listening.actions.jump')}
                  </Button>
                )}
                {onReplace && segments.some((s) => s.id === finding.segmentId && s.type === 'clip') && (
                  <Button type='primary' size='mini' disabled={disabled} onClick={() => onReplace(finding)}>
                    {t('messages.listening.review.replace')}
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
                    <Button
                      size='mini'
                      disabled={disabled}
                      onClick={() => onDecision?.(current.id, index, 'confirmed')}
                    >
                      {t('messages.listening.review.confirm')}
                    </Button>
                    <Button
                      size='mini'
                      disabled={disabled}
                      onClick={() => onDecision?.(current.id, index, 'dismissed')}
                    >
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
          const audio = segment.cached ? fileUrl?.('listening/.segments/' + segment.key + '.mp3') : undefined;
          return (
            <div key={id} className={styles.qaIssue}>
              <Comparison expected={speech?.type === 'speech' ? speech.text : id} heard={segment.qa?.heard ?? ''} />
              {audio && <AudioPlayer compact url={audio} label={speech?.type === 'speech' ? speech.text : id} />}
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
    </aside>
  );
}
