# Changelog

## 1.5.11 (2026-12-31)

- Updates on a Mac are quicker. The new version is copied while you keep working, so Restart and update only has to switch over. On a slow Mac, the old one could come back if you opened it too soon.

## 1.5.10 (2026-12-31)

- Fixed: the right PIN could be turned away. A screen could get locked out for 30 seconds before anybody typed a PIN, and it didn't say so. Now only real wrong guesses count, and it tells you if a PIN is wrong or how long to wait.
- On a Mac, if a new version is put in place while the old one is still running, the old one closes and the new one opens when you click it.

## 1.5.9 (2026-12-31)

- Fixed on a Mac: "A JavaScript error occurred in the main process" when the app was brought to the front while it was still starting.

## 1.5.8 (2026-12-31)

- On the booth computer, the X puts the window away and the switcher keeps running, so other computers and phones keep control. Windows has an icon by the clock to bring it back or quit; on a Mac it's in the Dock.
- The Mac app is signed whole, so a Mac doesn't call it damaged.
- Android is signed with one permanent key now. Older ones have to be taken off once.

## 1.5.7 (2026-12-21)

- The PTZ camera panel no longer shows each camera's IP address under the camera buttons, so it isn't on every screen on the Wi-Fi. The address is still in Edit cameras.

## 1.5.6 (2026-12-03)

- Test release for the in-app updater; version matches GoStream Remote 1.5.6 (no other changes).

## 1.5.5 (2026-12-03)

- Test release for the in-app updater (no other changes).

## 1.5.4 (2026-12-03)

- Windows all-users installs: the PowerShell RunAs prompt never appeared on a test PC, so open the installer with shell.openPath (like a double-click) while the app is in front, then quit. Per-user installs: silent /S /currentuser.

## 1.5.3 (2026-12-03)

- Test release for the in-app updater (no other changes).

## 1.5.2 (2026-12-03)

- Windows updates: when the install folder isn't writable (installed for all users), start the installer through PowerShell Start-Process -Verb RunAs with /S /allusers so Windows asks for approval; if declined, reopen the app. Per-user installs use /currentuser. The update bar tells Windows users to click Yes.

## 1.5.1 (2026-12-03)

- PTZ cameras can pop out into their own window (desktop app, booth and remote). Position and size remembered; reopens on start if it was out. The booth computer's window gets the PIN after # in its address.

## 1.5.0 (2026-12-03)

- PTZ cameras (VISCA over IP: PTZOptics UDP 1259 / TCP 5678, Sony UDP 52381): pad, zoom, focus, presets, auto-tracking (presets 150/151 or HTTP), arrow keys. Camera list and presets are shared through the switcher state; the booth computer sends the commands (remotes via /api/cmd).
- In-app updates: desktop checks GitHub 15 s after start and every 6 hours, downloads in the background, "Restart and update" (Windows silent install, Mac replaces the app). Android checks on open and opens the installer.
- App icon (build/icon.png, Android adaptive icon).

## 1.4.3 (2026-12-02)

- Mac app runs on macOS 10.15 Catalina again (built with Electron 32; Electron 33 needs macOS 11)

## 1.4.2 (2026-12-01)

- Phones, remote computers and browsers reload the control panel automatically when the booth computer has been updated (they used to keep showing the old version until the app was closed)

## 1.4.1 (2026-12-01)

- Fix: the Menu's settings list scrolls (long sections like Panel lock and Audio input were cut off)

## 1.4.0 (2026-12-01)

- New Menu button: the switcher's MENU settings (about 490 of them, from the firmware 3.x reference) in the app, on the booth computer, remote computers and phones. Opening a section reads the current values; changes are sent straight to the switcher and read back
- Settings that change every output's video (HDCP, frame rate, system format) ask before changing

## 1.3.1 (2026-12-01)

- Fix: PinP border list matches firmware 3.x (Custom added), so Soft edge gives a soft edge again

## 1.3.0 (2026-12-01)

- Uses V-8HD firmware 3.x commands (switcher firmware 3.11 or later recommended)
- Fade to black, fade up and still images use the switcher's own OUTPUT FADE triggers instead of imitating the knob: full fades, work with PinP up, and work whatever position the physical knob is in
- PinP and DSK on/off press the switcher's own buttons, so the buttons on the switcher keep working after using the app

## 1.2.4 (2026-12-01)

- Fix: Fade to black now works while a still image is showing (fades the still away, then fades to black)

## 1.2.3 (2026-12-01)

- Fix: if version 1.2.0 left a still assigned to input 8, the app sets input 8 back to HDMI once when it connects

## 1.2.2 (2026-12-01)

- Still images always go out over everything: no input is taken over and no setup is needed
- Tapping a different still while one is showing switches straight to it
- Still settings box is now just for names

## 1.2.1 (2026-12-01)

- Still images can now go on air "over everything" using the OUTPUT FADE knob's STILL OUTPUT setting, without taking over an input (choose in Still images → Settings…)

## 1.2.0 (2026-12-01)

- Still images: one tap puts still 1–8 on air through a spare input (fade or cut), with Back to camera; names for stills

## 1.1.4 (2026-12-01)

- Memory buttons show a big number that fits the button, with an optional name underneath
- Rename memories (shared with every connected computer)

## 1.1.3 (2026-12-01)

- PinP shape (rectangle, circle, diamond), border color or soft edge, and border width, controlled from the app

## 1.1.2 (2026-12-01)

- Fix: fading back up from black (and "Back to normal") now clears the fade on the switcher without touching the knob

## 1.1.1 (2026-12-01)

- Fade to black button (and B key): smooth fade to black and back up, using the OUTPUT FADE knob's left side

## 1.1.0 (2026-12-01)

- Optional live view: show the picture from an HDMI-to-USB capture device on the booth computer and stream it to remote computers and phones (off unless a source is chosen)

## 1.0.1 (2026-12-01)

- New Android app (remote): finds the booth computer on the Wi-Fi, remembers it, keeps the screen on while open
- Settings button also shows in the Android app

## 1.0.0 (2026-12-01)

First version.

- Control panel: program/preview rows, CUT, AUTO, Mix/Wipe and transition time, PinP 1 and 2 (on/off, source, size, position), DSK on/off, output fade, memories 1–8
- Host mode: finds the V-8HD over USB automatically, reconnects if unplugged, reads the switcher's state every 2 seconds so the app stays in sync with the front panel
- Remote mode: finds the booth computer on the network automatically or by IP address, optional PIN
- Phone/tablet control in any browser
- Rename inputs (shared with all connected computers), activity log, demo mode, keyboard shortcuts
- Keeps the host computer awake and can start at login
