# Prowlarr

Prowlarr looks after the indexers that Radarr, Sonarr and Lidarr search. SignalBox keeps an eye on whether they're actually working.

## Set it up

1. In Prowlarr, go to **Settings → General** and copy the **API Key** from the Security section.
2. In SignalBox, open **Settings → Services → Library → Prowlarr**, put in its address (it's usually on port `9696`), paste the key and press **Test and save**.

## What you get

An **Indexers** card on the dashboard. It shows how many of your indexers are working, which ones Prowlarr has paused and until when, any health warnings Prowlarr has, and how many searches and grabs there have been today.

There's also a **Test all indexers** button. It tells you which ones failed and why, so you don't have to dig through Prowlarr to find out.

When you use **Find releases** on a movie or show, the search goes through Radarr or Sonarr, which in turn use these indexers.
