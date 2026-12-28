// No private event content, session tokens or arbitrary navigation in a payload.
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let data;
    try {data=event.data?.json();}catch{}
    const valid=data&&/^[a-f0-9]{64}$/.test(data.id)&&typeof data.runId==='string';
    const expired=!valid||!Number.isFinite(data.expiresAt)||Date.now()>=data.expiresAt;
    const title='雙喜宴・家宴｜推播測試';
    // Always display a visible notification (Safari forbids silent pushes). A
    // delayed delivery does not repeat outdated instructions on the lock screen.
    await self.registration.showNotification(title,{
      body:expired?'有工作台通知，請開啟查看最新狀態。':String(data.body).slice(0,120),
      icon:'/push/icon-192.png',badge:'/push/icon-192.png',
      tag:valid?'family-'+data.runId+'-'+data.id:'family-notification',renotify:false,
      data:{id:valid?data.id:null,url:valid?'/#push='+data.id:'/'},
    });
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const id=event.notification.data?.id;
    const url=new URL(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)?'/#push='+id:'/',self.location.origin).href;
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing=windows.find(w=>new URL(w.url).origin===self.location.origin);
    if(existing){await existing.navigate(url);await existing.focus();existing.postMessage({type:'family-push-open'});}
    else await self.clients.openWindow(url);
  })());
});
