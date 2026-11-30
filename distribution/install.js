(() => {
  const hosted=location.protocol==='https:'||location.hostname==='localhost'||location.hostname==='127.0.0.1';
  const button=document.querySelector('#install-app');
  const dialog=document.querySelector('#dialog');
  let promptEvent, offlineReady=false;
  if(!hosted){button.hidden=true;return}
  const manifest=document.createElement('link');
  manifest.rel='manifest';manifest.href='./manifest.webmanifest';document.head.append(manifest);
  const touch=document.createElement('link');
  touch.rel='apple-touch-icon';touch.href='./icon-192.png';document.head.append(touch);
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready)
      .then(()=>{offlineReady=true;if(dialog.open&&document.querySelector('#offline-status'))document.querySelector('#offline-status').textContent='离线资料已保存。'}).catch(()=>{});
  }
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();promptEvent=e});
  window.addEventListener('appinstalled',()=>{promptEvent=null;if(dialog.open)dialog.close()});
  button.addEventListener('click',async()=>{
    if(promptEvent){const event=promptEvent;promptEvent=null;await event.prompt();await event.userChoice;return}
    const installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
    document.querySelector('#dialogbody').innerHTML='<div class="modalbar"><strong>安装校务通</strong><button data-action="close" aria-label="关闭">✕</button></div>'+
      (installed?'<p>你已在独立应用窗口中使用校务通。</p>':'<p><b>iPhone / iPad</b>　在 Safari 中打开此页，点「分享 → 添加到主屏幕」，如有「作为网页 App 打开」选项，请开启。</p><p><b>安卓 / 电脑</b>　在 Chrome 或 Edge 菜单中选择「安装应用」或「添加到主屏幕」。Mac 的 Safari 也可使用「添加到程序坞」。</p>')+
      '<p id="offline-status">'+(offlineReady?'离线资料已保存。':'请保持联网，等待离线资料保存。')+'</p>'+
      '<a class="action-link" href="./index.html" download="校务通.html">下载独立网页版</a> <a class="action-link" href="./CampusQA-Setup.exe" download>下载 Windows 安装包</a>';
    dialog.showModal();
  });
})();
