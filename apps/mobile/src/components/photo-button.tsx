import { useState } from 'react';
import { Image, Text, View } from 'react-native';

import { Notice, Tap } from '@/components/ui';
import { MESSAGES } from '@/core/messages';
import { discardPhoto, takePhoto, type SavedPhoto } from '@/platform/photos';
import { colors } from '@/theme/colors';

/** Take a photo, see it, retake it. The picture is already shrunk and saved on the phone when this reports it. */
export function PhotoButton({ label, photo, onChange }: { label: string; photo: SavedPhoto | null; onChange: (photo: SavedPhoto | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function shoot() {
    setBusy(true);
    setError(null);
    try {
      const taken = await takePhoto();
      if (taken) {
        discardPhoto(photo);
        onChange(taken);
      }
    } catch (failure) {
      setError(failure instanceof Error && failure.message === MESSAGES.cameraDenied ? MESSAGES.cameraDenied : MESSAGES.cameraFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 10 }}>
      {photo && (
        <Image
          source={{ uri: photo.uri }}
          accessibilityLabel={label}
          resizeMode="cover"
          style={{ width: '100%', height: 200, borderRadius: 16, backgroundColor: colors.border }}
        />
      )}
      <Tap
        onPress={() => void shoot()}
        disabled={busy}
        label={photo ? `Retake: ${label}` : label}
        style={{
          minHeight: 64,
          borderRadius: 18,
          borderCurve: 'continuous',
          borderWidth: 2,
          borderColor: colors.brand,
          backgroundColor: photo ? colors.background : colors.brand,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 20,
        }}>
        <Text style={{ color: photo ? colors.brand : colors.onAction, fontSize: 20, fontWeight: '800' }}>
          {busy ? 'Opening camera…' : photo ? 'Retake photo' : label}
        </Text>
      </Tap>
      {error && <Notice>{error}</Notice>}
    </View>
  );
}
