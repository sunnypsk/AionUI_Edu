import React, { useRef, useState } from 'react';
import {
  Alert,
  Button,
  Input,
  Message,
  Modal,
  Popconfirm,
  Upload as FileUpload,
  Spin,
  Tooltip,
} from '@arco-design/web-react';
import { ArrowRight, Delete, Edit, FileText, FolderOpen, Plus, Upload, Voice } from '@icon-park/react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import useSWR from 'swr';
import type { StudioProject } from '@/common/types/platform/audioStudio';
import { listeningError } from '@/renderer/pages/listening/data/api';
import { errorKey } from '@/renderer/pages/listening/data/status';
import { ACCEPT, studioApi } from '@/renderer/pages/studio/data/studioApi';
import { ProjectCover } from './ProjectCover';
import { QuickSpeechModal } from '@/renderer/pages/studio/QuickSpeechModal';
import { studioProjectPath } from '@/renderer/pages/studio/route';
import styles from '@/renderer/pages/studio/StudioPage.module.css';

type Naming = { id?: string; title: string; file?: File; script?: boolean };

/** Route `/audio`: the user's audio studio projects, newest edit first. */
export default function StudioLibraryPage(): React.ReactElement {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [message, messageHolder] = Message.useMessage();
  const {
    data: projects,
    error,
    isLoading,
    mutate,
  } = useSWR('studio.projects', studioApi.list, {
    refreshInterval: (items) => (items?.some((item) => item.rendering) ? 3000 : 0),
  });
  const [naming, setNaming] = useState<Naming>();
  const [saving, setSaving] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const player = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState<string>();
  const play = (project: StudioProject) => {
    const audio = player.current;
    if (!audio || !project.preview) return;
    if (playing === project.id) {
      audio.pause();
      return;
    }
    const url = studioApi.fileUrl(project.id, project.preview.path);
    if (audio.getAttribute('src') !== url) audio.src = url;
    void audio
      .play()
      .then(() => setPlaying(project.id))
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError'))
          message.error?.(t('messages.listening.player.loadFailed'));
      });
  };
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });

  const fail = (failure: unknown) => message.error?.(t(errorKey(listeningError(failure).code)));
  const submit = async () => {
    if (saving || !naming?.title.trim()) return;
    setSaving(true);
    try {
      if (naming.id) {
        await studioApi.rename(naming.id, naming.title.trim());
        setNaming(undefined);
        await mutate();
      } else {
        const created = await studioApi.create(naming.title.trim());
        let uploadError: string | undefined;
        if (naming.file) {
          try {
            await studioApi.upload(created.id, naming.file);
          } catch (failure) {
            uploadError = listeningError(failure).code;
          }
        }
        setNaming(undefined);
        await mutate();
        navigate(studioProjectPath(created.id), {
          state: { start: naming.file ? 'media' : naming.script ? 'text' : undefined, uploadError },
        });
      }
    } catch (failure) {
      fail(failure);
    } finally {
      setSaving(false);
    }
  };
  const remove = async (project: StudioProject) => {
    try {
      await studioApi.remove(project.id);
      if (playing === project.id) player.current?.pause();
      await mutate();
    } catch (failure) {
      fail(failure);
    }
  };
  const open = (project: StudioProject) => navigate(studioProjectPath(project.id));

  return (
    <div className={styles.library}>
      {messageHolder}
      <audio ref={player} preload='none' onPause={() => setPlaying(undefined)} onEnded={() => setPlaying(undefined)} />
      <div className={styles.libraryInner}>
        <header className={styles.libraryHeader}>
          <div>
            <h1 className={styles.libraryTitle}>{t('messages.studio.library.title')}</h1>
            <div className={styles.librarySubtitle}>{t('messages.studio.library.subtitle')}</div>
          </div>

          <Button
            type='primary'
            icon={<Plus fill='currentColor' />}
            onClick={() => setNaming({ title: t('messages.studio.library.defaultTitle') })}
          >
            {t('messages.studio.library.new')}
          </Button>
        </header>
        <div className={styles.launchers}>
          <FileUpload
            accept={ACCEPT}
            showUploadList={false}
            beforeUpload={(file) => {
              setNaming({
                title: file.name.replace(/\.[^.]+$/, '').slice(0, 200) || t('messages.studio.library.defaultTitle'),
                file,
              });
              return false;
            }}
          >
            <Button className={styles.launch} data-kind='upload'>
              <span className={styles.launchIcon}>
                <Upload fill='currentColor' size={23} />
              </span>
              <span className={styles.launchCopy}>
                <strong>{t('messages.studio.media.upload')}</strong>
                <span>{t('messages.studio.library.importHint')}</span>
              </span>
              <ArrowRight fill='currentColor' />
            </Button>
          </FileUpload>
          <Button
            className={styles.launch}
            data-kind='script'
            onClick={() => setNaming({ title: t('messages.studio.library.defaultTitle'), script: true })}
          >
            <span className={styles.launchIcon}>
              <FileText fill='currentColor' size={23} />
            </span>
            <span className={styles.launchCopy}>
              <strong>{t('messages.studio.library.script')}</strong>
              <span>{t('messages.studio.library.scriptHint')}</span>
            </span>
            <ArrowRight fill='currentColor' />
          </Button>
          <Button
            className={styles.launch}
            data-kind='speech'
            onClick={() => {
              player.current?.pause();
              setSpeaking(true);
            }}
          >
            <span className={styles.launchIcon}>
              <Voice fill='currentColor' size={23} />
            </span>
            <span className={styles.launchCopy}>
              <strong>{t('messages.studio.speech.open')}</strong>
              <span>{t('messages.studio.library.speechHint')}</span>
            </span>
            <ArrowRight fill='currentColor' />
          </Button>
        </div>
        <h2 className={styles.recent}>{t('messages.studio.library.recent')}</h2>
        <QuickSpeechModal visible={speaking} onClose={() => setSpeaking(false)} />
        {isLoading ? (
          <Spin />
        ) : error ? (
          <Alert
            type='error'
            content={t('messages.studio.library.loadFailed')}
            action={
              <Button size='mini' onClick={() => void mutate()}>
                {t('common.retry')}
              </Button>
            }
          />
        ) : !projects?.length ? (
          <div className={styles.empty}>
            <FolderOpen size={38} fill='currentColor' />
            <span>{t('messages.studio.library.empty')}</span>
          </div>
        ) : (
          <div className={styles.grid}>
            {projects.map((project) => (
              <article key={project.id} className={styles.card}>
                <ProjectCover
                  key={project.preview?.path}
                  project={project}
                  playing={playing === project.id}
                  onPlay={() => play(project)}
                />
                <Button type='text' className={styles.openCard} onClick={() => open(project)}>
                  <span className={styles.cardTitle}>{project.title || t('messages.studio.library.untitled')}</span>
                </Button>
                <div className={styles.cardMeta}>
                  <span>{t('messages.studio.library.blocks', { count: project.segments })}</span>
                  {project.preview && (
                    <span className={styles.review} data-review={project.preview.review}>
                      {t(`messages.studio.library.${project.preview.review}`, { count: project.preview.findings })}
                    </span>
                  )}
                </div>
                <div className={styles.cardActions}>
                  <span>{t('messages.studio.library.updated', { time: date.format(project.updatedAt) })}</span>
                  <Tooltip content={t('messages.studio.library.rename')}>
                    <Button
                      size='mini'
                      type='text'
                      icon={<Edit />}
                      aria-label={t('messages.studio.library.rename')}
                      onClick={() => setNaming({ id: project.id, title: project.title })}
                    />
                  </Tooltip>
                  <Popconfirm title={t('messages.studio.library.deleteConfirm')} onOk={() => remove(project)}>
                    <Button size='mini' type='text' status='danger' icon={<Delete />} aria-label={t('common.delete')} />
                  </Popconfirm>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      <Modal
        visible={!!naming}
        className={styles.namingModal}
        closable={!saving}
        maskClosable={!saving}
        cancelButtonProps={{ disabled: saving }}
        title={t(naming?.id ? 'messages.studio.library.rename' : 'messages.studio.library.new')}
        okText={t(naming?.id ? 'common.save' : 'common.create')}
        okButtonProps={{ disabled: !naming?.title.trim() }}
        confirmLoading={saving}
        onOk={() => void submit()}
        onCancel={() => !saving && setNaming(undefined)}
        unmountOnExit
      >
        {naming?.file && <p className={styles.sourceFile}>{naming.file.name}</p>}
        <Input
          autoFocus
          disabled={saving}
          aria-label={t('messages.studio.library.titleLabel')}
          placeholder={t('messages.studio.library.titleLabel')}
          maxLength={200}
          value={naming?.title ?? ''}
          onChange={(title) => setNaming((current) => (current ? { ...current, title } : current))}
          onPressEnter={() => void submit()}
        />
      </Modal>
    </div>
  );
}
