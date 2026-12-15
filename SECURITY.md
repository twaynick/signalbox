# Security

Please **don't open a public issue** for a security problem.

Report it privately instead: on GitHub, open the repository's **Security** tab and choose **Report a vulnerability**. Include what you found, how to reproduce it, and which version you're running (shown in Settings).

You'll get a reply within a week. Fixes ship as a new patch release, and the changelog notes it once people have had a chance to update.

## What counts

- Anything that lets someone sign in, see or change things they shouldn't, including members reaching admin pages, or one person seeing another's list
- Leaking service keys or passwords, to the browser, the logs or a TV
- Reading files outside the media folders
- Running commands through ffmpeg or any other route

Things that need someone to already be an admin aren't security problems, because admins can already change everything.
