// Builds the public self-registration page: node build-register.js <apps-script /exec url>
// Output: register/index.html (served by GitHub Pages at /spark-students/register/)
const fs = require('fs');
const B = '../build/';
const server = process.argv[2] || '';
const png = f => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
let src = fs.readFileSync('register/src.html', 'utf8');
src = src.replace('/*FONTS*/', () => fs.readFileSync(B + 'fonts.css', 'utf8'))
  .replace(/\/\*LOGO_MARK\*\//g, () => png('assets/logo_mark.png'))
  .replace(/\/\*LOGO_FULL\*\//g, () => png('assets/logo_full.png'))
  .replace(/\/\*ICON_PNG\*\//g, () => png('assets/icon512.png'))
  .replace("/*SERVER_URL*/''", () => JSON.stringify(server));
fs.writeFileSync('register/index.html', src);
console.log('register page built', server || '(no server)');
