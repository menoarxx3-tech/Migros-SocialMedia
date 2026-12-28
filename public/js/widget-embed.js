// Adds the chat button to a company website: <script src="https://your-address/js/widget-embed.js" async></script>
(function () {
  var origin = new URL(document.currentScript.src).origin; var frame = null; var b = document.createElement('button');
  b.setAttribute('aria-label', 'Chat'); b.textContent = '💬';
  b.style.cssText = 'position:fixed;right:20px;bottom:20px;width:58px;height:58px;border:0;border-radius:50%;background:linear-gradient(120deg,#2459d6,#6a45d0);color:#fff;font-size:24px;cursor:pointer;box-shadow:0 10px 30px rgba(20,30,90,.35);z-index:2147483000';
  b.onclick = function () {
    if (!frame) { frame = document.createElement('iframe'); frame.src = origin + '/widget'; frame.title = 'Chat'; frame.style.cssText = 'position:fixed;right:20px;bottom:90px;width:min(380px,calc(100vw - 40px));height:min(560px,calc(100vh - 120px));border:0;border-radius:16px;box-shadow:0 20px 60px rgba(20,30,90,.35);z-index:2147483000;background:#fff'; document.body.appendChild(frame); } else frame.style.display = frame.style.display === 'none' ? 'block' : 'none';
  };
  document.body.appendChild(b);
}());
