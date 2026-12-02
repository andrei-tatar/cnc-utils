# CNC Utils

A browser-based CAM tool for CNC routers: draw 2D shapes, define your bits and the operations that cut them, check the toolpaths and the simulated material in 3D, and download G-code. Everything runs locally in the browser — there's no backend, and no account is needed — and once loaded it works offline (it can be installed as an app).

**Live:** https://cnc-utils.web.app

## How it works

The editor is worked top to bottom:

1. **Variables** — named values (and expressions) any number field can use.
2. **Text styles** — font settings kept once, for the text shapes set in them.
3. **Shapes** — what to cut.
4. **Tools** — the bits in your machine.
5. **Operations** — what to do: each picks a **tool** and a **shape** (or the operation it belongs to). G-code follows the order they're listed in.
6. **Stock** — the material: its size, where the G-code's zero is, what it's made of (a wood, a plastic or an aluminium alloy), and whether it lies on the table or is held on a rotary axis.
7. **G-code** — how the program is written, and the machine it's for.

The 3D preview updates as you edit: shape outlines, toolpaths with arrows for the direction of travel, coloured by depth or by feed rate (click the legend, or C), the stock and the G-code's zero. Expand a shape or an operation to highlight it and its toolpaths. **Click a shape** in the preview to open it in the editor; drag it to move it, and drag its points (a polyline's, a point list's, path data's points and curve handles) to reshape it. **Simulate** (S) shows the material left after every cut as a solid, at a quality you pick; the view options set the grids (G; one under the work and one for Z, on the walls behind it), their numbers and how the material looks (the stock's own colour, grey clay, or the cuts coloured by depth), and whether 3D models show. **Measure** (M) measures between two points. The preview also lists **checks before cutting**: cuts into the spoilboard, deeper than a bit's flutes or too heavy, rapids into material not cut yet, the collet nut coming down onto the stock, uncut material above the flutes, corners a round bit leaves rounded, parts cut free without tabs, toolpaths near a clamp (and rapids lower than its height), and, on a rotary axis, moves into the chuck or tailstock (rapids, the shank and the collet nut are checked there too, against what every angle has cut), and more. The preview's one-key shortcuts (F fit, T top view, M, S, C, G, N) can be turned off in its view options.

**View G-code** (N, the preview's `</>` button, or the G-code menu) opens the program beside the preview, linked to the toolpaths both ways: the lines selected there have their moves drawn over the toolpaths, with a dot where the bit ends up — walk the caret down the program and the bit walks along it — and a click on a toolpath goes to its line. Opening an operation in the editor scrolls to its G-code; operations can be folded, and picked from a list.

**Download G-code** saves a `.nc` file with the whole project embedded as a comment, so **Load .nc** restores it exactly. The G-code menu can also split the program into one file per tool, write a cut list, and open a printable setup sheet. **Send to cncjs** loads the G-code straight into [cncjs](https://github.com/cncjs/cncjs) on your network, to run from there (see below); the G-code button can do that instead of downloading. Work is autosaved in the browser, can be saved as named projects (the project menu), and has undo / redo (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y). Signed in with Google (optional), projects can also be kept in Firebase, so every browser you sign in from has them; the tool library then has a Firebase part too (copy or move tools between it and the browser's), and shapes can be imported from projects there. A **new project** can keep the tools and G-code options of the one before. **Share link** (in the G-code menu) gives a link that opens a copy of the project — the project travels in the link itself, never through a server. The shapes list's **Import** copies shapes from another saved project, optionally with the operations that cut them and their tools. **Templates** opens example projects, grouped by kind: boxes & casework, kitchen & gifts, signs & inlays, shop & machine, rotary axis.

**Drop files** on the window: an `.svg` becomes a new shape, an `.stl` or `.3mf` a new 3D model, and a `.nc` file opens its project.

### Variables and expressions

Every number field takes an expression: `width / 2 + 3`, `sqrt(2) * side`, `1/4in`, `2cm` (numbers without a unit are mm). Variables can use the ones above them; the field suggests names (Ctrl+Space), colours the expression and shows what each part works out to on hover. Alt+Enter (or the expand button) edits a long expression in a dialog.

### Shapes

| Shape                                      |                                                                                                                                                       |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| rectangle, circle, slot                    | the basics, with corner radius for rectangles                                                                                                         |
| line, lines through points                 | open (or closed) paths through typed points                                                                                                           |
| path data                                  | SVG path commands, typed or pasted                                                                                                                    |
| svg                                        | an SVG file — click or drop it onto the field                                                                                                         |
| text                                       | any [Google Font](https://fonts.google.com/); size by cap height, spacing, alignment — its own, or a text style's                                     |
| image trace                                | the outline of a picture's dark areas                                                                                                                 |
| 3D model                                   | an STL or 3MF file for a relief to carve, placed in 3D: move, align, rotate, scale                                                                    |
| points / hole pattern                      | drill points in a grid, on a circle or listed                                                                                                         |
| panel with joints                          | a panel with finger joints, tenons or dovetails on its edges                                                                                          |
| mortises, dado / groove                    | through slots for a panel's tenons; a groove as wide as a panel, for shelves and backs                                                                |
| European hinge cup, bowtie                 | a 35 mm hinge cup with its screw holes; a butterfly key                                                                                               |
| boolean                                    | union, intersection, difference or xor of other shapes — drill points too: hole patterns joined, or only the points inside (or outside) another shape |
| copy of a shape                            | another shape's result, for transforms of its own                                                                                                     |
| nest parts on a sheet, with a nest's parts | lay out copies of other shapes on sheets; place dados and grooves wherever a nest's part goes                                                         |

A shape can be marked as a **clamp** (a keep-out zone the checks watch). Each shape has a chain of **transforms**, applied in order: move, align, rotate, scale, scale to size, flip, mirror copy, repeat (grid), polar array, offset, round / bevel corners, dogbone corners, simplify, convex hull, bounding rectangle, centre marks and **tabs** (holding tabs placed on the shape, kept by every operation that cuts it). Any shape can be exported as SVG.

### Tools

End mills, ball noses, tapered ball noses (for reliefs), bull noses, V-bits, drills, keyhole cutters, roundover and cove bits (for edges), tapered end mills (V-carving, engraving and reliefs) and dovetail bits, each with its number in the G-code (`T<n>`), flutes, flute length and, for an end mill, its flute type (upcut, downcut, compression, straight, roughing). A tool is edited in a dialog — nothing changes until Save — beside a **drawing of the bit** from its settings: to scale, with its dimensions on it and a shaped tip enlarged. Feed rate, plunge rate and spindle speed can be set per tool and overridden per operation; by default each operation **calculates** them from the cut it makes, the bit, the stock's material and the machine. A tool can ramp into its cuts instead of plunging. The **library** keeps tools for every project, and exports / imports them as JSON.

### Operations

| Operation                           | Bit                                       |                                                                                                                                                |
| ----------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| profile                             | cutter                                    | along the outline — outside, inside or on the line; climb or conventional; finishing pass, onion skin, arc lead-ins                            |
| pocket                              | cutter                                    | clear the inside in depth steps: offset rings, raster lines, or adaptive (the bit never takes more than the stepover)                          |
| rest machining                      | end mill                                  | what a pocket's bigger bit couldn't reach, with its own depths, leave stock and overlap                                                        |
| flat                                | cutter                                    | surface an area with parallel passes                                                                                                           |
| drill                               | any                                       | holes at points or shape centres, with pecks, dwell, or canned cycles                                                                          |
| helical bore                        | end mill                                  | holes bigger than the bit, spiralling down                                                                                                     |
| keyhole slot                        | keyhole cutter                            | plunge, run the slot, come back                                                                                                                |
| chamfer                             | V-bit                                     | bevel the edges of a part or the rim of a hole                                                                                                 |
| roundover / cove edge               | roundover or cove bit                     | round over or hollow the edges of a part or the rim of a hole                                                                                  |
| dovetail groove / key               | dovetail bit                              | a groove along lines, or the key that slides into it                                                                                           |
| v-carve                             | V-bit                                     | depth following the shape's width, with sharp corners, a max depth and flat-bottom clearing — or a full V, or one pass along the centre line   |
| v-carve roughing                    | end mill                                  | rough out a v-carve so the V-bit only finishes the walls                                                                                       |
| v-carve inlay plug, flat inlay plug | V-bit / end mill                          | the plug for a v-carved or flat-bottomed inlay                                                                                                 |
| image engraving, and its clearing   | V-bit / end mill                          | engrave a picture, each line as deep as the image is dark; smoothing takes out a picture's grain                                               |
| 3D relief, and its roughing         | ball nose or tapered ball nose / end mill | carve a relief from a height map (light high, dark deep; a 16-bit PNG keeps its depth) or a 3D model shape, roughed out first with an end mill |
| turn the board over                 | —                                         | two-sided jobs: what's below it is cut on the back, with dowel holes to line the board up                                                      |
| round the stock                     | end mill                                  | with the stock on a rotary axis: turn a square blank into a cylinder, or a cylinder down to a diameter                                         |
| rotate, rotary repeat               | —                                         | with the stock on a rotary axis: turn it, or cut a list of operations at several angles                                                        |

Items with problems (a missing value, a deleted tool or shape, the wrong bit…) are outlined in red, with a "to fix" count on their section.

### Rotary axis (4th axis)

Held on a rotary axis — along X or Y, centred on it, a box or a cylinder, with the G-code's zero on the axis at the chuck's end (change the axis' direction and the app offers to turn the whole project with it) — the stock can be turned between operations for **indexed machining**: a **rotate** step turns it for the operations below; a **rotary repeat** cuts its own list of operations at several angles (evenly round a turn, a set angle apart, or over a range), e.g. a profile on every face. Each operation is cut as if from above with the stock turned; the G-code turns the axis (`G0 A…`, letter and direction configurable) only as high as the corners that come up on the way need, and the preview and simulation show every cut where it lands on the stock.

A relief of a **3D model** can turn with the stock: the model sits in the blank, and the relief carves whichever side is up at each angle — a figure in the round from four sides, each cut leaving out what earlier ones already cleared, and each angle finishing only what faces it (the "Chess knight" template). Wrapped round the stock as well, the model is carved **all round in one go**, the stock turning under the bit — in lines along the axis, rings, or one spiral from end to end: no indexing, no seams between sides.

An operation can also be **wrapped round the stock**: draw it on the stock's surface unrolled (a square blank's on the circle its corners turn in — wrap a flat pass round one to turn it round) (outlined in the preview: once round is π × the diameter) and it's cut round it, the axis turning as the bit moves — lettering round a column, spiral (barley-twist) grooves, anything you can draw flat. **Round the stock** needs no drawing: it takes a square blank down to a cylinder (or a cylinder to a smaller one) between two places along the axis, in lines along the axis only where there's material, or in rings. The feed rate is kept along the surface: an F worked out per move, or inverse time (G93) for controllers that support it.

### G-code options

Safe height, default feeds, rapid speed (for the time estimate), tool changes (`T<n> M6`, a pause with `M0` to change by hand, or none), spindle control with a spin-up wait, a `G90 G21 G17` header, returning to X0 Y0, operation comments, arcs as `G2`/`G3`, shortening the travel between cuts, decimals and the curve and geometry precision. The machine — a listed one, or a custom one with its spindle range, top feeds and collet nut set by hand — sets the limits the feeds & speeds calculator works within. The **controller** (FluidNC, grbl, LinuxCNC, or not said) has the G-code written so it runs there: FluidNC and grbl get drilling cycles as plain moves. Every line stays within 127 characters, the most FluidNC reads.

### Sending to cncjs

**cncjs settings** (the gear beside the G-code menu's Send to cncjs) takes the address cncjs answers at. The browser has to be let through to it: cncjs's API doesn't answer other sites, so a proxy in front of it must add CORS headers, its user accounts must be off, and from the https site Chrome asks to allow the local network. With several machines connected it asks which. Once a program is sent, the dialog can be turned off ("Don't show this again"): sending then only shows a short notice.

### Agents (WebMCP)

Where the browser supports WebMCP (Chrome 150+ with `chrome://flags/#enable-webmcp-testing`), the app registers tools an agent in the browser can call: reading and editing the project (with undo / redo), the job summary and checks, G-code, the cut list and setup sheet, downloads, share links, templates, saved projects, importing parts and the tool library.

### Usage notes

- Units are millimetres. Depths are entered as positive numbers below the surface; Z0 is the top of the stock (or its bottom, or the rotary axis — see the stock section), and travel moves happen at the safe height (5 mm by default).
- Number fields show their unit (mm, °, mm/min, rpm…) after the box.
- The editor and preview are separated by a draggable divider (double-click it to reset); on a narrow screen they're tabs (Editor / Preview / G-code). Sections and items can be collapsed, cloned, switched off, and reordered by dragging the ⠿ handle or from the keyboard (Alt+↑ / Alt+↓ on an item; Enter opens it). An open item's header stays in view as you scroll its fields, and a section with many items has a filter box.
- While toolpaths are worked out, the toolbar says what's being done; **Stop** ends it, and the operations stopped can be worked out again.
- The toolbar's sun / moon button picks the theme: light, dark, or the device's setting. The preview follows it; the printed setup sheet stays light.
- Text shapes download fonts on demand from [Fontsource](https://fontsource.org) via jsDelivr and cache them in the browser. Each project stores the exact font version, so it always produces the same outlines.

> Always check the G-code (and the simulation) before running it on a machine.

## Development

Requires Node.js 24.15 or newer (see `.nvmrc`; with nvm, run `nvm use`) and npm.

```bash
npm install
npm start                  # dev server at http://localhost:4200
npm run build              # production build into dist/
npm test                   # unit tests (Vitest)
npm run lint               # ESLint (angular-eslint, with its accessibility rules)
npm run regression:check   # every template and fixture through the real pipelines, compared with master
npm run kernel             # rebuild the geometry kernel (Rust → WebAssembly; needs cargo)
```

Code is formatted with Prettier (`.prettierrc`); CI checks formatting and lint, and runs the tests, before every deploy.

Built with Angular 22 (standalone components, zoneless change detection), [ngx-formly](https://formly.dev) for the form-driven editor, Three.js for the preview, and [opentype.js](https://opentype.js.org) for fonts. Geometry — booleans and offsets over lines and arcs, so arcs stay arcs — runs in our own kernel, written in Rust and compiled to WebAssembly (`kernel/`), with [CavalierContours](https://github.com/jbuckmccready/cavalier_contours) for offsetting. Geometry runs in Web Workers so the UI stays responsive; the built `.wasm` is committed, so building the app needs no Rust.

See [`CLAUDE.md`](CLAUDE.md) for an architecture overview: the reactive pipeline from model to shapes to G-code, the worker contract, the kernel, and how to add a new shape, transform or operation. The regression harness is described in [`scripts/regression/README.md`](scripts/regression/README.md).

### Deployment

The app is hosted on Firebase Hosting (project `cnc-utils`). GitHub Actions deploy every merge to the default branch to the live site and give each pull request a preview channel (`.github/workflows/`). The Realtime Database rules for projects and tools kept in Firebase (`database.rules.json`) are deployed by hand: `firebase deploy --only database`.
