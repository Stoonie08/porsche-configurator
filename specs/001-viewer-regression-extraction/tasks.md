# Tasks: Reliable High-Quality Still Export

**Input**: Design documents from `specs/001-viewer-regression-extraction/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `quickstart.md`

**Tests**: Requested; add tests before the corresponding implementation.

**Organization**: Tasks are grouped by user story and include their target paths.

## Phase 1: Setup

**Purpose**: Establish repeatable unit and browser test commands.

- [x] T001 Add `@playwright/test`, `npm test`, and `npm run test:e2e` scripts in `package.json` and update `package-lock.json`.
- [x] T002 Configure Chromium and the Vite development server in `playwright.config.js`, using the existing `/porsche-configurator/` base path.

---

## Phase 2: User Story 1 - Capture the Current Configuration (Priority: P1)

**Goal**: Preserve 1080p and 4K output while making safe 8K output possible.

**Independent Test**: `npm test` verifies landscape and portrait dimensions,
sampling factors, and both safety-limit failures without creating WebGL.

### Tests for User Story 1

- [x] T003 [US1] Add failing `node:test` cases in `tests/still_export.test.js` for 1080p/4K 2x sampling, 8K native sampling, portrait and landscape aspect ratios, texture limits, and the pixel limit.

### Implementation for User Story 1

- [x] T004 [US1] Implement `calculateStillRenderDimensions` in `src/still_export.js`; use native sampling for 8K, retain 2x for 1080p/4K, and reject unsafe dimensions before rendering.

**Checkpoint**: `npm test` passes the complete dimension and safety-limit matrix.

---

## Phase 3: User Story 2 - Continue Configuring After an Export (Priority: P1)

**Goal**: Keep the viewer usable and restore its rendering state after successful
and failed captures.

**Independent Test**: Force a capture failure after rendering begins; verify the
error is shown, the original canvas size is restored, and capture can be retried.

### Tests for User Story 2

- [x] T005 [US2] Add a browser test in `e2e/export-recovery.spec.js` that forces one output-canvas failure and asserts error feedback, restored canvas dimensions, and an enabled retry control.

### Implementation for User Story 2

- [x] T006 [US2] Extract still-capture UI, export lifecycle, observers, and event cleanup into `src/still_export.js`; pass renderer dependencies and state getters explicitly, wire its controller from `src/main.js`, and call its disposer during HMR cleanup.

**Checkpoint**: A failed export restores the viewer, and a subsequent export can be started.

---

## Phase 4: User Story 3 - Safely Evolve Export Behavior (Priority: P2)

**Goal**: Provide a repeatable browser regression for the real model and capture
journey, and run it in CI.

**Independent Test**: `npm run test:e2e` loads the supplied model, changes paint
and camera view, and downloads the expected PNG files.

### Tests for User Story 3

- [x] T007 [US3] Add a browser test in `e2e/configurator.spec.js` for model readiness, paint and Side-view selection, transparent and standard 1080p PNG downloads, file names, dimensions, and restored canvas size.

### Implementation for User Story 3

- [x] T008 [US3] Update `.github/workflows/static.yml` to install Chromium and run `npm test` and `npm run test:e2e` on pull requests before the production build.

**Checkpoint**: Local and CI validation execute the same automated test commands.

---

## Phase 5: Polish and Validation

**Purpose**: Verify the full implementation and document manual high-resolution checks.

- [x] T009 Update `specs/001-viewer-regression-extraction/quickstart.md` with any final command or behavior changes, then run `npm test`, `npm run test:e2e`, and `npm run build`; manually verify safe 4K/8K and unsupported-size recovery in the browser.

---

## Dependencies and Execution Order

### Phase Dependencies

- **Setup**: T001 and T002 have no prerequisites.
- **US1**: T003 follows test setup; T004 depends on T003.
- **US2**: T005 follows browser setup; T006 depends on T005 and T004.
- **US3**: T007 depends on the export controller from T006; T008 depends on T001, T002, and T007.
- **Polish**: T009 depends on all implementation and CI tasks.

### User Story Dependencies

- **US1 (P1)**: Independent after setup; validates capture sizing and safety limits.
- **US2 (P1)**: Depends on US1's dimensions helper; extracts the export workflow and validates recovery.
- **US3 (P2)**: Depends on US2's controller; validates the real visitor flow and CI gate.

### Parallel Opportunities

- T001 and T002 modify separate files and can be prepared in parallel.
- After setup, T003 can be written before T004 implementation.
- No source extraction tasks are parallelized because they share the export module and its integration point.

## Implementation Strategy

1. Establish test tooling.
2. Write the dimension tests first and implement the safe 8K sampling rule.
3. Add a failing-path browser regression, then extract the controller.
4. Add the complete visitor-flow browser test and CI gate.
5. Run the quickstart and production build; review all changes without committing.
