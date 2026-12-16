import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { FontNames } from '@/constants/theme';

function Kohaku() {
  return (
    <G>
      <Path fill="#C5E5DA" opacity={0.82} d="M-11 39Q-40 45 -30 67Q-10 63 -8 49M13 36Q43 38 38 57Q21 58 12 45M20 104Q4 118 11 145Q18 130 26 126Q39 135 53 132Q37 121 29 104Z" />
      <Path fill="#FFF9EB" d="M-13 14Q-3 -4 10 7C27 22 14 59 26 82Q31 100 28 112L21 113C19 86 -32 59 -13 14Z" />
      <Path fill="#EF5436" d="M-9 11Q-2 3 8 9Q13 15 7 23Q-6 30 -9 11M-17 36Q-9 28 -2 34T17 29L17 49Q7 45 4 56Q-4 62 -14 55Q-19 45 -17 36M1 79Q7 73 10 65L20 67L27 87Q16 82 14 94ZM20 103L29 98L28 109L21 111Z" />
      <Path d="M1 31Q-2 58 20 88M-14 42L-29 58M16 40L35 51" fill="none" stroke="#FFFFFF" strokeWidth={2} opacity={0.65} />
      <Circle cx={-12} cy={19} r={2} fill="#102F36" />
      <Circle cx={14} cy={16} r={2} fill="#102F36" />
    </G>
  );
}

export function PondCover({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <View style={styles.cover}>
      <View style={styles.art} pointerEvents="none">
        <Svg width="100%" height="100%" viewBox="0 0 150 176">
          <G fill="none" stroke="#7EDBCB" opacity={0.32}>
            {[24, 33, 54, 83, 87, 114].map(r => <Circle key={r} cx={106} cy={51} r={r} />)}
          </G>
          <G transform="translate(98 22) rotate(29)"><Kohaku /></G>
          <G transform="translate(125 166) rotate(185) scale(.53)"><Kohaku /></G>
        </Svg>
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.subtitle}>{subtitle}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    backgroundColor: '#083E49',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: 'hidden',
    minHeight: 176,
    paddingVertical: 26,
    paddingLeft: 22,
    paddingRight: '36%',
    justifyContent: 'center',
    gap: 9,
  },
  art: { position: 'absolute', right: 0, width: '38%', height: '100%', top: 0 },
  title: { color: '#FFFFFF', fontFamily: FontNames.serifExtraBold, fontSize: 28, lineHeight: 36 },
  subtitle: { color: '#D0ECE6', fontFamily: FontNames.sansMedium, fontSize: 14, lineHeight: 21 },
});
