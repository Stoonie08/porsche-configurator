# Implementation Plan: Reliable High-Quality Still Export

**Branch**: `001-viewer-regression-extraction` | **Date**: 2026-12-04 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/001-viewer-regression-extraction/spec.md`

## Summary

Extract the still-capture controls and rendering lifecycle from the application
entry point into a focused controller. Preserve 2x supersampling for 1080p and
4K; use native output sampling for 8K while retaining the existing GPU texture
and 36-million-render-pixel guards. Add Node unit tests for capture sizing and
Playwright browser coverage for the real model, configuration controls, and
standard PNG export.

## Technical Context

**Language/Version**: JavaScript ES modules; Node.js 24 in CI, Node.js 20.19+ locally

**Primary Dependencies**: Three.js 0.186, Vite 8.3; `@playwright/test` as a development dependency only

**Storage**: None added; exported PNGs remain browser downloads

**Testing**: Node built-in `node:test` for pure capture helpers; Playwright Chromium for browser smoke tests; existing `npm run build`

**Target Platform**: Existing WebGL-capable browsers; Chromium is the automated CI browser

**Project Type**: Client-side static web application

**Performance Goals**: Preserve the current rendering behavior for 1080p and 4K; keep export within the existing maximum texture size and 36-million-render-pixel safety limit; avoid new runtime dependencies

**Constraints**: 8K output must use native sampling to fit the safety budget at common landscape and portrait aspects. Unsupported dimensions must fail before changing viewer state. The supplied 104 MB GLB must remain loadable in local and CI browser checks.

**Scale/Scope**: One export controller, pure sizing helpers, focused unit and browser tests, and CI test commands; no general renderer rewrite or visual redesign

## Constitution Check

- **Professional interactive experience**: Pass. Existing capture controls and visitor flow are preserved.
- **Visual fidelity**: Pass. Existing rendering pipeline and postprocessing remain in use; the 8K choice now produces its named output size when safe.
- **Asset and runtime budgets**: Pass. Keep GLB loading unchanged and enforce existing texture/pixel guards.
- **Deliberate evolution**: Pass. Extract one responsibility from `main.js`; do not reorganize other viewer systems.
- **Visitor trust and verification**: Pass. Exports remain local, failures are explicit, and tests cover state recovery.

## Phase 0: Research

See [research.md](./research.md). The existing browser flow was exercised with
the synced model: model loading, paint selection, Side view, and 1080p PNG
export worked. The 8K option failed at the existing safe-pixel guard on a
2:1 viewer, confirming the need for the specified sampling adjustment.

## Phase 1: Design

### Design Decisions

- Put the still-capture UI, event listeners, render-state transaction, and HMR
  cleanup behind a controller in `src/still_export.js`.
- Pass renderer, composer, camera, scene, viewer, and state getters into the
  controller; keep application assembly and the render loop in `src/main.js`.
- Export a pure capture-dimensions helper from `src/still_export.js` so output
  aspect, sampling factor, texture limit, and pixel budget can be tested without
  constructing WebGL.
- Use 2x rendering for 1080p/4K and 1x for 8K. Apply both safety checks to the
  actual render dimensions before mutating renderer state.
- Keep unit tests dependency-free with `node:test`; use Playwright only for
  end-to-end browser behavior. Do not compare exact GPU pixels across machines.
- Extend the existing Pages workflow to run the tests on pull requests before
  deployment.

### Data and Interface Contracts

No persisted data is added. No external API is introduced. The internal export
controller accepts the viewer and rendering dependencies and exposes a
disposal function for event listeners, observers, and capture DOM.

### Validation Guide

See [quickstart.md](./quickstart.md) for unit, browser, build, and manual 8K
checks. No separate data model or external contract document is needed.

## Project Structure

### Documentation

```text
specs/001-viewer-regression-extraction/
├── spec.md
├── plan.md
├── research.md
├── quickstart.md
├── checklists/requirements.md
└── tasks.md
```

### Source and Tests

```text
src/
├── main.js                 # App assembly and render loop
└── still_export.js         # Capture UI, sizing, export, and cleanup
tests/
└── still_export.test.js    # Pure sizing and safety-limit tests
e2e/
├── configurator.spec.js    # Model, paint, camera, and PNG smoke test
└── export-recovery.spec.js # Failure recovery and retry test
playwright.config.js
```

**Structure Decision**: Keep the existing single Vite project and flat `src/`
module layout. Add only a focused export module and dedicated test directories.

## Complexity Tracking

No constitution violations or additional architectural layers are required.
