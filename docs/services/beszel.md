# Beszel

Beszel keeps an eye on lots of machines at once, with a small agent running on each. SignalBox reads everything from the Beszel hub.

## Set it up

1. You can use the email and password you sign in to Beszel with. A better idea is to make a separate read-only user in Beszel and share your systems with it.
2. In SignalBox, open **Settings → Services → Monitoring → Beszel**, put in the hub's address (usually port `8090`) with the email and password, and press **Test and save**. The test tells you how many systems it can see.

## What you get

Every system goes on the **Hosts** card, with any that are down at the top. Each shows CPU, memory, disk, load, uptime and temperature, plus pending package updates and failed services if the agent reports them. Systems you've paused in Beszel are greyed out.
