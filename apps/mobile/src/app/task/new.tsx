import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { MonthCalendar } from '@/components/month-calendar';
import { dueLabel, FileTile } from '@/components/task-parts';
import { Body, Card, Choice, Field, Label, Notice, Screen, TextLink } from '@/components/ui';
import { dayKey, fromDayKey } from '@/core/calendar';
import { MAX_TASK_FILES, MAX_TASK_TEXT, MAX_TASK_TITLE, MAX_TASK_TYPE_NAME, PLATFORM, type Platform } from '@/core/constants';
import { MESSAGES, PLATFORM_LABELS } from '@/core/messages';
import { addTaskType, createTask, listTaskTypes, type Attachment } from '@/core/tasks';
import { deps, getDb } from '@/platform/database';
import { addTripFiles, discardFile, photoUri, pickDocuments, type SavedPhoto } from '@/platform/photos';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

const NO_DATE = 'No date';
const PICK_DATE = 'Pick a day';

const KNOWN_PROBLEMS = [MESSAGES.cameraDenied, MESSAGES.photosDenied, MESSAGES.onlyOnIphone, MESSAGES.cameraFailed] as string[];

/** Pictures come from the iPhone without a useful name, so they get one: "Photo 1.jpg". */
function named(pictures: SavedPhoto[], already: number): Attachment[] {
  return pictures.map((picture, index) => {
    const video = picture.contentType.startsWith('video/');
    const extension = picture.contentType === 'video/quicktime' ? 'mov' : video ? 'mp4' : 'jpg';
    return { ...picture, fileName: `${video ? 'Video' : 'Photo'} ${already + index + 1}.${extension}` };
  });
}

function TypeChoice({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const types = useLocal(listTaskTypes, []) ?? [];
  const [name, setName] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function add() {
    try {
      const type = await addTaskType(await getDb(), deps, (name ?? '').slice(0, MAX_TASK_TYPE_NAME));
      await dataChanged();
      onChange(type.id);
      setName(null);
      setProblem(null);
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : MESSAGES.genericFailure);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <Choice label="Type" options={types.map((type) => type.id)} value={value} onChange={onChange} format={(id) => types.find((type) => type.id === id)?.name ?? ''} />
      {name === null ? (
        <TextLink label="Add a type" onPress={() => setName('')} />
      ) : (
        <>
          <Field label="New type" value={name} onChangeText={setName} placeholder="Like: boat wash" />
          {problem && <Notice>{problem}</Notice>}
          <View style={{ flexDirection: 'row', justifyContent: 'center' }}>
            <TextLink label="Add" onPress={() => void add()} />
            <TextLink label="Cancel" color={colors.textMuted} onPress={() => { setName(null); setProblem(null); }} />
          </View>
        </>
      )}
    </View>
  );
}

function DueChoice({ value, onChange }: { value: string | null; onChange: (day: string | null) => void }) {
  const [picking, setPicking] = useState(false);
  const day = value ? fromDayKey(value) : deps.now();
  const [shown, setShown] = useState({ year: day.getFullYear(), month: day.getMonth() });
  return (
    <View style={{ gap: 12 }}>
      <Choice label={value ? `Due ${dueLabel(value)}` : 'Due'} options={[NO_DATE, PICK_DATE]} value={picking || value ? PICK_DATE : NO_DATE}
        onChange={(option) => { setPicking(option === PICK_DATE); if (option === NO_DATE) onChange(null); }} />
      {picking && (
        <MonthCalendar year={shown.year} month={shown.month} onMonthChange={(year, month) => setShown({ year, month })} selected={value ? day : null} onSelect={(picked) => { onChange(dayKey(picked)); setPicking(false); }} />
      )}
    </View>
  );
}

export default function NewTaskScreen() {
  const types = useLocal(listTaskTypes, []);
  const [title, setTitle] = useState('');
  const [typeId, setTypeId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [postBy, setPostBy] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [platforms, setPlatforms] = useState<Platform[]>([PLATFORM.instagram]);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const type = types?.find((one) => one.id === typeId) ?? null;

  async function attach(pick: () => Promise<{ saved: Attachment[]; problem: string | null }>) {
    setBusy(true);
    setProblem(null);
    try {
      const { saved, problem: left } = await pick();
      const room = MAX_TASK_FILES - files.length;
      saved.slice(room).forEach((file) => discardFile(file.id));
      setFiles([...files, ...saved.slice(0, room)]);
      setProblem(saved.length > room ? MESSAGES.tooManyFiles : left);
    } catch (failure) {
      setProblem(failure instanceof Error && KNOWN_PROBLEMS.includes(failure.message) ? failure.message : MESSAGES.genericFailure);
    } finally {
      setBusy(false);
    }
  }

  const pictures = (source: 'camera' | 'library') =>
    attach(async () => {
      const { saved, tooBig } = await addTripFiles(source);
      return { saved: named(saved, files.length), problem: tooBig > 0 ? MESSAGES.videoTooBig : null };
    });
  const documents = () =>
    attach(async () => {
      const { saved, refused } = await pickDocuments();
      return { saved, problem: refused > 0 ? MESSAGES.documentRefused : null };
    });

  function detach(file: Attachment) {
    discardFile(file.id);
    setFiles(files.filter((one) => one.id !== file.id));
  }

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      await createTask(await getDb(), deps, {
        title: title.slice(0, MAX_TASK_TITLE), type, note: note.slice(0, MAX_TASK_TEXT), postBy, caption: caption.slice(0, MAX_TASK_TEXT), platforms, files,
      });
      await dataChanged();
      router.back();
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : MESSAGES.genericFailure);
      setBusy(false);
    }
  }

  const toggle = (platform: Platform) => setPlatforms(platforms.includes(platform) ? platforms.filter((one) => one !== platform) : [...platforms, platform]);

  return (
    <Screen>
      <Card>
        <Field label="What needs doing?" value={title} onChangeText={setTitle} placeholder="Like: buy dock lines" />
        <TypeChoice value={typeId} onChange={setTypeId} />
        <Field label="Details" value={note} onChangeText={setNote} multiline placeholder="Optional" />
        <DueChoice value={postBy} onChange={setPostBy} />
      </Card>

      {type?.social && (
        <Card>
          <Field label="Caption" value={caption} onChangeText={setCaption} multiline />
          <Label>Post on</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {Object.values(PLATFORM).map((platform) => (
              <Choice key={platform} options={[platform]} value={platforms.includes(platform) ? platform : null} onChange={toggle} format={(one) => PLATFORM_LABELS[one]} />
            ))}
          </View>
        </Card>
      )}

      <Card>
        <Label>Files</Label>
        {files.length > 0 && (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {files.map((file) => (
                <FileTile key={file.id} name={file.fileName} contentType={file.contentType} uri={photoUri(file.id)} label={`Remove ${file.fileName}`} onPress={() => detach(file)} />
              ))}
            </View>
            <Body muted>Tap one to take it out.</Body>
          </>
        )}
        <BigButton label="Take photo or video" color={colors.textMuted} onPress={() => void pictures('camera')} disabled={busy} size="regular" />
        <BigButton label="Add from Photos" color={colors.textMuted} onPress={() => void pictures('library')} disabled={busy} size="regular" />
        <BigButton label="Add a document" color={colors.textMuted} onPress={() => void documents()} disabled={busy} size="regular" />
      </Card>

      {problem && <Notice>{problem}</Notice>}
      <BigButton label={busy ? 'One moment…' : 'Save task'} color={colors.go} onPress={() => void save()} disabled={busy} size="regular" />
    </Screen>
  );
}
