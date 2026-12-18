# Gitea

Gitea is a self-hosted Git server.

## Set it up

1. In Gitea, open **Settings → Applications** and generate a token with read access to repositories, issues and your user.
2. In SignalBox, open **Settings → Services → Code → Gitea**.
3. Put in Gitea's address (usually port `3000`), paste the token and press **Test and save**.

## What you get

A **Code** card with how many repos you have and your open pull requests and issues, newest first. Each one opens in Gitea.
