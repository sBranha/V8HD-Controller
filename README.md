# V-8HD Controller

Version 1.5.5

Control a **Roland V-8HD** video switcher from a Windows or Mac computer, either:

- **Locally**: the computer is plugged into the V-8HD's USB port (the *host*), or
- **From another room**: any other computer on the same network (a *remote*) controls it through the host. Phones and tablets can also open the control panel in a web browser.

## Switcher firmware

Version 1.4.3 and later use commands from **V-8HD firmware 3.x** (fade triggers and panel button presses). Update the V-8HD to firmware 3.11 or later.

## Download

Go to **[Releases](../../releases/latest)** and download:

- Windows: `V8HD-Controller-Setup-<version>.exe`
- Mac: `V8HD-Controller-<version>.dmg` (works on Intel and Apple Silicon, macOS 10.15 Catalina or later)
- Android phone/tablet: `V8HD-Controller-Android-<version>.apk` (remote only)

The installers are not signed with a paid developer certificate, so the first launch shows a warning:

- **Windows**: "Windows protected your PC". Click **More info**, then **Run anyway**.
- **Mac**: open the .dmg, drag the app to Applications, then **right-click the app → Open → Open**.
  If macOS says the app "is damaged", open Terminal and run:
  `xattr -cr "/Applications/V-8HD Controller.app"`

## Setup

### 1. Booth computer (plugged into the V-8HD)

1. Connect the computer to the V-8HD's **USB** port and turn the switcher on.
2. Install and open the app, then choose **"This computer is plugged into the V-8HD"**.
3. Give it a name (e.g. *Tech Booth*) and, optionally, a PIN.
4. Leave **Start automatically** ticked.
5. Allow the network prompt:
   - Windows Firewall: click **Allow**, with **Private networks** ticked.
   - Mac: click **Allow** for incoming connections and local network access.
6. In the computer's power settings, **turn off sleep**. While the app is running it also keeps the computer awake.

The app finds the V-8HD automatically. The bottom of the window shows the address other computers use (for example `192.168.1.50:8723`).

### 2. Any other computer (remote)

1. Install and open the app, and choose **"Control the switcher from another room"**.
2. The booth computer should appear in the list. Click **Connect**. If it doesn't appear (some networks block discovery), type the address shown on the booth computer.
3. Next time, the app connects straight to the booth computer.

### 3. Android phone

1. On the phone, download the `.apk` from Releases and open it. Android asks to allow installs from your browser or Files app: allow it, then tap **Install**.
2. Join the **same Wi-Fi** as the booth computer (not guest Wi-Fi, not mobile data).
3. Open **V-8HD Controller**. Tap the booth computer in the list, or type its address.
4. The app remembers it and connects straight away next time. The back button returns to the list.

**Any other phone or tablet:** open a browser and go to the booth computer's address, for example `http://192.168.1.50:8723`.

## Using it

| Control | What it does |
|---|---|
| Program row | Switches that input straight to air (hard cut) |
| Preview row | Picks the next input |
| CUT / AUTO | Takes preview to program, instantly or with the transition |
| Transition / Time | Mix or Wipe, 0–4 seconds |
| PinP 1 / 2 | On/off, source, size, position, shape (rectangle, circle, diamond), border color or soft edge, border width |
| DSK | Downstream key on/off |
| Fade to black | One tap fades the program output to black over about a second; tap again to fade back up (uses the OUTPUT FADE knob's left side, which is fade to black at the factory setting) |
| Output fade | Same as the OUTPUT FADE knob (left and right functions as set on the switcher) |
| Still images 1–8 | One tap fades a still stored in the switcher out over everything (uses the OUTPUT FADE knob's still output; no input is taken over, and the knob's normal setting is put back afterwards). Tap another still to switch; **Back to program** fades it away. **Rename…** names them |
| Memories 1–8 | Recalls the memories saved on the V-8HD; **Rename…** gives them names |
| Rename inputs | Labels such as "Auditorium" show on every connected computer |
| Menu | The switcher's own MENU settings in the app: video input/output, transition, PinP, DSK, audio, system, panel lock, preset memory, freeze, auto switching. Values are read from the switcher and changes are sent right away |
| PTZ cameras | PTZOptics (and Sony VISCA over IP) cameras: arrow pad, zoom, focus, 8 presets (tap to go, hold 1 s to save), auto-tracking on/off for Move SE / Move, keyboard arrow keys (turn on with **Arrow keys**). Add cameras with **Edit cameras…**; every connected screen can use them. On a computer, **Pop out** puts them in their own window |
| Updates | New versions download by themselves; press **Restart and update** in the green bar. **Check for updates** is at the bottom of the screen |
| Demo mode | Try the app without a switcher; commands are shown but not sent |

Keyboard: **1–8** preview · **Shift+1–8** program · **Space** cut · **Enter** auto · **B** fade to black.

## Optional: live view

If the booth computer has an **HDMI-to-USB capture device** connected to a spare V-8HD output (set that output to Program or Multi-view on the switcher), the app can show the picture:

1. On the booth computer, open **Live view (optional)** and pick the capture device as the **Video source**. On a Mac, allow camera access when asked.
2. Remote computers and phones then show the picture automatically. Quality for them can be Low (5 fps), Normal (10 fps) or Smooth (15 fps).

Without a capture device, leave the source on **Off**. The section stays collapsed on the booth computer and never appears on remotes.

## Troubleshooting

- **"V-8HD not found"**: check the USB cable and that the switcher is on. Pick it in the *Device* list. On Windows, if it never appears, install the V-8HD USB driver from Roland's support site.
- **Test connection says "No reply"**: commands may still work. Check the switcher's menu for USB/MIDI control settings and update its firmware.
- **Remote can't find the booth computer**: both must be on the same network (guest Wi-Fi often blocks this). Type the address manually. Check the booth computer isn't asleep and the app is open.
- **Wrong PIN**: change or remove it on the booth computer via the ⚙ button.

## For developers

- `ui/protocol.js`: V-8HD MIDI messages (from Roland's V-8HD MIDI Implementation)
- `ui/engine.js`: Web MIDI connection, polling and state
- `ui/app.js`: control panel (host, remote and browser)
- `src/main.js`: Electron app, host/remote modes
- `src/server.js`: HTTP + Server-Sent Events server for remotes
- `src/discovery.js`: UDP broadcast discovery (port 47823)

Run tests: `npm test`. Every push to `main` builds both installers with GitHub Actions and publishes them as a release.
