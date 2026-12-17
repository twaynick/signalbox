# Grimmory (BookLore)

Grimmory is the community fork of BookLore, a library for ebooks, comics and audiobooks. SignalBox works with Grimmory and with BookLore installs that haven't moved over yet.

## Set it up

There aren't API keys in Grimmory, so SignalBox signs in with a username and password.

1. Use your own login, or make a separate local user for SignalBox under **Settings → Users**. Accounts that only sign in through OIDC won't work, because there's no password to use.
2. In SignalBox, open **Settings → Services → Books → Grimmory (BookLore)**, put in its address (usually port `6060`), the username and password, and press **Test and save**.

## What you get

On the **Reading** card: the books that account is in the middle of (with progress), the books added most recently, and how many books are in the library. Tapping a cover opens the book's page in Grimmory.

## Good to know

SignalBox signs in once and reuses the session for a few minutes at a time, rather than signing in for every request. The password stays on your server.
