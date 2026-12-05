# Porsche 911 Configurator

An independent interactive website by Stoney Jimenez, featuring a browser-based
Porsche 911 Turbo S configurator. It is not affiliated with or endorsed by
Porsche.

## Current project stage

This is an established interactive website, not just a 3D model showcase. The
goal is a polished, professional visitor experience, with high-quality rendering
as a central part of it: lighting, material response, reflections, shadows, and
composition should work together while the configurator remains clear and
responsive to use.

Visitors can explore the 3D car, change appearance options, inspect camera
views, adjust the scene, and review or export their configuration. The viewer
depends on the supplied model and its named geometry and animation tracks.
Current development should refine this existing experience; new areas such as
accounts or ordering need their own explicit specification.

## Run locally

Requirements: Node.js `^20.19.0` or `>=22.12.0`.

```sh
npm ci
npm run dev
```

Create and preview a production build:

```sh
npm run build
npm run preview
```

`npm run build` also runs the public-asset safety check.

## Project map

- `src/` — viewer, configurator UI, scene, camera, and interaction modules.
- `public/models/` — 3D vehicle model.
- `public/hdri/`, `public/images/`, `public/views/`, `public/branding/` —
  environment and visual assets.
- `public/privacy.html` — visitor-facing explanation of browser storage and
  hosting.
- `.specify/memory/constitution.md` — draft project principles, including the
  visual-fidelity and interaction goals.

## Using Spec Kit

Spec Kit is initialized with the GitHub Copilot integration. Its skills are in
`.github/skills/`; run them in Copilot Chat, not in the terminal.

For the next bounded change, start with `/speckit-specify`. For visual-fidelity
work, describe the target views and devices, what should look or feel better,
and any performance constraints. Resolve open requirements with
`/speckit-clarify`, then use `/speckit-plan`, `/speckit-tasks`, and
`/speckit-implement` as appropriate. Use `/speckit-constitution` to propose
changes to the project principles.

Because this is an established project, specs should define the next intended
change rather than attempt to recreate a complete specification of every
existing feature.