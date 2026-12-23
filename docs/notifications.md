# Notifications

SignalBox can send a notification to your phone or computer when something you asked for is ready, even when SignalBox is closed. There's no extra app and nothing to sign up for.

Nobody gets any until they turn them on. Everyone does that for themselves, on each device they want them on.

## Turn them on

Open **Account → Notifications** on the device and press **Turn on for this device**. Your browser asks if that's OK, and you say yes. Then press **Send a test** to see one.

You need to have SignalBox open at an `https://` address, because browsers don't allow notifications without it. If you only use `http://<server-ip>:1111` at home, [Remote access](/docs/remote-access/) shows how to get one.

### On an iPhone or iPad

Apple only allows this for sites on your Home Screen, on iOS 16.4 or newer:

1. Open SignalBox in Safari at your `https://` address, tap **Share**, then **Add to Home Screen**.
2. If it asks, leave **Open as Web App** on.
3. Open SignalBox from the new icon and sign in. The icon keeps its own sign-in, separate from Safari's.
4. Go to **Account → Notifications** and turn them on.

If SignalBox was already on your Home Screen before version 0.86.0, take that icon off and add it again, or you may not see the button. Videos you saved for offline inside the old icon go with it, so download those again.

### On Android and computers

Chrome, Edge, Firefox and Samsung Internet all work, right in the browser. So does Safari on a Mac. On a computer the browser usually has to be running.

## What you can get

Pick what you want on the same card. It counts for all your devices.

- **Something is ready to watch.** A movie or a new show on your Watchlist finished downloading.
- **New episodes** of shows on your Watchlist. A season that comes in all at once is one notification, not ten.
- **Answers to your requests.** An admin approved or declined something you asked for.

Admins don't need answers to their own requests, so they get these two instead:

- **Requests waiting for you.** Someone asked for something in SignalBox that needs your OK. Requests made in Seerr, Pulsarr or Ombi don't send one, because those apps have their own.
- **Server problems.** A service stops answering or comes back, a disk is almost full, or there's a new SignalBox version.

You only hear about your own Watchlist, and that includes the Plex and Jellyfin watchlists SignalBox shows there. Titles that were ready before you turned this on don't send anything. SignalBox looks every two minutes, so a notification can be a little behind.

Tapping a notification opens the page it's about.

## Turn them off

Press **Turn off here** on the device, or **Turn off** next to it in the list on any other device you're signed in on. Signing out stops them on that device too, and changing your password stops them everywhere you get signed out.

## What gets sent where

Your phone's maker delivers the notifications: Apple for iPhones, Google for Chrome, Mozilla for Firefox, Microsoft for Edge. SignalBox encrypts each one for that one device first, so they can see that something was sent but not what it says. Your server needs to be able to reach the internet for this.

If you'd rather run the whole thing yourself, admins can still get server alerts through [ntfy](/docs/services/ntfy/) or [Gotify](/docs/services/gotify/). If you turn on both, you'll get them twice.

## It isn't working

- **The test says it was sent, but nothing shows up.** Check that notifications are allowed for SignalBox (or for your browser) in the phone's own settings, and that a Focus or Do Not Disturb mode isn't holding them back.
- **SignalBox couldn't reach the notification service.** The container can't get to the internet, or a firewall or ad blocker is in the way. It needs `*.push.apple.com` for iPhones and `fcm.googleapis.com` for Chrome.
- **There's no button.** The card says why. It's usually the missing `https://`, or an iPhone that isn't using the Home Screen icon.
