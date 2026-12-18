# Authelia

Authelia puts a single sign-in page in front of your apps.

## Set it up

1. In SignalBox, open **Settings → Services → Security → Authelia**.
2. Put in Authelia's address (usually port `9091`) and press **Test and save**. There's no key.

## What you get

A tile on the **Services** card that shows whether Authelia is healthy, and an alert if it goes down.

## Good to know

SignalBox never signs in to Authelia. It only asks its health endpoint.
