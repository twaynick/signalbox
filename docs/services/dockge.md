# Dockge

Dockge is a simple way to manage Docker Compose stacks. SignalBox lists your stacks and lets you start, stop and restart them from the dashboard.

## Set it up

Dockge doesn't have an API key, so SignalBox signs in the same way your browser does.

1. In SignalBox, open **Settings → Services → Servers → Dockge**.
2. Put in Dockge's address (usually port `5001`).
3. Enter the username and password you sign in to Dockge with, and press **Test and save**. The test tells you how many stacks it found.

If your Dockge account has two-factor sign-in turned on, SignalBox can't use it. Make a second account without it.

## What you get

A **Stacks** card with every stack Dockge manages, running ones first. Each one has **Start**, or **Restart** and **Stop**, and every button asks you to confirm before it does anything. Stacks that haven't been deployed yet are listed but don't get buttons.

If you also use Komodo, its stacks show up on the same card.

## Good to know

If you're running Dockge behind a reverse proxy, make sure WebSockets are allowed, since that's how Dockge (and SignalBox) talk to it.
