import { THEME_BOOT_SCRIPT } from '@/lib/theme';

/**
 * Inline head script that resolves the user's stored or OS dark mode preference
 * before first paint, preventing a light-to-dark flash on reload.
 */
export function ThemeInitScript() {
  return <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />;
}
