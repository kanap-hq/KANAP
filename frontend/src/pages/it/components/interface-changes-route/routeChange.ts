import type { InterfaceRouteChangeCommand } from '../../../../api/endpoints/interfaceChanges';

/** The refusal of an interface's field write that only the route change, after its preview, may make. */
export const ROUTE_CHANGE_PREVIEW_REQUIRED = 'INTERFACE_ROUTE_CHANGE_PREVIEW_REQUIRED';

/** The legs a new route type creates, in their order (the server's default legs). */
export const ROUTE_LEGS: Record<'direct' | 'via_middleware', readonly string[]> = {
  direct: ['direct'],
  via_middleware: ['extract', 'transform', 'load'],
};

const ROUTE_FIELDS = ['integration_route_type', 'source_application_id', 'target_application_id', 'middleware_application_ids'];

type RoutePatch = Record<string, unknown> & {
  integration_route_type?: unknown;
  source_application_id?: unknown;
  target_application_id?: unknown;
  middleware_application_ids?: unknown;
};

/** Whether a field write was refused until the route change is previewed. */
export function routePreviewRequired(error: unknown): boolean {
  const response = (error as { response?: { status?: number; data?: { code?: unknown } } } | null)?.response;
  return response?.status === 409 && response.data?.code === ROUTE_CHANGE_PREVIEW_REQUIRED;
}

/**
 * The route change such a refused write asks for: the values just given, as one command. Null for a
 * write the command cannot carry (another field written with them, an application left empty).
 */
export function routeChangeOf(interfaceId: string, patch: RoutePatch): InterfaceRouteChangeCommand | null {
  if (!Object.keys(patch).every((key) => ROUTE_FIELDS.includes(key))) return null;
  const command: InterfaceRouteChangeCommand = { operation: 'change_interface_route', interface_id: interfaceId };
  const route = patch.integration_route_type;
  if (route === 'direct' || route === 'via_middleware') command.integration_route_type = route;
  else if (route !== undefined) return null;
  for (const key of ['source_application_id', 'target_application_id'] as const) {
    const value = patch[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !value) return null;
    command[key] = value;
  }
  const middleware = patch.middleware_application_ids;
  if (middleware !== undefined) {
    if (!Array.isArray(middleware) || !middleware.every((id) => typeof id === 'string' && id)) return null;
    command.middleware_application_ids = [...middleware];
  }
  return command;
}

/** The mapping rules of a command, in one stable text: two commands that move the same rules to the same legs read alike. */
export const ruleLegsKey = (legs: Record<string, string> | undefined) => JSON.stringify(Object.entries(legs ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)));
