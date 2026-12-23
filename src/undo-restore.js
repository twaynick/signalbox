// Puts back the settings from before the last restore, for when nobody can sign in with the restored ones:
//   docker exec signalbox node src/undo-restore.js && docker restart signalbox
// It leaves a note in the config folder, and SignalBox swaps the two files the next time it starts (see backup.js).
// Nothing to protect here: whoever can run this can already change the config file itself.

import { existsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = process.env.SB_CONFIG_DIR || '/config';
const before = join(DIR, 'before-restore.json');
const fail = (why) => { console.error(why); process.exit(1); };

if (!existsSync(before)) fail('There\'s nothing to undo: no backup was restored on this server.');
try { writeFileSync(join(DIR, 'restore-state'), 'undo', { mode: 0o600 }); } catch (err) { fail(`Can't write to ${DIR} (${err.code})`); }
console.log(`Ready. Restart SignalBox now, and the settings from ${statSync(before).mtime.toLocaleString()} are back.`);
