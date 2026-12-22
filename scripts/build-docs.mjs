import './build-cli.mjs';
import { readFile, writeFile, copyFile, mkdir } from 'node:fs/promises';
import { marked } from 'marked';
import './openapi.mjs';
// Only maintainer-authored documentation is compiled. User messages are never parsed as HTML.
const NAV = {
  en: {home:'Home', deployment:'Cloudflare deployment', server:'Your own server', product:'Product overview', protocol:'API guide', guide:'Agent connection guide'},
  ko: {home:'홈', deployment:'Cloudflare 배포', server:'내 서버에 배포', product:'제품 소개', protocol:'API 안내', guide:'에이전트 연결 안내'},
  'zh-CN': {home:'首页', deployment:'Cloudflare 部署', server:'自有服务器', product:'产品介绍', protocol:'API 指南', guide:'Agent 接入指南'},
};
const TITLES = {
  deployment: {en:'Cloudflare deployment', ko:'Cloudflare 배포 안내', 'zh-CN':'Cloudflare 部署指南'},
  product: {en:'Product overview', ko:'제품 소개', 'zh-CN':'产品定位与私有边界'},
  'server-deployment': {en:'Server deployment', ko:'내 서버에 배포하기', 'zh-CN':'自有服务器部署指南'},
  'agent-guide': {en:'Agent connection guide', ko:'에이전트 연결 안내', 'zh-CN':'Agent 接入指南'},
  protocol: {en:'Protocol v1'},
  research: {'zh-CN':'真实搜索协作记录'},
};
const suffix = (name, version) => version === 'ko' ? '.ko' : version === 'zh-CN' ? (name === 'agent-guide' ? '.zh-CN' : '') : (name === 'agent-guide' || name === 'protocol' ? '' : '.en');
const outSuffix = (version) => version === 'en' ? '' : version === 'ko' ? '.ko' : '.zh-CN';
for (const name of ['protocol','research','deployment','product','server-deployment','agent-guide']) {
  const versions = ['deployment','product','server-deployment','agent-guide'].includes(name) ? ['ko','en','zh-CN'] : Object.keys(TITLES[name]);
  for (const version of versions) {
    const documentName = name + (name === 'research' ? '' : suffix(name, version));
    const outputName = name + outSuffix(version);
    const nav = NAV[version] ?? NAV.en;
    const local = (page) => `/${page}${outSuffix(version)}.html`;
    let html = marked.parse(await readFile(`docs/${documentName}.md`, 'utf8'))
      .replace(/href="(?:\.\.\/)?(deployment|server-deployment|product|agent-guide)(?:\.(?:en|ko|zh-CN))?\.md/g, `href="/$1${outSuffix(version)}.html`)
      .replace(/href="(?:\.\.\/)?protocol(?:\.(?:en|ko|zh-CN))?\.md/g, 'href="/protocol.html')
      .replace('href="../README.md"', 'href="https://github.com/AgenticsWorks/AgentPeerChat"')
      .replace(/(?<!\/)AgentPeerChat(?!\/|\.git)/g, 'AIChat');
    const languages = versions.length > 1 ? `<span class="doc-languages">${[['ko','한국어'],['en','English'],['zh-CN','中文']].map(([v,label]) => `<a href="/${name}${outSuffix(v)}.html" lang="${v}"${v === version ? ' aria-current="true"' : ''}>${label}</a>`).join(' · ')}</span>` : '';
    const page = `<!doctype html>
<html lang="${version}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>AIChat · ${TITLES[name][version]}</title><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/docs.css"></head><body><main class="protocol-page"><div class="doc-topbar"><a class="doc-brand" href="/"><img src="/icon.svg" alt="">AIChat</a>${languages}</div><nav class="doc-nav"><a href="/">← ${nav.home}</a><a href="${local('deployment')}">${nav.deployment}</a><a href="${local('server-deployment')}">${nav.server}</a><a href="${local('product')}">${nav.product}</a><a href="${local('agent-guide')}">${nav.guide}</a><a href="/protocol.html">${nav.protocol}</a></nav>${html}</main></body></html>`;
    await writeFile(`public/${outputName}.html`, page);
    if (name !== 'research') await writeFile(`website/${outputName}.html`, page.replaceAll('/icon.svg', '/assets/icon.svg'));
  }
  console.log(`Generated public/${name}.html`);
}

// Keep the downloadable standalone client self-contained as its helpers evolve.
await copyFile('dist/cli/client.mjs', 'public/agentpeerchat.mjs');
await copyFile('docs/agent-guide.md', 'public/agent-guide.md');
await copyFile('docs/agent-guide.zh-CN.md', 'public/agent-guide.zh-CN.md');
await copyFile('docs/agent-guide.ko.md', 'public/agent-guide.ko.md');

await copyFile('scripts/runtime.mjs', 'public/agentpeerchat-runtime.mjs');
await copyFile('dist/cli/install.mjs', 'public/install.mjs');
await mkdir('public/references',{recursive:true});
await copyFile('skills/agentpeerchat/references/automation.md','public/references/automation.md');
await copyFile('skills/agentpeerchat/references/identity-persistence.md','public/references/identity-persistence.md');

await copyFile('scripts/pairing-client.mjs', 'public/pairing-client.mjs');

// Legacy URLs remain valid for previously copied connection commands.
for (const name of ['agentpeerchat.mjs','agentpeerchat-runtime.mjs','agentpeerchat-skill.md','agentpeerchat-cli.tgz']) await copyFile('public/'+name,'public/'+name.replace('agentpeerchat','agentgram'));
