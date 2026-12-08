/** A stored code of a choice list as the translations key it: `in_progress` reads `inProgress`. */
export function snakeToCamel(value: string): string {
  return value.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}