# Kavita

Kavita is a reading server for manga, comics and ebooks. SignalBox puts what you're reading and what's new on your dashboard, and tapping a book opens it in Kavita.

## Set it up

1. In Kavita, click your user (top right) and open **User settings**. Copy your **API key**. On newer versions it's under **Auth Keys**, where you can make a new one just for SignalBox.
2. In SignalBox, open **Settings → Services → Books → Kavita**, put in Kavita's address (usually port `5000`), paste the key and press **Test and save**.

If you use an admin's key, the card also shows how big the whole library is. A normal user's key works too, it just skips the totals.

## What you get

A **Reading** card with what's on deck for that account (with how far along you are), the series added most recently, and your library totals. Each cover opens the series in Kavita, at home or through its remote address when you're out.

If you also connect [Komga](/docs/services/komga/), [Grimmory](/docs/services/grimmory/) or [BookOrbit](/docs/services/bookorbit/), they all share the same card.

## Good to know

"Continue reading" is the reading progress of the account the key belongs to, not everyone in the house. Covers come through SignalBox, so the key never reaches your browser.
