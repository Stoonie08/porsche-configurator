# Porsche Configurator Constitution

This constitution guides changes to the Porsche 911 configurator website. The
goal is a polished, professional interactive experience in which visual
rendering quality is a core part of the product, not an end in itself. The
project does not claim Porsche affiliation.

## Core Principles

### I. Build a Professional Interactive Experience

Treat the whole website journey as the product: the configurator, controls,
feedback, summary, and exports must feel coherent and intentional. Keep the
experience usable across desktop and mobile layouts, with keyboard access,
meaningful labels, and reduced-motion support.

### II. Make Visual Fidelity a First-Class Requirement

Treat rendering quality as a user-facing requirement. Evaluate lighting,
material response, reflections, shadows, color, and composition together
against the supplied vehicle model and environments. A visual change is not
complete just because it builds; review it in the running viewer at relevant
camera views and screen sizes.

### III. Respect the Asset and Runtime Budgets

The viewer depends on the supplied GLB model, its named geometry and animation
tracks, and local HDR and image assets. Verify changes against those real
assets. Preserve responsive interaction and loading behavior while improving
render quality; specifications for rendering changes must account for
performance on the intended devices.

### IV. Evolve the Existing Experience Deliberately

Treat the current application as a brownfield project. Preserve working
configuration, camera, scene, summary, and export behavior unless a
specification explicitly changes it. Prefer focused changes over broad rewrites;
do not document existing behavior as though it were a new feature.

### V. Protect Visitor Trust and Verify Changes

Keep preferences and configuration data in the browser unless a specification
explicitly calls for a different design. Do not add analytics, accounts,
tracking, or server-side storage without a reviewed requirement; update the
privacy notice if data handling changes. Use the existing JavaScript modules,
Vite setup, and Three.js dependency before adding abstractions or packages.
Run `npm run build` and perform browser checks relevant to each change.

## Current Technical Constraints

- The site is a client-side Vite application using JavaScript ES modules and
  Three.js.
- `src/` contains the application and UI modules; `public/` contains the model,
  HDR environments, images, and other static assets.
- The production build is `npm run build`, which also checks public assets.
- Browser storage is local to the visitor's browser; refer to
  `public/privacy.html` before changing what is stored or why.
- The project is currently focused on the interactive website experience.
  Features such as accounts, checkout, or order submission are not implied by
  the rendering and configurator goals; specify them separately if desired.

## Development Workflow

1. Use `/speckit-specify` for a bounded new feature or meaningful change, not
   for a retrospective specification of the whole existing application.
2. For visual-fidelity work, specify the target views, devices, and quality
   criteria alongside any performance constraints. Resolve important open
   questions before planning.
3. Use `/speckit-plan` and `/speckit-tasks` for work that benefits from a
   written implementation plan. Keep them consistent with the current
   architecture and these principles.
4. Run `npm run build` and perform browser checks relevant to the change. For
   rendering work, compare the affected views in the running website before
   considering the change complete.

## Governance

This constitution is a draft based on the current codebase and project
documentation; the project owner must confirm adoption before it is treated as
ratified. Amendments require owner approval. Version changes follow semantic
versioning: increment the major version for incompatible principle changes,
the minor version for new principles or material policy changes, and the patch
version for clarifications. Review applicable specifications and plans when
principles change. A proposed change that conflicts with a principle must
document the trade-off and receive explicit agreement before implementation.

**Version**: 0.2.0 | **Status**: Draft | **Prepared**: 2026-12-04
