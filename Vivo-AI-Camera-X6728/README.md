# Vivo AI Camera – Infinix Hot 60i (X6728)

A standalone Android CameraX starter app with a Vivo-inspired interface. It is kept in its own folder and does not modify the Carain app.

## Included now
- Camera preview
- Front/back camera switching
- Still photo capture to Pictures/VivoAICamera
- CAMERA permission only
- No root, no Vivo server connection, no analytics or background uploads

## Not implemented yet
AI enhancement, HDR, Night, Portrait segmentation, RAW and manual Pro controls are not included in this first build. The app does not claim to reproduce Vivo's proprietary processing.

## Build APK
1. Open this folder as a project in Android Studio (JDK 17).
2. Sync Gradle.
3. Build > Build Bundle(s) / APK(s) > Build APK(s).

Or use the GitHub Actions workflow: open Actions > Build Vivo Camera APK > Run workflow. Download the generated APK from the workflow run's Artifacts section.

This is a starter build and must be tested on the Infinix Hot 60i before everyday use.
