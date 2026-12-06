import fs from 'node:fs';
const config=JSON.parse(fs.readFileSync(new URL('../../capacitor.config.json',import.meta.url),'utf8'));
const value=config.server?.url;
try{
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||
    value.includes('replace-with-your-deployed-site')||!config.server.allowNavigation.includes(url.host)){
    throw Error();
  }
}catch{
  console.error('Set server.url and server.allowNavigation in capacitor.config.json to your deployed HTTPS website.');
  process.exit(1);
}
console.log('Android app is configured for',new URL(value).origin);
