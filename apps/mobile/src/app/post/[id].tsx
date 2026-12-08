import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { filesLabel, postByLabel, StatusPill } from '@/components/post-parts';
import { Body, Card, Field, Heading, Label, Notice, Screen, TextLink } from '@/components/ui';
import { POST_STATUS, type Platform, type PostStatus } from '@/core/constants';
import type { SqlDb } from '@/core/db';
import { dayLabel } from '@/core/format';
import { isVideo } from '@/core/media';
import { MESSAGES, PLATFORM_LABELS, savingPostFiles } from '@/core/messages';
import { answerPost, getPost, postFiles, type PostFile } from '@/core/posts';
import { deps, getDb } from '@/platform/database';
import { copyCaption, openApp, openLink, saveToPhotos } from '@/platform/posts';
import { currentApi, dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

const TILE = 104;

async function read(db: SqlDb, id: string) {
  const [post, files] = await Promise.all([getPost(db, id), postFiles(db, id)]);
  return post ? { post, files } : null;
}

/** Small previews, fetched when there is a signal. Without one the tiles just say what they are. */
function usePreviews(files: PostFile[] | undefined) {
  const [links, setLinks] = useState<Record<string, string>>({});
  const key = files?.map((file) => file.id).join() ?? '';
  useEffect(() => {
    const api = currentApi();
    if (!api || !files) return;
    let live = true;
    void Promise.all(
      files.filter((file) => !isVideo(file.content_type)).map(async (file) => [file.id, (await api.postFileUrl(file.id)).url] as const),
    )
      .then((pairs) => live && setLinks(Object.fromEntries(pairs)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // `key` changes exactly when the list of files does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return links;
}

function Tile({ file, uri }: { file: PostFile; uri: string | undefined }) {
  const video = isVideo(file.content_type);
  return (
    <View style={{ width: TILE, height: TILE, borderRadius: 14, overflow: 'hidden', backgroundColor: video ? colors.brand : colors.border }}>
      {uri ? (
        <Image source={{ uri }} resizeMode="cover" style={{ width: TILE, height: TILE }} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: video ? colors.onAction : colors.textMuted, fontSize: 16, fontWeight: '800' }}>{video ? '▶ Video' : 'Photo'}</Text>
        </View>
      )}
    </View>
  );
}

export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useLocal((db) => read(db, id), [id]);
  const links = usePreviews(data?.files);
  const [progress, setProgress] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [reason, setReason] = useState('');
  const [copied, setCopied] = useState(false);

  if (data === undefined) return null;
  if (data === null) {
    return (
      <Screen>
        <Notice>{MESSAGES.postGone}</Notice>
      </Screen>
    );
  }
  const { post, files } = data;

  async function getReady() {
    setProblem(null);
    const api = currentApi();
    if (!api) return setProblem(MESSAGES.lockedOut);
    try {
      setProgress(savingPostFiles(0, files.length));
      await saveToPhotos(api, files, (done) => setProgress(savingPostFiles(done, files.length)));
      await copyCaption(post.caption);
      setReady(true);
    } catch (failure) {
      const known = [MESSAGES.savePhotosDenied, MESSAGES.postSavingNotOnWeb] as string[];
      setProblem(failure instanceof Error && known.includes(failure.message) ? failure.message : MESSAGES.postNeedsSignal);
    } finally {
      setProgress(null);
    }
  }

  async function answer(status: PostStatus) {
    setProblem(null);
    try {
      await answerPost(await getDb(), post.id, status, { link, note: status === POST_STATUS.cantPost ? reason : '' }, deps.newId(), deps.now());
      setLink('');
      setReason('');
      await dataChanged();
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : MESSAGES.genericFailure);
    }
  }

  async function copyAgain() {
    await copyCaption(post.caption);
    setCopied(true);
  }

  const waiting = post.status === POST_STATUS.waiting;
  return (
    <Screen>
      <Card>
        <StatusPill status={post.status} />
        <Body muted>
          From {post.created_by || 'the back office'} · {filesLabel(post)}
          {post.post_by ? ` · post by ${postByLabel(post.post_by)}` : ''}
        </Body>
        <Body muted>On: {post.platforms.map((platform) => PLATFORM_LABELS[platform]).join(', ')}</Body>
        {post.note ? <Notice tone="notice">{post.note}</Notice> : null}
      </Card>

      <Card>
        <Label>Caption</Label>
        <Text selectable style={{ color: colors.text, fontSize: 20, lineHeight: 28 }}>{post.caption || 'No caption.'}</Text>
        {post.caption ? <TextLink label={copied ? 'Copied' : 'Copy caption'} onPress={() => void copyAgain()} /> : null}
      </Card>

      {files.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {files.map((file) => <Tile key={file.id} file={file} uri={links[file.id]} />)}
        </View>
      )}

      {post.answer_at && !waiting && (
        <Notice tone={post.status === POST_STATUS.posted ? 'good' : 'danger'}>
          {post.status === POST_STATUS.posted ? 'You marked this posted' : "You said this can't be posted"} on {dayLabel(new Date(post.answer_at))}.
          {post.answer_note ? ` ${post.answer_note}` : ''}
        </Notice>
      )}
      {post.answer_link ? <TextLink label="Open the post" onPress={() => void openLink(post.answer_link!)} /> : null}

      {waiting && (
        <>
          <BigButton label={progress ?? 'Get ready to post'} color={colors.brand} onPress={() => void getReady()} disabled={Boolean(progress) || files.length === 0} />
          {ready && <Notice tone="good">{MESSAGES.postReady}</Notice>}
          {problem && <Notice>{problem}</Notice>}
          {ready && (
            <View style={{ gap: 12 }}>
              {post.platforms.map((platform: Platform) => (
                <BigButton key={platform} label={`Open ${PLATFORM_LABELS[platform]}`} color={colors.textMuted} onPress={() => void openApp(platform)} size="regular" />
              ))}
            </View>
          )}

          <Card>
            <Heading>Done posting?</Heading>
            <Field label="Link to the post (optional)" value={link} onChangeText={setLink} placeholder="Paste it here" autoCapitalize="none" keyboardType="url" />
            <BigButton label="Mark as posted" color={colors.go} onPress={() => void answer(POST_STATUS.posted)} size="regular" />
          </Card>

          <Card>
            <Heading>Can&apos;t post it?</Heading>
            <Field label="Why not" value={reason} onChangeText={setReason} multiline placeholder="Like: the video will not open" />
            <BigButton label="Tell the marketing team" color={colors.stop} onPress={() => void answer(POST_STATUS.cantPost)} size="regular" />
          </Card>
        </>
      )}

      {!waiting && (
        <>
          {problem && <Notice>{problem}</Notice>}
          <BigButton label="Put back on my list" color={colors.textMuted} onPress={() => void answer(POST_STATUS.waiting)} size="regular" />
        </>
      )}
    </Screen>
  );
}
