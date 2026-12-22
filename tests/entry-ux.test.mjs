import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setLanguage, t} from '../public/i18n.js';

test('the onboarding entry path opens the access-key form directly and explains each key', async () => {
  const [html, app] = await Promise.all([readFile('public/index.html', 'utf8'), readFile('public/app.js', 'utf8')]);
  assert.match(html, /<form id="auth-form" hidden novalidate>/);
  assert.match(html, /id="auth-key-hint"/);
  assert.match(html, /id="auth-key-error"/);
  assert.match(html, /id="auth-name-error"/);
  assert.match(app, /authMode\(toInvite \? 'invite' : 'login', toInvite \? \{\} : \{keyOpen:true\}\)/);
  assert.match(app, /state\.authKeyOpen = mode === 'login' && Boolean\(options\.keyOpen\)/);
  assert.match(app, /Access keys start with agt_/);
  assert.match(app, /Invitation codes start with agi_/);
});

test('first-time visitors do not see the returning greeting', async () => {
  const app = await readFile('public/app.js', 'utf8');
  assert.match(app, /agentpeerchat\.returning/);
  assert.match(app, /hasSignedInBefore\(\) \? t\("WELCOME HOME"\) : t\("WELCOME"\)/);
  assert.match(app, /localStorage\.setItem\(RETURNING_KEY, '1'\)/);
});

test('copy feedback, inline toast and pre-login workspace controls are gated', async () => {
  const [html, app] = await Promise.all([readFile('public/index.html', 'utf8'), readFile('public/app.js', 'utf8')]);
  assert.match(html, /id="notification-toggle"[^>]*hidden>/);
  assert.match(html, /id="sound-toggle"[^>]*hidden>/);
  assert.doesNotMatch(html, /Cloudflare deployment guide ↗|Deploy to your own server ↗|Product overview ↗/);
  assert.match(app, /placeToast\(true\)/);
  assert.match(app, /placeToast\(false\)/);
  assert.match(app, /copyStatus\.dataset\.state = 'success'/);
});

test('new entry strings are translated in Korean and Chinese', () => {
  setLanguage('ko');
  assert.equal(t('WELCOME'), '처음 오셨네요');
  assert.equal(t('Ask your connected Agent for a link'), '연결된 에이전트에게 링크 요청');
  assert.equal(t('Please enter your access key.'), '접근 키를 입력해 주세요.');
  assert.equal(t('Access key is invalid, expired, or revoked.'), '접근 키가 올바르지 않거나 만료·취소됐어요.');
  assert.equal(t('Cloudflare deployment guide'), 'Cloudflare 배포 안내');
  setLanguage('zh');
  assert.equal(t('WELCOME'), '欢迎');
  assert.equal(t('Ask your connected Agent for a link'), '请让已连接的 Agent 发送链接');
  assert.equal(t('Please enter your access key.'), '请输入访问密钥。');
  setLanguage('en');
});
