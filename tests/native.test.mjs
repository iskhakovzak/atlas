import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAppLink,isExternalHref,APP_LINK_PATHS} from '../lib/native/links.ts';
import {appleSiteAssociation,androidAssetLinks,certFingerprints} from '../lib/native/well-known.ts';
import {nativePlatform,isNative,onAppUrlOpen,onBackButton,appInfo,shareLink,openExternal,closeExternal,haptic,setStatusBarTheme,hideSplash,appleSignInNative} from '../lib/native/bridge.ts';
import {createPkceVerifier,pkceChallengeFor,rememberVerifier,takeVerifier,beginHandoff,HANDOFF_VERIFIER_KEY} from '../lib/native/pkce.ts';
import {pkceChallenge,verifyHandoffProof,isPkceValue} from '../lib/auth/core.ts';

test('handoff PKCE: the verifier is 43 base64url characters, its challenge matches the server and a stranger\'s does not',async()=>{
 const verifier=createPkceVerifier();
 assert.match(verifier,/^[A-Za-z0-9_-]{43}$/);
 assert.notEqual(createPkceVerifier(),verifier);
 const challenge=await pkceChallengeFor(verifier);
 assert.match(challenge,/^[A-Za-z0-9_-]{43}$/);
 assert.equal(challenge,await pkceChallenge(verifier));
 assert.equal(await pkceChallengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
 assert(await verifyHandoffProof({link:false,pkce:challenge},verifier));
 assert(!(await verifyHandoffProof({link:false,pkce:challenge},createPkceVerifier())));
 assert(!(await verifyHandoffProof({link:false,pkce:null},verifier)));
});

test('handoff PKCE: the verifier is kept once and taken once (memory without sessionStorage)',async()=>{
 assert.equal(typeof sessionStorage,'undefined');
 assert.equal(takeVerifier(),null);
 rememberVerifier('a'.repeat(43));
 assert.equal(takeVerifier(),'a'.repeat(43));
 assert.equal(takeVerifier(),null);
 const challenge=await beginHandoff();
 assert(isPkceValue(challenge));
 const verifier=takeVerifier();
 assert(isPkceValue(verifier));
 assert.equal(await pkceChallenge(verifier),challenge);
 assert.equal(takeVerifier(),null);
 assert.equal(HANDOFF_VERIFIER_KEY,'atlas.handoff.verifier');
});

const code='AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-';

test('parseAppLink: custom scheme with and without return_to',()=>{
 assert.deepEqual(parseAppLink(`uz.atlasmarket.app://auth?code=${code}&return_to=%2Forders%3Ftab%3Dactive`),{kind:'auth',code,returnTo:'/orders?tab=active'});
 assert.deepEqual(parseAppLink(`uz.atlasmarket.app://auth?code=${code}`),{kind:'auth',code,returnTo:null});
 assert.deepEqual(parseAppLink(`uz.atlasmarket.app:///auth?code=${code}`),{kind:'auth',code,returnTo:null});
 assert.equal(parseAppLink(`uz.atlasmarket.app://other?code=${code}`),null);
});

test('parseAppLink: the iPhone share extension opens /share with only its own fields',()=>{
 assert.deepEqual(parseAppLink('uz.atlasmarket.app://share?text=Look%20https%3A%2F%2Fwww.zara.com%2Fuz%2Fx.html%3Fv1%3D1%2B2&title=Zara&code=x&next=%2Fadmin'),{kind:'path',path:'/share?text=Look+https%3A%2F%2Fwww.zara.com%2Fuz%2Fx.html%3Fv1%3D1%2B2&title=Zara'});
 assert.deepEqual(parseAppLink('uz.atlasmarket.app://share'),{kind:'path',path:'/share'});
 assert.equal(parseAppLink(`uz.atlasmarket.app://share?text=${'a'.repeat(5000)}`),null);
 const long=parseAppLink(`uz.atlasmarket.app://share?text=${'a'.repeat(3000)}`);
 assert.equal(long.path,'/share?text='+'a'.repeat(2048));
});

test('parseAppLink: unsafe return_to collapses to the home page',()=>{
 assert.deepEqual(parseAppLink(`uz.atlasmarket.app://auth?code=${code}&return_to=https%3A%2F%2Fevil.example%2F`),{kind:'auth',code,returnTo:'/'});
 assert.deepEqual(parseAppLink(`uz.atlasmarket.app://auth?code=${code}&return_to=%2F%2Fevil.example`),{kind:'auth',code,returnTo:'/'});
 assert.deepEqual(parseAppLink(`uz.atlasmarket.app://auth?code=${code}&return_to=%2Flogin`),{kind:'auth',code,returnTo:'/'});
});

test('parseAppLink: https auth/return universal link',()=>{
 assert.deepEqual(parseAppLink(`https://atlasmarket.uz/auth/return?code=${code}&return_to=%2Fcart`),{kind:'auth',code,returnTo:'/cart'});
 assert.deepEqual(parseAppLink(`https://www.atlasmarket.uz/auth/return?code=${code}`),{kind:'auth',code,returnTo:null});
 assert.equal(parseAppLink('https://atlasmarket.uz/auth/return'),null);
});

test('parseAppLink: https path keeps search and hash',()=>{
 assert.deepEqual(parseAppLink('https://atlasmarket.uz/order-by-link?url=https%3A%2F%2Fzara.com%2Fx#top'),{kind:'path',path:'/order-by-link?url=https%3A%2F%2Fzara.com%2Fx#top'});
 assert.deepEqual(parseAppLink('https://atlasmarket.uz/'),{kind:'path',path:'/'});
 assert.deepEqual(parseAppLink('https://atlasmarket.uz/catalog'),{kind:'path',path:'/catalog'});
 assert.equal(parseAppLink('https://atlasmarket.uz/api/account'),null);
 assert.equal(parseAppLink('https://atlasmarket.uz/_next/static/x.js'),null);
});

test('parseAppLink: other hosts, schemes and garbage are null',()=>{
 assert.equal(parseAppLink('https://evil.example/auth/return?code='+code),null);
 assert.equal(parseAppLink('http://atlasmarket.uz/catalog'),null);
 assert.equal(parseAppLink('javascript:alert(1)'),null);
 assert.equal(parseAppLink('uz.atlasmarket.app://auth?code=javascript:alert(1)'),null);
 assert.equal(parseAppLink('not a url'),null);
 assert.equal(parseAppLink(''),null);
 assert.equal(parseAppLink('x'.repeat(5000)),null);
 assert.equal(parseAppLink(123),null);
});

test('parseAppLink: code shape',()=>{
 assert.equal(parseAppLink('uz.atlasmarket.app://auth?code=short'),null);
 assert.equal(parseAppLink('uz.atlasmarket.app://auth?code='+'a'.repeat(300)),null);
 assert.equal(parseAppLink('uz.atlasmarket.app://auth?code='+'a'.repeat(20)+'%20x'),null);
 assert.equal(parseAppLink('uz.atlasmarket.app://auth?code='+'a'.repeat(16))?.kind,'auth');
 assert.equal(parseAppLink('uz.atlasmarket.app://auth?code='+'a'.repeat(256))?.kind,'auth');
});

test('isExternalHref',()=>{
 assert.equal(isExternalHref('https://www.zara.com/us/en/x','atlasmarket.uz'),true);
 assert.equal(isExternalHref('https://t.me/atlas','atlasmarket.uz'),true);
 assert.equal(isExternalHref('https://atlasmarket.uz/catalog','atlasmarket.uz'),false);
 assert.equal(isExternalHref('https://ATLASMARKET.uz/catalog','atlasmarket.uz'),false);
 assert.equal(isExternalHref('mailto:x@example.com','atlasmarket.uz'),false);
 assert.equal(isExternalHref('/catalog','atlasmarket.uz'),false);
});

test('appleSiteAssociation shape',()=>{
 assert.deepEqual(appleSiteAssociation(' TEAM1234 ','uz.atlasmarket.app'),{
  applinks:{apps:[],details:[{appID:'TEAM1234.uz.atlasmarket.app',paths:['/auth/return*','/order-by-link*','/catalog*','/orders*','/app']}]},
  webcredentials:{apps:['TEAM1234.uz.atlasmarket.app']},
 });
 assert.deepEqual([...APP_LINK_PATHS],['/auth/return','/order-by-link','/catalog','/orders','/app']);
});

test('androidAssetLinks shape and fingerprint normalisation',()=>{
 const fp='ab:cd:ef:01:23:45:67:89:ab:cd:ef:01:23:45:67:89:ab:cd:ef:01:23:45:67:89:ab:cd:ef:01:23:45:67:89';
 const upper=fp.toUpperCase();
 assert.deepEqual(androidAssetLinks('uz.atlasmarket.app',fp+', '+upper+',bad'),[{relation:['delegate_permission/common.handle_all_urls'],target:{namespace:'android_app',package_name:'uz.atlasmarket.app',sha256_cert_fingerprints:[upper]}}]);
 assert.deepEqual(certFingerprints(upper.replaceAll(':','')),[upper]);
 assert.deepEqual(certFingerprints('nonsense'),[]);
 assert.deepEqual(certFingerprints([upper,'']),[upper]);
});

test('bridge is inert without a window',async()=>{
 assert.equal(typeof window,'undefined');
 assert.equal(nativePlatform(),null);
 assert.equal(isNative(),false);
 const off=onAppUrlOpen(()=>{});assert.equal(typeof off,'function');off();
 const offBack=onBackButton(()=>true);assert.equal(typeof offBack,'function');offBack();
 assert.equal(await appInfo(),null);
 assert.equal(await shareLink({title:'Atlas',url:'https://atlasmarket.uz/'}),false);
 assert.equal(await appleSignInNative({nonce:'n'}),null);
 await closeExternal();await haptic();await setStatusBarTheme('dark');await hideSplash();
 assert.equal(typeof openExternal,'function');
});

// The runtime the app injects (native-bridge.js) hands back the listener handle itself, not a promise of it;
// a .then on it broke every page in the Android app (10.10.2026). Both shapes must subscribe and unsubscribe,
// and the launch link is opened once per app process, not on every page load.
test('deep-link and back listeners work with the injected runtime and with registerPlugin',async()=>{
 for(const shape of ['handle','promise']){
  const listeners=new Map();let removed=0;
  const App={
   addListener:(event,fn)=>{listeners.set(event,fn);const handle={remove:async()=>{removed++;listeners.delete(event)}};return shape==='handle'?handle:Promise.resolve(handle)},
   getLaunchUrl:async()=>({url:'uz.atlasmarket.app://share?url=https%3A%2F%2Fwww.zara.com%2Fx'}),
   exitApp:async()=>{},
  };
  const store=new Map();const sessionStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v))};
  globalThis.window={sessionStorage,Capacitor:{getPlatform:()=>'android',isNativePlatform:()=>true,isPluginAvailable:()=>true,Plugins:{App}}};
  try{
   const urls=[];const off=onAppUrlOpen(url=>urls.push(url));const offBack=onBackButton(()=>true);
   await new Promise(r=>setTimeout(r,0));
   listeners.get('appUrlOpen')({url:'uz.atlasmarket.app://share?text=hi'});
   assert.deepEqual(urls.sort(),['uz.atlasmarket.app://share?text=hi','uz.atlasmarket.app://share?url=https%3A%2F%2Fwww.zara.com%2Fx'],shape);
   off();offBack();await new Promise(r=>setTimeout(r,0));
   assert.equal(removed,2,shape);assert.equal(listeners.size,0,shape);
   // The next page load mounts the listener again: the launch link is not opened a second time, a new link is.
   const again=[];const off2=onAppUrlOpen(url=>again.push(url));await new Promise(r=>setTimeout(r,0));
   listeners.get('appUrlOpen')({url:'https://atlasmarket.uz/share?text=next'});
   assert.deepEqual(again,['https://atlasmarket.uz/share?text=next'],shape);off2();
  }finally{delete globalThis.window}
 }
});

test('Android shell: shortcuts open site pages the app accepts, the release config stays on HTTPS, the icon is the Atlas mark',async()=>{
 const {readFileSync,existsSync}=await import('node:fs');
 const read=p=>readFileSync(new URL('../mobile/'+p,import.meta.url),'utf8');
 const res='android/app/src/main/res/';
 const shortcuts=read(res+'xml/shortcuts.xml');
 const targets=[...shortcuts.matchAll(/android:data="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(targets,['https://atlasmarket.uz/order-by-link','https://atlasmarket.uz/catalog','https://atlasmarket.uz/cart','https://atlasmarket.uz/orders']);
 for(const url of targets)assert.equal(parseAppLink(url)?.kind,'path',url);
 // Explicit target: /cart is not among the verified link paths, so the intent must name the activity.
 assert.equal(shortcuts.match(/android:targetClass="uz\.atlasmarket\.app\.MainActivity"/g)?.length,4);
 for(const dir of ['values','values-en','values-uz','values-b+uz+Cyrl']){
  const strings=read(res+dir+'/strings.xml');
  for(const id of ['link','catalog','cart','orders'])for(const len of ['short','long'])assert.match(strings,new RegExp(`name="shortcut_${id}_${len}">[^<]+<`),`${dir} shortcut_${id}_${len}`);
 }
 const manifest=read('android/app/src/main/AndroidManifest.xml');
 assert.match(manifest,/android:usesCleartextTraffic="false"/);
 assert.match(manifest,/android:name="android\.app\.shortcuts" android:resource="@xml\/shortcuts"/);
 assert.match(read('capacitor.config.ts'),/server:\{url:'https:\/\/atlasmarket\.uz',errorPath:'error\.html',cleartext:false\}/);
 const adaptive=read(res+'mipmap-anydpi-v26/ic_launcher.xml');
 for(const layer of ['background','foreground','monochrome'])assert.match(adaptive,new RegExp(`<${layer} android:drawable="@drawable/ic_launcher_${layer}" />`));
 const {WORD_PATH}=await import('../scripts/brand-mark.mjs');
 for(const name of ['ic_launcher_foreground','ic_launcher_monochrome','splash_icon'])assert(read(res+`drawable/${name}.xml`).includes(WORD_PATH),name);
 assert.match(read('android/app/src/main/res/values/styles.xml'),/name="AppTheme\.NoActionBarLaunch" parent="Theme\.SplashScreen"/);
 assert(!existsSync(new URL('../mobile/android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml',import.meta.url)));
 // Release is shrunk by R8, and the WebView JavaScript interfaces the Capacitor bridge calls survive it.
 const gradle=read('android/app/build.gradle');
 assert.match(gradle,/minifyEnabled true/);
 assert.match(gradle,/shrinkResources true/);
 assert.match(read('android/app/proguard-rules.pro'),/@android.webkit.JavascriptInterface <methods>;/);
 // Signing material never enters the repository.
 const ignored=read('android/.gitignore');
 for(const pattern of ['*.jks','*.keystore','keystore.properties'])assert(ignored.split(/\r?\n/).includes(pattern),pattern);
});

// Audit 8.12.2026: the app's offline page (server.errorPath) — Uzbek first and all four languages, «Retry» back to the
// page that failed, and an AA-contrast caption.
test('the offline page speaks the phone\'s language, retries the failed page and keeps AA contrast',async()=>{
 const {readFileSync}=await import('node:fs');
 const page=readFileSync(new URL('../mobile/www/error.html',import.meta.url),'utf8');
 assert.match(page,/<html lang="uz">/);
 assert.ok(page.indexOf('<h1 id="title" lang="uz">')<page.indexOf('lang="ru">Нет соединения'),'Uzbek before Russian without scripts');
 for(const key of ['uz','oz','ru','en'])assert.match(page,new RegExp(`\n  ${key}:\{lang:'`),key);
 assert.match(page,/Atlas билан алоқа йўқ/);
 assert.match(page,/var key=\/\^uz-cyrl\/\.test\(wanted\)\?'oz':\/\^ru\/\.test\(wanted\)\?'ru':\/\^en\/\.test\(wanted\)\?'en':'uz';/);
 assert.match(page,/if\(window\.history\.length>1\)window\.history\.back\(\);\r?\n  else window\.location\.replace\(home\);/);
 assert.doesNotMatch(page,/addEventListener\('click',function\(\)\{window\.location\.replace/);
 // The caption: 5.13:1 on white and 5.37:1 on the dark card (was 3.16:1 and 4.02:1).
 const contrast=(fg,bg)=>{const l=c=>{const v=[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255).map(x=>x<=0.03928?x/12.92:((x+0.055)/1.055)**2.4);return 0.2126*v[0]+0.7152*v[1]+0.0722*v[2]};const [a,b]=[l(fg),l(bg)].sort((x,y)=>y-x);return (a+0.05)/(b+0.05)};
 const light=/small\{[^}]*color:(#[0-9a-f]{6})/.exec(page)[1],dark=/button\{background:#2f6a52\}small\{color:(#[0-9a-f]{6})\}/.exec(page)[1];
 assert.ok(contrast(light,'#ffffff')>=4.5,light);
 assert.ok(contrast(dark,'#121a16')>=4.5,dark);
});
