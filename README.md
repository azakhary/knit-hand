# Knit Hand

[Open the interactive demo](https://azakhary.github.io/knit-hand/)

A knitted glove in Three.js. Pause on a clenched fist, select **Strain**, then toggle **Width correction**. Watch how the gaps between stitches open over the index knuckle while the yarn keeps its thickness.

Drag to orbit, scroll or pinch to zoom, and scrub the timeline to compare poses. Space toggles playback, the arrow keys step one frame and R resets the view.

## Run locally

Use Node.js 20 or newer and a browser with WebGL 2.

```sh
npm ci
npm start
```

Open [localhost](http://127.0.0.1:5173/). The local server uses the installed Three.js package. The hosted demo loads the same version from jsDelivr.

## How it works

- [Hand](src/hand.js) builds the glove mesh. [Motion](src/motion.js) drives an 8.8-second gesture loop.
- [Strain](src/strain.js) measures changes along and across the knit relative to the open hand. The player reads [cached deformation](src/cache.js) for each pose. Orange marks stretch and blue marks compression. The percentage measures length change along the knit at the index knuckle.
- [Textile shader](src/textile.js) combines the stitch patterns, surface normals, roughness and shading inside the loops. Switch views to inspect each contribution.
- [Yarn lens](src/woven.js) reconstructs a small patch of 3D yarn on the moving triangles. The loops follow the local deformation. Individual fibres are shaded, and the model approximates how loops open without simulating contact between every strand.

## Rebuild the cloth response

The demo ships with its maps and all 264 poses baked. After editing the gesture, run `npm run bake` from the repository root. It uses a C++17 compiler and Python 3 with NumPy and SciPy. Set `CXX` and `PYTHON` to select the executables.

The bake measures strain, checks contact, computes wrinkles and packs the result into `assets/response.bin`. The cut pattern in `assets/tailor.bin` is specific to the included mesh topology.

To regenerate the panel and cuff maps, install `opencv-python-headless` in the same Python environment and run `python3 bake/panels.py` and `python3 bake/cuff.py`. Review the files under `build/maps/` before copying them into `assets/`. The cuff, grip and yarn textures use AI-generated material studies.

[MIT License](LICENSE)
