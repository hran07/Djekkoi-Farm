export const ThemeColors = {
  light: {
    bg: '#f3f7f6',
    surface: '#ffffff',
    surface2: '#e5efed',
    ink: '#102f36',
    muted: '#50686c',
    line: '#d2e1de',
    accent: '#006b60',
    onAccent: '#ffffff',
    accentSoft: '#d6f3eb',
    red: '#bd392a',
    redSoft: '#ffe5df',
    gold: '#805500',
    goldSoft: '#fff0cd',
    ok: '#18663d',
    okSoft: '#dcf5e6',
    bad: '#ae2934',
    badSoft: '#ffe2e4',
  },
  dark: {
    bg: '#091e25',
    surface: '#102d35',
    surface2: '#1b3b43',
    ink: '#eff9f7',
    muted: '#a4c1c3',
    line: '#305059',
    accent: '#77e0cc',
    onAccent: '#062e2c',
    accentSoft: '#154b46',
    red: '#ff9785',
    redSoft: '#512d2b',
    gold: '#f9ce71',
    goldSoft: '#483715',
    ok: '#82dea6',
    okSoft: '#15422f',
    bad: '#ff9ba2',
    badSoft: '#52262f',
  },
} as const;

export interface ThemeType {
  bg: string;
  surface: string;
  surface2: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  onAccent: string;
  accentSoft: string;
  red: string;
  redSoft: string;
  gold: string;
  goldSoft: string;
  ok: string;
  okSoft: string;
  bad: string;
  badSoft: string;
}

export const FontNames = {
  sansRegular: 'PlusJakartaSans_400Regular',
  sansMedium: 'PlusJakartaSans_500Medium',
  sansSemiBold: 'PlusJakartaSans_600SemiBold',
  sansBold: 'PlusJakartaSans_700Bold',
  serifMedium: 'ShipporiMinchoB1_500Medium',
  serifBold: 'ShipporiMinchoB1_700Bold',
  serifExtraBold: 'ShipporiMinchoB1_800ExtraBold',
};

export const pageHeading = {
  fontFamily: FontNames.serifExtraBold,
  fontSize: 28,
  lineHeight: 38,
  letterSpacing: -0.6,
};

export const readingColumn = {
  width: '100%',
  maxWidth: 720,
  alignSelf: 'center',
} as const;

export const GRADES = ['Champion', 'Premium', 'A', 'B', 'C'] as const;
export const SEX = ['Belum diketahui', 'Jantan', 'Betina'] as const;
export const COND = ['Sehat', 'Karantina', 'Pemulihan', 'Sakit'] as const;
export const PAY = ['Tunai', 'Transfer', 'QRIS', 'Lainnya'] as const;
export const VARS = [
  'Kohaku',
  'Sanke',
  'Showa',
  'Shiro Utsuri',
  'Asagi',
  'Shusui',
  'Tancho',
  'Bekko',
  'Ogon',
  'Yamabuki',
  'Goshiki',
  'Kujaku',
  'Chagoi',
  'Doitsu',
  'Kikusui',
  'Benigoi',
] as const;

export const LOW = 2;
export const STORAGE_KEY = 'djekkoi.v1';
