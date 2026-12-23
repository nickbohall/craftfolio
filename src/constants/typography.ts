import { TextStyle } from 'react-native';
import { Colors } from './colors';

// Fredoka for names and actions (its round strokes match the mascot's outline); Figtree for reading.
// Each weight is its own font file, so set fontFamily and never fontWeight.
export const Fonts = {
  title: 'Fredoka_600SemiBold',
  titleMedium: 'Fredoka_500Medium',
  body: 'Figtree_400Regular',
  bodyMedium: 'Figtree_500Medium',
  bodyBold: 'Figtree_600SemiBold',
} as const;

const text = <T extends TextStyle>(style: T): T => style;

export const Typography = {
  /** Tab headers. */
  screenTitle: text({ fontFamily: Fonts.title, fontSize: 32, lineHeight: 38, color: Colors.text }),
  /** The name of one thing: a project, the upgrade offer. */
  pageTitle: text({ fontFamily: Fonts.title, fontSize: 27, lineHeight: 33, color: Colors.text }),
  sectionTitle: text({ fontFamily: Fonts.title, fontSize: 20, lineHeight: 26, color: Colors.text }),
  navTitle: text({ fontFamily: Fonts.titleMedium, fontSize: 18, lineHeight: 24, color: Colors.text }),
  cardTitle: text({ fontFamily: Fonts.titleMedium, fontSize: 16, lineHeight: 21, color: Colors.text }),
  cardSubtitle: text({ fontFamily: Fonts.body, fontSize: 14, lineHeight: 19, color: Colors.textSecondary }),
  body: text({ fontFamily: Fonts.body, fontSize: 16, lineHeight: 23, color: Colors.text }),
  /** Field labels and row labels. Sentence case. */
  label: text({ fontFamily: Fonts.bodyMedium, fontSize: 14, lineHeight: 19, color: Colors.textSecondary }),
  small: text({ fontFamily: Fonts.body, fontSize: 13, lineHeight: 18, color: Colors.textSecondary }),
  button: text({ fontFamily: Fonts.titleMedium, fontSize: 17, lineHeight: 22, color: Colors.white }),
};

export const Space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 32 } as const;
/** Side margin of every screen. */
export const GUTTER = 20;
export const Radius = { sm: 10, md: 14, lg: 20, pill: 999 } as const;
