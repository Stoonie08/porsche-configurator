# Research: Reliable High-Quality Still Export

## Decisions

### Use Node's built-in test runner for capture sizing

- **Decision**: Test pure output-dimension and safety-limit calculations with
  `node:test`.
- **Rationale**: The helper needs no DOM or WebGL, the project already requires
  a supported Node version, and this avoids adding a unit-test framework.
- **Alternatives considered**: Vitest. Rejected for this small pure module
  because it would add a second test runner without a project-wide need.

### Use Playwright for one real browser flow

- **Decision**: Add `@playwright/test` as a development dependency and exercise
  the model load, paint selection, camera selection, and standard PNG download
  in Chromium.
- **Rationale**: These behaviors depend on the real browser DOM, WebGL setup,
  and supplied GLB; unit tests alone cannot verify them.
- **Alternatives considered**: Manual-only browser checks. Rejected because
  they do not provide a repeatable regression check in CI.

### Render 8K at native output sampling

- **Decision**: Use one render pixel per output pixel for 8K, while preserving
  2x supersampling for 1080p and 4K. Keep both existing GPU texture and
  36-million-render-pixel checks.
- **Rationale**: On the current 2:1 viewer, 8K at 2x creates 117,964,800 render
  pixels and is rejected by the existing 36-million-pixel guard. Native 8K is
  29,491,200 render pixels and fits that guard.
- **Alternatives considered**: Raise or remove the pixel limit. Rejected because
  this would increase peak browser/GPU memory without evidence it is safe.

## Baseline Evidence

- `npm run build` passes after syncing the Desktop files into the Git checkout.
- In Chromium, the 104 MB model loads and paint selection, Side view, and 1080p
  PNG capture work.
- In the same 2:1 viewer, 8K currently fails with the safe-capture pixel-limit
  error. The implementation will preserve the guard and change only the
  sampling factor for 8K.
