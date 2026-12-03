import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BigButton } from '@/components/big-button';
import { QrCode } from '@/components/qr-code';
import { SignaturePad } from '@/components/signature-pad';
import { Body, Card, Choice, Field, Heading, Label, Notice, Tap, TextLink } from '@/components/ui';
import { completeCharter, getCharter } from '@/core/charters';
import { TIP_PRESETS_CENTS, TOP_RATING } from '@/core/constants';
import type { SqlDb } from '@/core/db';
import { MESSAGES } from '@/core/messages';
import { formatCents, parseDollars } from '@/core/money';
import { getSettings } from '@/core/settings';
import { signatureSvg, type Stroke } from '@/core/signature';
import { deps, getDb } from '@/platform/database';
import { saveSignature } from '@/platform/photos';
import { confirmOwner, dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

const OTHER_TIP = -1;
const STARS = Array.from({ length: TOP_RATING }, (_, index) => index + 1);

async function read(db: SqlDb, id: string) {
  const [charter, settings] = await Promise.all([getCharter(db, id), getSettings(db)]);
  return charter ? { charter, settings } : null;
}

/**
 * Customer Mode. The phone is in the customer's hands, so this screen shows nothing about
 * anyone else and has no way out except through Face ID or the passcode.
 */
export default function SignoffScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useLocal((db) => read(db, id), [id]);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [tipChoice, setTipChoice] = useState<number>(0);
  const [otherTip, setOtherTip] = useState('');
  const [tipMethod, setTipMethod] = useState<string | null>(null);
  const [signer, setSigner] = useState<string | null>(null);
  const [signature, setSignature] = useState<{ strokes: Stroke[]; width: number; height: number }>({ strokes: [], width: 0, height: 0 });
  const [drawing, setDrawing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (!data) return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  const { charter, settings } = data;
  const signerName = signer ?? charter.customer_name ?? '';
  const tipCents = tipChoice === OTHER_TIP ? parseDollars(otherTip) : tipChoice;

  async function leave() {
    if (await confirmOwner(MESSAGES.customerModeExit)) router.back();
  }

  async function submit() {
    if (rating === 0) return setError(MESSAGES.ratingRequired);
    if (tipCents === null) return setError(MESSAGES.amountRequired);
    if (signature.strokes.length === 0) return setError(MESSAGES.signatureRequired);
    setBusy(true);
    setError(null);
    try {
      // If the picture of the signature cannot be stored, the rating, tip and lock are still saved:
      // a customer at the dock must never be stuck on this screen.
      const saved = await saveSignature(signatureSvg(signature.strokes, signature.width, signature.height)).catch(() => null);
      await completeCharter(await getDb(), deps, id, {
        signerName,
        rating,
        comment,
        tipCents,
        tipMethod: tipCents > 0 ? (tipMethod ?? settings.payment_methods[0] ?? '') : '',
        signature: saved,
      });
      await dataChanged();
      setDone(true);
    } catch {
      setError(MESSAGES.genericFailure);
    } finally {
      setBusy(false);
    }
  }

  if (done || charter.locked_at) {
    const askForReview = rating === TOP_RATING && settings.google_review_url !== '';
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 24 }}>
          <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 40, fontWeight: '800', textAlign: 'center' }}>
            Thank you!
          </Text>
          {askForReview && (
            <Card style={{ alignItems: 'center' }}>
              <Heading>Enjoyed it? A Google review helps a lot.</Heading>
              <Body muted>Point your own phone&apos;s camera at this code.</Body>
              <QrCode value={settings.google_review_url} size={240} />
            </Card>
          )}
          <Text style={{ color: colors.textMuted, fontSize: 22, fontWeight: '700', textAlign: 'center' }}>Please hand the phone back to the captain.</Text>
          <BigButton label="Captain: unlock" color={colors.brand} onPress={() => void leave()} size="regular" />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        scrollEnabled={!drawing}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, gap: 20, paddingBottom: 48 }}>
        <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 34, fontWeight: '800' }}>
          How was your trip?
        </Text>

        <Card>
          <Label>Tap a star</Label>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            {STARS.map((star) => (
              <Tap key={star} onPress={() => setRating(star)} label={`${star} ${star === 1 ? 'star' : 'stars'}`} style={{ width: 58, height: 58, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 48, lineHeight: 56, color: star <= rating ? colors.star : colors.border }}>★</Text>
              </Tap>
            ))}
          </View>
          <Field label="Anything you want to tell us?" value={comment} onChangeText={setComment} multiline placeholder="Optional" />
        </Card>

        <Card>
          <Choice
            label="Add a tip for the captain?"
            options={[...TIP_PRESETS_CENTS, OTHER_TIP]}
            value={tipChoice}
            onChange={setTipChoice}
            format={(option) => (option === OTHER_TIP ? 'Other' : option === 0 ? 'No tip' : formatCents(option))}
          />
          {tipChoice === OTHER_TIP && <Field label="Tip amount" value={otherTip} onChangeText={setOtherTip} keyboardType="decimal-pad" prefix="$" />}
          {tipChoice !== 0 && (
            <Choice label="How will you pay the tip?" options={settings.payment_methods} value={tipMethod ?? settings.payment_methods[0] ?? null} onChange={setTipMethod} />
          )}
        </Card>

        <Card>
          <Field label="Your name" value={signerName} onChangeText={setSigner} autoCapitalize="words" />
          <Label>Sign with your finger</Label>
          <SignaturePad strokes={signature.strokes} onChange={(strokes, size) => setSignature({ strokes, ...size })} onDrawing={setDrawing} />
        </Card>

        {error && <Notice>{error}</Notice>}
        <BigButton label={busy ? 'Saving…' : 'Done'} color={colors.go} onPress={() => void submit()} disabled={busy} />
        <TextLink label="Captain: go back" color={colors.textMuted} onPress={() => void leave()} />
      </ScrollView>
    </SafeAreaView>
  );
}
