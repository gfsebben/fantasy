import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { colors } from '@/theme/theme';

// Ícones de traço do design (canvas, Direção A). Sem biblioteca de ícones externa.
export type IconName =
  | 'home'
  | 'market'
  | 'lineup'
  | 'leagues'
  | 'profile'
  | 'search'
  | 'plus'
  | 'minus'
  | 'back'
  | 'share'
  | 'copy'
  | 'close'
  | 'check'
  | 'star'
  | 'chevron'
  | 'chevron-up'
  | 'chevron-down'
  | 'trophy'
  | 'mail'
  | 'stats'
  | 'sell';

export function Icon({ name, size = 24, color = colors.text, strokeWidth = 2 }: {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  const common = { stroke: color, strokeWidth, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      {name === 'home' && <Path d="M4 11l8-7 8 7v9H4z" {...common} />}
      {name === 'market' && (
        <>
          <Path d="M5 8h14l-1 12H6z" {...common} />
          <Path d="M9 8a3 3 0 0 1 6 0" {...common} />
        </>
      )}
      {name === 'lineup' && (
        <>
          <Rect x={4} y={3} width={16} height={18} rx={2} {...common} />
          <Path d="M4 12h16" {...common} />
          <Circle cx={12} cy={12} r={3} {...common} />
        </>
      )}
      {(name === 'leagues' || name === 'trophy') && (
        <>
          <Path d="M7 4h10v5a5 5 0 0 1-10 0z" {...common} />
          <Path d="M12 14v4M8 20h8" {...common} />
        </>
      )}
      {name === 'profile' && (
        <>
          <Circle cx={12} cy={8} r={4} {...common} />
          <Path d="M4 21a8 8 0 0 1 16 0" {...common} />
        </>
      )}
      {name === 'search' && (
        <>
          <Circle cx={11} cy={11} r={7} {...common} />
          <Path d="M20 20l-4-4" {...common} />
        </>
      )}
      {name === 'plus' && <Path d="M12 5v14M5 12h14" {...common} />}
      {name === 'minus' && <Path d="M5 12h14" {...common} />}
      {name === 'back' && <Path d="M15 5l-7 7 7 7" {...common} />}
      {name === 'chevron' && <Path d="M9 5l7 7-7 7" {...common} />}
      {name === 'chevron-up' && <Path d="M5 15l7-7 7 7" {...common} />}
      {name === 'chevron-down' && <Path d="M5 9l7 7 7-7" {...common} />}
      {name === 'close' && <Path d="M6 6l12 12M18 6L6 18" {...common} />}
      {name === 'check' && <Path d="M5 12l5 5 9-10" {...common} />}
      {name === 'share' && (
        <>
          <Path d="M12 3v12" {...common} />
          <Path d="M7 8l5-5 5 5" {...common} />
          <Path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" {...common} />
        </>
      )}
      {name === 'copy' && (
        <>
          <Rect x={8} y={8} width={12} height={12} rx={2} {...common} />
          <Path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" {...common} />
        </>
      )}
      {name === 'star' && <Path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" {...common} />}
      {name === 'mail' && (
        <>
          <Rect x={3} y={5} width={18} height={14} rx={2} {...common} />
          <Path d="M3 7l9 6 9-6" {...common} />
        </>
      )}
      {name === 'stats' && (
        <>
          <Path d="M4 20h16" {...common} />
          <Path d="M7 16v-5M12 16V6M17 16v-8" {...common} />
        </>
      )}
      {name === 'sell' && (
        <>
          <Path d="M3 12l9-9h8v8l-9 9z" {...common} />
          <Circle cx={15.5} cy={8.5} r={1.5} {...common} />
        </>
      )}
    </Svg>
  );
}
