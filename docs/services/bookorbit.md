# BookOrbit

BookOrbit is a reading space for ebooks and audiobooks. SignalBox shows what you're reading and listening to, and what's new.

## Set it up

1. In BookOrbit, go to **Settings → You → API keys** and create a key. **Read** access is all SignalBox needs, and you can leave the permissions empty. Copy the key straight away, since BookOrbit only shows it once. It starts with `bok_`.
2. In SignalBox, open **Settings → Services → Books → BookOrbit**, put in its address (usually port `3000`), paste the key and press **Test and save**.

If the key is refused, check it hasn't expired (keys last 90 days unless you pick otherwise) and that an admin hasn't turned API keys off under **Settings → Admin → API keys**.

## What you get

On the **Reading** card: everything that account is reading or listening to, with progress, the latest additions, and library totals (books, series and how much space they take). Tapping a cover opens the book in BookOrbit.

## Good to know

With a read-only key SignalBox can't change anything in BookOrbit, even by accident. You can see when it was last used in BookOrbit's key list.
