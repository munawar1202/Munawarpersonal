import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Image, Text, View } from 'react-native';

import { BigButton } from '@/components/big-button';
import { charterWho } from '@/components/charter-card';
import { Body, Card, Heading, Notice, Screen, Tap } from '@/components/ui';
import { getCharter } from '@/core/charters';
import { CHARTER_STATUS, UPLOAD_STATUS } from '@/core/constants';
import type { SqlDb } from '@/core/db';
import { addTripMedia, isVideo, removeTripMedia, tripMedia, type TripMedia } from '@/core/media';
import { MESSAGES, videosWaiting } from '@/core/messages';
import { deps, getDb } from '@/platform/database';
import { addTripFiles, discardFile, photoUri } from '@/platform/photos';
import { dataChanged, useAppState } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

const TILE = 104;

async function read(db: SqlDb, id: string) {
  const [charter, items] = await Promise.all([getCharter(db, id), tripMedia(db, id)]);
  return charter ? { charter, items } : null;
}

function consentNotice(answer: number | null, started: boolean) {
  // The question is asked when the trip starts, so before then there is nothing to say.
  if (answer === 1 || (answer === null && !started)) return null;
  return <Notice tone="notice">{answer === 0 ? MESSAGES.noPhotoConsent : MESSAGES.photoConsentNotAsked}</Notice>;
}

function Tile({ item, onRemove }: { item: TripMedia; onRemove: () => void }) {
  const uri = photoUri(item.id);
  const video = isVideo(item.content_type);
  const sent = item.upload_status === UPLOAD_STATUS.uploaded;
  return (
    <Tap label={video ? 'Trip video' : 'Trip photo'} onPress={onRemove} style={{ width: TILE, height: TILE, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.border }}>
      {uri && !video ? (
        <Image source={{ uri }} resizeMode="cover" style={{ width: TILE, height: TILE }} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: video ? colors.brand : colors.border }}>
          <Text style={{ color: video ? colors.onAction : colors.textMuted, fontSize: 16, fontWeight: '800' }}>{video ? '▶ Video' : 'Photo'}</Text>
        </View>
      )}
      <Text
        style={{
          position: 'absolute', bottom: 6, right: 6, paddingHorizontal: 6, borderRadius: 8, overflow: 'hidden',
          backgroundColor: 'rgba(0,0,0,0.55)', color: '#fff', fontSize: 12, fontWeight: '700',
        }}>
        {sent ? 'Sent' : 'Waiting'}
      </Text>
    </Tap>
  );
}

export default function TripContentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useLocal((db) => read(db, id), [id]);
  const { sync, videosOnMobileData } = useAppState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (data === undefined) return null;
  if (data === null) {
    return (
      <Screen>
        <Notice>{MESSAGES.charterGone}</Notice>
      </Screen>
    );
  }
  const { charter, items } = data;

  async function add(source: 'camera' | 'library') {
    setBusy(true);
    setError(null);
    try {
      const { saved, tooBig } = await addTripFiles(source);
      if (saved.length > 0) {
        await addTripMedia(await getDb(), id, saved, deps.now());
        await dataChanged();
      }
      if (tooBig > 0) setError(MESSAGES.videoTooBig);
    } catch (failure) {
      const known = [MESSAGES.cameraDenied, MESSAGES.photosDenied] as string[];
      setError(failure instanceof Error && known.includes(failure.message) ? failure.message : MESSAGES.cameraFailed);
    } finally {
      setBusy(false);
    }
  }

  function remove(item: TripMedia) {
    Alert.alert(MESSAGES.removeTripMediaTitle, MESSAGES.removeTripMediaBody, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            await removeTripMedia(await getDb(), item.id, deps.now());
            discardFile(item.id);
            await dataChanged();
          })(),
      },
    ]);
  }

  return (
    <Screen>
      <Card>
        <Heading>{charterWho(charter)}</Heading>
        <Body muted>
          {items.length === 0 ? 'No photos or videos yet.' : `${items.length} ${items.length === 1 ? 'item' : 'items'} for the marketing team.`}
        </Body>
        {consentNotice(charter.photo_consent, charter.status !== CHARTER_STATUS.scheduled)}
      </Card>

      <BigButton label={busy ? 'Opening…' : 'Take photo or video'} color={colors.brand} onPress={() => void add('camera')} disabled={busy} size="regular" />
      <BigButton label="Add from Photos" color={colors.textMuted} onPress={() => void add('library')} disabled={busy} size="regular" />
      {error && <Notice>{error}</Notice>}

      {items.length > 0 && (
        <Card>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {items.map((item) => (
              <Tile key={item.id} item={item} onRemove={() => remove(item)} />
            ))}
          </View>
          <Body muted>Tap one to remove it.</Body>
        </Card>
      )}

      {!videosOnMobileData && sync.videosWaiting > 0 && <Notice tone="notice">{videosWaiting(sync.videosWaiting)}</Notice>}
    </Screen>
  );
}
