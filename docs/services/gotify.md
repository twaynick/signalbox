# Gotify

Gotify is a self-hosted push notification server. SignalBox can send its own alerts there.

## Set it up

1. In Gotify, open **Apps** and create an application called SignalBox. Copy its token. (It has to be an app token, not a client one.)
2. In SignalBox, open **Settings → Services → Everyday → Gotify**.
3. Put in Gotify's address, paste the token and press **Test and save**. A "SignalBox is connected" message shows up in Gotify right away.

## What you get

SignalBox's alerts in Gotify: a service that stops answering (after two checks in a row), the same service coming back, new requests waiting for approval, a library disk almost full and a new SignalBox version. Tapping a down alert opens that service.

## Good to know

If you also set an alert topic in ntfy, alerts go to both.
