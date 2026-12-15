import { Typography } from '@arco-design/web-react';
import React from 'react';

type Props = { id: string; title: string; description?: string; action?: React.ReactNode; children?: React.ReactNode };

/** Rounded panel card shared with the System settings page (same container classes). */
const SettingsSection: React.FC<Props> = ({ id, title, description, action, children }) => (
  <section className='px-[12px] md:px-[32px] py-16px bg-2 rd-16px' aria-labelledby={id}>
    {action ? (
      <div className='flex items-center justify-between gap-12px mb-8px'>
        <Typography.Title id={id} heading={5} className='!my-0 !break-normal'>
          {title}
        </Typography.Title>
        {action}
      </div>
    ) : (
      <Typography.Title id={id} heading={5} className='!mt-0'>
        {title}
      </Typography.Title>
    )}
    {description && (
      <Typography.Paragraph type='secondary' className={action ? '!break-normal' : undefined}>
        {description}
      </Typography.Paragraph>
    )}
    {children}
  </section>
);

export default SettingsSection;
