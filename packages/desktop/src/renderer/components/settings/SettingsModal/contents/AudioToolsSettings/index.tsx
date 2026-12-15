import React from 'react';
import { Alert, Button, Space, Typography } from '@arco-design/web-react';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';
import { DEFAULT_TRANSCRIPTION_MODEL } from '@/common/types/platform/audioTools';
import { useAuth } from '@/renderer/hooks/context/AuthContext';
import { errorKey } from '@/renderer/pages/listening/data/status';
import SettingsSection from '../AgentModalContent/SettingsSection';
import { audioToolsApi } from './api';

/** Codex authentication and model availability are managed under Agents. */
export default function AudioToolsSettings(): React.ReactElement {
  const { user } = useAuth();
  const { t } = useTranslation();
  const { data, error, isValidating, mutate } = useSWR(
    user?.id ? ['edu.audio.status', user.id] : null,
    () => audioToolsApi.capabilities(true),
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );
  const status = data?.transcription;
  return (
    <SettingsSection
      id='audio-tools-title'
      title={t('settings.audioTools.title')}
      description={t('settings.audioTools.description')}
    >
      <Space direction='vertical' size={12} className='w-full'>
        <Typography.Text bold>
          {t('settings.audioTools.model')} · {DEFAULT_TRANSCRIPTION_MODEL}
        </Typography.Text>
        {error ? (
          <Alert type='error' content={t('settings.audioTools.loadFailed')} />
        ) : (
          status && (
            <Alert
              type={status.available ? 'success' : 'warning'}
              content={status.available ? t('settings.audioTools.ready') : t(errorKey(status.reason))}
            />
          )
        )}
        <Button loading={isValidating} onClick={() => void mutate().catch((): void => {})}>
          {t('settings.audioTools.refresh')}
        </Button>
        <Typography.Paragraph type='secondary'>{t('settings.audioTools.ttsDescription')}</Typography.Paragraph>
      </Space>
    </SettingsSection>
  );
}
