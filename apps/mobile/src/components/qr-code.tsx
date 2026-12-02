import makeQr from 'qrcode-generator';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/** A scannable code for a web address, so a customer can open it on their own phone. */
export function QrCode({ value, size }: { value: string; size: number }) {
  const code = makeQr(0, 'M');
  code.addData(value);
  code.make();
  const count = code.getModuleCount();
  const quiet = 2;

  let path = '';
  for (let row = 0; row < count; row++) {
    for (let column = 0; column < count; column++) {
      if (code.isDark(row, column)) path += `M${column + quiet} ${row + quiet}h1v1h-1z`;
    }
  }

  return (
    <View accessibilityLabel="QR code" style={{ backgroundColor: '#FFFFFF', alignSelf: 'center' }}>
      <Svg width={size} height={size} viewBox={`0 0 ${count + quiet * 2} ${count + quiet * 2}`}>
        <Path d={path} fill="#000000" />
      </Svg>
    </View>
  );
}
