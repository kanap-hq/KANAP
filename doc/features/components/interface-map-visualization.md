# Interface Map Visualization

## Overview

The Interface Map provides a visual representation of the application landscape and the integrations between systems. It has two views:

1. **Flow** (`view=flows`, the default) draws every flow described between applications, deployed or not.
2. **Instances** (`view=instances`) draws the actual deployments, middleware included. Each usage (a leg set up in an instance) has its own link.

## Technology Stack

-   **Rendering:** SVG (Scalable Vector Graphics) for crisp, resolution-independent visuals.
-   **Layout Engine:** [D3.js](https://d3js.org/) (`d3-force`) for physics-based, organic graph layout.
-   **Interactivity:** D3 Drag behavior for node manipulation, React state for selection and filtering.

## Shared graph

The Interface Map and the [Connection Map](connection-map.md) share `frontend/src/components/map-graph/`:

- `MapGraph.tsx`: the D3 drawing. Layout, fit, parallel paths, labels, selection, theme, zoom, snap to grid and exports. A map gives it a `MapModel`: the box of a node, how to draw and paint it, the titles, and optional forces and background.
- `MapFrame.tsx`: the settings bar and its fields, the toolbar, the side panel and the helpers that keep the choices in the address.
- `mapPaths.ts`: which nodes and paths a depth keeps.

Put a behavior both maps need here. Keep in `InterfaceMapGraph.tsx` and `ConnectionMapGraph.tsx` only what is specific to one of them.

## Key Features

### 1. Layout & Physics
The map uses a force-directed graph simulation (`d3.forceSimulation`) with the following forces:
-   **Link Force:** Pulls connected nodes together.
-   **Charge Force:** Repels nodes from each other to prevent overlap (simulating electrostatic repulsion).
-   **Center Force:** Keeps the graph centered in the viewport.
-   **Collision Force:** Prevents nodes from physically overlapping, with dynamic radii based on node type (Applications vs. Middleware).
-   **Clear Force:** Moves nodes off the links that are not theirs (`clearLinks`). A link that goes behind a box seems to end there.

The start decides which boxes end up between two links. On a small map, the layout runs from up to twelve starts and keeps the drawing with the fewest hidden links, then the fewest crossings (`countTangles`). The number of runs falls with the square of the size, and a large map runs once. The starts are seeded: the same data always gives the same drawing.

### 2. Parallel paths

The graph groups links by unordered node pair, including both directions. Each pair uses one spring. The middle segments use separate offsets along a common normal. Both ends converge on the corresponding node boundaries. Arrowheads show the actual direction.

### 3. Whole path of a selection

A link carries the ids of the paths it belongs to (`paths`). It may also name what it belongs to (`whole`: its interface, on both views of the interface map). Selecting a link highlights every link that shares one of its paths or belongs to the same whole, and raises their labels above the nodes. The selected link is thicker. By flow, a path is one flow (`buildFlowGraph` in `flowMap.ts`). By instance, it is one branch of an instance (`usagePaths` in `targetMap.ts`). On the Connection Map, a path is a connection.

With auto-center on, a map too large to read at once frames the whole path, at natural scale at most.

### 4. View modes

| | Flow | Instances |
|---|---|---|
| Read | `GET /interfaces/map?view=flows` | `GET /interfaces/map?view=usages` |
| Boxes | Applications | Deployments |
| Links | One per flow | One per usage |
| Environment, deployments | No filter: a flow is described once for all environments | Prod by default; conditions on the deployments apply to one instance |
| Company | The interface serves it, as on the list | The instance serves it |
| Middleware | `middleware=1` draws it; hidden by default | Always drawn |

The lifecycle, the interface type, the applications, the depth and the link label are common. The depth counts from the applications chosen, so it is disabled without one, and a middleware counts no step. The applications chosen follow from one view to the other: an application becomes its deployments, a deployment its application.

`addressMapView` (`instanceSelection.ts`) reads the view of an address. Without `view`, an address that targets an instance, a deployment or an environment other than Prod opens the instances, so that addresses shared before the views had a name keep their meaning.

By flow, the relays come from the flow itself (its steps and its own middleware, else the only one its interface declares). A flow via middleware that names none is a direct link marked "Via middleware". By instance, the map draws the recorded legs and keeps parallel configurations distinct. A missing relay handoff remains visible as a gap. A shared path can be opened on a specific usage.

The side panel of a link or a node says what travels. A link lists its messages, each opening its mapping. An application lists what it receives and sends by interface; a deployment adds what it relays. The companies show when the map is filtered by company or when the flow serves some of the companies of its applications: five names, then the count of the others.

### 5. Labels and hit areas

- Labels fit the available middle segment. Truncation keeps the usage count, environments and warnings together when space permits.
- **Halo over the line**
    -   Labels use a light stroke (`paint-order: stroke`) to create a halo that visually masks the line under the text instead of cutting the line geometry.
    -   This keeps the topology intact while saving vertical space and making labels clearly associated with their link.
-   **Dual-Path Hit Zones:**
    -   Each link is rendered as:
        -   A thin visual path (`.links path.visual`) with the actual stroke and arrowhead.
        -   A wider invisible hit path (`.links path.hit`) used solely for pointer events.
    -   The hit path has a transparent stroke with a larger width (click band) and `pointer-events: stroke`, making links easy to click even when labels sit directly on the line.

### 6. Node Shapes & Middleware Scaling

-   **Application Nodes:**
    -   Rendered as rounded rectangles of fixed size (`NODE_WIDTH × NODE_HEIGHT`).
    -   Show application name and total interface count. A text the box cannot hold is cut, and the tooltip gives it whole.
-   **Middleware Nodes:**
    -   Rendered as rotated squares (diamonds), visually distinct from applications.
    -   Size is dynamic: `baseSize + k × totalInterfaces` (`middlewareSize`), clamped to a maximum, so high-traffic middleware nodes appear larger and easier to target.
    -   The same size is used consistently for:
        -   The rendered diamond.
        -   The collision radius in the force simulation.
        -   The ray–box intersection used to clip link endpoints to the node boundary.

### 7. Responsive Layout

-   **Adaptive Height:** The graph adapts to viewport size using `calc(100vh - 220px)` with a minimum height of 400px, maximizing visible area for large graphs.
-   **Resize:** The drawing fits the new size without moving the nodes, unless the person has zoomed or panned.
-   **Width:** The graph fills 100% of the available horizontal space, accommodating the side panel when open.

### 8. Interactions & Controls

-   **Freeze / Unfreeze Layout:**
    -   A vertical control bar on the left of the map includes a Freeze toggle.
    -   When *unfrozen*:
        -   The force simulation runs normally, and small alpha bumps on drag allow the layout to relax.
    -   When *frozen*:
        -   The simulation is stopped; nodes no longer react to each other.
        -   Dragging a node updates only that node's position (and its attached links/labels); the rest of the graph remains fixed.
    -   This allows users to "lock in" a layout and then adjust specific items without disturbing the whole map.
-   **Zoom & Pan:**
    -   D3 zoom is attached to the root `<svg>`:
        -   Mouse wheel zooms in/out.
        -   Dragging the background pans the view.
    -   The left control bar includes explicit zoom-in and zoom-out buttons powered by the same D3 zoom behavior.
-   **Auto-Center on Selection:**
    -   An "auto-center" toggle controls whether the viewport recenters on the currently selected node or link.
    -   When enabled:
        -   For nodes, the graph uses simulation coordinates (`x`, `y`) from the node datum.
        -   For links of a longer path, it uses the bounds of the nodes of the path. For a single link, it uses precomputed label geometry (`labelX`, `labelY`) attached to the link datum.
        -   The D3 zoom behavior's `translateTo` helper is used to smoothly pan the view so the selected item moves to the viewport center, without changing the current zoom level.
    -   When disabled, selection only changes styling and the side panel; the "camera" stays where the user left it.
-   **Snap to Grid:**
    -   Grid icon button in left toolbar
    -   Aligns all nodes to a 50px grid for cleaner, more organized layouts
    -   Useful for creating documentation screenshots or presentations
-   **Export Controls:**
    -   **SVG Export**: "SVG" text button exports the current view as a vector graphic (`interface-map.svg`)
        -   Clean, scalable output suitable for embedding in documents or further editing
        -   Removes invisible hit areas but preserves all visual elements
    -   **PNG Export**: "PNG" text button exports the current view as a raster image (`interface-map.png`)
        - Scale depends on the drawing bounds, zoom and device pixel ratio.
        -   Note: Browser SVG-to-canvas conversion may produce minor rendering artifacts; use SVG export for production-quality output

### 9. Side Panel & Navigation

-   **Selection Details Panel:**
    -   Selecting an application node or interface link opens a details panel on the right of the map.
    -   For applications, the panel shows name, description, publisher, criticality, servers grouped by environment (items are `Server name`, environment conveyed by the group header), business owners, IT owners, and support contacts (click → Application workspace “Technical & Support” tab). Chips were removed to match the Connection Map styling.
    - By flow, a link shows its whole interface: the applications, the criticality, the route, the middleware, the messages and the jobs (`InterfaceContents` in `MapJobs.tsx`, read in `instance-editor` when the panel opens), with a button to the instances when there are any. On both views a job opens its window over the map (`JobWindow`), and a message opens its mapping in a new tab. By instance, it shows the actual deployments, endpoints, job details and network connections. Link visibility follows Infrastructure permissions.
-   **Edit & Cross-Map Navigation:**
    -   The panel exposes “Open application” and “Open interface” buttons that deep-link into the corresponding IT Landscape workspaces:
        -   Applications: `/it/applications/:id/overview`
        -   Interfaces: `/it/interfaces/:id/overview`
    -   For interfaces, each linked infra connection in the side panel provides:
        -   “Edit” → `/it/connections/:id/overview`
        -   “View in Connection Map” → `/it/connection-map?environment=all&lifecycles=<connection_lifecycle>&focusConnectionId=<connection_id>&rootIds=<serverIds>&depth=1` (preselects all servers participating in the linked connection and limits depth to 1)
    -   This makes the map both a visualization tool and a quick entry point into editing workflows and infra-level analysis.

## Implementation Details

-   **Component:** `src/pages/it/components/InterfaceMapGraph.tsx`
-   **Data Transformation & Cross-Map Integration:** `src/pages/it/InterfaceMapPage.tsx` handles the logic for:
    - `buildFlowGraph` (`flowMap.ts`) and `buildTargetTechnicalGraph` (`targetMap.ts`) build the two views. A link can specify `focusInterfaceId` and `focusBindingId` to reopen a usage.
    - The panel queries links for the selected interface or the owners of the selected path.
    -   Driving “View in Connection Map” deep-links using the `focusConnectionId` URL parameter plus optional `rootIds`/`depth` to preselect nodes and limit depth.

## Export & Layout Tools

### Snap to Grid
- Button: Grid icon in left toolbar
- Function: `snapToGrid(gridSize = 50)` in `MapGraph.tsx`
- Behavior: Rounds all node `x`, `y` coordinates to nearest grid point (default 50px); updates pinned positions (`fx`, `fy`) if set
- Use case: Clean up organic layouts, align nodes for documentation screenshots

### SVG Export
- Button: "SVG" text button in left toolbar
- Function: `exportSvg()` in `MapGraph.tsx`
- Implementation:
  - Clones live SVG, sets explicit dimensions and viewBox
  - Removes invisible hit areas (`path.hit`)
  - Serializes to SVG string and downloads as `interface-map.svg`
- Output: Clean vector graphic, suitable for embedding in documents or further editing

### PNG Export
- Button: "PNG" text button in left toolbar
- Function: `exportPng()` in `MapGraph.tsx`
- The export keeps arrowheads and the date. Its scale caps the longest side at 8,192 pixels and the image at 16 million pixels. SVG remains available for vector output.

## Future Evolution Guidelines

-   **Adding Node Types:** Update `MapGraphNode` type and the rendering logic in `InterfaceMapGraph.tsx`. Ensure the collision radius is updated if new shapes are introduced.
-   **Adjusting Layout:** Tweak the force parameters (strength, distance) in the `useEffect` hook in `MapGraph.tsx`: both maps change.
-   **Styling:** Colors and dimensions are defined as constants (`NODE_WIDTH`, `MW_SIZE`, colors). Use the MUI `theme` where possible for consistency.
-   **Performance:** The current SVG implementation handles hundreds of nodes well. For extremely large graphs (1000+ nodes), consider reverting to Canvas or WebGL, but note that this trades off the crispness of text and lines.

## Maintenance Notes

### Adding/Modifying Export Features
- Export logic is in `MapGraph.tsx` within the `onRegisterGraphControls` callback
- Both SVG and PNG exports use the same cleanup pipeline:
  1. Clone the live SVG
  2. Remove elements that shouldn't be exported (`.hit` paths, etc.)
  3. Set explicit dimensions and viewBox
  4. For PNG: additional canvas rendering step
- When adding new SVG elements (filters, masks, patterns), test both export modes to ensure they render correctly
- PNG export removes filters and transforms to avoid canvas rendering issues; if new visual effects are added, consider their export behavior

### Graph Controls API
- Type: `GraphControlsApi` in `MapGraph.tsx`
- Exposes: `zoomIn()`, `zoomOut()`, `snapToGrid()`, `exportSvg()`, `exportPng()`
- Registration: via `onRegisterGraphControls`, kept by `useMapTools` in `MapFrame.tsx`
- To add new controls: extend the `GraphControlsApi` type, implement it in `MapGraph.tsx`, add its button in `MapFrame.tsx`
