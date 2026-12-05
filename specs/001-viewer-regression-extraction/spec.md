# Feature Specification: Reliable High-Quality Still Export

**Feature Branch**: `001-viewer-regression-extraction`

**Created**: 2026-12-04

**Status**: Draft

**Input**: User description: "Establish a regression baseline and extract one viewer responsibility. Preserve the existing configurator experience and make the 8K still-export option usable within safe device limits."

## User Scenarios & Testing

### User Story 1 - Capture the Current Configuration (Priority: P1)

As a visitor, I want to save the configured car view as an image at the
available output resolutions so I can keep and share the result.

**Why this priority**: Still export is an existing, visible feature and a
central part of the high-quality configurator experience.

**Independent Test**: Select a paint and camera view, export a PNG at each
supported resolution, and verify its dimensions and file name.

**Acceptance Scenarios**:

1. **Given** a loaded car and selected view, **When** I export at 1080p or 4K,
   **Then** I receive a PNG with the selected long-edge resolution and current
   viewer aspect ratio.
2. **Given** a loaded car and a device that can safely render the requested
   size, **When** I export at 8K, **Then** I receive a PNG whose long edge is
   7,680 pixels.
3. **Given** an exportable view and transparent capture selected, **When** I
   export, **Then** I receive the standard image and a car-only transparent
   PNG with matching dimensions.
4. **Given** the device cannot safely produce a requested image, **When** I
   export, **Then** I receive a clear error and the viewer remains usable.

### User Story 2 - Continue Configuring After an Export (Priority: P1)

As a visitor, I want the viewer to return to its prior state after an export,
including an unsuccessful export, so I can continue adjusting the car.

**Why this priority**: Export temporarily changes rendering state; a failure
must not leave the interactive configurator damaged.

**Independent Test**: Record the current view, start successful and rejected
exports, then confirm the same view and controls remain available.

**Acceptance Scenarios**:

1. **Given** an export completes, **When** I return to the viewer, **Then** its
   camera framing, scene appearance, and controls are unchanged.
2. **Given** an export fails after starting, **When** the error is displayed,
   **Then** capture is re-enabled and I can continue using the viewer.

### User Story 3 - Safely Evolve Export Behavior (Priority: P2)

As a maintainer, I want export behavior covered by repeatable checks so that
future visual and rendering changes do not silently break image capture.

**Why this priority**: Export depends on several shared rendering properties,
so a focused regression baseline reduces risk while the viewer is improved.

**Independent Test**: Run the automated tests and production build, then
complete the documented browser checks against the supplied model.

**Acceptance Scenarios**:

1. **Given** the project test command is run, **When** the suite completes,
   **Then** it verifies valid capture sizes and resource-limit failures.
2. **Given** the browser checks are run, **When** the model loads and a visitor
   changes paint and camera view before a standard export, **Then** the expected
   controls and export remain functional.

### Edge Cases

- The requested output exceeds the device's maximum texture dimension.
- The requested render exceeds the existing safe pixel budget.
- The browser cannot create a 2D context, encode a PNG, or create a transparent
  image.
- An error occurs after render state has been changed.
- A second export is requested while an export is already in progress.
- A saved image is requested in a very wide, tall, or narrow viewer aspect ratio.

## Requirements

### Functional Requirements

- **FR-001**: Visitors MUST be able to export the current car view as a PNG at
  the offered 1080p, 4K, or 8K long-edge resolutions.
- **FR-002**: The exported image MUST preserve the viewer's aspect ratio,
  selected camera view, and selected appearance.
- **FR-003**: Visitors MUST be able to request a car-only transparent PNG with
  the standard capture.
- **FR-004**: The 8K option MUST produce a 7,680-pixel long edge when the
  device's texture and safe-pixel limits allow it.
- **FR-005**: When a request exceeds a device or safe-pixel limit, the interface
  MUST show an actionable error instead of starting an unsafe render.
- **FR-006**: After a successful or failed export, the viewer MUST restore its
  prior camera and rendering state and allow another export.
- **FR-007**: The interface MUST prevent overlapping exports.
- **FR-008**: Automated checks MUST cover capture sizing, resolution-limit
  rejection, and the core browser export flow.

### Key Entities

- **Still capture**: An image of the current configured vehicle view, with
  output dimensions, optional transparency, and a file name based on the
  selected paint and view.

## Success Criteria

### Measurable Outcomes

- **SC-001**: Automated tests verify output dimensions for landscape and
  portrait viewers at all offered resolutions.
- **SC-002**: Automated tests verify that device texture and safe-pixel limits
  reject unsupported requests before rendering begins.
- **SC-003**: A browser test loads the supplied vehicle, changes paint and
  camera view, and successfully downloads a standard PNG.
- **SC-004**: A browser check confirms an 8K export succeeds at native output
  sampling on a device meeting the existing safety limits, or reports a clear
  error when it does not.
- **SC-005**: After an export attempt, the viewer remains interactive and a
  second capture can be started.
- **SC-006**: `npm test` and `npm run build` both pass.

## Assumptions

- This feature preserves the existing export controls and the 1080p, 4K, and
  8K choices.
- 1080p and 4K retain the current 2x supersampling behavior. 8K uses native
  output sampling so its usual landscape dimensions can fit the current safe
  pixel budget.
- The current device texture-size check and 36-million-render-pixel safety
  limit remain in force.
- Export remains local to the browser and does not upload the image.
- Full visual redesign, renderer replacement, and broad refactoring of the
  viewer are out of scope.
