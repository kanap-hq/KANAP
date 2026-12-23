# Interface Map

The Interface Map is an interactive visualization of your application integration landscape. Applications appear as nodes and interfaces as connecting edges, giving you a bird's-eye view of how data flows across your systems. It shows the interface [instances](interfaces.md#instances) you choose, those of the Prod environment by default.

When you open the map from a specific interface, it tells you whether that interface has no instance yet or the current filters hide it. **Instances** then opens the Instances tab of the interface.

## Where to find it

Navigate to **IT Landscape > Interface Map** to open the visualization.

**Permissions**: You need at least `applications:reader` to view the map.

---

## Understanding the visualization

The map fits all applications on screen when it opens and when a filter changes the results. In the business view, each rectangle shows an application and its interface count. Arrows show the direction of data flow.

Use **Link label** to choose **Interface code** (the default), **Reference** or **Name**. If an interface has no code, its reference appears instead, for example `INT-8`. Changing labels preserves your zoom and selection.

### Business vs Technical view

Toggle between the two view modes with the **Show middleware** switch in the toolbar.

**Business view** (default, switch off):

- Hides middleware applications
- Draws the flows deployed in at least one of the instances shown
- Shows which sources supply each destination. If a saved link covers several routes, choose one to see its instances and network connections. Sharing a middleware application alone does not connect two applications.
- Best for understanding business data flows

**Technical view** (switch on):

- Shows one node per deployment, named by its application and its [label](applications.md#deployments). A deployment that only relays data is drawn as a middleware node (a diamond)
- Draws one link per shared configuration, and one per leg of an instance that shares nothing, between its two deployments
- A link used by one instance carries the label of its interface and its leg. A shared configuration used by several carries the name of its half-interface and the number of these instances
- A link also says when its two deployments sit in different environments (`QA → Production`), or when it runs outside the environment of its instance
- Best for understanding the technical architecture

Your choice carries over between views and into SVG and PNG exports.

---

## Filters

All settings are in one bar above the map.

### Environment

Choose the environment of the interface instances the map draws. The default is **Prod**. Choose **All** for every environment.

### Deployments

Narrow the instances by where their deployments are, as on the [Interfaces list](interfaces.md#working-with-the-list):

- **At least one in another environment**: instances with a deployment outside their environment
- **Leg across two environments**: instances with a leg that goes from one environment to another
- **At least one in Prod**, and the same for each environment: instances that use a deployment there

The side panel and the linked infrastructure connections follow the same choice.

### Interface type

Tick one or more [interface types](it-ops-settings.md#interface-types) to show only their interfaces, with their applications. **Not set** shows the interfaces without a type. Defaults to **All types**.

### Lifecycle

Tick the lifecycle statuses of the interfaces to show (Active, Planned, Deprecated, etc.). Defaults to **Active**.

### Company

Pick one or more companies to show only the interfaces that serve one of them, with their applications. The map looks at the instances: an interface with one instance for Company A and another for Company B appears for both, each time with its own route. When a company is chosen, the panels of the map name the companies served. Defaults to **All companies**.

### Applications

Focus the map on specific applications or services:

1. Click the **Applications** dropdown
2. Pick one or more options (grouped under **Applications** and **Infrastructure services**)
3. The map filters to show only interfaces connected to your selection

When you pick at least one application here, the **Depth** filter automatically switches from **All** to **1** so you see only the immediate neighborhood.

### Depth

Limit how many hops from the selected applications to display:

- **All**: Show every connected node (no limit)
- **1-5**: Show only nodes within N hops of the selected applications

Middleware nodes do not count as a hop: the depth counter only increments when traversing through a primary application node.

This filter needs at least one application. Until you choose one, the value stays on **All**.

---

## Graph controls

The control panel on the left side of the map provides these tools:

| Icon | Action | Description |
|------|--------|-------------|
| Pause / Play | **Freeze / Unfreeze** | Pause the force simulation so you can manually position nodes |
| Crosshair | **Auto-center** | Toggle automatic centering when selecting nodes (highlighted when enabled) |
| Zoom + | **Zoom in** | Increase zoom level |
| Zoom - | **Zoom out** | Decrease zoom level |
| Grid | **Snap to grid** | Align all nodes to a grid for cleaner layouts |
| SVG | **Export SVG** | Download the current view as a vector image |
| PNG | **Export PNG** | Download the entire map as a raster image |

The freeze and auto-center buttons change colour when active so you can tell at a glance whether they are on or off. You can also zoom with the mouse wheel and pan by clicking and dragging the background.

---

## Interacting with the map

### Selecting nodes

Click an application node to highlight its connections and open a detail panel on the right.

### Selecting edges

Click an interface edge to see interface details in the side panel. When the link goes through middleware, the map highlights the whole path, from the source to the targets it serves. Edges have a wider invisible hit area, so you don't need to click the line precisely.

### Dragging nodes

Drag any node to reposition it manually. While the simulation is running, the layout continues to adjust around the moved node. When the simulation is frozen, the node stays exactly where you place it.

### Clearing the selection

Click the empty background of the map (or **Close** in the side panel) to dismiss the detail panel.

### Deep linking

The map supports URL parameters for sharing specific views:

| Parameter | Description | Example |
|-----------|-------------|---------|
| `environment` | Pre-select **Environment** (`all` for every one) | `prod`, `dev`, `all` |
| `used_environment` | Pre-select **At least one in** an environment under **Deployments** | `prod` |
| `outside_interface_instance_environment` | Pre-select **At least one in another environment** | `true` |
| `cross_environment` | Pre-select **Leg across two environments** | `true` |
| `lifecycles` | Pre-select lifecycle filters (comma-separated) | `active,planned` |
| `focusInterfaceId` | Highlight a specific interface. The map writes it when you select an interface, so a reload or a shared link opens it again | `INT-1` |
| `companies` | Pre-select companies (comma-separated) | UUIDs |
| `rootIds` | Pre-select applications to focus on (comma-separated) | UUIDs |
| `depth` | Set the depth limit | `1`, `2`, `all` |

**Example**: `/it/interface-map?environment=prod&rootIds=abc123&depth=2`

---

## The detail panel

When you select a node or edge, a side panel opens on the right with details.

### Application panel

- **Description**: What the application does
- **Publisher**: Software publisher
- **Criticality**: a business criticality level from your organization's catalog in [Classifications and continuity](it-ops-settings.md#classifications-and-continuity). The default levels are Critical, High, Moderate and Low
- **Servers**: Servers hosting this app, grouped by deployment, each group titled by the deployment's [label](applications.md#deployments). A cluster comes first, with a cluster icon and its members under it. Click a server name to open its workspace.
- **Business owners** and **IT owners**: Responsible contacts
- **Support information**: Support contacts with their roles. Click a contact name to navigate to the application's Technical tab.
- **Messages**: What the application receives, sends and, for a middleware, relays. Click a message to open its mapping. When a company is chosen in the filter, the panel also names the companies served
- **Open application**: Opens the application workspace

In the technical view, a node is one deployment. Its panel shows the servers of that deployment only, its **Roles** in the interfaces drawn (source, middleware, target), and its **Internal transformations**: the legs that run from this deployment to itself, which the map does not draw.

### Interface panel

In the business view, a link is one interface. Its panel shows:

- **Criticality**, **Route**, the number of **Legs**, **Via middleware** (yes/no)
- **Messages**: The messages that travel on this link. Click one to open its mapping
- **Companies**: The companies served, when a company is chosen in the filter
- The instances the filters keep: each by its name or its environment, with its environment, its lifecycle, the environments it uses (**Uses**) and its environment gaps, such as **Production used outside production**. Click an instance to open it in the Instances tab of its interface
- **Infra connections**: the network connections linked to these instances. Each card shows source, destination, protocols, and the instances and legs it serves. From the card you can:
  - Click **Open connection** to open the connection workspace
  - Click **View in Connection Map** to jump to the infrastructure topology, pre-focused on the connection
- **Open interface**: Opens the interface workspace

In the technical view, select a link to see its deployments, endpoints and job name when available. The panel shows shared values once. It lists up to ten uses with the interface, instance, environment, leg and any environment gaps. It counts the remaining uses. Select a use to open its instance. The messages and the network connections appear in the same panel.

Without read access to Infrastructure, the panels say the network connections and servers are not readable.

---

## Tips

- **Start with Production**: The map opens on the Prod instances, your most critical integrations.
- **Focus on specific apps**: Pick a few apps in the Applications filter and use depth 1 or 2 to explore one application's neighbourhood without the full landscape.
- **Switch to Technical view**: When troubleshooting, enable **Show middleware** to see the actual data path through integration platforms.
- **Export for documentation**: Use SVG to create vector architecture diagrams, or PNG when you need a raster image.
- **Snap for clarity**: After dragging nodes into position, use **Snap to grid** to create cleaner, more aligned layouts.
- **Deep link for sharing**: Copy the URL after setting filters to share specific views with colleagues.
- **Cross-reference with Connection Map**: Use **View in Connection Map** in the Infra connections section to see the underlying network topology for a chosen connection.
