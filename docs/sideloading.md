# Putting the app on your own phone

Debug builds are signed with the local debug keystore, which is all a personal device needs. No Play
Console, no signing setup.

**Read this first if you build from WSL:** the WSL2 VM has no USB access, so `adb devices` will not
see a phone plugged into the Windows side no matter what you do on the Linux side. Wireless
debugging is the usual way around that — but it is **blocked on this network**, so go straight to
the next section, which is the route that actually works here.

## What actually worked on this machine (2026-08-20)

**Wireless debugging did not work here and probably will not.** The phone gets a `10.4.1.x`
address that is isolated from the `GBUS` network the laptop sits on (`10.4.0.28/23`) — ARP for
the phone goes unanswered from Windows itself, and a sweep of `10.4.1.x` finds no hosts at all.
That is the router isolating clients, and nothing on the WSL side can fix it.

USB works, via a Windows-side adb. Two traps, both silent:

- **Windows had no `adb` at all.** Fix: unzip
  [platform-tools for Windows](https://dl.google.com/android/repository/platform-tools-latest-windows.zip)
  into the Windows user profile — no installer and no admin needed. It now lives at
  `C:\Users\erice\platform-tools\adb.exe`, reachable from WSL as
  `/mnt/c/Users/erice/platform-tools/adb.exe`.
- **WSL2 localhost forwarding hijacks port 5037.** Windows' `127.0.0.1:5037` is forwarded *into*
  the WSL adb server, so `adb.exe` silently talks to Linux's server and reports the emulator while
  never seeing the USB phone — or dies with `protocol fault (couldn't read status)`. Fix: give the
  Windows server its own port with `-P 5038`.

So, from WSL:

```sh
WADB=/mnt/c/Users/erice/platform-tools/adb.exe
"$WADB" -P 5038 devices -l                       # tap "Allow USB debugging" on the phone
"$WADB" -P 5038 -s 49281FDAP001WD install -r 'C:\Users\erice\app-debug.apk'
"$WADB" -P 5038 -s 49281FDAP001WD logcat -v threadtime
```

The APK has to be staged somewhere Windows can read (`cp … /mnt/c/Users/erice/`) and referenced by
its **Windows** path. `exec-out screencap -p` streams a valid PNG back through the interop pipe.

The cost of this route: the phone belongs to the Windows adb server, so **`./gradlew
:app:installDebug` cannot see it** — build with `:app:assembleDebug` and install the APK by hand.

Note in zsh, `$FLAGS` holding `-P 5038 -s SERIAL` does **not** word-split the way it would in bash;
pass the flags literally or adb reads the whole string as the port.

## Wireless debugging (Android 11+) — the documented path, blocked here

Phone and machine on the same Wi-Fi network.

1. On the phone, enable **Developer options**: *Settings → About phone → Build number*, tap seven
   times.
2. *Settings → System → Developer options → **Wireless debugging*** → on.
3. Tap **Pair device with pairing code**. It shows an IP, a port, and a six-digit code.
4. From the repo:

   ```sh
   adb pair PHONE_IP:PAIRING_PORT       # enter the six-digit code when prompted
   adb connect PHONE_IP:DEBUG_PORT      # the port on the main Wireless debugging screen, not the pairing one
   adb devices                          # should list the phone
   ./gradlew :app:installDebug
   ```

   The pairing port and the connection port are different numbers on the same screen — mixing them
   up is the usual first failure.

Pairing persists, so later sessions only need `adb connect`. Android Studio can do the same thing
through *Pair Devices Using Wi-Fi*, including a QR code.

## USB from WSL, if you'd rather

Needs [usbipd-win](https://github.com/dorssel/usbipd-win) to forward the device into the VM. From an
**administrator** PowerShell:

```powershell
winget install --interactive --exact dorssel.usbipd-win
usbipd list                          # find the phone's bus id
usbipd bind --busid <busid>          # once per device, admin required
usbipd attach --wsl --busid <busid>  # each time you plug in
```

Keep a WSL shell open while attaching, or the VM isn't running to attach to. While attached the
phone is unavailable to Windows. Detach with `usbipd detach --busid <busid>`.

Then in WSL you may also need udev permissions:

```sh
sudo usermod -aG plugdev $LOGNAME
sudo apt-get install android-sdk-platform-tools-common
```

## Simplest of all: copy the APK across

No adb, no pairing.

```sh
./gradlew :app:assembleDebug
# app/build/outputs/apk/debug/app-debug.apk
```

Send that file to the phone however you like and open it. Android will ask permission to install
from that source — grant it to whichever app delivered the file.

You lose `adb logcat`, which you will want the first time something misbehaves at 2am.

## Once it's installed

- The app id is `com.pfooti.nightsky.debug` (debug builds carry the suffix), so it can sit
  alongside a release build later.
- `adb logcat -s SessionController NarrationSynthesizer NarrationScripts MusicControllers` filters
  to just this app's chatter.
- **The service-account key ships inside the APK.** That is fine for your own phone and no worse
  than it being on your laptop, but it is the reason this app should not be handed to anyone else
  as-is. A real release needs the synthesis behind a server.
- Battery optimisation will eventually interfere with overnight sessions. If cues start drifting,
  exempt the app under *Settings → Apps → Night Sky → Battery → Unrestricted*.

## Reference

- [Run apps on a hardware device](https://developer.android.com/studio/run/device)
- [adb](https://developer.android.com/tools/adb)
- [Connect USB devices to WSL](https://learn.microsoft.com/en-us/windows/wsl/connect-usb)
