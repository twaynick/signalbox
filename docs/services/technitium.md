# Technitium DNS

Technitium DNS Server is a DNS server that can block ads, like Pi-hole. It joins the same **Ad blocking** card.

## Set it up

1. In Technitium, open **Administration → Sessions → Create Token**. Pick a user that can view the dashboard and change settings (the pause button needs that).
2. In SignalBox, open **Settings → Services → Network → Technitium DNS**.
3. Put in Technitium's address (usually port `5380`), paste the token and press **Test and save**.

## What you get

Its queries and blocked share for the last day on the **Ad blocking** card, added to Pi-hole and AdGuard Home if you run those too. The pause buttons pause Technitium as well, and **Turn back on** turns it back on.
