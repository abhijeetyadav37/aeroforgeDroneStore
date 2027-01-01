.xbar{position:fixed;top:0;left:0;height:3px;width:100%;background:linear-gradient(90deg,#ffb627,#e5355f);transform-origin:left;transform:scaleX(0);z-index:9999}
.xtop{position:fixed;right:18px;bottom:calc(18px + env(safe-area-inset-bottom,0px));width:46px;height:46px;border:0;border-radius:50%;background:#152238;color:#fff;font-size:20px;cursor:pointer;z-index:40;box-shadow:0 6px 18px #0004}
.xtop[hidden],.xoff[hidden]{display:none}
.xoff{position:fixed;left:50%;bottom:76px;transform:translateX(-50%);background:#a80f38;color:#fff;padding:10px 16px;border-radius:8px;z-index:9999}
@media(prefers-reduced-motion:no-preference){.product-card,.card{animation:xrise .45s ease both}@keyframes xrise{from{opacity:0;translate:0 14px}}}
