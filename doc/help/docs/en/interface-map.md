# Interface Map

The Interface Map is an interactive visualization of your application integration landscape. It has two views:

- **Flow** shows the flows you describe between your applications, deployed or not.
- **Instances** shows the [instances](interfaces.md#instances) of these flows, between the deployments they really use.

You can start with the flows alone, and document instances later for the interfaces that need them.

When you open the map from an interface, it opens on the flows. If it cannot draw the interface, it says why: no complete flow yet, or hidden by the current filters. **Flow** then opens the Flow tab of the interface. From a network connection, the map opens on the instance concerned.

## Where to find it

Navigate to **IT Landscape > Interface Map** to open the visualization.

**Permissions**: You need at least `applications:reader` to view the map.

---

## Understanding the visualization

The map fits all applications on screen when it opens and when a filter changes the results. In the Flow view, each rectangle shows an application and its interface count. Arrows show the direction of data flow.

Use **Link label** to choose **Interface code** (the default), **Reference** or **Name**. If an interface has no code, its reference appears instead, for example `INT-8`. Changing labels preserves your zoom and selection.

### Flow and Instances

Choose the view at the start of the bar above the map.

**Flow** (default):

- Shows one box per application, and one link per flow from its source to its target
- Draws every complete flow of the interfaces shown, even when no instance is documented
- With **Show middleware**, draws each flow through its middleware applications, shown as diamonds. A flow that goes through middleware without naming it carries **Via middleware** on its link
- Best for understanding and presenting business data flows

**Instances**:

- Shows one node per deployment, named by its application and its [label](applications.md#deployments). A deployment that only relays data is drawn as a middleware node (a diamond)
- Draws one link for each flow set up in an instance, between its two deployments
- A link carries the label of its interface and its flow. When several instances run the same flow between the same deployments, each link also names its instance
- A link also says when its two deployments sit in different environments (`QA → Production`), or when it runs outside the environment of its instance
- Best for checking what runs in each environment, and for troubleshooting

The applications you chose and the other filters follow you from one view to the other.

Your link label carries over between views and into SVG and PNG exports.

---

## Filters

All settings are in one bar above the map. **Environment** and **Deployments** appear in the Instances view only: a flow is described once for all environments.

### Environment

Choose the environment of the interface instances the map draws. The default is **Prod**. Choose **All** for every environment.

### Deployments

Narrow the instances by where their deployments are, as on the [Interfaces list](interfaces.md#working-with-the-list):

- **At least one outside the instance's environment**: instances with a deployment outside their environment
- **Flow across two environments**: instances with a flow that goes from one environment to another
- **At least one in Prod**, and the same for each environment: instances that use a deployment there

The side panel and the linked infrastructure connections follow the same choice.

### Interface type

Tick one or more [interface types](it-ops-settings.md#interface-types) to show only their interfaces, with their applications. **Not set** shows the interfaces without a type. Defaults to **All types**.

### Lifecycle

Tick the lifecycle statuses of the interfaces to show (Active, Planned, Deprecated, etc.). Defaults to **Active**.

### Company

Pick one or more companies to show only the interfaces that serve one of them, with their applications. In the Flow view, an interface appears when it serves the company, as on the [Interfaces list](interfaces.md#working-with-the-list). In the Instances view, the map looks at each instance: an interface with one instance for Company A and another for Company B appears for both, each time with its own route. When a company is chosen, the panels of the map name the companies served. Defaults to **All companies**.

### Applications

Focus the map on specific applications or services:

1. Click the **Applications** dropdown
2. Pick one or more options (grouped under **Applications** and **Infrastructure services**)
3. The map filters to show only interfaces connected to your selection

In the Instances view, the list gives the deployments of each application.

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

Click an interface edge to highlight all the links of the interface and see its details in the side panel. The link you clicked is drawn thicker. Edges have a wider invisible hit area, so you don't need to click the line precisely.

### Dragging nodes

Drag any node to reposition it manually. While the simulation is running, the layout continues to adjust around the moved node. When the simulation is frozen, the node stays exactly where you place it.

### Clearing the selection

Click the empty background of the map (or **Close** in the side panel) to dismiss the detail panel.

### Deep linking

The map supports URL parameters for sharing specific views:

| Parameter | Description | Example |
|-----------|-------------|---------|
| `view` | Choose the view: `flows` or `instances` | `instances` |
| `middleware` | Turn on **Show middleware** in the Flow view | `1` |
| `environment` | Pre-select **Environment** (`all` for every one) | `prod`, `dev`, `all` |
| `used_environment` | Pre-select **At least one in** an environment under **Deployments** | `prod` |
| `outside_interface_instance_environment` | Pre-select **At least one outside the instance's environment** | `true` |
| `cross_environment` | Pre-select **Flow across two environments** | `true` |
| `lifecycles` | Pre-select lifecycle filters (comma-separated) | `active,planned` |
| `focusInterfaceId` | Highlight a specific interface. The map writes it when you select an interface, so a reload or a shared link opens it again | `INT-1` |
| `companies` | Pre-select companies (comma-separated) | UUIDs |
| `rootIds` | Pre-select applications to focus on (comma-separated) | UUIDs |
| `depth` | Set the depth limit | `1`, `2`, `all` |

**Example**: `/it/interface-map?rootIds=abc123&depth=2`

Without `view`, an address that targets an instance, a deployment or an environment other than Prod opens the Instances view. Links you shared earlier keep working.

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
- **Messages**: What the application receives, sends and, for a middleware, relays. Click a message to open its mapping in a new tab. When a company is chosen in the filter, the panel also names the companies served
- **Open application**: Opens the application workspace

In the Instances view, a node is one deployment. Its panel shows the servers of that deployment only, its **Roles** in the interfaces drawn (source, middleware, target), and its **Internal transformations**: the flows that run from this deployment to itself, which the map does not draw.

### Interface panel

In the Flow view, the panel describes the whole interface. It shows:

- The source and target applications, **Criticality**, **Route** and **Middleware** when the flows name it
- **Messages**: The messages of the interface. Click one to open its mapping in a new tab
- **Jobs**: The jobs of the interface, each with the place where it runs. Click one to open its window over the map
- **Companies**: The companies served, when a company is chosen in the filter
- **Open interface**: Opens the interface workspace
- **View the instances**: Opens the Instances view on this interface, when it has any. If none runs in the environment chosen, the map shows all environments

In the Instances view, select a link to see its deployments and its jobs, each with its addresses when available. Click a job to open its window over the map. The panel names the interface, instance, environment, flow and status of the link, with any environment gaps. Click the interface to open its instance. The messages and the network connections appear in the same panel. Each connection card shows source, destination, protocols, and the instance and flow it serves. **Open connection** opens the connection workspace. **View in Connection Map** opens the infrastructure topology, focused on the connection.

Without read access to Infrastructure, the panels say the network connections and servers are not readable.

---

## Tips

- **Start with the flows**: The Flow view is enough to share how data moves between applications. Document instances where the technical detail matters.
- **Focus on specific apps**: Pick a few apps in the Applications filter and use depth 1 or 2 to explore one application's neighbourhood without the full landscape.
- **Switch to Instances**: When troubleshooting, open the Instances view to see the deployments, jobs and network connections behind a flow.
- **Export for documentation**: Use SVG to create vector architecture diagrams, or PNG when you need a raster image.
- **Snap for clarity**: After dragging nodes into position, use **Snap to grid** to create cleaner, more aligned layouts.
- **Deep link for sharing**: Copy the URL after setting filters to share specific views with colleagues.
- **Cross-reference with Connection Map**: Use **View in Connection Map** in the Infra connections section to see the underlying network topology for a chosen connection.
