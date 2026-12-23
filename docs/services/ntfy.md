# ntfy

ntfy sends push notifications from your scripts and services to your phone. SignalBox works with it both ways: it shows the latest notifications on your dashboard, and it can send its own alerts to your phone through it.

## Set it up

1. In SignalBox, open **Settings → Services → Everyday → ntfy**.
2. Put in your ntfy server's address.
3. In **Topics to show**, list the topics you want on the dashboard, separated by commas, like `backups, homelab`.
4. If you want SignalBox's own alerts on your phone, put a topic in **Send SignalBox alerts to**, like `signalbox`, and subscribe to that topic in the ntfy app.
5. If any of those topics need a sign-in, make an access token in the ntfy web app (**Account → Access tokens**) and paste it in. It needs read access to the topics you show and write access to the alert topic. For open topics, leave it empty.
6. Press **Test and save**. If you set an alert topic, you'll get a "SignalBox is connected" notification right away.

## What you get

A **Notifications** card with the newest messages from those topics over the last two days. Urgent ones (priority 5) get a red dot and high priority (4) gets amber. If a message has a click link, there's an **Open** link next to it.

## SignalBox's alerts

With an alert topic set, SignalBox checks your services every minute and tells you when:

- a service stops answering (after two checks in a row, so a quick restart doesn't wake you up), with a tap-through to that service
- that service is back
- someone makes a new request that's waiting for your approval
- a library disk is almost full (once, and again only if it had room in between)
- a new version of SignalBox is out

Just want them on your own phone? You don't need ntfy for that: turn on [notifications](/docs/notifications/) on your Account page.

The same things show under the bell in SignalBox's top bar, whether or not ntfy is set up.

## Good to know

SignalBox only sends to the alert topic. It never posts to the topics it shows.
