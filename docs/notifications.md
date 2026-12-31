# Notifications

SignalBox can tell your phone or computer when something you asked for is ready, even if you don't have SignalBox open. You don't have to install another app or sign up for anything.

Notifications are off until you turn them on, and you do that separately on each device.

## Turn them on

On the device, open **Account → Notifications** and press **Turn on for this device**. Say yes when your browser asks. You can press **Send a test** to see what one looks like.

SignalBox has to be open at an `https://` address, because browsers don't allow notifications otherwise. If you've only been using `http://<server-ip>:1111` at home, [Remote access](/docs/remote-access/) explains how to set one up.

### On an iPhone or iPad

You need iOS 16.4 or newer, and SignalBox has to be on your Home Screen. Apple doesn't allow notifications from sites that aren't.

1. Open SignalBox in Safari at your `https://` address, tap **Share**, then **Add to Home Screen**.
2. If it asks, leave **Open as Web App** on.
3. Open SignalBox from the new icon and sign in. You have to sign in again there even if you already did in Safari.
4. Go to **Account → Notifications** and turn them on.

If you added SignalBox to your Home Screen before version 0.86.0, you may not see the button. Remove the icon and add it again. Any videos you'd saved for offline in the old icon are deleted with it, so you'll have to download those again.

### On Android and computers

You can turn them on right in Chrome, Edge, Firefox, Samsung Internet, or Safari on a Mac. On a computer, the browser usually has to be running for them to show up.

## What you can get

You choose what you want on the same card, and your choices apply to all your devices.

- **Something is ready to watch** is for a movie or new show on your Watchlist that has finished downloading.
- **New episodes** is for shows on your Watchlist. If a whole season arrives at once, you get one notification for it.
- **Answers to your requests** tells you when an admin approves or declines something you asked for.

- **Offline downloads** tells you when your server has finished converting a video you're [downloading](/docs/video-playback/), so you can save it. Only the device you're downloading on gets it, and not while you have SignalBox open there.
- **Watch together** is for when someone asks you to [watch something with them](/docs/watch-together/).

Admins don't need the one about answers, so they have two others:

- **Requests waiting for you** is for requests that need your OK, whether they were made in SignalBox, Seerr, Pulsarr or Ombi. If one of those apps already notifies you itself, you'll hear about the same request twice, so turn it off in one of them. You also get this one when someone [reports a problem](/docs/services/seerr/) in Seerr.
- **Server problems** covers a service that stops answering or comes back, a disk that's almost full (your media disks, Proxmox's storage and the one SignalBox is on), and new SignalBox versions. It also passes on what your services say is wrong: Gluetun's VPN stopped, a monitor is down in Uptime Kuma or Gatus, a Proxmox node is offline, a Proxmox backup, restore or move failed, a download is stuck, Radarr or Sonarr reports an error of its own, or Home Assistant reports smoke, gas, a water leak or an alarm going off.

SignalBox looks once a minute, and most problems have to last for two or three looks before you hear about them. Radarr's and Sonarr's own errors wait for five, because they often clear up by themselves. Smoke, leaks and the alarm are sent at the first look. That's still too slow and has too many parts that can fail to count on for your safety, so keep your real smoke detectors and your alarm company's own app.

The first two are only about your own Watchlist, including anything SignalBox shows there from Plex or Jellyfin. You won't hear about titles that were ready before you turned notifications on. SignalBox checks every two minutes, so they can be slightly late.

Tap a notification to open the page it's about.

## Turn them off

Press **Turn off here** on the device. If you're signed in on other devices, they're in a list with **Turn off** next to each. Signing out of a device also stops them there, and changing your password stops them on every device that gets signed out.

## What gets sent where

Notifications have to go through the company behind your browser or phone. That's Apple for iPhones, Google for Chrome, Mozilla for Firefox and Microsoft for Edge. SignalBox encrypts each one so only your device can read it. The company can tell that something was sent, but not what it says. Your server needs internet access for this.

If you'd rather run all of that yourself, admins can get server alerts through [ntfy](/docs/services/ntfy/) or [Gotify](/docs/services/gotify/) instead. You'll get them twice if you turn on both.

## It isn't working

**The test says it was sent, but nothing shows up.** Look in the phone's own settings and check that notifications are allowed for SignalBox, or for your browser. A Focus or Do Not Disturb mode can hold them back too.

**SignalBox couldn't reach the notification service.** Either the container can't get to the internet, or a firewall or ad blocker is stopping it. iPhones need `*.push.apple.com` and Chrome needs `fcm.googleapis.com`.

**There's no button.** The card tells you why. Usually you're not on an `https://` address, or you're on an iPhone and didn't open SignalBox from the Home Screen icon.
