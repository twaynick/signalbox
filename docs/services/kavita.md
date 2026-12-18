# Kavita

Kavita is a reading server for manga, comics and ebooks. SignalBox puts what you're reading and what's new on your dashboard, and tapping a book opens it right there in SignalBox's own reader.

## Set it up

1. In Kavita, click your user (top right) and open **User settings**. Copy your **API key**. On newer versions it's under **Auth Keys**, where you can make a new one just for SignalBox.
2. In SignalBox, open **Settings → Services → Books → Kavita**, put in Kavita's address (usually port `5000`), paste the key and press **Test and save**.

If you use an admin's key, the card also shows how big the whole library is. A normal user's key works too, it just skips the totals.

## What you get

A **Reading** card with what's on deck for that account (with how far along you are), the series added most recently, and your library totals. Each cover opens the series in SignalBox's reader, at the chapter Kavita says you're up to.

If you also connect [Komga](/docs/services/komga/), [Grimmory](/docs/services/grimmory/) or [BookOrbit](/docs/services/bookorbit/), they all share the same card.

## Reading in SignalBox

Comics and manga turn page by page: tap or click the right side (or press →) for the next page, the left side for the previous one, or drag the slider at the bottom. **Fit width** is handy for webtoons. The next two pages load ahead of time, so turning is quick.

EPUB books show one chapter at a time in a clean, readable column. **A−** and **A+** change the text size, **Aa** switches between dark, sepia and light pages, and the list at the top jumps to any chapter. PDFs open in your browser's own PDF viewer.

Your place is saved as you go. For comics it's also saved back to Kavita, so Kavita's own app picks up where you left off.

EPUBs and PDFs need the Kavita account to be allowed to download (Kavita → **Users** → the user → **Download** role). SignalBox keeps a copy of each EPUB you open in its config folder, up to 1 GB, and clears out the oldest ones itself.

## Good to know

"Continue reading" is the reading progress of the account the key belongs to, not everyone in the house. Covers come through SignalBox, so the key never reaches your browser.
