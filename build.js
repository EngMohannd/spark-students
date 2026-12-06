const fs=require('fs');const {execSync}=require('child_process');
const B='../build/';
execSync(B+'node_modules/.bin/tailwindcss -c tailwind.config.js -i tw.css -o tw.out.css --minify',{stdio:'ignore'});
const server=process.argv[2]||'';
let src=fs.readFileSync('app.html','utf8');
src=src.replace('/*FONTS*/',()=>fs.readFileSync(B+'fonts.css','utf8')).replace('/*APPCSS*/',()=>fs.readFileSync('styles.css','utf8'))
 .replace('<!--TAILWIND-->',()=>'<style>'+fs.readFileSync('tw.out.css','utf8')+'</style>')
 .replace('<!--XLSX-->',()=>'<script>/* SheetJS (xlsx-js-style 1.2.0, Apache-2.0) */\n'+fs.readFileSync(B+'node_modules/xlsx-js-style/dist/xlsx.bundle.js','utf8').replace(/<\/script/gi,'<\\/script')+'\n</script>')
 .replace('<!--QRCODE-->',()=>'<script>/* qrcode-generator 1.4.4 (MIT, Kazuhiko Arase) */\n'+fs.readFileSync('vendor/qrcode.js','utf8')+'\n</script>')
 .replace('/*LOGO_MARK*/',()=>'data:image/png;base64,'+fs.readFileSync('assets/logo_mark.png').toString('base64'))
 .replace('/*LOGO_FULL*/',()=>'data:image/png;base64,'+fs.readFileSync('assets/logo_full.png').toString('base64'))
 .replace('/*ICON_PNG*/',()=>'data:image/png;base64,'+fs.readFileSync('assets/icon512.png').toString('base64'))
 .replace("/*SERVER_URL*/''",()=>JSON.stringify(server));
fs.writeFileSync('out-artifact.html',src);
const i=src.indexOf('<div id="app">');
fs.writeFileSync('out-index.html','<!DOCTYPE html>\n<html lang="ar" dir="rtl">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n'+src.slice(0,i)+'</head>\n<body>\n'+src.slice(i)+'\n</body>\n</html>\n');
console.log('built',server||'(no server)');
