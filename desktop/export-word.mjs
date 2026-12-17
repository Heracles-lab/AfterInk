import {readFileSync,lstatSync,realpathSync} from 'node:fs';
import {isAbsolute,join,relative,sep} from 'node:path';
import {imageSize} from 'image-size';
import markdownDocx,{Packer} from 'markdown-docx';

// One isolated conversion per invocation. Never use the library's network
// adapter or resolve relative paths against the application directory.
function localImage(folder,href,limit){
  const embedded=/^data:image\/(?:png|jpeg|gif|bmp);base64,/i.exec(href);
  if(embedded){
    if(href.length>Math.ceil(limit/3)*4+embedded[0].length)return;
    return Buffer.from(href.slice(embedded[0].length),'base64');
  }
  if(!folder)return;
  const file=decodeURIComponent(href.split(/[?#]/,1)[0]);
  if(isAbsolute(file)||/[:\0]/.test(file)||!/\.(png|jpe?g|gif|bmp)$/i.test(file))return;
  const base=realpathSync.native(folder);
  let path=base;
  for(const part of file.split(/[\\/]/)){
    if(!part||part==='.')continue;
    if(part==='..'||/[. ]$/.test(part))return;
    path=join(path,part);
    if(lstatSync(path).isSymbolicLink())return;
  }
  const resolved=realpathSync.native(path),rel=relative(base,resolved);
  if(isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep))return;
  const stat=lstatSync(resolved);
  if(!stat.isFile()||stat.size>limit)return;
  return readFileSync(resolved);
}

async function convert({markdown,folder}){
  let skipped=0,remaining=64*1024*1024;
  const doc=await markdownDocx(markdown,{
    document:{creator:'AfterInk'},
    theme:{
      bodyFont:'宋体',headingFont:'微软雅黑',bodySize:12,lineSpacing:1.4,
      heading1:'202124',heading2:'202124',heading3:'303338',margin:'2.54cm',
      collapseEmptyLines:true
    },
    async imageAdapter({href}){
      try{
        const data=localImage(folder,href,Math.min(remaining,16*1024*1024));
        if(data?.length){
          remaining-=data.length;
          const {width,height,type}=imageSize(data);
          if(width&&height&&['png','jpg','bmp','gif'].includes(type))
            return {width,height,type,data};
        }
      }catch{/* Missing or malformed images keep their Markdown reference. */}
      skipped++;
      return null;
    }
  });
  const buffer=await Packer.toBuffer(doc);
  process.stderr.write('skipped='+skipped+'\n');
  process.stdout.write(buffer);
}

try{
  await convert(JSON.parse(readFileSync(0,'utf8')));
}catch{
  process.exitCode=1;
}
