# Carain 3D Studio

A mobile-first browser prototype for posing a lightweight procedural 3D character.

## Open
Visit the GitHub Pages site after enabling Pages for this repository, using the `3d-studio/` folder as the published root if your hosting setup supports it. The entry point is `3d-studio/index.html`.

## Current prototype
- Touch orbit and zoom (Three.js OrbitControls)
- Selectable head, neck, torso, waist, arm, forearm, hand, leg and knee controls
- Finger curl and spread controls
- Stand, wave, sit, walk and relax pose presets
- Save/load pose in browser local storage
- Face-reference upload stored locally in the browser
- Low-quality rendering defaults for mobile devices

## Important
This is the first interactive prototype, not a finished photorealistic character rig. The current character is a procedural placeholder. The uploaded face reference is saved locally for the next modeling step; it is not automatically converted into a faithful 3D face. A detailed face/body mesh, per-finger independent controls, skinning/IK and tested mobile deployment are subsequent milestones.

Three.js is loaded from jsDelivr, so the first load requires an internet connection.
