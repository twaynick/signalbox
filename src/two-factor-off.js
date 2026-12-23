// For an admin who lost both their phone and their recovery codes, and has nobody else to turn it off for them:
//   docker exec signalbox node src/two-factor-off.js <username>
// It leaves a note in the config folder. The next time that person signs in with their password, SignalBox
// (which keeps running) sees the note, turns their two-factor sign-in off and deletes it.
// Nothing to protect here: whoever can run this can already change the config file itself.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = process.env.SB_CONFIG_DIR || '/config';
const name = String(process.argv[2] || '').trim().toLowerCase();
const fail = (why) => { console.error(why); process.exit(1); };

if (!name) fail('Say whose: node src/two-factor-off.js <username>');
let users;
try { users = JSON.parse(readFileSync(join(DIR, 'signalbox.json'), 'utf8')).users; } catch (err) { fail(`Can't read SignalBox's settings in ${DIR} (${err.code || err.message})`); }
const u = users.find((x) => x.username.toLowerCase() === name);
if (!u) fail(`Nobody has the username "${name}". There's: ${users.map((x) => x.username).join(', ')}`);
if (!u.tfa) fail(`${u.username} doesn't have two-factor sign-in on, so there's nothing to turn off.`);
try { writeFileSync(join(DIR, 'two-factor-off'), u.username, { mode: 0o600 }); } catch (err) { fail(`Can't write to ${DIR} (${err.code})`); }
console.log(`Done. Sign in as ${u.username} with just the password within the next hour, and two-factor sign-in is off for that account.`);
