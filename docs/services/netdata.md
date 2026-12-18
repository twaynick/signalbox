# Netdata

Netdata watches everything on a machine and raises alerts when something looks off.

## Set it up

1. In SignalBox, open **Settings → Services → Monitoring → Netdata**.
2. Put in the Netdata agent's address (usually port `19999`). Leave the token empty unless you've turned on Netdata's API protection.
3. Press **Test and save**.

## What you get

A **Netdata** card with the machine's OS, cores and memory, and every warning and critical alert that's active right now, critical ones first.
