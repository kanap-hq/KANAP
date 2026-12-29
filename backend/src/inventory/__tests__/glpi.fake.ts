/**
 * A GLPI made of its tables, which answers as the REST API of GLPI 11 does (`src/Glpi/Api/APIRest.php`
 * and `API.php`): ranges and `Content-Range`, 206 for a part of a table, the bodies of its errors, the
 * trash left out unless `is_deleted=1` asks for it, the templates left in. Every machine is invented.
 */
export type Row = Record<string, unknown> & { id: number };
export type GlpiData = Record<string, Row[]>;

/** The itemtypes whose table has `is_deleted`: `getItems` leaves the trash out of them. */
const WITH_TRASH = new Set(['Computer', 'Software', 'Item_OperatingSystem', 'Item_SoftwareVersion', 'IPAddress', 'Rack']);
const TABLES = ['Location', 'ComputerType', 'Computer', 'OperatingSystem', 'OperatingSystemVersion', 'OperatingSystemServicePack', 'OperatingSystemKernelVersion', 'Item_OperatingSystem', 'IPAddress', 'Rack', 'Item_Rack', 'Manufacturer', 'SoftwareCategory', 'Software', 'SoftwareVersion', 'Item_SoftwareVersion'];

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=UTF-8', ...headers } });

export class FakeGlpi {
  readonly data: GlpiData = Object.fromEntries(TABLES.map((table) => [table, []]));
  readonly requests: string[] = [];
  readonly methods = new Set<string>();
  /** All the entities, and the right to read every computer. */
  allEntities = true;
  computerRight = 1;
  token = 'reader';
  /** What answers instead of the tables, for a request. */
  before: ((path: string, params: URLSearchParams) => Response | void) | null = null;
  private lastId = 0;

  add(table: string, row: Record<string, unknown>): number {
    const id = this.lastId += 1;
    this.data[table].push({ id, ...row });
    return id;
  }

  /** The row of a dropdown, one for each name. */
  named(table: string, name: string | null | undefined): number {
    if (!name) return 0;
    return this.data[table].find((row) => row.name === name)?.id ?? this.add(table, { name });
  }

  /** A place in another one, given by its whole name (`France > Lyon`). */
  place(whole: string): number {
    const known = this.data.Location.find((row) => row.completename === whole);
    if (known) return known.id;
    const names = whole.split(' > ');
    return this.add('Location', { name: names.at(-1), completename: whole, locations_id: names.length > 1 ? this.place(names.slice(0, -1).join(' > ')) : 0 });
  }

  computer(name: string, more: { serial?: string; type?: string; os?: [name: string, version?: string, build?: string, kernel?: string]; addresses?: string[]; row?: Record<string, unknown> } = {}): number {
    const id = this.add('Computer', { name, serial: more.serial ?? '', computertypes_id: this.named('ComputerType', more.type), is_template: 0, is_deleted: 0, ...more.row });
    if (more.os) this.system(id, more.os);
    for (const address of more.addresses ?? []) this.add('IPAddress', { name: address, mainitems_id: id, mainitemtype: 'Computer', is_deleted: 0 });
    return id;
  }

  system(computer: number, [name, version, build, kernel]: [name: string, version?: string, build?: string, kernel?: string]): void {
    this.data.Item_OperatingSystem = this.data.Item_OperatingSystem.filter((row) => row.items_id !== computer);
    this.add('Item_OperatingSystem', {
      items_id: computer, itemtype: 'Computer', is_deleted: 0, operatingsystems_id: this.named('OperatingSystem', name), operatingsystemversions_id: this.named('OperatingSystemVersion', version),
      operatingsystemservicepacks_id: this.named('OperatingSystemServicePack', build), operatingsystemkernelversions_id: this.named('OperatingSystemKernelVersion', kernel),
    });
  }

  install(computer: number, publisher: string | null, name: string, version: string, category: string | null = null): number {
    const software = this.data.Software.find((row) => row.name === name)?.id
      ?? this.add('Software', { name, manufacturers_id: this.named('Manufacturer', publisher), softwarecategories_id: this.named('SoftwareCategory', category), is_deleted: 0, is_template: 0 });
    const versionId = this.data.SoftwareVersion.find((row) => row.softwares_id === software && row.name === version)?.id ?? this.add('SoftwareVersion', { softwares_id: software, name: version, arch: 'x86_64' });
    return this.add('Item_SoftwareVersion', { items_id: computer, itemtype: 'Computer', softwareversions_id: versionId, is_deleted: 0, is_deleted_item: 0, is_template_item: 0 });
  }

  remove(table: string, match: (row: Row) => boolean): void {
    this.data[table] = this.data[table].filter((row) => !match(row));
  }

  answer(address: string, init: RequestInit = {}): Response {
    const url = new URL(address);
    const path = url.pathname.replace(/^.*\/apirest\.php\/?/, '');
    this.requests.push(path + url.search);
    this.methods.add(init.method ?? 'GET');
    const headers = new Headers(init.headers);
    const early = this.before?.(path, url.searchParams);
    if (early) return early;
    if (path === 'initSession') {
      return headers.get('authorization') === `user_token ${this.token}` ? json(200, { session_token: 'session-1' }) : json(401, ['ERROR_GLPI_LOGIN_USER_TOKEN', 'The user_token parameter seems invalid']);
    }
    if (headers.get('session-token') !== 'session-1') return json(401, ['ERROR_SESSION_TOKEN_INVALID', 'session_token seems invalid']);
    if (path === 'killSession') return json(200, true);
    if (path === 'getFullSession') return json(200, { session: { glpiID: 2, glpishowallentities: this.allEntities ? 1 : 0, glpiactiveprofile: { computer: this.computerRight } } });
    const table = this.data[path];
    if (!table) return json(400, ['ERROR_RESOURCE_NOT_FOUND_NOR_COMMONDBTM', 'resource not found or not an instance of CommonDBTM']);
    const trash = url.searchParams.get('is_deleted') === '1' ? 1 : 0;
    const rows = (WITH_TRASH.has(path) ? table.filter((row) => (Number(row.is_deleted) || 0) === trash) : table).slice().sort((a, b) => a.id - b.id);
    const [start, end] = (url.searchParams.get('range') ?? '0-49').split('-').map(Number);
    if (start > rows.length) return json(400, ['ERROR_RANGE_EXCEED_TOTAL', `Provided range exceed total count of data: ${rows.length}`]);
    const page = rows.slice(start, end + 1);
    return json(page.length < rows.length ? 206 : 200, page, { ...(rows.length > 0 ? { 'content-range': `${start}-${start + page.length - 1}/${rows.length}` } : {}), 'accept-range': `${path} 990` });
  }

  /** Puts this GLPI behind the application's client, below its own reading of the answers. */
  behind(service: unknown): void {
    (service as { request: unknown }).request = async (address: string, init: RequestInit, read: (response: Response) => Promise<unknown>) => read(this.answer(address, init));
  }
}
