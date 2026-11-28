/**
 * Placeholder substitution for message templates: `addedBy: "added by {name}"`.
 * Kept out of the four `lib/i18n/*` contract files, which are copied verbatim
 * from the website template and must stay identical there.
 */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}
