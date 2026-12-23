export type SignInErrors = {
  email?: string;
  password?: string;
  form?: string;
};

export type SignUpErrors = {
  email?: string;
  password?: string;
  displayName?: string;
  form?: string;
};

export function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email.trim());
}

export const MAX_NAME_LENGTH = 40;

/** A name as we store it: one line, no invisible control or text-direction characters, at most 40 long. Blank gives ''. */
export function cleanName(name: string): string {
  const visible = name.replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ').replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '');
  const tidy = Array.from(visible.replace(/\s+/g, ' ').trim()).slice(0, MAX_NAME_LENGTH).join('').trim();
  // Joiners matter inside emoji and some scripts, but alone they are an empty name.
  return tidy.replace(/[\u200C\u200D\u3164\s]/g, '') ? tidy : '';
}

export function validateNewPassword(password: string): string | null {
  return password.length < 8 ? 'Password must be at least 8 characters.' : null;
}

export function validateSignIn(email: string, password: string): SignInErrors | null {
  if (!email.trim() || !password) return { form: 'Please fill in all fields.' };
  return null;
}

export function validateSignUp(
  email: string,
  password: string,
  displayName: string,
): SignUpErrors | null {
  if (!email.trim() || !password || !cleanName(displayName)) {
    return { form: 'Please fill in all fields.' };
  }

  if (!isValidEmail(email)) {
    return { email: 'Please enter a valid email address.' };
  }

  const passwordError = validateNewPassword(password);
  return passwordError ? { password: passwordError } : null;
}

export function validatePasswordReset(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return 'Please enter your email address.';
  if (!isValidEmail(trimmed)) return 'Please enter a valid email address.';
  return null;
}

export function validateProjectDetails(title: string): string | null {
  if (!title.trim()) return 'Title is required';
  return null;
}

import type { MaterialType } from '../types/database';

export type { MaterialType };

export function getDefaultStashUnit(type: MaterialType | null): string | null {
  switch (type) {
    case 'yarn': return 'skeins';
    case 'thread/floss': return 'skeins';
    case 'fabric': return 'yards';
    case 'resin':
    case 'other': return 'pieces';
    case 'needle':
    case 'hook': return null;
    default: return null;
  }
}

export function isNeedleType(type: MaterialType | null): boolean {
  return type === 'needle' || type === 'hook';
}

/** Fields that should be visible for each material type */
export function getVisibleFields(type: MaterialType | null): string[] {
  switch (type) {
    case 'yarn':
      return ['brand', 'name', 'color_name', 'color_code', 'dye_lot', 'fiber_content', 'yarn_weight', 'yardage_per_skein', 'weight_per_skein_grams'];
    case 'thread/floss':
      return ['brand', 'color_name', 'color_code', 'fiber_content', 'notes'];
    case 'needle':
    case 'hook':
      return ['needle_type', 'needle_size_mm', 'needle_size_us', 'needle_material', 'cable_length_inches'];
    case 'fabric':
      return ['brand', 'color_name', 'fiber_content', 'notes'];
    case 'resin':
    case 'other':
      return ['brand', 'color_name', 'notes'];
    default:
      return [];
  }
}
