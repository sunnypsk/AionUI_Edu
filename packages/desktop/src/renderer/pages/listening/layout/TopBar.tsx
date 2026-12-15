import React, { useState } from 'react';
import { Button, Input } from '@arco-design/web-react';
import { Left, More } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import styles from '@/renderer/pages/listening/ListeningPage.module.css';

/** Editor header: back to the conversation, the editable project title, and project-wide actions. */
export function TopBar({
  title,
  backLabel,
  disabled,
  onTitleChange,
  onBack,
  children,
}: {
  title?: string;
  backLabel?: string;
  disabled: boolean;
  onTitleChange: (title: string) => void;
  onBack?: () => void;
  children?: React.ReactNode;
}): React.ReactElement {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  return (
    <header className={styles.topBar}>
      {onBack && (
        <Button type='text' icon={<Left />} onClick={onBack}>
          {backLabel ?? t('messages.listening.page.back')}
        </Button>
      )}
      {title !== undefined && (
        <Input
          className={styles.titleInput}
          aria-label={t('messages.listening.fields.projectTitle')}
          placeholder={t('messages.listening.fields.projectTitle')}
          value={title}
          maxLength={200}
          disabled={disabled}
          status={title.trim() ? undefined : 'error'}
          onChange={onTitleChange}
        />
      )}
      <Button
        className={styles.moreActions}
        icon={<More />}
        aria-label={t('common.more')}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      />
      <div className={styles.topBarActions} data-expanded={expanded}>
        {children}
      </div>
    </header>
  );
}
