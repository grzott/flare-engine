---
'@flare-engine/create': patch
---

One fix to the `shmup` template and three to the scaffolder.

- **The `shmup` template drew its playfield half a screen to the right and down.** The template lays the game out from the top-left corner, but a `Camera2D` starts centred on world (0, 0) and nothing moved it. By the camera's own world-to-screen transform, on a 412 by 915 screen the player's start (160, 600) was at screen (366, 1057.5), below the bottom edge, and enemies entered at mid-height. The template now moves the camera to the middle of the viewport each frame, with `anchorCameraTopLeft` in `src/logic.ts`, so world and screen coordinates are the same and the player starts at (160, 600). The template's own tests cover it. An app you already scaffolded is not changed: copy the function and its call in `src/App.tsx` from a new scaffold.
- **A failed install did not say that the project was there.** The error was `<pm> install exited with code N`, and running the scaffolder again failed because the folder was no longer empty. The error from `scaffoldApp` and `flare-create` now also names the project folder and the install command to run in it. On macOS and Linux, when the package manager cannot be started at all, it says `could not run <pm>` with the reason, where it said `exited with code 1`. On Windows the shell that runs the install reports the missing command itself and exits with code 1, as before.
- **`flare-create` printed its prefix twice** in front of an error from the scaffolder, as in `[flare-create] [flare-create] invalid app name: bad name`. It prints it once.
- On Windows the install was started through a shell with a separate argument list. Node 24 prints the DEP0190 deprecation warning for that form. The scaffolder now hands the shell one command line, for which Node 24 prints no warning.

<!-- symbols-ok: anchorCameraTopLeft, DEP0190 -->
