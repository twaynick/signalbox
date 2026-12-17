# FreshRSS

FreshRSS is a self-hosted feed reader. SignalBox shows how many articles you haven't read and the newest ones.

## Set it up

FreshRSS has a separate password just for apps, which keeps your real password out of them.

1. In FreshRSS, go to **Administration → Authentication** and turn on **Allow API access**.
2. Then go to **Profile → API management** and set an API password.
3. In SignalBox, open **Settings → Services → Everyday → FreshRSS**, put in FreshRSS's address, your FreshRSS username and that API password, and press **Test and save**.

## What you get

A **News** card with your unread count and the latest unread articles, each with the feed it came from. Click a title to open the article itself.

## Good to know

SignalBox doesn't mark anything as read. Your reader app stays in charge of that.
