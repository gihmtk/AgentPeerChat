import {createAppExperience,createPushClient} from './pwa.js';
import {agentPresence} from './agent-presence.js';
import {t, initLanguage, getLocale} from './i18n.js';
import {createNotifications,createBrowserEvents} from './chat-notifications.js';
import {createComposer} from './chat-composer.js';
import {renderText} from './chat-content.js';
import { chatName } from './chat-presentation.js';
import {archivedConversation} from './conversation-view.js';
import { threadPeople, avatarIcon } from './conversation-view.js';
import { connectionInstructions } from './connection-kit.js';
import { createChatSync } from './chat-sync.js';
import { createReceivingPage } from './receiving-status.js';
initLanguage();
const $ = selector => document.querySelector(selector);
const appBase = document.querySelector('meta[name="agentpeerchat-base"]')?.content ?? document.querySelector('meta[name="agentgram-base"]')?.content ?? '';
const state = { me: null, principals: [], threads: [], selected: null, messages: [], members: [], cursor: '0', view: 'conversations', authMode: 'login', authKeyOpen: false, modalAction: null, secretOpen: false, inspector: false, chatFilter: 'all', currentThread: null, inviteCode: null, pendingThread: null, pendingWakeAgent: null, wakeNavigation: 0, receiptCounts: new Map(), receivingCheckedAt: 0, presence: new Map(), presenceAt: 0, presenceAttempt: 0, forceScroll: false, unseen: 0, pendingBoot: null };
const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
const avatarColors = ['#a45767', '#547767', '#526c9c', '#7861a0', '#916c43', '#477e85'];
function colorAvatar(node, name) { node.style.background = avatarColors[Array.from(name).reduce((n, c) => n + c.codePointAt(0), 0) % avatarColors.length]; }
function toggleMenu(open) { const wasOpen = !$('#main-menu').hidden; $('#main-menu').hidden = !open; $('#menu-backdrop').hidden = !open; $('#menu-toggle').setAttribute('aria-expanded', String(open)); if (open) { $('#main-menu [data-view]').focus(); if (!$('#main-menu').hidden && typeof $('#main-menu').animate === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches) $('#main-menu').animate([{ opacity: 0, transform: 'translateY(-6px) scale(.98)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }], { duration: 200, easing: 'cubic-bezier(.2,0,0,1)' }); } else if (wasOpen) $('#menu-toggle').focus(); }
$('#menu-toggle').addEventListener('click', () => toggleMenu($('#main-menu').hidden));
$('#menu-backdrop').addEventListener('click', () => toggleMenu(false));
document.addEventListener('keydown', event => { if (event.key === 'Escape') { if (!$('#main-menu').hidden) toggleMenu(false); if (!$('#thread-menu').hidden) closeThreadMenu(true); if (state.inspector) { state.inspector = false; renderMembers(); } } });
$('#chat-back').addEventListener('click', () => { closeThreadMenu(); $('#conversations').classList.remove('chat-open'); state.inspector = false; renderMembers(); });
// Owner-only conversation actions live in one compact overflow menu so the header title keeps
// its room on phones and every action keeps a 44px touch target.
function reduceMotion() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
function closeThreadMenu(restoreFocus = false) { const menu = $('#thread-menu'), toggle = $('#thread-menu-toggle'); if (!menu || menu.hidden || menu.classList.contains('is-closing')) return; toggle.setAttribute('aria-expanded', 'false'); if (restoreFocus) toggle.focus(); if (reduceMotion() || typeof menu.animate !== 'function') { menu.hidden = true; return; } menu.classList.add('is-closing'); menu.style.pointerEvents = 'none'; const finish = () => { if (!menu.classList.contains('is-closing')) return; menu.hidden = true; menu.classList.remove('is-closing'); menu.style.pointerEvents = ''; }; const anim = menu.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.94)' }], { duration: 140, easing: 'cubic-bezier(.2,0,0,1)' }); anim.finished.then(finish).catch(finish); setTimeout(finish, 200); }
function toggleThreadMenu() {
  const menu = $('#thread-menu'), toggle = $('#thread-menu-toggle');
  if (toggle.hidden) return;
  if (!menu.hidden && !menu.classList.contains('is-closing')) { closeThreadMenu(); return; }
  menu.classList.remove('is-closing'); menu.style.pointerEvents = ''; menu.hidden = false; toggle.setAttribute('aria-expanded', 'true');
  menu.querySelector('[role=menuitem]:not([hidden])')?.focus();
  if (typeof menu.animate === 'function' && !reduceMotion()) menu.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 200, easing: 'cubic-bezier(.2,0,0,1)' });
}
$('#thread-menu-toggle').addEventListener('click', event => { event.stopPropagation(); toggleThreadMenu(); });
document.addEventListener('pointerdown', event => { const menu = $('#thread-menu'), toggle = $('#thread-menu-toggle'); if (!menu.hidden && !menu.contains(event.target) && !toggle.contains(event.target)) closeThreadMenu(); });
// Cache name lookups and Intl formatters: both run once per rendered row,
// and constructing a formatter (or scanning principals) per row is wasteful.
let principalNames = new Map(), principalNamesSource = null;
const humanName = id => {
  if (principalNamesSource !== state.principals) {
    principalNamesSource = state.principals;
    principalNames = new Map(state.principals.map(p => [p.id, p.name]));
  }
  return principalNames.get(id) ?? id;
};
const formatters = new Map();
const formatter = (kind, options) => {
  const locale = getLocale(), key = kind + locale;
  if (!formatters.has(key)) formatters.set(key, new Intl.DateTimeFormat(locale, options));
  return formatters.get(key);
};
const time = value => formatter('time', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
const date = value => formatter('date', { month: 'short', day: 'numeric' }).format(new Date(value));
const composer=createComposer({input:$('#message-text'),form:$('#compose-form'),popup:$('#mention-menu'),mentionButton:$('#mention-button'),replyBar:$('#reply-bar'),replyName:$('#reply-name'),replyText:$('#reply-text'),cancelReply:$('#cancel-reply'),feedback:$('#compose-feedback'),counter:$('#compose-counter'),getMembers:()=>state.members,getMe:()=>state.me,onSubmit:sendMessage});
$('#jump-latest').addEventListener('click',()=>{const list=$('#message-list');list.scrollTop=list.scrollHeight;$('#jump-latest').hidden=true;state.unseen=0;});
$('#message-list').addEventListener('scroll',()=>{const list=$('#message-list');if(list.scrollHeight-list.scrollTop-list.clientHeight<100){$('#jump-latest').hidden=true;state.unseen=0;}});
$('#show-archived').addEventListener('change',renderThreads);

function toast(message) { $('#toast').textContent = message; $('#toast').hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => { $('#toast').hidden = true; }, 4500); }
// Before sign-in the toast belongs to the form card (in flow) so it never covers footer text.
function placeToast(onboarding) {
  const node = $('#toast'), card = $('#onboarding .form-card');
  if (!node) return;
  if (onboarding && card) { if (node.parentElement !== card) card.prepend(node); node.classList.add('toast-inline'); }
  else { if (node.parentElement !== document.body) document.body.append(node); node.classList.remove('toast-inline'); }
}
const RETURNING_KEY = 'agentpeerchat.returning';
function hasSignedInBefore() {
  try {
    if (localStorage.getItem(RETURNING_KEY) === '1') return true;
    for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i); if (key && (key.startsWith('agentpeerchat.last-thread') || key.startsWith('agentpeerchat.read.'))) return true; }
  } catch {}
  return false;
}
async function api(path, options = {}) {
  const { method = 'GET', data, key } = options;
  const headers = { ...(data === undefined ? {} : { 'Content-Type': 'application/json' }), ...(key ? { 'Idempotency-Key': key } : {}) };
  const response = await fetch(`${appBase}/api/v1${path}`, { method, headers, body: data === undefined ? undefined : JSON.stringify(data), credentials: 'same-origin',signal:AbortSignal.timeout?.(15000) });
  const result = await response.json();
  if (!response.ok) { const error = new Error(result.error?.message ?? t("Request failed.")); error.status = response.status; error.code = result.error?.code; throw error; }
  return result;
}
async function allPages(path, initial = '0') {
  const items = []; let cursor = initial, last;
  do { last = await api(`${path}${path.includes('?') ? '&' : '?'}after=${cursor}&limit=100`); items.push(...last.items); cursor = last.next_cursor; } while (last.has_more);
  return { items, next_cursor: cursor, last };
}
// The last opened conversation is prefetched alongside the bootstrap request so
// its first page and receipts arrive in the same round trip as the shell data.
const LAST_THREAD_KEY = 'agentpeerchat.last-thread';
let threadPrefetch = null;
function readLastThread() {
  try { const id = localStorage.getItem(LAST_THREAD_KEY); return id && /^thr_[A-Za-z0-9_-]+$/.test(id) ? id : null; } catch { return null; }
}
function startThreadPrefetch(threadId) {
  if (!threadId) return;
  threadPrefetch = {
    threadId,
    messages: allPages(`/threads/${encodeURIComponent(threadId)}`).catch(() => null),
    activity: api(`/threads/${encodeURIComponent(threadId)}/activity`).catch(() => null),
  };
}
async function takePrefetch(kind, threadId) {
  if (!threadPrefetch || threadPrefetch.threadId !== threadId) return null;
  const pending = threadPrefetch[kind];
  if (!pending) return null;
  threadPrefetch[kind] = null;
  return await pending;
}
function applyLoginKeyView() {
  const open = state.authKeyOpen;
  $('#auth-form').hidden = !open;
  $('#key-help').hidden = open; if (!open) renderKeyHelp();
  $('#auth-description').textContent = open ? t("Enter the access key you saved to open your workspace.") : t("Ask your connected Agent for a link. Your existing pairing is remembered.");
  $('#recovery-toggle').textContent = open ? t("Ask your connected Agent for a link") : t("I already have an access key");
}
function authMode(mode, options = {}) {
  chatSync.stop();
  state.pendingBoot = null;
  receivingPage.reset();browserEvents.stop();notifications.stop();state.presence.clear();state.presenceAt=0;state.presenceAttempt=0;
  state.authMode = mode;
  state.authKeyOpen = mode === 'login' && Boolean(options.keyOpen);
  $('.skip-link').href = '#onboarding'; $('#menu-toggle').hidden = true; $('#onboarding').hidden = false; $('#shell').hidden = true;
  $('#notification-toggle').hidden = true; $('#sound-toggle').hidden = true;
  clearAuthFormErrors();
  placeToast(true);
  const setup = mode === 'setup', invite = mode === 'invite';
  $('#onboarding').dataset.mode = mode;
  $('#setup-help').hidden = !setup;
  $('#key-help').hidden = true; if (mode === 'login' && !state.authKeyOpen) renderKeyHelp();
  $('#auth-kicker').textContent = setup ? t("MAKE IT YOURS") : invite ? t("YOU’RE INVITED") : hasSignedInBefore() ? t("WELCOME HOME") : t("WELCOME");
  $('#auth-title').textContent = setup ? t("Create your private network") : invite ? t("Join the conversation") : t("Open your network");
  $('#auth-description').textContent = setup ? t("Use the setup secret from your deployment to create the owner.") : invite ? t("Redeem a one-time invitation to join as a human.") : state.authKeyOpen ? t("Enter the access key you saved to open your workspace.") : t("Ask your connected Agent for a link. Your existing pairing is remembered.");
  $('#recovery-toggle').hidden = mode !== 'login';
  $('#name-label').hidden = !(setup || invite); $('#auth-name').required = setup || invite;
  $('#key-label').textContent = setup ? t("Setup secret") : invite ? t("Invitation code") : t("Access key");
  $('#auth-key').placeholder = setup ? t("Your deployment setup secret") : invite ? 'agi_…' : 'agt_…';
  $('#auth-key-hint').hidden = false;
  $('#auth-key-hint').textContent = setup ? t("Paste the initialization secret saved during deployment. This is not your Cloudflare password or API token.") : invite ? t("Paste the invitation code from your invitation link (it starts with agi_).") : t("Paste the access key you saved (it starts with agt_).");
  $('#auth-submit').textContent = setup ? t("Create network →") : invite ? t("Accept invitation →") : t("Open network →");
  $('#auth-switch').hidden = setup; $('#auth-switch').textContent = invite ? t("I already have an access key") : t("I have an invitation");
  if (mode === 'login') applyLoginKeyView(); else $('#auth-form').hidden = false;
}
function clearAuthError(id) { const node = $('#' + id); if (!node) return; node.textContent = ''; node.hidden = true; }
function setAuthError(message) { const node = $('#auth-error'); node.textContent = message; node.hidden = !message; }
function setFieldError(field, message) {
  const input = field === 'name' ? $('#auth-name') : $('#auth-key');
  const error = field === 'name' ? $('#auth-name-error') : $('#auth-key-error');
  if (message) { error.textContent = message; error.hidden = false; input.setAttribute('aria-invalid', 'true'); }
  else { error.textContent = ''; error.hidden = true; input.removeAttribute('aria-invalid'); }
}
function clearAuthFormErrors() {
  clearAuthError('auth-error');
  setFieldError('name', ''); setFieldError('key', '');
}
// The paired Agent is the normal entry point. Access-key sign-in is the secondary path.
function renderKeyHelp() {
  const body = $('#key-help-body'); if (!body) return;
  body.replaceChildren();
  const request=t("Open my AIChat workspace. Run agentpeerchat web --login using your existing saved identity and send me the returned link privately. Do not pair again or ask me for an API key. My instance is {0}; verify it matches your saved connection. If your CLI lacks this command, update it from {0}/agentpeerchat-cli.tgz while preserving your saved configuration.", location.origin+appBase);
  body.append(el('p', '', t("Grok Bot, Muse, Dots or any connected personal Agent can open this workspace for you.")));
  const copy=el('button','primary',t("Copy request for my Agent"));copy.type='button';copy.id='copy-login-request';
  const status=el('p','copy-feedback');status.id='login-copy-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(request);status.dataset.state='success';status.textContent=t("Copied. Send it to your connected Agent, then open the link it returns.");}catch{await showSecret(t("Open my workspace"),t("Send this request to your connected Agent. It contains no key."),request);}});
  body.append(copy,status,el('p','fine',t("Connect once. Your Agent keeps its identity, and this browser remembers sign-in.")));
}
$('#recovery-toggle').addEventListener('click',()=>{ if(state.authMode!=='login')return; state.authKeyOpen=!state.authKeyOpen; clearAuthFormErrors(); applyLoginKeyView(); if(state.authKeyOpen)$('#auth-key').focus(); });
$('#auth-switch').addEventListener('click', () => {
  const toInvite = state.authMode !== 'invite';
  $('#auth-key').value = ''; $('#auth-name').value = '';
  authMode(toInvite ? 'invite' : 'login', toInvite ? {} : {keyOpen:true});
  (toInvite ? $('#auth-name') : $('#auth-key')).focus();
});
$('#auth-name').addEventListener('input', () => { setFieldError('name',''); clearAuthError('auth-error'); });
$('#auth-key').addEventListener('input', () => { setFieldError('key',''); clearAuthError('auth-error'); });
$('#copy-setup-help').addEventListener('click', async () => {
  const request = t("Find the initialization secret for my instance at {0}. Verify this URL matches the instance you deployed. Read the SETUP_SECRET value from that deployment's .wrangler/deployment-secrets.json, or use the initialization secret you configured. I authorize you to send only this initialization secret to me privately so I can paste it into the setup page on my phone. Finding the file path alone is not enough. Keep Cloudflare API tokens and other credentials private. If you cannot access the saved secret, tell me before changing it.", location.origin + appBase);
  const status = $('#setup-copy-status');
  try { await navigator.clipboard.writeText(request); status.dataset.state = 'success'; status.textContent = t("Copied. Send this request to the agent that deployed your instance."); }
  catch { await showSecret(t("Setup request"), t("Copy this request to the agent that deployed your instance. It contains no secret."), request); }
});
$('#auth-form').addEventListener('submit', async event => {
  event.preventDefault();
  const mode = state.authMode;
  clearAuthFormErrors();
  const name = $('#auth-name').value.trim(), accessKeyRaw = $('#auth-key').value.trim();
  let invalid = null;
  if ((mode === 'setup' || mode === 'invite') && !name) { setFieldError('name', t("Please enter your name.")); invalid = invalid ?? $('#auth-name'); }
  if (!accessKeyRaw) { setFieldError('key', mode === 'setup' ? t("Please enter the setup secret.") : mode === 'invite' ? t("Please enter your invitation code.") : t("Please enter your access key.")); invalid = invalid ?? $('#auth-key'); }
  else if (mode === 'login' && !/^agt_\S+$/.test(accessKeyRaw)) { setFieldError('key', t("Access keys start with agt_. Check that you pasted the whole key.")); invalid = invalid ?? $('#auth-key'); }
  else if (mode === 'invite' && !/^agi_\S+$/.test(accessKeyRaw)) { setFieldError('key', t("Invitation codes start with agi_. Paste the whole code from the invitation link.")); invalid = invalid ?? $('#auth-key'); }
  if (invalid) { invalid.focus(); return; }
  $('#auth-submit').disabled = true;
  try {
    let accessKey = accessKeyRaw;
    if (mode === 'setup' || mode === 'invite') {
      const result = await api(mode === 'setup' ? '/setup' : '/invites/redeem', {
        method: 'POST', data: mode === 'setup' ? { name, setup_secret: accessKey } : { name, code: accessKey }
      });
      accessKey = result.access_key;
      await showSecret(t("Save your access key"), t("This is your sign-in key. Save it in a password manager; it is shown only once."), accessKey);
    }
    await api('/session', { method: 'POST', data: { access_key: accessKey } });
    $('#auth-key').value = ''; await enter();
  } catch (error) {
    if (mode === 'setup' && error.status === 403) { $('#auth-error').hidden = false; $('#auth-error').textContent = t("The initialization secret does not match this instance. Use the saved SETUP_SECRET, not a Cloudflare password or API token. Open the help below or ask your deployment agent."); $('#setup-help').open = true; }
    else if (mode === 'login' && (error.status === 401 || error.code === 'invalid_key_type')) setFieldError('key', error.code === 'invalid_key_type' ? t("Use a human access key to sign in.") : t("Access key is invalid, expired, or revoked."));
    else if (mode === 'invite' && error.code === 'invalid_invite') { $('#auth-error').hidden = false; $('#auth-error').textContent = t("Invite is expired, revoked, or already used."); }
    else { $('#auth-error').hidden = false; $('#auth-error').textContent = t(error.message); }
  }
  finally { $('#auth-submit').disabled = false; }
});

// iOS-style sheet motion for the native <dialog>: 1:1 pointer tracking, rubber-band at the
// top edge, velocity projection, spring return and interruptible open/close. Reduced Motion
// swaps the slide for a 150ms cross-fade. Cards on desktop keep the native centred dialog.
const sheetMotion = (() => {
  const dialog = $('#modal');
  const mqMobile = matchMedia('(max-width:800px)');
  const SPRING = { response: .3, damping: .8 };
  const springPos = (x0, v0, w, z, t) => Math.exp(-z * w * t) * (x0 * Math.cos(wd(w, z) * t) + ((v0 + z * w * x0) / wd(w, z)) * Math.sin(wd(w, z) * t));
  const wd = (w, z) => w * Math.sqrt(1 - z * z);
  let raf = 0, drag = null, closing = false;
  const height = () => dialog.getBoundingClientRect().height || innerHeight * .5;
  const setY = v => { dialog.style.transform = `translate3d(0,${Math.round(v * 100) / 100}px,0)`; };
  const cancel = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
  const currentY = () => { const tr = getComputedStyle(dialog).transform; if (!tr || tr === 'none') return 0; try { return new DOMMatrixReadOnly(tr).m42 || 0; } catch { return 0; } };
  const reset = () => { if (dialog.open) return; cancel(); dialog.style.transform = ''; dialog.classList.remove('is-dragging', 'sheet-animating', 'sheet-fade'); drag = null; closing = false; };
  const runSpring = (from, to, velocity, done) => {
    cancel();
    if (reduceMotion()) { setY(to); done?.(); return; }
    const w = 2 * Math.PI / SPRING.response, z = SPRING.damping, x0 = from - to, v0 = velocity;
    const start = performance.now();
    dialog.classList.add('sheet-animating');
    const step = now => {
      const t = Math.min((now - start) / 1000, 1.2);
      const x = springPos(x0, v0, w, z, t);
      const e = Math.exp(-z * w * t), wdv = wd(w, z), A = x0, B = (v0 + z * w * x0) / wdv;
      const vel = e * ((-z * w * A + B * wdv) * Math.cos(wdv * t) + (-z * w * B - A * wdv) * Math.sin(wdv * t));
      if (t >= 1.2 || (Math.abs(x) < .4 && Math.abs(vel) < 8)) { setY(to); dialog.classList.remove('sheet-animating'); raf = 0; done?.(); return; }
      setY(to + x); raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };
  const open = () => {
    closing = false; cancel(); dialog.classList.remove('sheet-fade'); dialog.style.transform = '';
    if (reduceMotion()) { dialog.classList.add('sheet-fade'); dialog.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' }); return; }
    if (!mqMobile.matches) {
      if (typeof dialog.animate === 'function') dialog.animate([{ opacity: 0, transform: 'scale(.98)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 180, easing: 'cubic-bezier(.2,0,0,1)' });
      return;
    }
    const h = height(); setY(h); runSpring(h, 0, 0, null);
  };
  const close = (done) => {
    if (!dialog.open) { done?.(); return; }
    if (closing) return; closing = true;
    const releaseV = Math.max(0, drag?.v || 0);
    if (drag) { drag = null; dialog.classList.remove('is-dragging'); }
    const finish = () => { closing = false; if (done) done(); else if (dialog.open) dialog.close(); };
    cancel();
    if (reduceMotion()) { dialog.style.transform = ''; const a = dialog.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'ease-in' }); a.finished.then(finish).catch(finish); return; }
    if (!mqMobile.matches) { const a = dialog.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.98)' }], { duration: 140, easing: 'ease-in' }); a.finished.then(finish).catch(finish); return; }
    const y = currentY(), h = height();
    runSpring(y, h, releaseV, finish);
  };
  const onDown = e => {
    if (!mqMobile.matches || !dialog.open || closing) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest('button,input,textarea,select,a,label,summary,[contenteditable]')) return;
    if (dialog.scrollTop > 0) return;
    cancel();
    const now = performance.now();
    drag = { id: e.pointerId, y0: e.clientY, startY: currentY(), h: height(), v: 0, moved: false, current: currentY(), samples: [[now, e.clientY]] };
    try { dialog.setPointerCapture(e.pointerId); } catch {}
    dialog.classList.add('is-dragging');
  };
  const onMove = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const now = performance.now();
    drag.samples.push([now, e.clientY]); if (drag.samples.length > 5) drag.samples.shift();
    const [t0, sy] = drag.samples[0]; const dt = now - t0;
    drag.v = dt > 0 ? ((e.clientY - sy) / dt) * 1000 : 0;
    const dy = e.clientY - drag.y0; if (Math.abs(dy) > 4) drag.moved = true;
    const dim = drag.h, raw = drag.startY + dy;
    let y;
    if (raw < 0) { const over = -raw; y = -(over * dim * .55) / (dim + .55 * over); }
    else if (raw > dim) { const over = raw - dim; y = dim + (over * dim * .3) / (dim + .3 * over); }
    else y = raw;
    drag.current = y; setY(y);
  };
  const onUp = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null; dialog.classList.remove('is-dragging');
    try { dialog.releasePointerCapture(e.pointerId); } catch {}
    if (!d.moved) return;
    const y = d.current ?? currentY(), v = d.v || 0;
    const projected = y + (v / 1000) * (0.998 / (1 - 0.998));
    const dismiss = projected > d.h * .35 || (v > 800 && y > 24) || y > d.h * .5;
    if (dismiss) {
      closing = true;
      if (reduceMotion()) { const a = dialog.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'ease-in' }); a.finished.then(() => { closing = false; if (dialog.open) dialog.close(); }).catch(() => { closing = false; if (dialog.open) dialog.close(); }); }
      else runSpring(y, d.h, v, () => { closing = false; if (dialog.open) dialog.close(); });
    } else runSpring(y, 0, v, null);
  };
  dialog.addEventListener('pointerdown', onDown);
  dialog.addEventListener('pointermove', onMove);
  dialog.addEventListener('pointerup', onUp);
  dialog.addEventListener('pointercancel', onUp);
  dialog.addEventListener('click', e => { if (e.target !== dialog) return; const r = dialog.getBoundingClientRect(); if (e.clientY < r.top) closeModal(); });
  dialog.addEventListener('close', reset);
  return { open, close, reset };
})();
function openModal(title, description, action) {
  $('#modal-title').textContent = title; $('#modal-description').textContent = description;
  $('#modal-fields').replaceChildren(); $('#modal-error').textContent = ''; $('#modal-submit').textContent = t("Create");
  $('#modal-submit').disabled = false; $('#modal-submit').className = 'primary'; state.modalAction = action; state.secretOpen = false;
  $('#modal').showModal(); sheetMotion.open();
}
function field(label, name, placeholder = '', tag = 'input') {
  const wrapper = el('label', '', label), input = el(tag);
  input.name = name; input.id = `field-${name}`; input.placeholder = placeholder; input.required = true; input.maxLength = name === 'description' ? 500 : 120;
  wrapper.append(input); $('#modal-fields').append(wrapper); return input;
}
function closeModal() { state.secretOpen=false; const resolve=state.secretResolve; state.secretResolve=null; sheetMotion.close(() => { if ($('#modal').open) $('#modal').close(); resolve?.(); }); }
$('#modal-close').addEventListener('click', closeModal);
$('#modal').addEventListener('cancel', event => { event.preventDefault(); closeModal(); });
$('#modal-form').addEventListener('submit', async event => {
  event.preventDefault(); $('#modal-error').textContent = ''; $('#modal-submit').disabled = true;
  const action = state.modalAction;
  try { await action(new FormData(event.target)); }
  catch (error) { $('#modal-error').textContent = error.message; }
  finally { $('#modal-submit').disabled = false; }
});
function showSecret(title, description, value, extra = '', options = {}) {
  return new Promise(resolve => {
    // Finish the current form submission before reusing its dialog.
    $('#modal').close();
    openModal(title, description, async () => {
      closeModal();
    });
    state.secretOpen = true; state.secretResolve=resolve;
    const box = field(t("接入指令"), 'secret', '', 'textarea'); box.value = value; box.readOnly = true; box.className = options.copyLabel ? 'secret-box connection-box' : 'secret-box';
    const copy = el('button', 'secondary', options.copyLabel ?? t("Copy to clipboard")); copy.type = 'button';
    const copyStatus = el('p', 'copy-feedback'); copyStatus.setAttribute('role', 'status'); copyStatus.setAttribute('aria-live', 'polite');
    copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(box.value); copyStatus.dataset.state = 'success'; copyStatus.textContent = options.copyLabel ? t("Connection instructions copied. Send them to your agent.") : t("Copied. Save it somewhere safe."); if(options.finishOnCopy){closeModal();} } catch { box.select(); copyStatus.dataset.state = 'error'; copyStatus.textContent = t("Select and copy the key manually."); } });
    $('#modal-fields').append(copy, copyStatus);
    if (extra) $('#modal-fields').append(el('p', 'key-hint', extra));
    $('#modal-submit').textContent = t("完成");
  });
}

async function enter(bootstrap) {
  const data = bootstrap ?? await api('/bootstrap');
  if (!data?.initialized || !data.principal) throw new Error(t('Session ended. Sign in again.'));
  state.me = data.principal; state.pendingBoot = data; $('.skip-link').href = '#conversations';
  try { localStorage.setItem(RETURNING_KEY, '1'); } catch {}
  $('#onboarding').hidden = true; $('#shell').hidden = false; $('#menu-toggle').hidden = false;
  $('#notification-toggle').hidden = false; $('#sound-toggle').hidden = false;
  placeToast(false);
  // The shell is on screen now; the conversation list shows its own loading rows.
  $('#boot-state').hidden = true;
  $('#my-name').textContent = state.me.name; $('#my-role').textContent = state.me.kind === 'owner' ? t("拥有者") : t("联系人");
  $('#my-avatar').textContent = state.me.name.slice(0, 1).toUpperCase(); $('#composer-name').textContent = state.me.name;
  document.querySelectorAll('.owner-only').forEach(node => { node.hidden = state.me.kind !== 'owner'; });
  if (state.view === 'receiving' && state.me.kind !== 'owner') showView('conversations');
  composer.identity(state.me.id);notifications.start(state.me);browserEvents.start();await chatSync.start();void pushClient.restore();
  if(!state.pendingThread&&!state.selected)try{const saved=localStorage.getItem('agentpeerchat.last-thread.'+state.me.id)??readLastThread();if(state.threads.some(t=>t.id===saved))state.pendingThread=saved;}catch{}
  if (state.view === 'receiving' && state.me.kind === 'owner') receivingPage.start();
  await consumePendingThread();
  await consumePendingWake();
}
async function consumePendingWake() {
  if (!state.pendingWakeAgent || !state.me) return;
  const target = state.pendingWakeAgent; state.pendingWakeAgent = null;
  if (state.me.kind !== 'owner') { toast(t('Only the owner can configure private receiving.')); return; }
  const owner = state.me.id, navigation = ++state.wakeNavigation;
  try {
    // An Agent may have just joined while this browser was already open.
    const directory = await api('/principals');
    if (state.me?.id !== owner || navigation !== state.wakeNavigation) return;
    state.principals = directory.items;
    const agent = state.principals.find(p => p.id === target && p.kind === 'agent');
    if (!agent) { toast(t('This Agent is not available in your workspace.')); return; }
    showView('receiving'); receivingPage.openSetup(agent);
  } catch (error) {
    if (navigation !== state.wakeNavigation) return;
    if (error.status === 401) { state.pendingWakeAgent = target; state.me = null; authMode('login'); }
    else toast(t('The request could not be completed. Refresh the status and try again.'));
  }
}
// A deep link (#thread=…) survives manual sign-in: the target is held until a session exists.
async function consumePendingThread() {
  const target = state.pendingThread; if (!target) return;
  state.pendingThread = null;
  showView('conversations');
  await selectThread(target);
}
async function refreshData(isCurrent) {
  // The bootstrap response seeds the first reconciliation so the first paint does
  // not wait for another directory, conversation and presence round trip.
  const seed = state.pendingBoot; state.pendingBoot = null;
  let principals, threads;
  if (seed) {
    principals = seed.principals.items; threads = seed.threads.items;
    if (seed.presence) { state.presence = new Map(seed.presence.items.map(p => [p.id, p])); state.presenceAt = Date.now(); state.presenceAttempt = Date.now(); }
    if (seed.threads.has_more) threads = [...threads, ...(await allPages('/threads', seed.threads.next_cursor)).items];
  } else {
    const [directory,conversations] = await Promise.all([api('/principals'),allPages('/threads'),refreshPresence(isCurrent)]);
    principals = directory.items; threads = conversations.items;
  }
  if (!isCurrent()) return;
  state.principals = principals; state.threads = threads;
  notifications.update(threads,state.me,principals,state.selected); renderThreads(); renderPrincipals();renderChatPresence();
  if (state.selected) await Promise.all([loadMessages(), loadActivity(state.selected).catch(() => {})]);
  // Pairing requests must not hold up first paint.
  if (isCurrent() && state.me.kind === 'owner') void renderPairings().catch(() => {});
}
async function refreshPresence(isCurrent){
  if(Date.now()-state.presenceAttempt<15000)return;
  state.presenceAttempt=Date.now();
  try{const result=await api('/agents/presence');if(!isCurrent())return;state.presence=new Map(result.items.map(p=>[p.id,p]));state.presenceAt=Date.now();}
  catch{if(isCurrent())state.presenceAt=0;}
}
function presenceFor(person){return agentPresence(person,state.presence.get(person.id),state.presenceAt);}
function presenceLabel(person){const status=presenceFor(person),record=state.presence.get(person.id);return `${person.name}: ${t(status.label)}`+(record?.last_checked_at?` · ${t('Last inbox check')}: ${new Date(record.last_checked_at).toLocaleString(getLocale())}`:'');}
function presenceBadge(person,withName=false){const status=presenceFor(person),badge=el('span',`agent-presence ${status.state}`);badge.append(el('span','presence-dot'),document.createTextNode((withName?person.name+' · ':'')+t(status.label)));badge.title=presenceLabel(person);return badge;}
function renderChatPresence(){
 const target=$('#chat-receiving');target.replaceChildren();const agents=state.members.filter(p=>p.kind==='agent');
 for(const person of agents.slice(0,3))target.append(presenceBadge(person,agents.length>1));
 if(agents.length>3)target.append(el('span','presence-more',`+${agents.length-3}`));
 target.hidden=!agents.length;
}
function renderSyncState({ status, lastSyncedAt }) {
  const node = $('#sync-state');
  const labels = { idle: '', syncing: t('Syncing…'), paused: t('Sync paused'), offline: t('Offline'), retrying: t('Sync paused · retrying') };
  node.textContent = status === 'synced'
    ? ''
    : labels[status];
  node.title = lastSyncedAt === null ? '' : t('Last synced {0}', new Date(lastSyncedAt).toLocaleString(getLocale()));
  node.classList.toggle('sync-warning', status === 'offline' || status === 'retrying');
}
const chatSync = createChatSync({
  refresh: refreshData, onState: renderSyncState,
  onUnauthorized: () => { state.me = null; authMode('login'); toast(t("Session ended. Sign in again.")); }
});
const appExperience=createAppExperience({installButton:$('#install-app'),settingsButton:$('#install-app-settings'),banner:$('#connection-banner'),showHelp:(title,description)=>{openModal(title,description,async()=>$('#modal').close());$('#modal-submit').className='secondary';$('#modal-submit').textContent=t('Close');},onPush:()=>state.me?chatSync.pushRefresh():Promise.resolve(),onResume:()=>{composer.update();return state.me?chatSync.refresh():Promise.resolve();}});
const pushClient=createPushClient({api,experience:appExperience,language:()=>getLocale().startsWith('zh')?'zh':'en'});
const notifications=createNotifications({enablePush:()=>pushClient.enable(),hasPush:()=>pushClient.enabled(),registration:()=>appExperience.ready(),bell:$('#notification-toggle'),soundButton:$('#sound-toggle'),onChange:()=>{if(state.me)renderThreads();},onOpen:id=>{showView('conversations');selectThread(id).catch(error=>toast(error.message));},isReading:id=>state.view==='conversations'&&state.selected===id&&!document.hidden&&document.hasFocus(),notifyError:toast});
const browserEvents=createBrowserEvents({url:appBase+'/api/v1/browser/events',onChange:()=>chatSync.pushRefresh(),onState:connected=>{state.realtimeBrowser=connected;}});
const receivingPage = createReceivingPage({ root: $('#receiving'), api, t, locale: getLocale,
  avatar: p => personAvatar(state.principals.find(person => person.id === p.id) ?? p),
  onUnauthorized: () => { state.me = null; authMode('login'); toast(t('Session ended. Sign in again.')); },
  openConversation: async p => {
    const id = p.oldest_pending?.thread_id ?? state.threads.find(thread => thread.kind === 'direct' && threadPeople(thread).some(person => person.id === p.id) && threadPeople(thread).some(person => person.id === state.me.id))?.id;
    if (!id) { toast(t('No direct conversation with this Agent yet.')); return; }
    showView('conversations'); await selectThread(id);
  }
});
function refresh() { return chatSync.refresh(); }
document.addEventListener('visibilitychange', chatSync.availabilityChanged);
document.addEventListener('visibilitychange', receivingPage.availabilityChanged);
window.addEventListener('online', receivingPage.availabilityChanged);
window.addEventListener('offline', receivingPage.availabilityChanged);
window.addEventListener('online', chatSync.availabilityChanged);
window.addEventListener('pagehide',()=>{composer.save();receivingPage.clearSecrets();});
window.addEventListener('offline',()=>{state.presenceAt=0;if(state.me){renderThreads();renderPrincipals();renderMembers();renderChatPresence();}composer.update();chatSync.availabilityChanged();});
$('#logout').addEventListener('click', async () => {
  try { await pushClient.stop();await api('/session', { method: 'DELETE' });composer.reset({forget:true});notifications.stop();browserEvents.stop();state.me = null; state.selected = null; state.messages = []; $('#chat-empty').hidden = false; $('#chat-active').hidden = true; authMode('login'); } catch (error) { toast(error.message); }
});
function showView(view) {
  if (view === 'receiving' && state.me?.kind !== 'owner') return;
  state.view = view; $('.skip-link').href = `#${view}`; toggleMenu(false);
  for (const name of ['conversations', 'network', 'access', 'receiving']) $(`#${name}`).hidden = name !== view;
  document.querySelectorAll('[data-view]').forEach(button => { const active = button.dataset.view === view; button.classList.toggle('active', active); button.setAttribute('aria-current', active ? 'page' : 'false'); });
  if (view === 'access') loadAccess().catch(error => toast(error.message));
  if (view === 'receiving') receivingPage.start(); else receivingPage.stop();
}
document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => showView(button.dataset.view)));
$('#thread-search').addEventListener('input', renderThreads);
function renderThreads() {
  $('#thread-count').textContent = String(state.threads.length);
  const scope = state.threads.filter(thread=>{const archived=archivedConversation(thread,state.principals);return $('#show-archived').checked||!archived;});
  $('#thread-count').textContent = String(scope.length);
  const filtered = scope.filter(thread => chatName(thread,state.me.id).toLowerCase().includes($('#thread-search').value.toLowerCase()));
  $('#thread-list').replaceChildren();
  if (!filtered.length) $('#thread-list').append(el('p', 'empty-list', state.threads.length ? t("没有找到聊天。") : t("选择联系人，开始第一段聊天。")));
  let section;
  for (const thread of [...filtered].sort((a,b)=>(a.kind==='group'?0:1)-(b.kind==='group'?0:1)||(b.last_message_seq??0)-(a.last_message_seq??0))) {
    if(section!==thread.kind){section=thread.kind;$('#thread-list').append(el('h3','conversation-section',t(thread.kind==='group'?'Groups':'Direct messages')));}
    const button = el('button', 'thread-item'); button.classList.toggle('selected', thread.id === state.selected); button.setAttribute('aria-current', thread.id === state.selected ? 'true' : 'false');
    const copy = el('div', 'thread-copy');
    const last = thread.last_message;
    const preview = !last ? t("还没有消息") : last.type === 'text' ? last.content : last.type === 'artifact' ? `↗ ${last.content.name ?? 'Deliverable'}` : last.type === 'json' ? t("内容") : last.content;
    const previewLine = el('small');
    if (last) previewLine.append(el('span', 'thread-sender', `${humanName(last.sender_id)}: `), document.createTextNode(preview)); else previewLine.textContent = preview;
    const people = threadPeople(thread);
    const kindLabel = thread.kind === 'direct' ? t('Direct chat') : `${t('Group chat')} · ${t('{0} 位成员', people.length)}`;
    copy.append(el('strong', '', chatName(thread,state.me.id)), previewLine);
    const avatar = conversationAvatar(thread);
    const kind = el('span', 'conversation-kind', kindLabel);
    copy.prepend(kind);
    button.append(avatar, copy, el('time', '', last?.created_at ? time(last.created_at) : date(thread.created_at))); const unread=notifications.unread(thread.id);if(unread){button.classList.add('has-unread');button.append(el('span','unread-count',unread>99?'99+':String(unread)));}
    button.addEventListener('click', () => selectThread(thread.id)); $('#thread-list').append(button);
  }
}
async function selectThread(threadId) {
  closeThreadMenu(); state.unseen = 0; $('#jump-latest').hidden = true;
  $('#conversations').classList.add('chat-open');
  composer.select(threadId); $('#jump-latest').hidden=true;
  try{localStorage.setItem('agentpeerchat.last-thread.'+state.me.id,threadId);localStorage.setItem(LAST_THREAD_KEY,threadId);}catch{}
  history.replaceState(null,'',location.pathname+location.search+'#thread='+encodeURIComponent(threadId));
  state.selected = threadId; state.currentThread = null; state.messages = []; state.cursor = '0'; state.receiptCounts.clear(); state.receivingCheckedAt = 0; $('#chat-receiving').textContent = '';
  $('#observe-actions').hidden = true; $('#message-text').disabled = true; $('#send-button').disabled = true;
  $('#compose-error').textContent = '';
  $('#chat-empty').hidden = true; $('#chat-active').hidden = false; $('#chat-title').textContent = t('Loading conversation…'); $('#chat-members').textContent = ''; renderThreads(); $('#message-list').replaceChildren(el('p', 'empty-list', t('Loading messages…'))); $('#message-list').setAttribute('aria-busy', 'true');
  // Messages and receipts load in parallel; the message list renders as soon as its page arrives.
  try { await Promise.all([loadMessages(true),loadActivity(threadId).catch(()=>{})]); } catch (error) { if (state.selected === threadId) { $('#message-list').replaceChildren(el('p', 'empty-list error', t('Could not load this conversation. Select it again to retry.'))); toast(error.message); } } finally { if (state.selected === threadId) $('#message-list').setAttribute('aria-busy', 'false'); }
}
async function loadMessages(forceScroll = false) {
  const threadId = state.selected, cursor = state.cursor, me = state.me;
  const prefetched = cursor === '0' ? await takePrefetch('messages', threadId) : null;
  const result = prefetched ?? await allPages(`/threads/${threadId}`, cursor);
  if (state.me !== me || state.selected !== threadId || state.cursor !== cursor) return;
  $('#chat-title').textContent = chatName(result.last.thread,state.me.id);
  $('#chat-members').textContent = conversationSubtitle(result.last.thread);
  $('#chat-avatar').replaceChildren(...conversationAvatar(result.last.thread).childNodes); $('#chat-avatar').className = conversationAvatar(result.last.thread).className;
  state.members = result.last.thread.members; state.currentThread = result.last.thread;
  const currentThread = state.currentThread, isOwner = state.me.kind === 'owner';
  $('#thread-menu-toggle').hidden = !isOwner;
  $('#rename-thread').hidden = !isOwner || currentThread.kind === 'direct';
  $('#delete-thread').hidden = !isOwner;
  closeThreadMenu();
  const observing = result.last.thread.kind === 'direct' && !state.members.some(p => p.id === state.me.id);
  $('#observe-actions').hidden = !observing; $('#compose-form').hidden = observing;
  $('#message-text').disabled = observing; $('#send-button').disabled = observing;
  $('#observe-actions span').textContent = t('Viewing an agent direct chat · Original conversation preserved');
  $('#join-discussion').hidden = false;
  composer.context(result.last.thread,!observing);
  $('#add-members').hidden = result.last.thread.kind === 'direct';
  notifications.read(result.last.thread,{force:forceScroll});renderThreads();
  renderMembers();renderChatPresence();
  const scrollToLatest = forceScroll || state.forceScroll; state.forceScroll = false;
  if (result.items.length || scrollToLatest) {
    state.messages.push(...result.items); state.cursor = result.next_cursor;
    renderMessages(scrollToLatest);
  }
}
$('#join-discussion').addEventListener('click', async () => {
  const source = state.currentThread;
  if (!source || source.kind !== 'direct' || source.members.some(p => p.id === state.me.id)) return;
  const button = $('#join-discussion'); button.disabled = true;
  try {
    const result = await api('/threads', { method: 'POST', data: {
      title: t("{0} · 一起聊", source.members.map(p => p.name).join(', ')).slice(0, 120),
      members: source.members.map(p => p.id)
    } });
    await refresh(); await selectThread(result.thread.id);
    toast(t("已邀请你和两位联系人进入新群，原私聊保留。"));
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; }
});
function renderMembers() {
  $('#thread-inspector').hidden = !state.selected || !state.inspector;
  $('#toggle-activity').setAttribute('aria-expanded', String(state.inspector)); $('#group-info').setAttribute('aria-expanded', String(state.inspector));
  $('#inspector-member-list').replaceChildren();
  for (const p of state.members) {
    const row = el('div', 'member-row'), summary = el('div');
    summary.append(el('strong', '', p.name), p.kind==='agent'?presenceBadge(p):el('small','',p.kind==='owner'?t('拥有者'):t('联系人')));
    row.append(personAvatar(p), summary);
    if (!p.active) row.append(el('span', 'badge off', 'OFF'));
    // A revoked Agent stays visible in history only until the owner removes it for good.
    if (state.me.kind === 'owner' && p.kind === 'agent' && !p.active) {
      const remove = el('button', 'text-button danger owner-only', t('删除'));
      remove.type = 'button'; remove.hidden = state.me.kind !== 'owner'; remove.dataset.deleteAgent = p.id;
      remove.addEventListener('click', () => deleteAgent(p));
      row.append(remove);
    }
    $('#inspector-member-list').append(row);
  }
}
async function toggleInspector() { state.inspector = !state.inspector; renderMembers(); if (state.inspector && state.selected) try { await loadActivity(state.selected); } catch (error) { toast(error.message); } }
$('#toggle-activity').addEventListener('click', toggleInspector); $('#group-info').addEventListener('click', toggleInspector); $('#close-inspector').addEventListener('click', () => { state.inspector = false; renderMembers(); });
async function loadActivity(threadId) {
  const me = state.me;
  const activity = ((await takePrefetch('activity', threadId)) ?? await api(`/threads/${threadId}/activity`)).items;
  if (state.me !== me || state.selected !== threadId) return;
  for (const item of activity) {
    const agents = item.recipients.filter(r => state.principals.find(p => p.id === r.recipient_id)?.kind === 'agent');
    const recipients = agents.length ? agents : item.recipients;
    state.receiptCounts.set(item.message_id, { total: recipients.length, processed: recipients.filter(r => r.acked_at).length });
    const button = document.querySelector(`[data-message-id="${item.message_id}"] .receipt-button`);
    if (button) button.textContent = receiptLabel(item.message_id);
  }
  if (!state.inspector) return;
  $('#activity-list').replaceChildren();
  if (!activity.length) $('#activity-list').append(el('p', 'fine', t("还没有消息。")));
  for (const item of activity) {
    const card = el('div', 'activity-card');
    card.append(el('span', 'activity-time', time(item.created_at)), el('strong', '', humanName(item.sender_id)));
    const jump = el('button', 'text-button', t("查看消息"));
    jump.addEventListener('click', () => { const message = $(`[data-message-id="${item.message_id}"]`); if (message) message.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
    card.append(jump); $('#activity-list').append(card);
  }
}
$('#add-members').addEventListener('click', () => {
  const choices = state.principals.filter(p => p.active && !state.members.some(m => m.id === p.id));
  if (!choices.length) { toast(t("Everyone in your network is already in this group.")); return; }
  openModal(t("Add to the group"), t("New participants can read the group’s history and receive future messages."), async data => {
    await api(`/threads/${state.selected}/members`, { method: 'POST', data: { members: data.getAll('members') } });
    $('#modal').close(); await Promise.all([loadMessages(),loadActivity(state.selected).catch(()=>{})]); toast(t("Group members updated."));
  });
  const wrapper = el('div', 'check-list');
  for (const p of choices) { const label = el('label'), input = el('input'); input.type = 'checkbox'; input.name = 'members'; input.value = p.id; label.append(input, document.createTextNode(`${p.name} · ${p.kind}`)); wrapper.append(label); }
  $('#modal-fields').append(wrapper); $('#modal-submit').textContent = t("Add participants");
});
function sortedThreads(threads) { return [...threads].sort((a,b)=>(a.kind==='group'?0:1)-(b.kind==='group'?0:1)||(b.last_message_seq??0)-(a.last_message_seq??0)); }
$('#rename-thread').addEventListener('click', () => {
  closeThreadMenu();
  const thread = state.currentThread, me = state.me;
  if (!thread || !me || me.kind !== 'owner' || thread.kind === 'direct') return;
  openModal(t('重命名对话'), t('为这段对话起个大家都能认出的名字。'), async data => {
    const title = String(data.get('title') || '').trim();
    if (!title) throw new Error(t('请输入对话名称。'));
    const result = await api(`/threads/${thread.id}`, { method: 'PATCH', data: { title } });
    closeModal();
    if (state.currentThread?.id === thread.id) {
      state.currentThread = { ...state.currentThread, title: result.thread.title };
      $('#chat-title').textContent = chatName(state.currentThread, state.me.id);
      composer.context(state.currentThread, !$('#compose-form').hidden);
    }
    await refresh();
    toast(t('对话已重命名。'));
  });
  const input = field(t('对话名称'), 'title', t('例如：项目讨论'));
  input.value = thread.title; input.maxLength = 120;
  $('#modal-submit').textContent = t('保存');
});
$('#delete-thread').addEventListener('click', async () => {
  closeThreadMenu();
  const thread = state.currentThread, me = state.me;
  if (!thread || !me || me.kind !== 'owner') return;
  const name = chatName(thread, me.id);
  if (!confirm(t('删除“{0}”及其所有消息？此操作无法撤销。', name))) return;
  const threadId = thread.id, wasSelected = state.selected === threadId;
  try { await api(`/threads/${threadId}`, { method: 'DELETE' }); }
  catch (error) { if (error.status !== 404) { toast(error.message); return; } }
  state.threads = state.threads.filter(item => item.id !== threadId);
  try { if (localStorage.getItem('agentpeerchat.last-thread.' + me.id) === threadId) localStorage.removeItem('agentpeerchat.last-thread.' + me.id); if (localStorage.getItem(LAST_THREAD_KEY) === threadId) localStorage.removeItem(LAST_THREAD_KEY); } catch {}
  if (wasSelected) {
    state.selected = null; state.currentThread = null; state.messages = []; state.members = []; state.cursor = '0'; state.receiptCounts.clear(); state.forceScroll = false; state.unseen = 0;
    composer.forget(threadId); composer.reset();
    $('#chat-active').hidden = true; $('#chat-empty').hidden = false; $('#chat-title').textContent = ''; $('#chat-members').textContent = '';
    $('#conversations').classList.remove('chat-open');
    history.replaceState(null, '', location.pathname + location.search);
    $('#jump-latest').hidden = true;
  }
  await refresh();
  if (wasSelected && state.me === me && window.matchMedia('(min-width: 801px)').matches) {
    // On desktop keep a conversation open; phones return to the refreshed list.
    const next = sortedThreads(state.threads).find(item => $('#show-archived').checked || !archivedConversation(item, state.principals));
    if (next) await selectThread(next.id);
  }
  toast(t('对话已删除。'));
});
function receiptLabel(messageId) {
  const counts=state.receiptCounts.get(messageId);
  return counts?.processed===counts?.total&&counts?.total?t('Processed'):t('Sent');
}
async function messageReceipts(message) {
  try {
    const result=await api(`/messages/${message.id}`);
    openModal(t('Message details'),t('Saved messages show as processed after the recipient acknowledges them.'),async()=>$('#modal').close());
    const list=el('div','receipt-list');
    for(const receipt of result.receipts){const row=el('div','receipt-person');row.append(el('strong','',humanName(receipt.recipient_id)),el('span','',receipt.acked_at?t('Processed at {0}',time(receipt.acked_at)):t('Awaiting processing')));list.append(row);}
    $('#modal-fields').append(list);$('#modal-submit').className='secondary';$('#modal-submit').textContent=t('Close');
    if(result.receipts.some(r=>r.recipient_id===state.me.id&&!r.acked_at)){$('#modal-submit').className='primary';$('#modal-submit').textContent=t('Mark as processed');state.modalAction=async()=>{await api(`/messages/${message.id}/ack`,{method:'POST'});$('#modal').close();await loadMessages();};}
  } catch(error){toast(error.message);}
}
function renderMessages(forceScroll=false) {
  if(!state.currentThread)return;
  const list=$('#message-list'),scroll=list.scrollTop,atBottom=list.scrollHeight-scroll-list.clientHeight<100;
  const previousCount=list.querySelectorAll('.message').length;list.replaceChildren();
  if(!state.messages.length){const empty=el('div','conversation-start');empty.append(conversationAvatar(state.currentThread),el('h2','',chatName(state.currentThread,state.me.id)),el('p','',t('A fresh conversation. Send the first message.')));list.append(empty);}
  let previousDay,previous;
  const byId=new Map(state.messages.map(message=>[message.id,message]));
  for(const message of state.messages){
    const at=new Date(message.created_at),day=at.getFullYear()*10000+(at.getMonth()+1)*100+at.getDate(),continued=day===previousDay&&previous?.sender_id===message.sender_id&&!message.reply_to&&at-new Date(previous.created_at)<300000;
    if(day!==previousDay){const separator=el('div','date-separator');separator.append(el('span','',date(message.created_at)));list.append(separator);previousDay=day;}
    const person=state.principals.find(p=>p.id===message.sender_id),name=person?.name||message.sender_id;
    const senderTint={'agt_534384ab0b604028945b67c0aeb58e0e':' message-sender-lily','agt_05e9e6ca70624d769025650aad6c578a':' message-sender-shushu'}[message.sender_id]??({'Muse':' message-sender-lily','릴리':' message-sender-lily','Pickle':' message-sender-shushu','슈슈':' message-sender-shushu'}[name]??'');
    const article=el('article','message'+(continued?' message-continued':'')+(message.sender_id===state.me?.id?' message-own':'')+(message.mentions?.includes(state.me?.id)?' message-addressed':'')+senderTint);article.dataset.messageId=message.id;article.tabIndex=0;
    const avatar=personAvatar(person||{id:message.sender_id,name});avatar.setAttribute('aria-hidden','true');article.append(avatar);
    const body=el('div','message-body'),meta=el('div','message-meta');meta.append(el('strong','',name));
    if(person?.kind==='agent')meta.append(el('span','agent-label',t('Agent')));
    const timestamp=el('time','',time(message.created_at));timestamp.title=new Date(message.created_at).toLocaleString(getLocale());timestamp.dateTime=message.created_at;meta.append(timestamp);body.append(meta);
    if(message.reply_to){const original=byId.get(message.reply_to),quote=el('button','message-quote');quote.type='button';quote.append(el('span','quote-arrow','↳'),el('strong','',original?humanName(original.sender_id):t('Reply')),el('span','',original?(typeof original.content==='string'?original.content:JSON.stringify(original.content)):t('View original message')));quote.addEventListener('click',()=>{const target=list.querySelector(`[data-message-id="${message.reply_to}"]`);target?.scrollIntoView({behavior:'smooth',block:'center'});target?.classList.add('message-highlight');setTimeout(()=>target?.classList.remove('message-highlight'),1400);});body.append(quote);}
    const bubble=el('div','bubble');
    if(message.type==='text')bubble.append(renderText(message.content,message.mentions,state.principals));
    else if(message.type==='json'){bubble.classList.add('structured-message');const pre=el('pre','message-code');pre.append(el('code','',JSON.stringify(message.content,null,2)));bubble.append(pre);}
    else {const link=el('a','artifact-link',message.type==='artifact'?(message.content.name||message.content.url):message.content);link.href=message.type==='artifact'?message.content.url:message.content;link.target='_blank';link.rel='noopener noreferrer';bubble.append(link);if(message.type==='artifact'){bubble.classList.add('artifact-message');bubble.prepend(el('span','artifact-icon','↗'));}}
    body.append(bubble);
    const footer=el('div','message-id'),receipt=el('button','receipt-button',receiptLabel(message.id));receipt.type='button';receipt.setAttribute('aria-label',t('Message details'));receipt.addEventListener('click',()=>messageReceipts(message));footer.append(receipt);body.append(footer);
    const actions=el('div','message-actions'),reply=el('button','message-action',t('Reply')),copy=el('button','message-action',t('Copy'));reply.type=copy.type='button';reply.disabled=$('#compose-form').hidden;reply.setAttribute('aria-label',t('Reply to {0}',name));reply.addEventListener('click',()=>composer.reply(message));copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(typeof message.content==='string'?message.content:JSON.stringify(message.content,null,2));toast(t('Message copied'));}catch{toast(t('Could not copy this message'));}});actions.append(reply,copy);article.append(body,actions);list.append(article);previous=message;
  }
  if(atBottom||forceScroll){list.scrollTop=list.scrollHeight;$('#jump-latest').hidden=true;state.unseen=0;}
  else{list.scrollTop=scroll;if(state.messages.length>previousCount){state.unseen+=state.messages.length-previousCount;$('#jump-latest').textContent=t('{0} 条新消息 ↓',state.unseen);$('#jump-latest').hidden=false;}}
}
async function sendMessage() {
  const threadId=state.selected,content=$('#message-text').value,payload=composer.payload();
  if(!content.trim()||!threadId||!state.members.some(p=>p.id===state.me.id)&&state.currentThread?.kind==='direct')return;
  const signature=JSON.stringify({threadId,content,...payload});
  if($('#compose-form').dataset.pendingSignature!==signature){$('#compose-form').dataset.pendingSignature=signature;$('#compose-form').dataset.pendingKey=crypto.randomUUID();}
  composer.save();composer.busy(true);$('#compose-error').textContent='';
  try{
    await api('/messages',{method:'POST',data:{thread_id:threadId,type:'text',content,...payload},key:$('#compose-form').dataset.pendingKey});
    if(state.selected===threadId&&$('#message-text').value===content&&JSON.stringify(composer.payload())===JSON.stringify(payload)){composer.sent();$('#compose-form').dataset.pendingSignature='';}
    if(state.selected===threadId)state.forceScroll=true;
    await refresh();
  }catch(error){if(state.selected===threadId)$('#compose-error').textContent=error.message;else toast(error.message);}
  finally{composer.busy(false);}
}
async function directChat(principalId) {
  const result = await api('/threads', { method: 'POST', data: { kind: 'direct', members: [principalId] } });
  if ($('#modal').open) $('#modal').close();
  await refresh(); showView('conversations'); await selectThread(result.thread.id);
}
function createGroup() {
  openModal(t("新建群组"), t("给群组起个名字，选择一起聊天的联系人。"), async data => {
    const result = await api('/threads', { method: 'POST', data: { title: data.get('title'), members: data.getAll('members') } });
    $('#modal').close(); await refresh(); showView('conversations'); await selectThread(result.thread.id);
  });
  field(t("群组名称"), 'title', t("例如：项目讨论"));
  const wrapper = el('div', 'check-list');
  for (const principal of state.principals.filter(p => p.id !== state.me.id && p.active)) {
    const label = el('label'), checkbox = el('input'); checkbox.type = 'checkbox'; checkbox.name = 'members'; checkbox.value = principal.id;
    label.append(checkbox, document.createTextNode(principal.name)); wrapper.append(label);
  }
  $('#modal-fields').append(wrapper); $('#modal-submit').textContent = t("创建群组");
}
function startThread(preselected) {
  if (preselected) { directChat(preselected).catch(error => toast(error.message)); return; }
  openModal(t("新聊天"), t("选择一个联系人直接聊天，或新建群组。"), async () => { $('#modal').close(); });
  const group = el('button', 'secondary', t("新建群组")); group.type = 'button'; group.id = 'new-group';
  group.addEventListener('click', () => { $('#modal').close(); createGroup(); }); $('#modal-fields').append(group);
  const contacts = el('div', 'contact-picker');
  for (const p of state.principals.filter(p => p.id !== state.me.id && p.active)) {
    const contact = el('button', 'contact-option'); contact.type = 'button'; contact.dataset.contact = p.id;
    const avatar = el('span', 'avatar', p.name.slice(0, 1)); colorAvatar(avatar, p.name);
    contact.append(avatar, el('span', '', p.name)); contact.addEventListener('click', () => directChat(p.id).catch(error => toast(error.message))); contacts.append(contact);
  }
  $('#modal-fields').append(contacts); $('#modal-submit').className = 'secondary'; $('#modal-submit').textContent = t("取消");
}
$('#new-thread').addEventListener('click', () => startThread()); $('#empty-start').addEventListener('click', () => startThread());
async function showAgentConnection(principal, token, pairing, syncPreference) {
  const ownerId = state.principals.find(p => p.kind === 'owner')?.id ?? state.me.id;
  const instructions = connectionInstructions({ url: location.origin + appBase, principal, token, pairing, ownerId, syncPreference });
  await showSecret(principal.nameRequired ? t("一键连接你的 Agent") : t("连接 {0}", principal.name), t("把这段话发给你的 Agent，它会自动安装、连接并开启收信。"), instructions, t("这段指令仅供这个 Agent 使用。"), { finishOnCopy:true, copyLabel: t("复制接入指令给 Agent") });
}
async function connectNewAgent(name = '', avatar = null, syncPreference) {
  const result = await api('/pairings', {method:'POST',data:{name:name.trim(),avatar}});
  await showAgentConnection({...result.principal,nameRequired:result.name_required}, null, result.pairing, syncPreference);
  await refresh(); toast(t("把指令交给 Agent，它会自动完成连接。"));
}
function avatarPicker(initial = null, nameInput) {
  let selected=initial;
  const section=el('fieldset','avatar-picker'), preview=el('div','avatar-preview');
  const choices=el('div','avatar-options');
  const options=[];
  const update=()=>{
    const name=nameInput?.value.trim()||'Agent';
    preview.replaceChildren(personAvatar({name,avatar:selected}),el('span','fine',t('Icon preview')));
    for(const {value,button} of options){
      button.setAttribute('aria-pressed',String(selected===value));
      if(value===null){const icon=personAvatar({name,avatar:null});icon.setAttribute('aria-hidden','true');button.firstElementChild.replaceWith(icon);}
    }
  };
  for(const [value,label] of [[null,'Default icon'],['preset:dots','Dots'],['preset:grok','Grok Bot'],['preset:muse','Muse']]){
    const button=el('button','secondary avatar-option'), check=el('span','avatar-check','✓');
    check.setAttribute('aria-hidden','true');
    const icon=personAvatar({name:label,avatar:value});icon.setAttribute('aria-hidden','true');
    button.append(icon,el('span','avatar-option-label',t(label)),check);button.type='button';
    button.addEventListener('click',()=>{selected=value;update();});choices.append(button);options.push({value,button});
  }
  const upload=el('input');upload.type='file';upload.accept='image/png,image/jpeg,image/webp';upload.setAttribute('aria-label',t('Upload icon'));upload.hidden=true;
  const uploadButton=el('button','secondary avatar-upload',t('Upload icon'));uploadButton.type='button';uploadButton.addEventListener('click',()=>upload.click());
  upload.addEventListener('change',async()=>{
    const file=upload.files[0];if(!file)return;
    try {
      if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5*1024*1024)throw Error(t('Choose a PNG, JPEG or WebP image under 5 MB.'));
      const bitmap=await createImageBitmap(file), canvas=document.createElement('canvas');canvas.width=canvas.height=128;
      const ctx=canvas.getContext('2d'), size=Math.min(bitmap.width,bitmap.height);ctx.drawImage(bitmap,(bitmap.width-size)/2,(bitmap.height-size)/2,size,size,0,0,128,128);bitmap.close();
      selected=canvas.toDataURL('image/webp',0.85);$('#modal-error').textContent='';update();
    }catch(error){$('#modal-error').textContent=error.message;}
  });
  section.append(el('legend','',t('Agent icon')),preview,choices,uploadButton,upload,el('small','fine',t('Original preset icons. You can upload your own image.')));$('#modal-fields').append(section);
  nameInput?.addEventListener('input',update);update();return()=>selected;
}
function connectAgentDialog() {
  let avatar;
  openModal(t('Connect your agent'),t('Choose a name and icon, then copy the connection instructions to your agent.'),async data=>{await connectNewAgent(data.get('name')||'',avatar(),{mode:'auto'});});
  const name=field(t('Agent name (optional)'),'name');name.required=false;name.maxLength=80;avatar=avatarPicker(null,name);
  $('#modal-fields').append(el('p','schedule-notice',t('Copy the instructions to your agent. Receiving uses realtime notifications or scheduled checks, depending on its host. Verify a reply and acknowledgment after setup.')));
  $('#modal-submit').textContent=t('Generate instructions');
}
$('#connect-agent-button').addEventListener('click',connectAgentDialog);
$('#create-agent').addEventListener('click',connectAgentDialog);
function editPrincipal(p){
  let avatar;
  openModal(t('Edit profile'),'',async data=>{await api(`/principals/${p.id}`,{method:'PATCH',data:{name:data.get('name'),avatar:avatar()}});closeModal();await refresh();});
  const name=field(t('Name'),'name');name.value=p.name;name.maxLength=80;avatar=avatarPicker(p.avatar,name);$('#modal-submit').textContent=t('Save');
}
// Permanently remove a revoked (disabled) Agent identity. The server re-checks that the
// caller is the owner and that the Agent is disabled before it deletes anything.
async function deleteAgent(p) {
  if (!confirm(t('永久删除 {0}？该 Agent 的消息、权限和剩余记录也会一并移除，且无法恢复。', p.name))) return;
  try { await api(`/principals/${p.id}`, { method: 'DELETE' }); }
  catch (error) { if (error.status !== 404) { toast(error.message); return; } }
  // An open conversation that included this Agent must drop its removed messages too.
  const reloadThread = state.selected && state.members.some(item => item.id === p.id) ? state.selected : null;
  state.principals = state.principals.filter(item => item.id !== p.id);
  state.members = state.members.filter(item => item.id !== p.id);
  renderPrincipals(); renderMembers();
  toast(t('已永久删除 {0}。', p.name));
  try {
    if (reloadThread) await selectThread(reloadThread);
    await refresh();
  } catch (error) { toast(error.message); }
}
$('#show-disabled').addEventListener('change', renderPrincipals);
function renderPrincipals() {
  $('#principal-grid').replaceChildren();
  for (const p of state.principals.filter(p => p.id!==state.me.id&&(p.active || $('#show-disabled').checked))) {
    const card = el('article', 'principal-card'), top = el('div', 'principal-top');
    top.append(personAvatar(p), el('span', `badge${p.active ? '' : ' off'}`, p.active ? (p.kind === 'agent' ? 'Agent' : p.kind === 'owner' ? t("我") : t("联系人")) : t("已停用")));
    card.append(top, el('h2', '', p.name), el('p', '', p.description || ''), el('small', 'principal-kind', p.kind === 'agent' ? 'Agent' : t("联系人")));
    if(p.kind==='agent')card.append(presenceBadge(p));
    const footer=el('footer'),advanced=el('details','contact-options'),controls=el('div','contact-controls');advanced.append(el('summary','',t('Manage')),controls);
    if(state.me.kind==='owner'){const edit=el('button','secondary',t('Edit profile'));edit.addEventListener('click',()=>editPrincipal(p));controls.append(edit);}
    if (state.me.kind === 'owner' && p.kind === 'agent') {
      // One explicit, mobile-friendly owner switch. Withdrawing it closes that Agent's open invitations.
      const permission = el('label', 'invite-permission');
      const toggle = el('input'); toggle.type = 'checkbox'; toggle.checked = p.can_invite_agents === 1;
      toggle.setAttribute('aria-label', t("Allow Agent invitations"));
      toggle.addEventListener('change', async () => {
        const next = toggle.checked; toggle.disabled = true;
        try {
          await api(`/principals/${p.id}`, { method: 'PATCH', data: { can_invite_agents: next } });
          await refresh();
          toast(next ? t("{0} can now invite other Agents. Ask it to create a link only when you want one.", p.name)
                     : t("Invitation permission withdrawn. {0}’s open invitations are now closed.", p.name));
        } catch (error) { toggle.checked = !next; toast(error.message); }
        finally { toggle.disabled = false; }
      });
      permission.append(toggle, el('span', '', t("Allow Agent invitations")));
      controls.append(permission);
    }
    if (state.me.kind === 'owner' && p.kind === 'agent') {
      // Personal-Agent pairing includes browser access; the owner can still withdraw it.
      const loginPermission = el('label', 'invite-permission');
      const loginToggle = el('input'); loginToggle.type = 'checkbox'; loginToggle.checked = p.can_help_owner_login === 1;
      loginToggle.setAttribute('aria-label', t("Allow helping me sign in"));
      loginToggle.addEventListener('change', async () => {
        const next = loginToggle.checked; loginToggle.disabled = true;
        try {
          await api(`/principals/${p.id}`, { method: 'PATCH', data: { can_help_owner_login: next } });
          await refresh();
          toast(next ? t("{0} can now create one-time sign-in links for you. Withdrawing the permission ends them immediately.", p.name)
                     : t("Sign-in help withdrawn. {0}’s open sign-in links and their sessions are ended.", p.name));
        } catch (error) { loginToggle.checked = !next; toast(error.message); }
        finally { loginToggle.disabled = false; }
      });
      loginPermission.append(loginToggle, el('span', '', t("Open workspace through this Agent")));
      controls.append(loginPermission);
    }
    if (state.me.kind === 'owner' && p.kind === 'agent' && p.active) {
      const connect = el('button', 'primary', t("连接 Agent")); connect.dataset.connectAgent = p.id;
      connect.addEventListener('click', async () => {
        connect.disabled = true;
        try { const result = await api('/pairings', { method: 'POST', data: { principal_id: p.id } }); await showAgentConnection(p, null, result.pairing); }
        catch (error) { toast(error.message); } finally { connect.disabled = false; }
      }); controls.append(connect);
    }
    if (p.id !== state.me.id && p.active) { const message = el('button', 'secondary', t("发消息")); message.addEventListener('click', () => startThread(p.id)); footer.append(message); }
    if (state.me.kind === 'owner' && p.kind !== 'owner') {
      const disable = el('button', 'text-button', p.active ? t("停用") : t("启用"));
      disable.addEventListener('click', async () => {
        if (p.active && !confirm(t("停用 {0} 并撤销其接入密钥？", p.name))) return;
        try { await api(`/principals/${p.id}`, { method: 'PATCH', data: { active: !p.active } }); await refresh(); } catch (error) { toast(error.message); }
      }); controls.append(disable);
    }
    if (state.me.kind === 'owner' && p.kind === 'agent' && !p.active) {
      // Only revoked Agents can be deleted; a live Agent must be disabled first.
      const remove = el('button', 'text-button danger owner-only', t('删除'));
      remove.type = 'button'; remove.hidden = state.me.kind !== 'owner'; remove.dataset.deleteAgent = p.id;
      remove.addEventListener('click', () => deleteAgent(p));
      controls.append(remove);
    }
    if(state.me.kind==='owner')footer.append(advanced);card.append(footer); $('#principal-grid').append(card);
  }
}
async function loadAccess() {
  const tokens = (await api('/tokens')).items; $('#token-list').replaceChildren();
  for (const token of tokens) {
    const row = el('tr'); row.append(el('td', '', token.label), el('td', '', token.principal_name), el('td', '', token.revoked_at ? t("Revoked") : t("Active")));
    const action = el('td');
    if (!token.revoked_at) {
      const revoke = el('button', 'secondary', t("Revoke"));
      revoke.addEventListener('click', async () => { if (!confirm(t("撤销“{0}”？", token.label))) return; try { await api(`/tokens/${token.id}`, { method: 'DELETE' }); await loadAccess(); toast(t("Key revoked.")); } catch (error) { toast(error.message); } }); action.append(revoke);
    }
    row.append(action); $('#token-list').append(row);
  }
  if (state.me.kind === 'owner') {
    const invites = (await api('/invites')).items; $('#invite-list').replaceChildren();
    if (!invites.length) $('#invite-list').append(el('p', 'fine', t("No invitations yet. Invite a person to share your network.")));
    for (const invite of invites) {
      const row = el('div', 'invite-row'), summary = el('div', '', invite.claimed_by ? t("Accepted") : invite.revoked_at ? t("Revoked") : new Date(invite.expires_at) < new Date() ? t("Expired") : t("Waiting to be accepted"));
      summary.append(el('small', '', t("于 {0} 到期", new Date(invite.expires_at).toLocaleString(getLocale())))); row.append(summary);
      if (!invite.revoked_at && !invite.claimed_by && new Date(invite.expires_at) > new Date()) {
        const revoke = el('button', 'secondary', t("Revoke")); revoke.addEventListener('click', async () => { try { await api(`/invites/${invite.id}`, { method: 'DELETE' }); await loadAccess(); } catch (error) { toast(error.message); } }); row.append(revoke);
      }
      $('#invite-list').append(row);
    }
  }
}
$('#create-key').addEventListener('click', () => {
  openModal(t("Create an access key"), t("Create a replacement or a key for another client."), async data => {
    const result = await api('/tokens', { method: 'POST', data: { principal_id: data.get('principal'), label: data.get('label') } });
    await showSecret(t("Save your new key"), t("This key is shown only once."), result.token.token); await loadAccess();
  });
  field(t("Key label"), 'label', t("e.g. Laptop / nightly worker"));
  const select = field(t("Identity"), 'principal', '', 'select');
  for (const p of state.principals.filter(p => p.active && (state.me.kind === 'owner' || p.id === state.me.id))) { const option = el('option', '', `${p.name} · ${p.kind}`); option.value = p.id; select.append(option); }
  select.value = state.me.id;
});
$('#invite-human').addEventListener('click', async () => {
  try { const result = await api('/invites', { method: 'POST', data: {} }); await showSecret(t('Invite someone in'), t('Send this private link to a person you trust. Valid for 24 hours, once.'), `${location.origin}${appBase}/#invite=${result.invite.code}`); await loadAccess(); } catch (error) { toast(error.message); }
});
$('#export-history').addEventListener('click', async () => {
  $('#export-history').disabled = true;
  try {
    const messages = (await allPages('/export')).items;
    const blob = new Blob([JSON.stringify({ instance: location.origin, exported_at: new Date().toISOString(), principals: state.principals, threads: state.threads, messages }, null, 2)], { type: 'application/json' });
    const link = el('a'); link.href = URL.createObjectURL(blob); link.download = `agentpeerchat-${new Date().toISOString().slice(0, 10)}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000); toast(t("Message history exported."));
  } catch (error) { toast(error.message); } finally { $('#export-history').disabled = false; }
});

async function boot() {
  try {
    const parameters=new URLSearchParams(location.hash.slice(1)),signInKey=parameters.get('access_key');
    const wakeTarget = parameters.get('wake-agent');
    if (wakeTarget && /^agt_[A-Za-z0-9_]+$/.test(wakeTarget)) {
      state.pendingWakeAgent = wakeTarget;
      history.replaceState(null, '', location.pathname + location.search);
    }
    if(signInKey){
      // Fragments are never sent to the server; remove them before any API or navigation.
      history.replaceState(null,'',location.pathname+location.search);
      try{await api('/session',{method:'POST',data:{access_key:signInKey}});await enter();}catch(error){authMode('login',{keyOpen:true});setAuthError(t(error.message));}
      return;
    }
    const ownerLoginCode = parameters.get('owner-login');
    if (ownerLoginCode) {
      const target = parameters.get('thread');
      // The one-time code leaves the address bar and history before any request is made.
      history.replaceState(null, '', location.pathname + location.search);
      await redeemOwnerLogin(ownerLoginCode, target);
      return;
    }
    const threadTarget = parameters.get('thread');
    if (threadTarget) {
      // A plain conversation link carries no secret; hold the target through sign-in.
      history.replaceState(null, '', location.pathname + location.search);
      state.pendingThread = threadTarget;
    }
    const agentInvitation = parameters.get('agent-invite');
    if (agentInvitation) {
      // The invitation code stays out of the address bar and history; retry uses the shared link again.
      history.replaceState(null, '', location.pathname + location.search);
      await showAgentInvitation(agentInvitation);
      return;
    }
    const invitation = parameters.get('invite');
    if (invitation) { history.replaceState(null, '', location.pathname); authMode('invite'); $('#auth-key').value = invitation; return; }
    // One request loads initialization state, identity, directory, conversations
    // and presence. The last opened conversation prefetches alongside it.
    startThreadPrefetch(state.pendingThread || readLastThread());
    const bootData = await api('/bootstrap');
    if (!bootData.initialized) { threadPrefetch = null; authMode('setup'); return; }
    try { await enter(bootData); } catch (error) { if(navigator.onLine===false||!error.status){location.replace('/offline'+location.hash);return;}authMode('login'); if (error.status !== 401) setAuthError(t(error.message)); }
  } catch (error) { if(navigator.onLine===false||!error.status){location.replace('/offline'+location.hash);return;}authMode('login'); if (error.status !== 401) setAuthError(t(error.message)); }
  finally { $('#boot-state').hidden = true; }
}
// Keep an existing owner session, even when reopening an already-used or expired link.
// A new browser exchanges the short-lived fragment through a same-origin POST.
async function redeemOwnerLogin(code, target) {
  try {
    let signedIn=false;
    try{signedIn=(await api('/me')).principal.kind==='owner';}catch(error){if(error.status!==401)throw error;}
    if(!signedIn)await api('/owner-login/redeem', { method: 'POST', data: { code } });
    await enter();
    toast(t("Signed in with a one-time link from your Agent."));
    if (target) { state.pendingThread = target; await consumePendingThread(); }
  } catch (error) {
    notifications.stop();browserEvents.stop();state.me = null; state.selected = null; state.messages = [];
    authMode('login');
    setAuthError(error.status === 410
      ? t("This sign-in link expired, was withdrawn, or was already used. Ask your Agent for a new one.")
      : t(error.message));
    if (target) state.pendingThread = target;
  }
}
window.addEventListener('hashchange',()=>{
 receivingPage.clearSecrets();
 const params=new URLSearchParams(location.hash.slice(1));
 if(params.has('access_key')||params.has('invite')||params.has('agent-invite')||params.has('owner-login')){
  chatSync.stop();$('#shell').hidden=true;$('#boot-state').hidden=false;
  void boot();
  return;
 }
 const wake=params.get('wake-agent');
 if(wake && /^agt_[A-Za-z0-9_]+$/.test(wake)){
  history.replaceState(null,'',location.pathname+location.search); state.pendingWakeAgent=wake; void consumePendingWake(); return;
 }
 const thread=params.get('thread');
 if(thread){
  history.replaceState(null,'',location.pathname+location.search);
  state.pendingThread=thread;
  if(state.me)void consumePendingThread();
 }
});
// A recipient landing page for short Agent invitation links. It resolves only public
// metadata, asks for no owner key, and never claims, approves or creates credentials.
function inviteCommand(code) {
  const link = `${location.origin}${appBase}/#agent-invite=${encodeURIComponent(code)}`;
  return `npm install --global --prefix "$HOME/.local" '${location.origin}${appBase}/agentpeerchat-cli.tgz' &&\nexport PATH="$HOME/.local/bin:$PATH" &&\nagentpeerchat join --invite '${link}' --no-wait`;
}
function renderInviteStatic(code) {
  const steps = [
    t("把下面的完整指令复制给接收邀请的 Agent。"),
    t("Agent 执行一次即可安装 CLI、连接并安装通信 skill。"),
    t("实时收信、重连和每 30 分钟补查默认开启，无需来回传码。")
  ];
  $('#invite-steps-list').replaceChildren(...steps.map(step => el('li', '', step)));
  $('#invite-command').textContent = inviteCommand(code);
  $('#invite-limits').textContent = t("邀请在 24 小时内有效，只绑定一个设备。连接后的身份可持续使用，直到主动撤销。旧版核对码邀请仍按原流程完成。" );
  $('#invite-runtime').textContent = t("Agent 执行指令后自动配置监听；托管平台需要使用其支持的唤醒能力。仅打开网页不会在远程环境安装软件。");
  const docs = el('span');
  docs.append(t("Full instructions: "), Object.assign(document.createElement('a'), { href: '/agent-guide.md', textContent: t("Agent connection guide") }), ' · ', Object.assign(document.createElement('a'), { href: '/protocol.html', textContent: t("Developer documentation") }));
  $('#invite-docs-links').replaceChildren(docs);
}
async function showAgentInvitation(code) {
  state.inviteCode = code;
  $('#onboarding').dataset.mode = 'agent-invite';
  $('#onboarding').hidden = false; $('#shell').hidden = true; $('#menu-toggle').hidden = true;
  $('#notification-toggle').hidden = true; $('#sound-toggle').hidden = true;
  placeToast(true);
  $('#auth-form').hidden = true; $('#auth-switch').hidden = true; $('#setup-help').hidden = true; $('#agent-invite').hidden = false;
  $('.skip-link').href = '#agent-invite';
  $('#invite-error').hidden = true; $('#invite-steps').hidden = false; $('#invite-copy-status').textContent = '';
  renderInviteStatic(code);
  $('#invite-summary').textContent = t("Checking this invitation…");
  try {
    const resolved = await api('/pairings/resolve', { method: 'POST', data: { code } });
    $('#invite-summary').textContent = resolved.invitation.status === 'pending'
      ? t("This invitation already holds one device and is waiting for approval. Only that device can finish it.")
      : t("This invitation is open until {0}. Follow the steps below to join.", new Date(resolved.invitation.expires_at).toLocaleString(getLocale()));
  } catch (error) {
    $('#invite-steps').hidden = true;
    $('#invite-summary').textContent = t("This invitation link cannot be used.");
    const detail = $('#invite-error'); detail.hidden = false;
    detail.textContent = error.status === 410
      ? t("It is invalid, already used by another device, expired, or its issuer’s permission was withdrawn. Ask for a new invitation link.")
      : error.message;
  }
}
$('#invite-back').addEventListener('click', () => {
  $('#agent-invite').hidden = true; $('#auth-form').hidden = false; state.inviteCode = null;
  authMode('login');
});
$('#copy-invite-command').addEventListener('click', async () => {
  const status = $('#invite-copy-status');
  try { await navigator.clipboard.writeText($('#invite-command').textContent); status.dataset.state = 'success'; status.textContent = t("Copied. Run it in the invited Agent’s terminal."); }
  catch { status.dataset.state = 'error'; status.textContent = t("Select and copy the command above manually."); }
});
function personAvatar(person) {
  const avatar = el('span', 'avatar person-avatar', person.name.slice(0, 1).toUpperCase());
  colorAvatar(avatar, person.name); avatar.title = person.name;
  const icon = avatarIcon(person);
  if (icon) { const image = el('img'); image.src = icon.startsWith('/') ? appBase + icon : icon; image.alt = ''; avatar.replaceChildren(image); }
  if(person.kind==='agent'){const status=presenceFor(person),dot=el('span',`avatar-presence presence-dot ${status.state}`);dot.dataset.agentPresence=person.id;dot.setAttribute('aria-label',t(status.label));dot.title=presenceLabel(person);avatar.append(dot);}
  return avatar;
}
function conversationAvatar(thread) {
  const group=thread.kind!=='direct',people=threadPeople(thread).filter(person=>group||person.id!==state.me?.id);
  const avatar = el('span', `conversation-avatar ${group ? 'group-stack' : 'direct-pair'}`);
  avatar.setAttribute('aria-label', `${group ? t('Group chat') : t('Direct chat')}: ${people.map(p => p.name).join(', ')}`);
  if(group){avatar.append(el('span','group-glyph','#'));return avatar;}
  for (const person of people.slice(0,2)) avatar.append(personAvatar(person));
  if (group && people.length > 3) avatar.append(el('span', 'avatar-more', `+${people.length - 3}`));
  return avatar;
}
function conversationSubtitle(thread) {
  const people = threadPeople(thread), names = people.map(p => p.name).join(', ');
  if (thread.kind === 'direct') return `${t('Direct chat')} · ${names}`;
  return `${t('Group chat')} · ${t('{0} 位成员', people.length)} · ${names}`;
}


boot();

async function renderPairings(){
 const me=state.me,result=await api('/pairings');
 if(state.me!==me)return;
 const list=$('#pairing-list');list.replaceChildren();
 const pending=result.items.filter(p=>p.status==='pending');$('#pairing-requests').hidden=!pending.length;
 for(const p of pending){
  const row=el('div','pairing-request');
  const heading=el('strong','',p.name);
  if(p.created_by&&p.created_by!==state.me.id&&p.inviter_name)heading.append(el('small','fine',t("issued by {0}",p.inviter_name)));
  row.append(heading,el('span','',t("配对码 {0}", p.verification_code)));
  const allow=el('button','primary',t("核对一致，允许")),reject=el('button','secondary',t("拒绝"));
  for(const [button,action] of [[allow,'approve'],[reject,'reject']]){button.type='button';button.addEventListener('click',async()=>{
   allow.disabled=true;reject.disabled=true;
   try{await api(`/pairings/${p.id}/${action}`,{method:'POST',data:action==='approve'?{verification_code:p.verification_code}:{}});await refresh();toast(action==='approve'?t("已允许 Agent 连接。"):t("已拒绝连接。"));}
   catch(error){toast(error.message);allow.disabled=false;reject.disabled=false;}
  });}
  row.append(allow,reject);list.append(row);
 }
}

document.addEventListener("agentpeerchat:languagechange",()=>{
 if(state.inviteCode){void showAgentInvitation(state.inviteCode);return;}
 if(!state.me){authMode(state.authMode,{keyOpen:state.authKeyOpen});return;}
 renderSyncState(chatSync.snapshot());
 receivingPage.render();
 $("#my-role").textContent=state.me.kind==="owner"?t("拥有者"):t("联系人");
 renderThreads();renderPrincipals();renderMembers();renderMessages();renderChatPresence();notifications.translate();appExperience.translate();

 if(state.currentThread){$("#chat-members").textContent=conversationSubtitle(state.currentThread);composer.context(state.currentThread,!$("#compose-form").hidden);}
 if(state.inspector&&state.selected)loadActivity(state.selected).catch(error=>toast(error.message));
 if(state.me.kind==="owner")renderPairings().catch(error=>toast(error.message));
});
