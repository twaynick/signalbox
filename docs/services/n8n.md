# n8n

n8n runs automations, like Zapier but on your own server. SignalBox keeps an eye on the ones that fail.

## Set it up

1. In n8n, open **Settings → n8n API** and create an API key.
2. In SignalBox, open **Settings → Services → Everyday → n8n**.
3. Put in n8n's address (usually port `5678`), paste the key and press **Test and save**.

## What you get

An **Automations** card with how many workflows you have, how many are active, and any runs that failed in the last week.

## Good to know

There's no run button. n8n's API doesn't have a way to start a workflow. If you want one, give the workflow a webhook trigger and bookmark that.
