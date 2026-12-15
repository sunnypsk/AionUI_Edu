import React, { useMemo, useState } from 'react';
import { Button } from '@arco-design/web-react';
import { Down, MessageOne, Right } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useConversationHistoryContext } from '@/renderer/hooks/context/ConversationHistoryContext';
import { getActivityTime, getTimelineLabel } from '@/renderer/utils/chat/timeline';
import styles from './index.module.css';

/** Continue a visible conversation without fetching another copy of the sidebar. */
export default function RecentChats() {
  const { groupedHistory } = useConversationHistoryContext();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(true);
  const recent = useMemo(() => {
    const rows = groupedHistory.timelineSections.flatMap((section) =>
      section.items.flatMap((item) =>
        item.conversation ? [item.conversation] : (item.workspaceGroup?.conversations ?? [])
      )
    );
    return [...groupedHistory.pinnedConversations, ...rows]
      .toSorted((left, right) => getActivityTime(right) - getActivityTime(left))
      .slice(0, 3);
  }, [groupedHistory]);
  if (!recent.length) return null;
  return (
    <section className={styles.recent}>
      <Button type='text' aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {t('conversation.history.recents')}
        {expanded ? <Down /> : <Right />}
      </Button>
      {expanded &&
        recent.map((row) => (
          <Button
            key={row.id}
            type='text'
            className={styles.row}
            onClick={() => void navigate('/conversation/' + row.id)}
          >
            <MessageOne />
            <span title={row.name}>{row.name || t('conversation.historySearch.untitled')}</span>
            <small>{getTimelineLabel(getActivityTime(row), Date.now(), t)}</small>
          </Button>
        ))}
    </section>
  );
}
