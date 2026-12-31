/**
 * The city written for the starting company of the workspaces created before 27.1.1, which had none.
 * It is not a city name: the company record and the companies list show an empty city instead.
 */
export const UNSET_COMPANY_CITY = 'Unknown';

/** The city to show. The starting-company placeholder is blank; any other value is kept as stored. */
export function displayedCompanyCity(city: string | null | undefined): string {
  if (city == null) return '';
  return city.trim() === UNSET_COMPANY_CITY ? '' : city;
}
