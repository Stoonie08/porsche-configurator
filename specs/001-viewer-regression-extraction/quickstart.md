# Validation Quickstart

Run these commands from the repository root.

## Unit tests

```sh
npm test
```

Expected: capture dimensions are correct for landscape and portrait aspects;
1080p/4K use the expected supersampling; 8K uses native output dimensions;
unsupported texture or pixel sizes are rejected.

## Browser smoke test

```sh
npx playwright install chromium
npm run test:e2e
```

Expected: the supplied vehicle loads, paint and camera selection work, both
standard and transparent PNG downloads use the selected paint/view in their
filenames and viewer aspect ratio, and a failed PNG encode restores the viewer
and allows a retry. The tests wait for the real GLB, so allow up to three
minutes on a cold run.

## Build and public-asset check

```sh
npm run build
```

Expected: the public-asset check passes and Vite completes the production build.

## Manual high-resolution check

In the running site, open **High quality render** and test 4K and 8K. Confirm
that a safe 8K request produces a 7,680-pixel long edge, and that an unsupported
request reports an error while leaving the viewer interactive. Also check the
transparent PNG option at 1080p.
