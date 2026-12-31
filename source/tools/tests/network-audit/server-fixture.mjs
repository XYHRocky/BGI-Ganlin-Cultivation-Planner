import {createServer} from 'node:http';
import fs from 'node:fs/promises';
const good=await fs.readFile(new URL('./good.zip',import.meta.url));
const server=createServer((req,res)=>{
 if(req.url==='/drop'){res.writeHead(200,{'Content-Length':good.length});res.write(good.subarray(0,44));setTimeout(()=>res.destroy(),100);return}
 if(req.url==='/slow'){res.writeHead(200,{'Content-Length':good.length});let at=0;const timer=setInterval(()=>{const stop=Math.min(good.length,at+50);res.write(good.subarray(at,stop));at=stop;if(at>=good.length){clearInterval(timer);res.end()}},35);return}
 res.writeHead(404);res.end()
});
server.listen(0,'127.0.0.1',()=>process.send(server.address().port));