// Lavender and cream are the brand; ink, rust and blush come from the red panda mascot.
export const Colors = {
  // Backgrounds
  background: '#FAF8F5',        // cream: every screen
  surface: '#FFFFFF',           // sheets, inputs, grouped rows
  surfaceElevated: '#F3EEE8',   // photo placeholders, quiet fills

  // Brand
  primary: '#5F4B8B',           // plum: buttons, links, active states
  primaryLight: '#C3B1E1',      // lavender: headers, big fills
  primaryUltraLight: '#EEE8F7', // selected states, quiet buttons
  onLavender: '#3D2E63',        // text on lavender

  // Text
  text: '#33251F',              // the mascot's outline brown
  textSecondary: '#6E5F58',
  textTertiary: '#75675F',      // placeholders and hints; still readable on cream

  // Lines
  border: '#E6DED6',
  borderStrong: '#B5A89D',     // inputs

  // Meaning
  success: '#35694D',
  successLight: '#DDEFE4',
  warning: '#A8502F',           // the mascot's rust, darkened for small text
  warningLight: '#FBE6DB',
  error: '#B23A36',
  errorLight: '#FAE3E1',

  white: '#FFFFFF',
  gray: '#75675F',
} as const;
