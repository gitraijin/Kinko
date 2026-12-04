import Svg, { Circle, G, Line, Rect } from 'react-native-svg';

const SPOKES = [-90, -18, 54, 126, 198].map((d) => (d * Math.PI) / 180);
const DOT = 24.84;

/**
 * Kinko's mark: a safe with two hinges, corner bolts, a round door and a
 * five-spoke handle wheel. Same geometry as scripts/generate-icons.py.
 */
export function BrandMark({ size = 32, color = '#F2B544', dots }: { size?: number; color?: string; dots?: string }) {
  const dot = dots ?? color;
  return (
    <Svg width={size} height={size} viewBox="-50 -50 100 100">
      <G>
        <Rect x={-38.5} y={-38.5} width={77} height={77} rx={12.5} stroke={color} strokeWidth={7} fill="none" />
        <Rect x={-48.5} y={-24} width={10} height={12} rx={2} fill={color} />
        <Rect x={-48.5} y={12} width={10} height={12} rx={2} fill={color} />
        <Circle r={24.5} stroke={color} strokeWidth={5} fill="none" />
        {[
          [DOT, DOT],
          [-DOT, DOT],
          [DOT, -DOT],
          [-DOT, -DOT],
        ].map(([x, y]) => (
          <Circle key={`${x},${y}`} cx={x} cy={y} r={2.4} fill={dot} />
        ))}
        {SPOKES.map((a) => (
          <G key={a}>
            <Line x1={0} y1={0} x2={18 * Math.cos(a)} y2={18 * Math.sin(a)} stroke={color} strokeWidth={4.5} />
            <Circle cx={18 * Math.cos(a)} cy={18 * Math.sin(a)} r={4.2} fill={color} />
          </G>
        ))}
        <Circle r={7} fill={color} />
      </G>
    </Svg>
  );
}
