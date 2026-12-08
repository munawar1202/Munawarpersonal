import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { BigButton } from '@/components/big-button';
import { charterWho } from '@/components/charter-card';
import { ReadingsForm, readDrafts, type ReadingDrafts } from '@/components/readings-form';
import { SignaturePad } from '@/components/signature-pad';
import { Body, Card, Choice, Field, Heading, Notice, Row, Screen } from '@/components/ui';
import { getCharter, startCharter, type PhotoConsentInput, type WaiverInput } from '@/core/charters';
import type { SqlDb } from '@/core/db';
import { titleCase } from '@/core/format';
import { MESSAGES } from '@/core/messages';
import { formatCents } from '@/core/money';
import { charterMoney } from '@/core/payments';
import { engineNames, getSettings } from '@/core/settings';
import { signatureSvg, type Stroke } from '@/core/signature';
import { deps, getDb } from '@/platform/database';
import { saveSignature } from '@/platform/photos';
import { dataChanged } from '@/state/app-store';
import { useLocal } from '@/state/use-local';
import { colors } from '@/theme/colors';

const AGREE = 'I agree';
const YES = 'Yes';
const NO = 'No';

async function read(db: SqlDb, id: string) {
  const [charter, money, settings] = await Promise.all([getCharter(db, id), charterMoney(db, id), getSettings(db)]);
  return charter ? { charter, money, settings } : null;
}

export default function StartCharterScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useLocal((db) => read(db, id), [id]);
  const [drafts, setDrafts] = useState<ReadingDrafts>({});
  const [agreed, setAgreed] = useState(false);
  const [photoAnswer, setPhotoAnswer] = useState<typeof YES | typeof NO | null>(null);
  const [signer, setSigner] = useState<string | null>(null);
  const [signature, setSignature] = useState<{ strokes: Stroke[]; width: number; height: number }>({ strokes: [], width: 0, height: 0 });
  const [drawing, setDrawing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (data === undefined) return null;
  if (data === null) {
    return (
      <Screen>
        <Notice>{MESSAGES.charterGone}</Notice>
      </Screen>
    );
  }
  const { charter, money, settings } = data;
  const engines = engineNames(settings);
  // The waiver only appears once the owner has switched it on and supplied its wording.
  const waiverOn = settings.waiver_enabled && settings.waiver_text.trim() !== '';
  // Likewise the photo question: only with the owner's own wording.
  const photoQuestion = settings.photo_consent_text.trim();
  const signerName = signer ?? charter.customer_name ?? '';
  const missingPhoto = engines.some((engine) => !drafts[engine]?.photo);

  async function begin() {
    const readings = readDrafts(engines, drafts);
    if (typeof readings === 'string') return setError(readings);
    if (waiverOn && (!agreed || signature.strokes.length === 0)) return setError(MESSAGES.waiverNotAccepted);
    if (photoQuestion && photoAnswer === null) return setError(MESSAGES.photoConsentRequired);
    setBusy(true);
    setError(null);
    try {
      let waiver: WaiverInput | undefined;
      if (waiverOn) {
        const saved = await saveSignature(signatureSvg(signature.strokes, signature.width, signature.height));
        waiver = { signerName, version: settings.waiver_version, signature: saved };
      }
      const photoConsent: PhotoConsentInput | undefined = photoQuestion && photoAnswer
        ? { answer: photoAnswer === YES, version: settings.photo_consent_version }
        : undefined;
      await startCharter(await getDb(), deps, id, { readings, waiver, photoConsent });
      await dataChanged();
      router.back();
    } catch {
      setError(MESSAGES.genericFailure);
      setBusy(false);
    }
  }

  return (
    <Screen scrollEnabled={!drawing}>
      <Card>
        <Heading>{charterWho(charter)}</Heading>
        <Body muted>
          {[titleCase(charter.trip_type), charter.party_size ? `${charter.party_size} people` : null].filter(Boolean).join(' · ')}
        </Body>
        {money.owedCents !== null && <Row label="Still owed" value={formatCents(money.owedCents)} strong />}
        <BigButton label="Add payment" color={colors.brand} size="regular" onPress={() => router.push({ pathname: '/charter/[id]/payment', params: { id } })} />
      </Card>

      <Card>
        <Heading>Engine hours before leaving</Heading>
        <ReadingsForm engines={engines} drafts={drafts} onChange={setDrafts} />
      </Card>

      {waiverOn && (
        <Card>
          <Heading>Waiver</Heading>
          <Body>{settings.waiver_text}</Body>
          <Choice options={[AGREE]} value={agreed ? AGREE : null} onChange={() => setAgreed(!agreed)} />
          <Field label="Printed name" value={signerName} onChangeText={setSigner} autoCapitalize="words" />
          <SignaturePad strokes={signature.strokes} onChange={(strokes, size) => setSignature({ strokes, ...size })} onDrawing={setDrawing} />
        </Card>
      )}

      {photoQuestion !== '' && (
        <Card>
          <Heading>Photos</Heading>
          <Body>{photoQuestion}</Body>
          <Choice options={[YES, NO]} value={photoAnswer} onChange={setPhotoAnswer} />
        </Card>
      )}

      {missingPhoto && !error && <Notice tone="notice">No photo of the hour meter yet. You can still start, but the photo is the proof.</Notice>}
      {error && <Notice>{error}</Notice>}
      <BigButton label={busy ? 'Starting…' : 'Start Trip'} color={colors.go} onPress={() => void begin()} disabled={busy} />
    </Screen>
  );
}
