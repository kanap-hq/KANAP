# Connection Map

**Purpose**: Infra-level visualization of documented connections between servers and entities, parallel to Interface Map.

**Route**: `/it/connection-map`

**Permissions**: `applications:reader`

**Backend**: `GET /connections/map` (environment + lifecycle filters); serves servers/clusters/entities as nodes and connections as edges, with per-node `graph_tier` metadata.

**Shared code**: both maps draw through `frontend/src/components/map-graph/` (see [Interface Map](interface-map-visualization.md#shared-graph)). `ConnectionMapGraph.tsx` only describes what is specific to connections: the shapes and colors, the clusters, the tiers and the link labels.

## Controls & UX
- **Environment**: one environment, or all. Default `prod`. The server applies it (see [Environment rule](#environment-rule)).
- **Lifecycle multi-select**: filter connections by lifecycle status (from IT Ops lifecycle settings).
- **Applications multi-select**: start from the servers of the chosen applications, in the environment shown.
  - Options come from `GET /applications/with-server-assignments`, limited to the applications with a server in that environment.
  - The servers are read with `POST /app-server-assignments/servers-by-apps`. They are kept apart from the Servers field, whose value then reads "Those of the applications".
- **Servers multi-select**: start from servers, clusters or entities. Both selections are merged.
- **Depth**: 0-5, or all. It goes from all to 1 when a first start is chosen, and stays on all without one.
  - `pathsWithinDepth` (`map-graph/mapPaths.ts`) works on whole connections: a connection counts as one step whatever the equipment it crosses, and a crossed equipment leads to no other connection unless it is itself a start.
  - A member taken as a start brings its clusters. At depth 0, the entities the starts connect to stay.
- **Link label**: ports (default), reference or name.
- **Toggle: Show multi-server connections** (on by default). When off, multi-server edges are hidden and orphaned nodes are removed.
- **Toggle: Show connection layers** (on by default). When on, renders one edge per leg for connections that have legs. The selected connection stays selected.
- **Toggle: Role-based placement** (on by default, session-only). When on, nodes are pulled toward tier bands (`top`, `upper`, `center`, `lower`, `bottom`) using IT Ops settings for Server Roles and Entities.
- **Selection**: selecting a connection highlights its whole path, on every leg. The side panel gives its points in order, its details, deep links to the Servers/Connections workspaces and the linked Interfaces.

### Environment rule

`historicalMap` (`backend/src/connections/services/connections-list.service.ts`) keeps a connection when:

1. one of its ends (or one of the servers of a multi-server connection) is in the environment;
2. or its ends have no environment (entities), and one piece of equipment of its legs is in the environment;
3. or nothing it names has an environment.

`environment=all` applies no filter. Tiers then use the role assignments of every environment.

## Graph behavior
- **Nodes**:
  - **Servers**: solid rectangles with hosting category color (cloud/on-prem) and environment label.
  - **Clusters**: dashed rectangles (distinguished by dashed border) representing server clusters.
  - **Entities**: pill-shaped nodes (internet, firewall, etc.) with orange tint.
- **Role-based tiering** (when enabled):
  - Tier bands use fixed Y fractions of viewport height: `top=10%`, `upper=30%`, `center=50%`, `lower=70%`, `bottom=90%`.
  - D3 applies a soft custom force: `node.vy += (targetY - node.y) * 0.4 * alpha` (decays with simulation alpha).
  - Server tier source is environment-scoped app assignments (`app_asset_assignments` joined with `app_instances`, filtered to selected map environment).
  - Multi-role servers use the highest user-facing tier priority: `top < upper < center < lower < bottom`.
  - Servers with no assignment in the selected environment fall back to `center`.
  - Entity tier source is `settings.entities[].graph_tier`; fallback is `top`.
- **Cluster grouping**: When servers are members of a cluster (via `asset_cluster_members` table):
  - Cluster and its member servers are spatially grouped together using a custom D3 force.
  - Cluster node is positioned above its members.
  - Subtle dashed cyan lines (40% opacity) connect clusters to their member servers as visual indicators.
  - Member servers are positioned below the cluster in a horizontal layout.
  - Connections can terminate at either cluster level or individual member server level.
  - Cluster tier is derived from members (best/highest user-facing member tier); default `center` when no member tier is available.
- **Force interplay**:
  - Cluster cohesion force uses strength `0.8`.
  - Tier force uses strength `0.4`, so cluster cohesion still wins for mixed-tier clusters.
- **Edges**:
  - Server-to-server: single arrow from source to destination.
  - Entity-to-server: arrow from entity to server (or reverse per connection endpoints).
  - Multi-server: rendered as a mesh of bidirectional edges between all server pairs in the connection; arrows at both ends.
  - When a connection has **connection_legs**, the map draws **one edge per leg** using that leg's endpoints and protocol labels. The mesh/single-edge fallback is only used when no legs are present. Multi-server connections with legs still respect the "Show multi-server connections" toggle.
- **Parallel edges, fit, labels, spacing and highlight**: shared with the Interface Map.
- **Responsive layout**: Graph height adapts to viewport size (`calc(100vh - 220px)`) with a minimum of 400px, maximizing visible area.

## Data fields surfaced
- **Per connection (side panel)**: name/ID, purpose, protocols (labeled), typical ports (from IT Ops connection type defaults), criticality, topology, and edit shortcut.
- **Linked interfaces (side panel)**: interface name/code, leg (SOURCE/DEST), environment, pattern, source/target endpoints, plus shortcuts to the Interface workspace and Interface Map deep-link. Lifecycle/data class/PII/criticality badges have been removed to keep the panel concise.
- **Per server/cluster node** (chipless layout): server name, server type (labelled), location code, operating system, network segment (the zone of the first IP address's subnet), every IP address, the clusters a member belongs to (each name links to that cluster), and assigned applications. Assigned applications are grouped by environment (e.g., `PROD` header) with items sorted alphabetically and shown as `App name` links to the Application workspace (environment indicated by the group header, not per-item text). Cluster nodes reuse the same fields.
- **Per entity node**: name and type (entity).
- **Cluster nodes**: include `member_server_ids` array listing member server UUIDs.
- **API response**:
  - Node payload includes `graph_tier` for servers, clusters, and entities.
  - Cluster nodes include `member_server_ids` array.
  - Response includes `clusterMemberships` array with `{ cluster_id, server_id }` pairs for force simulation grouping.

## Cross-Map Integration
- When a connection is selected, the side panel calls `GET /connections/:id/interface-links` to list linked Interfaces (bindings grouped by interface/environment/leg).
- Each linked Interface entry offers:
-  “Open interface” → `/it/interfaces/:id/overview`.
-  “View in Interface Map” → `/it/interface-map?...&rootIds=<source_app,target_app>&depth=1&focusInterfaceId=<interface_id>` so the interface endpoints are pre-selected and depth is limited to 1.
- The address holds what the map shows: `environment`, `lifecycles`, `applicationIds`, `rootIds`, `depth` and `focusConnectionId` (an id or a reference; the page writes the reference of the selected connection). A reload or a shared link opens the same view.
- Links to a connection from another page pass `environment=all`, so the connection shows whatever its ends.
- When the filters hide the connection of the address, a message says so and offers to open it. An unknown connection has its own message.

## Export & Layout Tools

Snap to grid and both exports are those of the shared graph: see [Export & Layout Tools](interface-map-visualization.md#export--layout-tools). Files are named `connection-map.svg` and `connection-map.png`.

## Maintenance Notes

### Reusable Graph-Setting Pattern (Tier Example)
Use this flow when introducing future map-level placement/behavior settings:

1. **Store setting in IT Ops metadata**: extend the relevant enum item shape with the graph setting field (e.g., `graph_tier`), set defaults, and normalize values server-side.
2. **Expose setting in Settings UI**: add explicit editor columns and ensure dirty-check logic includes the new field so Save activates on field-only edits.
3. **Resolve runtime node value in map endpoint**: derive per-node values from authoritative data (for tiers: server role assignments + entity catalog), scoped to the active map filters (environment here).
4. **Return explicit node metadata**: include the derived field in map nodes (`graph_tier`) instead of recalculating in the client.
5. **Apply client force/toggle**: keep behavior opt-in via a session toggle and implement as a soft force that cooperates with existing forces.
6. **Define deterministic fallbacks**: document and implement null/unknown cases (`center` for unassigned servers/clusters, `top` for entities).

## Related docs
- Connections workspace: `doc/features/workspaces/connections-workspace.md`
- IT Ops Settings (entities, lifecycle, connection types): `doc/features/master-data/it-ops-settings.md`
- Interface Map: `doc/features/components/interface-map-visualization.md`
