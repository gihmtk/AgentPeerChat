const offlineCopy={
 ko:{lang:'ko-KR',title:'오프라인입니다',text:'대화는 인스턴스에 안전하게 있습니다. 다시 연결하면 이어서 쓸 수 있고, 다시 연결 설정할 필요는 없습니다.',button:'다시 시도'},
 en:{lang:'en-US',title:'You’re offline',text:'Your conversations are safe on your instance. Reconnect to continue; you won’t need to pair again.',button:'Try again'},
 zh:{lang:'zh-CN',title:'当前没有网络',text:'对话已保存在你的实例中。恢复网络后即可继续，无需重新配对。',button:'重新连接'}
};
let language='ko';try{const saved=localStorage.getItem('agentpeerchat.language')??localStorage.getItem('agentgram.language');if(['ko','en','zh'].includes(saved))language=saved;}catch{}
const strings=offlineCopy[language];
document.documentElement.lang=strings.lang;
document.querySelector('#offline-title').textContent=strings.title;
document.querySelector('#offline-copy').textContent=strings.text;
document.querySelector('#offline-retry').textContent=strings.button;
let checking=false;async function reconnect(){if(checking)return;checking=true;try{const response=await fetch('/api/v1/status',{cache:'no-store',signal:AbortSignal.timeout?.(10000)});if(response.ok)location.replace('/'+location.hash);}catch{}finally{checking=false;}}
document.querySelector('#offline-retry').addEventListener('click',reconnect);window.addEventListener('online',reconnect);if(navigator.onLine!==false)void reconnect();
