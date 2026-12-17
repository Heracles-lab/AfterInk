import {build} from 'esbuild';
import {copyFile,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const stage=process.argv[2], web=join(stage,'web');
await mkdir(web,{recursive:true});
await build({entryPoints:['desktop/writer-worker.mjs'],platform:'node',target:'node24',format:'esm',
  outfile:join(stage,'worker.mjs'),bundle:true});
const word=await build({entryPoints:['desktop/export-word.mjs'],platform:'node',target:'node24',format:'esm',
  outfile:join(stage,'export-word.mjs'),bundle:true,minify:true,metafile:true,legalComments:'linked'});
const result=await build({entryPoints:['writer/app.mjs'],platform:'browser',format:'esm',target:'chrome120',
  outfile:join(web,'app.js'),bundle:true,minify:true,metafile:true,legalComments:'linked',
  loader:{'.ttf':'file','.woff2':'file','.woff':'file'},define:{'process.env.NODE_ENV':'"production"',
    __VUE_PROD_DEVTOOLS__:'false',__VUE_OPTIONS_API__:'true',__VUE_PROD_HYDRATION_MISMATCH_DETAILS__:'false'}});
await copyFile('writer/index.html',join(web,'index.html'));
await copyFile('node_modules/@milkdown/crepe/lib/theme/frame-dark/style.css',join(web,'night.css'));
await copyFile('desktop/bridge.js',join(web,'bridge.js'));

// The KaTeX fonts have their own OFL license, separate from the MIT JavaScript.
await copyFile('desktop/licenses/katex-fonts.txt',join(stage,'licenses','KaTeX-fonts.txt'));

// These npm tarballs omit their repository's license file. Use the license
// from the gitHead of each published version.
const supplemental=new Map([
  // https://github.com/nodable/val-parsers/blob/ac48e7ea591da372be023a481875c747535812b3/LICENSE
  ['@nodable/entities@3.1.0','nodable-entities-3.1.0.txt'],
  // https://github.com/remarkjs/remark-math/blob/d5d0660b150810a535bbb07eac6cc96a4510aa24/license
  ['remark-math@6.0.0','remark-math-6.0.0.txt']
]);
const packages=new Set();
for(const path of Object.keys({...result.metafile.inputs,...word.metafile.inputs})){
  const match=path.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/);
  if(match)packages.add(match[0]);
}
const notices=[];
for(const dir of [...packages].sort()){
  const pkg=JSON.parse(await readFile(join(dir,'package.json'),'utf8'));
  notices.push(pkg.name+' '+pkg.version+' · '+pkg.license);
  const files=(await readdir(dir)).filter(file=>/^(?:licen[cs]e|notice|copying)(?:$|[.-])/i.test(file));
  if(!files.some(file=>/^(?:licen[cs]e|copying)/i.test(file))){
    const id=pkg.name+'@'+pkg.version;
    const fallback=supplemental.get(id);
    if(!fallback)throw Error('Missing bundled license for '+id);
    notices.push(await readFile(join('desktop','licenses',fallback),'utf8'));
  }
  for(const file of files)notices.push(await readFile(join(dir,file),'utf8'));
}
await writeFile(join(stage,'licenses','Editor.txt'),notices.join('\n\n'));
