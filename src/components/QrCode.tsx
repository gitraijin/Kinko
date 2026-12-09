import { encodeQR } from 'qr';
import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { BrandMark } from './BrandMark';

const BORDER = 2;
const LOGO_SHARE = 0.24;
const f = (x: number) => +x.toFixed(3);

function roundRect(x: number, y: number, w: number, h: number, r: number): string {
  const q = Math.min(r, w / 2, h / 2);
  return (
    `M${f(x + q)} ${f(y)}h${f(w - 2 * q)}a${f(q)} ${f(q)} 0 0 1 ${f(q)} ${f(q)}v${f(h - 2 * q)}` +
    `a${f(q)} ${f(q)} 0 0 1 ${f(-q)} ${f(q)}h${f(-(w - 2 * q))}a${f(q)} ${f(q)} 0 0 1 ${f(-q)} ${f(-q)}v${f(-(h - 2 * q))}` +
    `a${f(q)} ${f(q)} 0 0 1 ${f(q)} ${f(-q)}z`
  );
}

const dot = (x: number, y: number, r: number) =>
  `M${f(x + 0.5 - r)} ${f(y + 0.5)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0z`;

const finder = (x: number, y: number) =>
  roundRect(x, y, 7, 7, 2.6) + roundRect(x + 1, y + 1, 5, 5, 1.8) + roundRect(x + 2, y + 2, 3, 3, 1.5);

/** Dotted QR code, dark on white, with the Kinko mark in a round hole. */
export function QrCode({ value, size = 240 }: { value: string; size?: number }) {
  const { finders, modules, n, radius } = useMemo(() => {
    const text = /^(npub|nsec)1/i.test(value) ? value.toUpperCase() : value;
    const grid = encodeQR(text, 'raw', { ecc: 'high', border: BORDER });
    const count = grid.length;
    const far = count - BORDER - 7;
    const inFinder = (x: number, y: number) =>
      (x >= BORDER && x < BORDER + 7 && y >= BORDER && y < BORDER + 7) ||
      (x >= far && x < far + 7 && y >= BORDER && y < BORDER + 7) ||
      (x >= BORDER && x < BORDER + 7 && y >= far && y < far + 7);
    const r = (count * LOGO_SHARE) / 2;
    const mid = count / 2;
    let path = '';
    grid.forEach((row, y) =>
      row.forEach((on, x) => {
        if (!on || inFinder(x, y) || Math.hypot(x + 0.5 - mid, y + 0.5 - mid) < r + 0.7) return;
        path += dot(x, y, 0.48);
      }),
    );
    return { finders: finder(BORDER, BORDER) + finder(far, BORDER) + finder(BORDER, far), modules: path, n: count, radius: r };
  }, [value]);

  const logo = radius * 2 * (size / n) * 0.9;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`}>
        <Rect x={0} y={0} width={n} height={n} rx={2} fill="#FFFFFF" />
        <Path d={finders} fill="#111111" fillRule="evenodd" />
        <Path d={modules} fill="#111111" />
      </Svg>
      <View style={{ position: 'absolute', left: (size - logo) / 2, top: (size - logo) / 2 }}>
        <BrandMark size={logo} color="#111111" />
      </View>
    </View>
  );
}
