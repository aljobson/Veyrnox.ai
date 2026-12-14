#!/usr/bin/env node
// Checks one task or request id copied from a supplier's page and prints it as hex text for the SQL editor.
// So the copied text itself never stands in SQL. No database, no network, writes no file.
//
//   node scripts/encode-supplier-id.mjs < ~/supplier-id.txt
//
// The id comes from a file only: in a command, the shell would read it first.
import { readFileSync } from 'node:fs';

const id = process.argv.length > 2 ? '' : readFileSync(0, 'latin1').replace(/\r?\n$/, '');
// The same form that the database functions accept.
if (/^[A-Za-z0-9._-]{1,128}$/.test(id) && !/^(null|none)$/i.test(id)) {
    console.log(`convert_from(decode('${Buffer.from(id, 'latin1').toString('hex')}','hex'),'UTF8')`);
} else {
    console.error('Refused: this is not a supplier id. Nothing was encoded. Stop, change nothing and keep the job as it is.');
    process.exitCode = 1;
}
