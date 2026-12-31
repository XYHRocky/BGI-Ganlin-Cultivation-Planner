import fs from 'node:fs/promises';
import path from 'node:path';
import {downloadPinned} from './pinned-download.mjs';
const dest=path.resolve(process.argv[2]||'');
if(process.argv.length<3||!path.isAbsolute(process.argv[2]))throw Error('Provide absolute staging directory');
const pinned=JSON.parse(await fs.readFile(new URL('./legacy-pinned-files.json',import.meta.url),'utf8'));
const commit='b9a2a61919eeef28bdb1e92c125e7b10252e6837';
if(pinned.commit!==commit||pinned.files.length!==764||pinned.tree!=='5fded4e2d6474395bef234abcfe51e4743c7857b')throw Error('Pinned dependency manifest mismatch');
const offlineDir=process.argv[3]||null;
const localRoots=process.argv.slice(4);
await downloadPinned({dest,pinned,marker:'/repo/js/背包材料统计/',offlineDir,offlineName:'official-legacy-commit.zip',localRoots,urls:[
 'https://codeload.github.com/babalae/bettergi-scripts-list/zip/'+commit,
 'https://api.github.com/repos/babalae/bettergi-scripts-list/zipball/'+commit
]});
