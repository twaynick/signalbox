# Calibre-Web

If your ebooks live in a Calibre library behind Calibre-Web (or Calibre-Web Automated), SignalBox can show what you added lately on the Reading card.

## Set it up

SignalBox reads Calibre-Web's OPDS feed, which is the same one e-reader apps use.

1. In SignalBox, open **Settings → Services → Books → Calibre-Web**.
2. Put in Calibre-Web's address (usually port `8083`).
3. Enter the username and password you sign in to Calibre-Web with, and press **Test and save**. If you've turned on anonymous browsing, you can leave both empty.

## What you get

Your newest books show up in the **Recently added** row on the Reading card, with their covers, and the totals line tells you how many books and series you have. Clicking a book opens it in SignalBox's own reader. It uses the book's EPUB if there is one, then a CBZ, then a PDF.

## Good to know

When you read a Calibre-Web book in SignalBox, your place is kept in SignalBox. To send a book to your e-reader, use Calibre-Web itself.

Calibre-Web doesn't keep reading progress anywhere SignalBox can see it, so its books won't show in **Continue reading**. If you want that, Kavita, Komga and BookOrbit all do it.
