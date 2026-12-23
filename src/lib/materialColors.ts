import { Colors } from '../constants/colors';

// Consistent color map for material type badges across the app
export const MATERIAL_TYPE_COLORS: Record<string, { bg: string; text: string }> = {
  yarn:            { bg: '#E3F0FF', text: '#2A62B0' },  // blue
  'thread/floss':  { bg: '#FCEEF1', text: '#A83F60' },  // rose
  needle:          { bg: '#FEF3E2', text: '#94502F' },  // warm orange
  fabric:          { bg: '#E8F5E9', text: '#35703F' },  // green
  other:           { bg: '#F3EDF7', text: '#66558A' },  // purple
};

export function getMaterialBadgeColors(materialType: string | null): { bg: string; text: string } {
  if (!materialType) return { bg: Colors.surfaceElevated, text: Colors.textSecondary };
  return MATERIAL_TYPE_COLORS[materialType] ?? { bg: Colors.surfaceElevated, text: Colors.textSecondary };
}
