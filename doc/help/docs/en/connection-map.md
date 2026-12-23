# Connection Map

The Connection Map is an interactive visualization of your infrastructure network topology. Servers, clusters and external entities appear as nodes; the connections between them are edges. Use it to explore dependencies, trace connection paths, and export diagrams for architecture documentation or security reviews.

## Where to find it

Navigate to **IT Landscape > Connection Map** to open the visualization.

**Permissions**: You need at least `applications:reader` to view the map.

---

## Understanding the visualization

The map uses a force-directed graph layout where:

- **Nodes** represent servers, clusters, or external entities
- **Edges** represent connections between infrastructure components
- **Colours** indicate hosting type (on-premises, cloud) or node kind
- **Role-based placement** (enabled by default) keeps the force layout but pushes nodes into top-to-bottom tier bands

The map fits every node on screen when it opens and when a filter changes the results.

### Node types

| Type | Shape | Border colour | Description |
|------|-------|---------------|-------------|
| **Servers** | Rounded rectangle | Green (on-prem) or blue (cloud) | Individual infrastructure instances (VMs, containers, etc.) |
| **Clusters** | Rounded rectangle, dashed border | Cyan | Groups of servers acting as a single logical unit |
| **Entities** | Pill / stadium shape | Orange | Logical endpoints (external systems, SaaS services) |

A cluster brings its members in service: each one is a server node, tied to the cluster by a dashed line. See [Cluster visualization](#cluster-visualization).

---

## Filters

All settings are in one bar above the map.

### Environment

Choose the environment the map shows. The default is **Prod**. A connection appears as soon as one of its ends is a server or a cluster of that environment. A connection between two entities follows the equipment it crosses, and appears in every environment when it names none. Choose **All** to show every connection.

### Lifecycle

Tick the lifecycle statuses of the connections to show (Active, Planned, Deprecated, etc.). Defaults to **Active**.

### Applications

Pick one or more applications to show the connections of the servers they run on, in the environment you chose. The list holds the applications with a server there. An application assigned to a cluster brings the cluster and its members. Defaults to **All applications**.

### Servers

Pick servers, clusters or entities to focus on, grouped by kind. With applications chosen, the map starts from their servers and from those you pick here. Defaults to **All servers**.

The field lists the selected items as text. When they do not fit, it ends with **+N**, and hovering the field shows them all. Open the field and untick an item to remove it.

### Depth

Limit how far the map goes from the applications and servers you chose:

- **All**: Show every connection (no limit)
- **0**: Show the selected items, their clusters, the entities they connect to, and the connections between them
- **1-5**: Show the connections within N steps of the selected items

A connection is always shown whole, with the equipment it crosses, and counts as one step. Crossing a firewall does not bring in its other connections: pick the firewall in **Servers** to see them.

Depth goes from **All** to **1** when you choose a first application or server. Until then, it stays on **All**.

---

## Display options

### Link label

Choose what the links say: **Ports** (the default), **Reference** or **Name**. Changing it keeps your zoom, your selection and the position of the nodes. The exports carry the same labels.

### Show multi-server connections

Toggle visibility of multi-server connections (connections that involve more than two servers in a mesh topology). Enabled by default.

### Show connection layers

When enabled (default), each leg of a multi-leg connection is rendered as its own edge so you can see how it routes through intermediate points. When disabled, connections are rendered as simple source-to-destination edges.

### Role-based placement

When enabled (default), the map keeps its force layout but adds vertical tier guidance:

- **Top / Upper / Center / Lower / Bottom** bands
- **Servers** use the role assignments configured in IT Landscape settings
- **Entities** use their configured **Graph Tier** (default Top)
- **Unassigned servers** fall back to Center
- **Clusters** use the roles assigned to them, or else the highest-priority tier of their members. A member also takes the roles of its cluster

Use this toggle when you want a topology view that reads like architecture tiers (edge-facing components at the top, data stores at the bottom). The setting is session-only and resets when you reload the page.

---

## Graph controls

The control panel on the left side of the map provides these tools:

| Control | Action | Description |
|---------|--------|-------------|
| Pause / Play | **Freeze / Unfreeze** | Pause the force simulation to manually position nodes |
| Crosshair | **Auto-center** | Toggle automatic centering when selecting nodes (highlighted when enabled) |
| Zoom + | **Zoom in** | Increase zoom level |
| Zoom - | **Zoom out** | Decrease zoom level |
| Grid | **Snap to grid** | Align all nodes to a grid for cleaner layouts |
| SVG | **Export SVG** | Download the current view as a vector image |
| PNG | **Export PNG** | Download the entire map as a raster image |

You can also zoom with the mouse wheel and pan by clicking and dragging the background.

---

## Interacting with the map

### Selecting nodes

Click a server or cluster node to highlight its connections and open a detail panel showing:

- **Server type**, **Server location**, **Operating system**, **Network segment**, **IP address**, **Cluster**
- **Assigned applications**: Apps running on this server, grouped by environment. When an environment holds several deployments of an app, its [label](applications.md#deployments) follows the app's name. On a member, an app assigned to its cluster shows "via" the cluster's name. Click an app name to open it.
- **Open server** or **View cluster** button to open the workspace. **View cluster** opens the cluster on its **Operations** tab, where its members are managed

The panel lists every IP address of the server. The network segment is the zone of the subnet of the first address. On a member, **Cluster** names each cluster it belongs to, and each name opens that cluster.

Click an entity node to see its type and environment.

### Selecting edges

Click a connection to highlight its whole path, from one end to the other, through every piece of equipment it crosses. The panel shows:

- The points of the connection, in order (for example `PAR-FW-01 → GOU-FW-01 → PAR-SQL-CL01`)
- **Purpose**, **Protocols**, **Typical ports**, **Criticality**
- **Topology**: Server to server or Multi-server
- **Open connection** button to open the connection workspace
- **Linked interfaces** section showing which application interfaces use this connection. Each card names the interface, its leg and its instance. A link held by a shared configuration lists the instances that use it under it. From there you can:
  - Click **Open interface** to view the interface
  - Click **View in Interface Map** to jump to the interface in context, on the environment of its instance

### Dragging nodes

Drag any node to reposition it. While the simulation is running, the layout adjusts around the moved node. When the simulation is frozen, dragging moves the node freely without affecting others.

---

## Deep linking

The map supports URL parameters for sharing specific views:

| Parameter | Description | Example |
|-----------|-------------|---------|
| `environment` | Pre-select **Environment** (`all` for every one) | `prod`, `qa`, `all` |
| `lifecycles` | Pre-select lifecycle filters (comma-separated) | `active,planned` |
| `focusConnectionId` | Highlight a specific connection. The map writes it when you select a connection, so a reload or a shared link opens it again | `CONN-1` |
| `applicationIds` | Pre-select applications (comma-separated) | UUIDs |
| `rootIds` | Pre-select servers/clusters/entities to focus on (comma-separated) | UUIDs |
| `depth` | Set the depth limit | `0`, `1`, `all` |

**Example**: `/it/connection-map?environment=prod&rootIds=abc123&depth=1`

When the filters hide the connection of a link, the map says so and offers to open it.

---

## Cluster visualization { #cluster-visualization }

Clusters appear as distinct nodes with a dashed cyan border:

- A cluster on the map shows its members in service, tied to it by dashed lines, even when no connection names them. A connection on the cluster applies to each of them. See [Connections on a cluster](connections.md#connections-on-a-cluster)
- Beyond ten members, the members no connection names are folded. The cluster shows **+N** after its environment, and its tooltip gives the number of hidden members. A member you picked in **Servers** always shows
- A member picked in **Servers** brings the connections of its clusters: its clusters count as picked too
- Members keep their own connections in addition to the cluster's

---

## Configure graph tiers

You can control where nodes tend to appear vertically by editing tiers in **IT Landscape > Settings**:

- **Server Roles** list: set Graph Tier for each role (e.g., Web = Top, DB = Bottom)
- **Entities** list: set Graph Tier for each entity type (entities default to Top)

Tier changes take effect the next time the map data is loaded.

---

## Tips

- **Start from applications**: Pick an application in **Applications** to see its connections without knowing the names of its servers.
- **Follow one connection**: Select a connection to see its whole path stand out, then copy the address to share it.
- **Export for architecture docs**: SVG produces vector network diagrams suitable for documentation; PNG produces a high-DPI raster image.
- **Enable layers for troubleshooting**: Turn on **Show connection layers** to see exactly how multi-leg connections route through your infrastructure.
- **Use role tiers for architecture views**: Keep **Role-based placement** on when presenting layered architecture diagrams.
- **Cross-reference with Interface Map**: Use **View in Interface Map** in the linked-interfaces panel to see which business interfaces depend on a given infrastructure connection.
- **Snap and freeze before exporting**: After positioning nodes, freeze the layout and use **Snap to grid** to produce the cleanest output.
