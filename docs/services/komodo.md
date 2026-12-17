# Komodo

Komodo manages Docker across several servers. SignalBox shows every stack it knows about, which server it's on, and whether it's running, and you can start, stop or restart them.

## Set it up

1. In Komodo, go to **Settings → Profile → API Keys** and create a new key. Copy both the key and the secret. Komodo only shows the secret once.
2. In SignalBox, open **Settings → Services → Servers → Komodo**.
3. Put in the address of Komodo Core (usually port `9120`), then paste the key into **API key** and the secret into **API secret**.
4. Press **Test and save**.

The key acts as your Komodo user, so it can do whatever you can. If you'd like SignalBox to have less, make a separate Komodo user and give it access only to the stacks you want on the dashboard.

## What you get

A **Stacks** card (shared with Dockge if you use both). Unhealthy stacks go to the top in amber, then running ones, then stopped. Each stack shows the server it lives on. If one of your servers can't be reached, the card says so. **Start**, **Stop** and **Restart** ask you to confirm first.
