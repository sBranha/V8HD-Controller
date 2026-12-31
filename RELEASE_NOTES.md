**New in 1.5.11:** Updates on a Mac are quicker. The new version is copied while you keep working, so Restart and update only has to switch over. On a slow Mac, the old one could come back if you opened it too soon.

**New in 1.5.10:** Fixed: the right PIN could be turned away. A screen could get locked out for 30 seconds before anybody typed a PIN, and it didn't say so. Now only real wrong guesses count, and it tells you if a PIN is wrong or how long to wait. Also, on a Mac, if a new version is put in place while the old one is still running, the old one closes and the new one opens when you click it.

**Fixed in 1.5.9:** on a Mac, an error could pop up if the app was brought to the front while it was still starting.

**1.5.8:** on the booth computer, **the X puts the window away and it keeps running**, so other computers and phones still control the switcher. On Windows, click its icon by the clock to bring it back. On a Mac, click it in the Dock. To really quit, right-click that icon and pick **Quit**.

**Android:** On a phone, updates go right over the top from now on. **If you already have the Android app, take it off this one last time,** then install the new one.

**1.5.7:** the PTZ camera panel no longer shows the cameras' IP addresses (they're still in Edit cameras).

**1.5.6:** small update to check updates again, and to match GoStream Remote 1.5.6.

**1.5.5:** small update to check that updates install on Windows and Mac.

**Fixed in 1.5.4:** on Windows, when the app is installed for all users, **Restart and update** now opens the normal installer: click **Yes** when Windows asks, then **Next**, **Install** and **Finish**. Installed just for you, updates still install by themselves.

**1.5.3:** small update to check that updates install by themselves on Windows and Mac.

**Fixed in 1.5.2:** updates on Windows now ask for permission when the app is installed for all users (Windows shows "Do you want to allow this app to make changes?": click **Yes**). Before, the update could stop without saying anything.

**New in 1.5.1:** **Pop out** on the PTZ cameras panel opens the camera controls in their own window: drag it to another monitor and size it. It reopens where you left it; **Dock** puts it back.

**New in 1.5.0**
- **PTZ cameras:** move PTZOptics cameras from the V-8HD Controller: arrow pad, zoom, focus (auto or manual), 8 presets (tap to go, hold to save), auto-tracking on/off for Move SE and Move cameras, and the keyboard arrow keys. Add cameras with **Edit cameras…**; phones and other computers can move them too.
- **Updates by themselves:** the app checks for new versions and downloads them in the background. A green bar says **Restart and update**; nothing restarts until you press it. The bottom of the screen has **Check for updates**. Phones ask **Update?** when the app opens, and remote computers load the new screens from the booth computer by themselves.
- **New app icon** on Windows, Mac and Android.

Updates from 1.4.3 and older have to be installed by hand one last time.

**Download:** `V8HD-Controller-Setup-*.exe` for Windows, `V8HD-Controller-*.dmg` for Mac (Intel and Apple Silicon), `V8HD-Controller-Android-*.apk` for Android phones and tablets (remote control over Wi-Fi).

First launch warnings (the app isn't signed with a paid certificate):
- **Windows:** "Windows protected your PC" → More info → Run anyway.
- **Mac:** right-click the app in Applications → Open → Open. If it says the app "is damaged", run `xattr -cr "/Applications/V-8HD Controller.app"` in Terminal.

See the README for setup: the booth computer runs as **host** (plugged into the V-8HD by USB); other computers run as **remote**. Phones can use a browser at the host's address.
