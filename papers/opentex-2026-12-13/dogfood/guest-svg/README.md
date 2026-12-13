# Guest Studio imports figures that the preview cannot display

On 13 December 2026 we opened the hosted Guest Studio in seven new
Chromium contexts. We used **Import files or .zip → Import Project
(.zip)** and opened the imported project from the workspace. Every
editor listed both figures. Only the final PNG control displayed them.

Each ZIP contained the catalog paper's `main.tex`, `opentex.toml`,
`references.bib` and the two graphics under `figures/`. The table
shows the screening figure's argument. We made equivalent changes
for the checks figure. “No prolog” means a copy starting at the
opening `<svg` tag, with the XML declaration and doctype removed.

| Graphics | Argument to `\includegraphics` | Editor result |
| --- | --- | --- |
| Original SVG | `screening` | Two upload prompts |
| SVG, no prolog | `screening` | Two upload prompts |
| Original SVG | `figures/screening.svg` | Two upload prompts |
| SVG, no prolog | `figures/screening.svg` | Two broken images |
| SVG, no prolog | `screening.svg` | Two broken images |
| PNG | `screening` | Two upload prompts |
| PNG | `figures/screening.png` | Both visible, each 2,100 pixels wide at native size |

Both broken images had empty source URLs and zero natural width. We
inspected the visible placeholders, broken images and rendered figures
in the split editor. The missing-asset prompt appeared while the file
tree showed the SVG files.

## Implementation notes

The behavior matches three stages of the client at `95ba416`. In
`src/compiler/compiler.ts`, `renderIncludeGraphics` passes an empty
default extension to `resolveProjectFile` in `src/compiler/preprocess.ts`.
The text SVG branch checks for an opening SVG tag after trimming
whitespace. In `src/compiler/engine.ts` the image data URL filter
accepts raster formats only.

Keep the filter. Resolve extensionless names against available safe
formats. Distinguish a missing file from a blocked format. Tell the
author when to supply a PNG preview. For this paper, a ZIP with PNG
copies and explicit PNG paths worked in Guest Studio. Keep the vector
originals for the print build.

## Test boundary

Playwright 1.66.0 drove Chromium 156.0.8078.149 at 1580 × 1040. We
observed no page exceptions or non-GET browser requests through the
editor snapshot. We used no credentials. The test covers guest ZIP
import and editor preview. It does not establish authenticated upload,
sync, remote compilation or PDF fidelity. The editor opened at
`/app/doc/<project-id>` for each local project. This route does not
grant another user access.
