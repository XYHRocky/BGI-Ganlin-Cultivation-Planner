import fs from 'node:fs/promises';
import path from 'node:path';
import {downloadPinned} from './pinned-download.mjs';
const dest=path.resolve(process.argv[2]||'');
if(process.argv.length<3||!path.isAbsolute(process.argv[2]))throw Error('Provide absolute staging directory');
const pinned=JSON.parse(await fs.readFile(new URL('./commission-pinned-files.json',import.meta.url),'utf8'));
const commit='1f86b63cb13ea9a08d7393d9fdda3c817130742c';
if(pinned.commit!==commit||pinned.files.length!==1411)throw Error('Pinned dependency manifest mismatch');
const offlineDir=process.argv[3]||null;
const localRoots=process.argv.slice(4);
await downloadPinned({dest,pinned,marker:'/repo/js/AutoCommissionNova/',offlineDir,offlineName:'official-commission-commit.zip',localRoots,urls:[
 'https://codeload.github.com/babalae/bettergi-scripts-list/zip/'+commit,
 'https://api.github.com/repos/babalae/bettergi-scripts-list/zipball/'+commit
]});
