import { Alert, Button, Message, Switch } from '@arco-design/web-react';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import useSWR, { SWRConfig } from 'swr';
import { useAuth } from '@/renderer/hooks/context/AuthContext';
import { specialistApi } from '@/renderer/services/runtime/specialists';
import DroidUpdatePanel from './DroidUpdatePanel';
import FactoryAccountPanel from './FactoryAccountPanel';
import FactoryModelSettings from './ModelSettings/FactoryModelSettings';
import SettingsSection from './SettingsSection';

/** Keep account-specific preferences, sign-in links and catalogs out of the next user's cache. */
export default function DroidSettings(): React.ReactElement | null {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <SWRConfig key={user.id} value={{ provider: () => new Map() }}>
      <DroidUsageSettings />
    </SWRConfig>
  );
}

/** Only mount panels that probe the executable after confirming opt-in. */
function DroidUsageSettings(): React.ReactElement {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const { data, error, isLoading, mutate } = useSWR('edu.factory.usage', specialistApi.usage, {
    shouldRetryOnError: false,
  });
  const enabled = !error && data?.droidEnabled === true;
  const save = async (value: boolean): Promise<void> => {
    if (!data || saving) return;
    setSaving(true);
    try {
      await mutate(specialistApi.saveUsage(value), { revalidate: false });
    } catch {
      Message.error(t('common.saveFailed'));
      await mutate().catch(() => {});
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <SettingsSection
        id='droid-usage-title'
        title={t('codex.specialists.usageTitle')}
        description={t('codex.specialists.usageDescription')}
        action={
          <Switch
            aria-labelledby='droid-usage-title'
            checked={enabled}
            disabled={!!error || !data || saving}
            loading={isLoading || saving}
            onChange={(value) => void save(value)}
          />
        }
      >
        {error && (
          <Alert
            type='error'
            content={t('codex.specialists.actionFailed')}
            action={
              <Button size='small' onClick={() => void mutate().catch(() => {})}>
                {t('codex.account.refresh')}
              </Button>
            }
          />
        )}
      </SettingsSection>
      {enabled && (
        <>
          <FactoryAccountPanel />
          <DroidUpdatePanel />
          <FactoryModelSettings />
        </>
      )}
    </>
  );
}
