# Putting the app on your own phone

Debug builds are signed with the local debug keystore, which is all a personal device needs. No Play
Console, no signing setup.

**Read this first if you build from WSL:** the WSL2 VM has no USB access, so `adb devices` will not
see a phone plugged into the Windows side no matter what you do on the Linux side. Wireless
debugging avoids the problem entirely and is the recommended path here.

## Recommended: wireless debugging (Android 11+)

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

- The app id is `com.eslinger.nightsky.debug` (debug builds carry the suffix), so it can sit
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
