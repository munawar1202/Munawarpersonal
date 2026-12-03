import { useRef, useState } from 'react';
import { Text, View, type GestureResponderEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Tap } from '@/components/ui';
import { strokePath, type Stroke } from '@/core/signature';
import { colors } from '@/theme/colors';

const HEIGHT = 200;

type Props = {
  strokes: Stroke[];
  onChange: (strokes: Stroke[], size: { width: number; height: number }) => void;
  /** True while a finger is down, so the page behind can stop scrolling. */
  onDrawing?: (drawing: boolean) => void;
};

/** A box to sign in with a finger. */
export function SignaturePad({ strokes, onChange, onDrawing }: Props) {
  const [width, setWidth] = useState(0);
  const size = { width, height: HEIGHT };
  const point = (event: GestureResponderEvent) => ({ x: event.nativeEvent.locationX, y: event.nativeEvent.locationY });
  // Touch events arrive faster than the screen redraws, so the newest strokes are kept here
  // rather than read from what was last drawn.
  const live = useRef<Stroke[]>(strokes);
  const emit = (next: Stroke[]) => {
    live.current = next;
    onChange(next, size);
  };

  return (
    <View style={{ gap: 8 }}>
      <View
        accessibilityLabel="Signature box"
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(event) => {
          onDrawing?.(true);
          emit([...live.current, [point(event)]]);
        }}
        onResponderMove={(event) => {
          const current = live.current.at(-1);
          if (current) emit([...live.current.slice(0, -1), [...current, point(event)]]);
        }}
        onResponderRelease={() => onDrawing?.(false)}
        onResponderTerminate={() => onDrawing?.(false)}
        style={{
          height: HEIGHT,
          borderRadius: 16,
          borderCurve: 'continuous',
          borderWidth: 2,
          borderColor: colors.text,
          backgroundColor: colors.background,
          overflow: 'hidden',
        }}>
        {/* The drawing must not catch the touches itself, or positions would be measured from the wrong corner. */}
        <View pointerEvents="none" style={{ flex: 1 }}>
          {width > 0 && (
            <Svg width={width} height={HEIGHT}>
              <Path d={strokes.map(strokePath).join('')} stroke={colors.text} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </Svg>
          )}
          {strokes.length === 0 && (
            <Text style={{ position: 'absolute', left: 0, right: 0, top: HEIGHT / 2 - 14, textAlign: 'center', color: colors.border, fontSize: 22, fontWeight: '700' }}>
              Sign here
            </Text>
          )}
        </View>
      </View>
      {strokes.length > 0 && (
        <Tap onPress={() => emit([])} label="Clear signature" style={{ alignSelf: 'flex-end', paddingVertical: 8, paddingHorizontal: 12 }}>
          <Text style={{ color: colors.brand, fontSize: 18, fontWeight: '700' }}>Clear</Text>
        </Tap>
      )}
    </View>
  );
}
