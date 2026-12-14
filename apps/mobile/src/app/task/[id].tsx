import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { dueLabel, FileTile, StatusPill } from '@/components/task-parts';
import { Body, Card, Field, Heading, Label, Notice, Screen, TextLink } from '@/components/ui';
import { TASK_STATUS, type Platform, type TaskStatus } from '@/core/constants';
import type { SqlDb } from '@/core/db';
import { dayLabel } from '@/core/format';
import { MESSAGES, PLATFORM_LABELS, savingTaskFiles } from '@/core/messages';
import { answerTask, getTask, removeOwnTask, taskFiles, type TaskFile } from '@/core/tasks';
import { deps, getDb } from '@/platform/database';
import { discardFile, photoUri } from '@/platform/photos';
import { copyCaption, openApp, openFile, openLink, saveToPhotos } from '@/platform/tasks';
import { currentApi, dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

const isDocument = (file: TaskFile) => file.content_type.startsWith('application/');
const isPicture = (file: TaskFile) => file.content_type.startsWith('image/');

async function read(db: SqlDb, id: string) {
  const [task, files] = await Promise.all([getTask(db, id), taskFiles(db, id)]);
  return task ? { task, files } : null;
}

/** Small previews: the phone's own copy, or a link when there is a signal. Without either, the tiles say what they are. */
function usePreviews(files: TaskFile[] | undefined) {
  const [links, setLinks] = useState<Record<string, string>>({});
  const key = files?.map((file) => file.id).join() ?? '';
  useEffect(() => {
    const api = currentApi();
    if (!api || !files) return;
    let live = true;
    for (const file of files.filter((one) => isPicture(one) && !photoUri(one.media_id))) {
      api
        .taskFileUrl(file.id)
        .then(({ url }) => live && setLinks((before) => ({ ...before, [file.id]: url })))
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
    // `key` changes exactly when the list of files does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return links;
}

const KNOWN_PROBLEMS = [MESSAGES.savePhotosDenied, MESSAGES.onlyOnIphone, MESSAGES.cannotOpenFile, MESSAGES.lockedOut] as string[];
const fileProblem = (failure: unknown) =>
  failure instanceof Error && KNOWN_PROBLEMS.includes(failure.message) ? failure.message : MESSAGES.filesNeedSignal;

export default function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useLocal((db) => read(db, id), [id]);
  const links = usePreviews(data?.files);
  const [progress, setProgress] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [copied, setCopied] = useState(false);

  if (data === undefined) return null;
  if (data === null) {
    return (
      <Screen>
        <Notice>{MESSAGES.taskGone}</Notice>
      </Screen>
    );
  }
  const { task, files } = data;
  const pictures = files.filter((file) => !isDocument(file));
  const waiting = task.status === TASK_STATUS.waiting;

  async function savePictures() {
    setProblem(null);
    try {
      setProgress(savingTaskFiles(0, pictures.length));
      await saveToPhotos(currentApi(), pictures, (done) => setProgress(savingTaskFiles(done, pictures.length)));
      if (task.social) await copyCaption(task.caption);
      setSaved(true);
    } catch (failure) {
      setProblem(fileProblem(failure));
    } finally {
      setProgress(null);
    }
  }

  async function open(file: TaskFile) {
    setProblem(null);
    try {
      setProgress(`Opening ${file.file_name}…`);
      await openFile(currentApi(), file);
    } catch (failure) {
      setProblem(fileProblem(failure));
    } finally {
      setProgress(null);
    }
  }

  async function answer(status: TaskStatus, words: { link?: string; note?: string } = {}) {
    setProblem(null);
    try {
      await answerTask(await getDb(), task.id, status, words, deps.newId(), deps.now());
      setLink('');
      setNote('');
      setReason('');
      await dataChanged();
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : MESSAGES.genericFailure);
    }
  }

  async function copyAgain() {
    await copyCaption(task.caption);
    setCopied(true);
  }

  function remove() {
    Alert.alert(MESSAGES.removeTaskTitle, MESSAGES.removeTaskBody, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            (await removeOwnTask(await getDb(), task.id, deps.now())).forEach(discardFile);
            router.back();
            await dataChanged();
          })(),
      },
    ]);
  }

  return (
    <Screen>
      <Card>
        <StatusPill status={task.status} />
        <Heading>{task.title}</Heading>
        <Body muted>
          {[task.type_name, task.own ? 'Your own task' : `From ${task.created_by || 'the back office'}`, task.post_by && `Due ${dueLabel(task.post_by)}`].filter(Boolean).join(' · ')}
        </Body>
        {task.note ? <Body>{task.note}</Body> : null}
      </Card>

      {task.social && (
        <Card>
          <Label>Caption</Label>
          <Text selectable style={{ color: colors.text, fontSize: 20, lineHeight: 28 }}>{task.caption || 'No caption.'}</Text>
          <Body muted>Post on {task.platforms.map((platform) => PLATFORM_LABELS[platform]).join(', ')}</Body>
          {task.caption ? <TextLink label={copied ? 'Copied' : 'Copy caption'} onPress={() => void copyAgain()} /> : null}
        </Card>
      )}

      {files.length > 0 && (
        <Card>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {files.map((file) => (
              <FileTile key={file.id} name={file.file_name} contentType={file.content_type} uri={photoUri(file.media_id) ?? links[file.id]} label={`Open ${file.file_name}`} onPress={() => void open(file)} />
            ))}
          </View>
          <Body muted>{progress ?? 'Tap one to open it. The Share button there saves it to Files.'}</Body>
        </Card>
      )}

      {task.answer_at && !waiting && (
        <Notice tone={task.status === TASK_STATUS.done ? 'good' : 'danger'}>
          {task.status === TASK_STATUS.done ? 'You marked this done' : "You said this can't be done"} on {dayLabel(new Date(task.answer_at))}.
          {task.answer_note ? ` ${task.answer_note}` : ''}
        </Notice>
      )}
      {task.answer_link ? <TextLink label="Open the post" onPress={() => void openLink(task.answer_link!)} /> : null}
      {problem && <Notice>{problem}</Notice>}

      {waiting && (
        <>
          {pictures.length > 0 && (task.social || !task.own) && (
            <BigButton label={task.social ? 'Get ready to post' : 'Save to my Photos'} color={colors.brand} onPress={() => void savePictures()} disabled={Boolean(progress)} size="regular" />
          )}
          {saved && <Notice tone="good">{task.social ? MESSAGES.postReady : MESSAGES.photosSaved}</Notice>}
          {saved && task.social && (
            <View style={{ gap: 12 }}>
              {task.platforms.map((platform: Platform) => (
                <BigButton key={platform} label={`Open ${PLATFORM_LABELS[platform]}`} color={colors.textMuted} onPress={() => void openApp(platform)} size="regular" />
              ))}
            </View>
          )}

          <Card>
            <Heading>Finished?</Heading>
            {task.social && <Field label="Link to the post (optional)" value={link} onChangeText={setLink} placeholder="Paste it here" autoCapitalize="none" keyboardType="url" />}
            <Field label="Note (optional)" value={note} onChangeText={setNote} multiline />
            <BigButton label="Mark as done" color={colors.go} onPress={() => void answer(TASK_STATUS.done, { link, note })} size="regular" />
          </Card>

          {!task.own && (
            <Card>
              <Heading>Can&apos;t do it?</Heading>
              <Field label="Why not" value={reason} onChangeText={setReason} multiline placeholder="Like: the file will not open" />
              <BigButton label="Tell the office" color={colors.stop} onPress={() => void answer(TASK_STATUS.cantDo, { note: reason })} size="regular" />
            </Card>
          )}
        </>
      )}

      {!waiting && <BigButton label="Put back on my list" color={colors.textMuted} onPress={() => void answer(TASK_STATUS.waiting)} size="regular" />}
      {task.own && <TextLink label="Remove this task" color={colors.stop} onPress={remove} />}
    </Screen>
  );
}
