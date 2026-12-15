import {build} from 'esbuild';
import {readFile,writeFile,copyFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
const stage=process.argv[2],web=join(stage,'web');
await mkdir(web,{recursive:true});
await build({entryPoints:['desktop/worker.mjs'],platform:'node',target:'node24',format:'esm',
  outfile:join(stage,'worker.mjs'),bundle:true,
  banner:{js:"import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);"}});
await build({entryPoints:['app.mjs'],platform:'browser',format:'esm',bundle:true,outfile:join(web,'app.js')});
for(const file of ['index.html','connect.html']){
  const html=(await readFile(file,'utf8'))
    .replace('/app.mjs','/app.js')
    .replace('<script','<script src="/bridge.js"></script><script')
    .replace('<head>',"<head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'\">")
    .replace('检查日志可查看工具和用量。','检查片段和上下文会写入本机 SQLite 日志。')
    .replace(/当前页面最近 50 次检查。[^<]*/,'本机 SQLite 长期保存检查片段、上下文和模型建议。导出与清空均针对全部记录。')
    .replace('本机 comparison.json','%LOCALAPPDATA%\\Jiaozi\\data\\comparison.json');
  await writeFile(join(web,file),html);
}
for(const file of ['style.css','connect.js','desktop/bridge.js'])await copyFile(file,join(web,file.split('/').pop()));
