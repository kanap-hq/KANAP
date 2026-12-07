import 'i18next';

/**
 * i18next 27 turns on `strictInterpolationChecks`, which makes the options argument of `t()`
 * required at the type level for a key that carries interpolation variables. The codebase passes
 * `t` around as a loose `type Translate = (key: string, options?: Record<string, unknown>) => string`
 * (in the admin pages, the budget file import, the audit labels, the API error messages and others),
 * and that alias no longer matches the stricter signature, so every call site of those files stopped
 * type-checking.
 *
 * Setting the flag back to false keeps the i18next 26 types, which is the migration path i18next
 * documents for a codebase that is not ready for the stricter check. It is a type-only switch: the
 * runtime never reads it. The project does not type its locale resources (`CustomTypeOptions`
 * carries no `resources`), so the check had no key to check anyway.
 */
declare module 'i18next' {
  interface CustomTypeOptions {
    strictInterpolationChecks: false;
  }
}