import test from "node:test";
import assert from "node:assert/strict";
import {sanitizeBackup,validBackupSlug,readBoundedJson,MAX_BACKUP_BYTES} from "../../lib/saveVault.mjs";
test("isolated backup accepts only string maps and drops extra fields",()=>{assert.deepEqual(sanitizeBackup({local:{level:"2"},cookies:{},token:"secret"}),{local:{level:"2"},cookies:{}});assert.equal(sanitizeBackup({local:{level:2},cookies:{}}),null);assert.equal(sanitizeBackup({local:[],cookies:{}}),null);assert.equal(sanitizeBackup(JSON.parse('{"local":{"__proto__":"x"},"cookies":{}}')),null)});
test("backup size checked in UTF-8 bytes",()=>{assert.equal(sanitizeBackup({local:{x:"💾".repeat(MAX_BACKUP_BYTES)},cookies:{}}),null)});
test("slug validation rejects path and control chars",()=>{assert.equal(validBackupSlug("Game Name"),true);for(const s of ["", "../x","a/b","a\\b","..","a\u0000b"])assert.equal(validBackupSlug(s),false)});
test("bounded JSON rejects large and malformed bodies",async()=>{const req=body=>new Request("https://example.test",{method:"PUT",body});assert.deepEqual(await readBoundedJson(req('{"a":1}')),{a:1});assert.equal(await readBoundedJson(req("x")),null);assert.equal(await readBoundedJson(req("x".repeat(MAX_BACKUP_BYTES+2048))),null)});
