# authentik

authentik handles single sign-on for your apps. SignalBox shows who's been signing in, any failed sign-ins in the last day, and whether there's an update.

## Set it up

1. In authentik, open the **Admin interface** and go to **Directory → Tokens and App passwords**.
2. Create a token with the intent **API Token**, for an admin user. Untick **Expiring** so it doesn't stop working in a month.
3. Copy the token. In SignalBox, open **Settings → Services → Security → authentik**, put in authentik's address and the token, and press **Test and save**.

## What you get

A **Sign-ins** card with how many users and applications you have, how many sign-ins failed in the last 24 hours (and from where), the latest successful sign-ins, and a note when a newer authentik or an outpost update is available.

## Good to know

A sudden pile of failed sign-ins from an address you don't know is worth a look. authentik's own reputation policies can block those for you.
