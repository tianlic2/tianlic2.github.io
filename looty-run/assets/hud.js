
(() => {
  'use strict';
  const root = document.getElementById('lr-ui');
  const ui = {};
  root.querySelectorAll('[id^="lr-"]').forEach(node => { ui[node.id.slice(3)] = node; });
  const svgNs = 'http://www.w3.org/2000/svg';
  function icon(name) {
    const svg = document.createElementNS(svgNs, 'svg');
    const use = document.createElementNS(svgNs, 'use');
    use.setAttribute('href', '#lr-i-' + name);
    svg.appendChild(use);
    return svg;
  }
  function text(node, value) {
    const next = String(value == null ? '' : value);
    if (node.textContent !== next) node.textContent = next;
  }
  function useIcon(node, name) {
    const href = '#lr-i-' + name;
    if (node.getAttribute('href') !== href) node.setAttribute('href', href);
  }
  function clamp(value,min,max) { return Math.max(min,Math.min(max,value)); }
  const fmt = new Intl.NumberFormat('en-US',{maximumFractionDigits:0});
  function dollars(v) { return '$' + fmt.format(Number(v) || 0); }
  const stars = Array.from({length:5}, () => {
    const item = icon('star');
    ui.stars.appendChild(item);
    return item;
  });
  const controls = [
    ['I','选择首个任务／结束引导'],['W A S D','移动／驾驶'],['Shift','冲刺'],['P','导航至警局 · E 入职／下班'],['Q','戴面具／执勤时鸣笛要求投降'],['Y / J','劫匪遇警：投降／出价 $250'],['警察','警情自动派发，沿蓝线到场，Q 喊停，靠近按 E 拘捕'],['出城','南部郡界按 E 解除身份，携带财物离开'],['按住 E','搜收银台／开库门／装现钞'],['E / G','73 号豪车 · 按住 E 取现，或按 G 接整车委托'],['按住 E','在交易所验车线停稳下车，交钥匙收款'],['Z / C','收银后标记店门或后仓，可中途改选'],['按住 V','便利店内重新查看交班条'],['按住 R','金库加拿封签箱 · 触发五星'],['M','在雷达上标记／取消银行'],['E','后巷黑市柜台逐件估价 · S 出售 / K 留货'],['安全屋','平民开户后按 L 处理现钞；在储物区按 E 存取、查看明日需求或过夜'],
    ['G','上车／下车'],['空格','驾车漂移'],['1 / 2 / 3','撬棍 / 手枪 / 冲锋枪'],['鼠标左键','挥击、手枪单点或冲锋枪连发'],['右键','按住瞄准'],['补给','劫匪到后巷黑市柜台按 B 买弹；警员在配车车尾按 E 领取'],['R / X','换弹；金库封签箱旁用 X'],['警局 F','入职并接持械警情'],['单击画面后移动鼠标','旋转视角'],['滚轮','调整视距'],
    ['F','信号干扰器'],['B','查看买手限时订单与装备'],['T','切换光照；在安全屋过夜推进日期'],['Esc','暂停／继续']
  ];
  controls.forEach(([key,action]) => {
    const row = document.createElement('div');
    const label = document.createElement('span');
    const cap = document.createElement('kbd');
    label.textContent = action;
    cap.textContent = key;
    row.append(label,cap);
    ui.guide.appendChild(row);
  });
  root.querySelectorAll('[data-lr-action]').forEach(button => {
    button.addEventListener('click', e => { e.stopPropagation(); window.gameAction?.(button.dataset.lrAction); });
  });
  root.querySelectorAll('button, .lr-shade').forEach(element => {
    element.addEventListener('pointerdown', e => e.stopPropagation());
    element.addEventListener('mousedown', e => e.stopPropagation());
  });
  const weaponNames = {crowbar:'撬棍',pistol:'消音手枪',smg:'微型冲锋枪'};
  let priorLoot = null, toastTimer = 0, dismissShop, resume;
  function meter(node,value) {
    const n = clamp(Number(value) || 0,0,100);
    const transform = 'scaleX(' + (n/100).toFixed(3) + ')';
    if (node.style.transform !== transform) node.style.transform = transform;
    if (node.parentNode.getAttribute('aria-valuenow') != Math.round(n)) node.parentNode.setAttribute('aria-valuenow',Math.round(n));
  }
  function update(data) {
    const s = data.stars || 0;
    const hot = !!(data.masked || s);
    ui.identity.classList.toggle('hot',hot);
    useIcon(ui['identity-icon'],data.masked ? 'mask' : 'user');
    const identity=data.duty?'警察':data.masked?'劫匪':'平民';
    const status=s ? ({search:'警方搜索',vehicle:'车辆追缉',foot:'通缉中'}[data.pursuit]||'通缉中') : data.duty?'执勤中':data.masked?'犯罪状态':'安全';
    text(ui['identity-label'],identity+' · '+status);
    ui.air.hidden=data.airMode==='off';
    if(!ui.air.hidden)text(ui.air,data.jointMode==='incoming'?'警航 01 · 特警车赴路口':data.jointMode==='deploying'?'特警下车 · 正在展开路障':data.jointMode==='gate'?'五星围捕 · 特警已设卡':data.jointMode==='search'?'联合搜索 · 最后目击区':data.airMode==='track'?'警航 01 · 空中报点':'警航 01 · 搜索目击区');
    ui['bank-pin'].setAttribute('aria-pressed', data.bankPinEnabled?'true':'false');
    const contract=data.contract;ui.contract.hidden=!contract;
    if(contract){
      text(ui.quote,'收购价 '+dollars(contract.price));
      text(ui.condition,contract.offer?'另一选择 · 车内现金 $1,900':'车况 '+contract.condition+'%');
      ui.paint.style.transform='scaleX('+contract.condition/100+')';
      text(ui.appraisal,contract.offer?'整车与现金任选其一':contract.notice||({calling:'目击者正在报案',dispatched:'巡逻车已接警',tail:'巡逻车已确认车牌',search:'警方正在搜索',clear:'已脱离追捕'}[contract.chase]||'交车前按车况估价'));
    }
    const shift=data.shift;
    ui.shift.hidden=!shift?.showNote;
    if(!ui.shift.hidden)text(ui['shift-slot'],shift.letter);
    ui['store-call'].hidden=!(shift?.call>0&&!shift.reported);
    if(!ui['store-call'].hidden)ui['call-meter'].style.transform='scaleX('+clamp(shift.call,0,1)+')';
    text(ui.bank,dollars(data.bank));
    ui.load.hidden=!data.haulKg;
    if(!ui.load.hidden)text(ui.load,data.haulKg.toFixed(2)+' / '+data.massLimit+' kg');
    text(ui.loot,(data.goods?'现钞 ':'')+dollars(data.cash??data.loot)+(data.goods?' · 实物 '+data.goods+' 件':''));
    ui.loot.style.fontSize=data.goods?'clamp(13px,1.45vw,20px)':'';
    if (priorLoot !== null && data.loot > priorLoot) {
      ui.bag.classList.remove('reward');
      void ui.bag.offsetWidth;
      ui.bag.classList.add('reward');
    }
    priorLoot = data.loot;
    ui.mult.hidden = !(data.loot > 0 && data.mult > 1);
    if (!ui.mult.hidden) text(ui.mult,'×' + Number(data.mult).toFixed(2));
    stars.forEach((node,i) => node.classList.toggle('on',i < s));
    ui.stars.classList.toggle('cool',data.pursuit==='search');
    ui.stars.setAttribute('aria-label','通缉等级 ' + s);
    meter(ui.hp,data.hp ?? 100);
    meter(ui.energy,data.stamina ?? 100);
    text(ui.clock,data.clock || '16:00');
    useIcon(ui['volume-icon'],data.muted ? 'mute' : 'sound');
    ui['mute-button'].setAttribute('aria-pressed',String(!!data.muted));
    ui['store-options'].hidden=!data.storeChoices;
    if(data.storeChoices){
      const [exit,rear]=ui['store-options'].children;
      exit.setAttribute('aria-pressed',String(data.storePlan==='exit'));
      rear.setAttribute('aria-pressed',String(data.storePlan==='rear'));
      rear.disabled=!data.storeRoomLeft;
    }
    ui.jobs.hidden=!data.jobMenu;
    if(data.jobMenu){
      const labels={atm:['街头 ATM','取款、出城、存入账户'],duty:['警局首班','接警、查扣证物、领薪'],
        store:['接便利店任务','去 24/7 收银台，可选后仓营业款'],patrol:['继续巡逻','接一宗随机警情，到场处置后领薪']};
      data.jobOptions.slice(0,2).forEach((kind,i)=>{
        const button=ui.jobs.children[i];button.dataset.lrAction='lesson-'+kind;
        text(button.querySelector('b'),labels[kind][0]);text(button.querySelector('small'),labels[kind][1]);
      });
    }
    ui.missions.hidden=!data.canPick&&!data.guided;
    ui.missions.title=data.guided?'结束当前引导（I）':'选择任务（I）';
    text(ui.missions.lastElementChild,data.guided?'结束引导':'任务');
    const mark=data.marker;ui.waypoint.hidden=!mark;
    if(mark){
      ui.waypoint.style.left=(mark.x*100)+'%';ui.waypoint.style.top=(mark.y*100)+'%';
      text(ui['way-arrow'],mark.arrow);text(ui['way-name'],mark.label+' · '+Math.round(data.distance)+' m');
    }
    ui.objective.hidden = !data.objective;
    text(ui['obj-caption'],data.radioTitle||'当前目标');
    ui.objective.classList.toggle('radio-active',!!data.radioTitle);
    ui['radio-detail'].hidden=!data.radioDetail;text(ui['radio-detail'],data.radioDetail||'');
    text(ui['obj-text'],data.objective);
    const distance = data.distance;
    text(ui['obj-dist'],Number.isFinite(distance) && distance >= 0 ? Math.round(distance) + ' m' : '');
    ui.prompt.hidden = !data.prompt;
    text(ui['prompt-text'],data.prompt);
    ui.prompt.classList.toggle('reserve-offer',!!data.reserveOffer);
    const progress = clamp(Number(data.progress) || 0,0,1);
    ui.wheel.hidden = !data.key && !progress;
    ui.wheel.style.setProperty('--lr-angle',(progress * 360).toFixed(1) + 'deg');
    text(ui.key,data.key || (progress ? Math.round(progress*100) : ''));
    ui.prompt.classList.toggle('busy',progress>0);
    text(ui.location,data.location || 'Los Santos');
    const label = data.driving ? Math.round(Math.abs(data.speed || 0)) + ' km/h' : ((data.masked||data.duty) ? (data.gearLabel || weaponNames[data.weapon] || data.weapon || '撬棍') : '徒步');
    useIcon(ui['gear-icon'],data.driving ? 'car' : data.masked ? (data.weapon === 'crowbar' ? 'tool' : 'gear') : 'user');
    text(ui['gear-text'],data.ammo?label+'　'+data.ammo:(!data.driving&&data.masked&&data.weapon==='crowbar')?'撬棍　[2] 手枪':data.jam > 0 ? label + ' · 干扰 ' + Math.ceil(data.jam) + 's' : label);
  }
  let receiptTimer;
  function receipt(place,loot,mult,reward,inspection,items){
    showReceipt(place+(inspection?' · 整车交付':' · 撤离到账'),reward,
      inspection||dollars(loot)+'  ×  '+mult.toFixed(2)+(items?' · '+items:''));
  }
  function showReceipt(title,reward,detail){
    clearTimeout(receiptTimer);
    text(ui['slip-place'],title);
    text(ui['slip-total'],'+'+dollars(reward));
    text(ui['slip-detail'],detail);
    ui.receipt.hidden=false;
    receiptTimer=setTimeout(()=>{ui.receipt.hidden=true;},6800);
  }
  function toast(message) {
    clearTimeout(toastTimer);
    text(ui.toast,message);
    ui.toast.classList.add('show');
    toastTimer = setTimeout(() => ui.toast.classList.remove('show'),2700);
  }
  const map = ui.map.getContext('2d');
  const radarScale = 2.1, radarBound = 150, atlasScale = 3;
  let atlasCity, atlas;
  function terrain(city) {
    const c = document.createElement('canvas');
    const side = 2 * radarBound;
    c.width = c.height = side * atlasScale;
    const g = c.getContext('2d');
    g.scale(atlasScale,atlasScale);
    g.translate(radarBound,radarBound);
    g.fillStyle = '#7f9c83';
    g.fillRect(-radarBound,-radarBound,side,side);
    g.fillStyle = '#a8b79c';
    g.fillRect(-119,-119,238,238);
    const streets = city.streets || [];
    function street(width,color,pattern=[]) {
      g.strokeStyle = color; g.lineWidth = width; g.setLineDash(pattern); g.beginPath();
      for (const p of streets) {
        g.moveTo(p,-119); g.lineTo(p,119); g.moveTo(-119,p); g.lineTo(119,p);
      }
      g.stroke();
    }
    street(16,'#d0d1b8');
    street(12.5,'#647572');
    street(.48,'#c6c8a9',[3,2]);
    g.setLineDash([]);
    for (const b of city.blocks || []) {
      if (![b.x,b.z,b.w,b.d].every(Number.isFinite)) continue;
      const x=b.x-b.w/2, z=b.z-b.d/2;
      g.fillStyle='#758e84'; g.fillRect(x+.8,z+.8,b.w,b.d);
      g.fillStyle='#bdc5aa';g.fillRect(x,z,b.w,b.d);
      g.strokeStyle='#85998a';g.lineWidth=.32;g.strokeRect(x,z,b.w,b.d);
    }
    return c;
  }
  function drawMap(city,data,officers=[],boards=[],air=null) {
    if (!city || !Number.isFinite(data.x) || !Number.isFinite(data.z)) return;
    if (atlasCity !== city) { atlas=terrain(city); atlasCity=city; }
    const w=ui.map.width,h=ui.map.height,s=radarScale;
    const px=x => w/2+(x-data.x)*s, pz=z => h/2+(z-data.z)*s;
    map.fillStyle='#809d89';map.fillRect(0,0,w,h);
    map.drawImage(atlas,px(-radarBound),pz(-radarBound),radarBound*2*s,radarBound*2*s);
    if(data.radioRoute){
      map.save();map.beginPath();map.moveTo(w/2,h/2);
      for(const p of data.radioRoute)map.lineTo(px(p.x),pz(p.z));
      map.lineJoin='round';map.lineWidth=5;map.strokeStyle='#253c54';map.stroke();
      map.lineWidth=2.6;map.strokeStyle='#94d3ff';map.stroke();map.restore();
    }
    function sector(o,isCamera) {
      if (!Number.isFinite(o.x) || !Number.isFinite(o.z)) return;
      const x=px(o.x),y=pz(o.z),a=Math.PI/2-(o.yaw || 0);
      if(x < -40 || y < -40 || x > w+40 || y > h+40)return;
      const len=isCamera?24:32,spread=isCamera?.48:.62;
      map.beginPath();map.moveTo(x,y);map.arc(x,y,len,a-spread,a+spread);map.closePath();
      map.fillStyle=isCamera?'#c960403d':'#ec655c78';map.fill();
      map.beginPath();map.arc(x,y,isCamera?2.5:3.5,0,Math.PI*2);map.fillStyle=isCamera?'#a65946':'#a03432';map.fill();
    }
    for(const b of boards){
      if(b.broken)continue;
      const x=px(b.x),y=pz(b.z),half=b.width*s/2;
      map.beginPath();map.moveTo(x-(b.ns?half:0),y-(b.ns?0:half));map.lineTo(x+(b.ns?half:0),y+(b.ns?0:half));
      map.lineWidth=3;map.strokeStyle='#a84022';map.stroke();map.lineWidth=1;map.strokeStyle='#ffd591';map.stroke();
    }
    if(data.patrolPin){
      const x=clamp(px(data.patrolPin.x),10,w-10),y=clamp(pz(data.patrolPin.z),10,h-10);
      map.fillStyle='#174a73';map.fillRect(x-7,y-7,14,14);map.fillStyle='#def4ff';
      map.textAlign='center';map.font='bold 11px sans-serif';map.fillText('巡',x,y+4);
    }
    if(data.contact){
      const x=px(data.contact.x),y=pz(data.contact.z);
      map.save();map.strokeStyle='#ffb988';map.fillStyle='rgba(195,92,48,.18)';
      map.setLineDash([4,3]);map.beginPath();map.arc(x,y,10*s,0,Math.PI*2);map.fill();map.stroke();
      map.setLineDash([]);map.beginPath();map.moveTo(x-3,y-3);map.lineTo(x+3,y+3);map.moveTo(x+3,y-3);map.lineTo(x-3,y+3);map.stroke();map.restore();
    }
    (city.cameras || []).forEach(c=>{
      if(!(data.jam>0 && Math.hypot(c.x-data.x,c.z-data.z)<=30))sector(c,true);
    });
    (officers || []).forEach(c=>sector(c,false));
    if(air&&air.mode!=='off'){
      map.save();
      if(air.mode==='search'){
        const x=px(air.fix.x),y=pz(air.fix.z);map.setLineDash([4,4]);map.strokeStyle='#f8cb72';
        map.beginPath();map.arc(x,y,16*s,0,Math.PI*2);map.stroke();map.setLineDash([]);
        map.fillStyle='#ffe39d';map.fillRect(x-2,y-2,4,4);
      }
      const x=clamp(px(air.x),9,w-9),y=clamp(pz(air.z),9,h-9);
      map.translate(x,y);map.rotate(Math.PI-(air.view?.body.rotation.y||0));
      map.fillStyle=air.mode==='track'?'#a82d32':'#886229';map.strokeStyle='#fff5db';map.lineWidth=1.5;
      map.beginPath();map.ellipse(0,-1,3.5,5.5,0,0,Math.PI*2);map.fill();map.stroke();
      map.beginPath();map.moveTo(0,4);map.lineTo(0,9);map.moveTo(-3,8);map.lineTo(3,8);
      map.moveTo(-6,-4);map.lineTo(6,2);map.moveTo(4,-6);map.lineTo(-4,4);map.stroke();map.restore();
    }
    function site(x,z,home,active) {
      const sx=px(x),sy=pz(z);
      if(sx<0 || sx>w || sy<0 || sy>h)return;
      map.save();map.translate(sx,sy);
      map.fillStyle=active?(home?'#93f8b6':'#ffd478'):'#b0b2a1';
      map.strokeStyle='#30453c';map.lineWidth=2;
      map.beginPath();
      if(home) {map.moveTo(-7,0);map.lineTo(0,-7);map.lineTo(7,0);map.lineTo(5,0);map.lineTo(5,6);map.lineTo(-5,6);map.lineTo(-5,0);}
      else {map.moveTo(0,-7);map.lineTo(7,0);map.lineTo(0,7);map.lineTo(-7,0);}
      map.closePath();map.fill();map.stroke();
      if(home){map.fillStyle='#40684c';map.fillRect(-1,2,2,3);}
      else {map.fillStyle='#645434';map.fillRect(-1.25,-1.25,2.5,2.5);}
      map.restore();
    }
    (city.targets || []).forEach(t=>{if(t.type==='goods'||t.type==='dropbox'||t.type==='cash'&&!city.vaultDoor?.unlocked||t.type==='vault'&&city.vaultDoor?.unlocked)return;site(t.x,t.z,false,t.ready!==false);});
    if(city.marketDealer){
      const p=city.marketDealer.entry,mx=px(p.x),mz=pz(p.z);
      map.fillStyle='#354c49';map.fillRect(mx-6,mz-6,12,12);map.fillStyle='#f3b9ea';
      map.font='bold 10px sans-serif';map.textAlign='center';map.fillText('B',mx,mz+3.5);
    }
    (city.homes || []).forEach((v,i)=>site(v.x,v.z,true,(data.homeOwned || [0]).includes(i)));
    for(const [p,color,label] of [[data.station,'#9dd7ff','P'],[data.border,'#bff0b4','↧']]){
      if(!p)continue;const x=px(p.x),y=pz(p.z);map.fillStyle='#193344';map.fillRect(x-6,y-7,12,14);
      map.fillStyle=color;map.font='bold 11px sans-serif';map.textAlign='center';map.fillText(label,x,y+4);
    }
    if(Number.isFinite(data.goalX)&&Number.isFinite(data.goalZ)){
      const dx=px(data.goalX)-w/2,dy=pz(data.goalZ)-h/2;
      const fit=Math.max(Math.abs(dx)/(w/2-13),Math.abs(dy)/(h/2-13));
      if((data.stockPinned||data.bankPinned||data.contract?.destination)&&fit<=1){map.beginPath();map.arc(px(data.goalX),pz(data.goalZ),8,0,Math.PI*2);map.strokeStyle=data.radioTitle?'#94d3ff':data.stockPinned?'#8effea':'#ffd478';map.lineWidth=data.stockPinned?3:2;map.stroke();}
      if(fit>1){map.save();map.translate(w/2+dx/fit,h/2+dy/fit);map.rotate(Math.atan2(dy,dx));
        map.beginPath();map.moveTo(9,0);map.lineTo(-4,-5);map.lineTo(-4,5);map.closePath();
        map.fillStyle=data.radioTitle?'#94d3ff':data.stockPinned?'#8effea':data.loot?'#a9f8bd':'#ffd478';map.strokeStyle='#30453c';map.lineWidth=2;map.fill();map.stroke();map.restore();}
    }
    if(data.caseMarker){
      map.save();map.font='bold 14px system-ui';
      const label=data.caseMarker,width=map.measureText(label).width+10;
      const x=clamp(px(data.goalX)+9,2,w-width-2),y=clamp(pz(data.goalZ)-12,15,h-7);
      map.fillStyle='#16252de8';map.fillRect(x,y-13,width,20);map.textAlign='left';
      map.fillStyle=data.contact?'#ffd996':'#ace0ff';map.fillText(label,x+5,y+2);map.restore();
    }
    map.save();map.translate(w/2,h/2);map.rotate(Math.PI-(data.yaw || 0));
    map.beginPath();map.moveTo(0,-12);map.lineTo(9,9);map.lineTo(0,5);map.lineTo(-9,9);map.closePath();
    map.strokeStyle='#102d26';map.lineJoin='round';map.lineWidth=4;map.stroke();map.fillStyle='#fffef1';map.fill();map.restore();
  }
  function itemIcon(id) {
    if(/house|home|garage|villa|apart/i.test(id))return 'home';
    if(/jam|signal/i.test(id))return 'radio';
    if(/bag|pack/i.test(id))return 'bag';
    if(/pistol|smg|gun/i.test(id))return 'gear';
    return 'tool';
  }
  let lastBuyId = null;
  function stockDirectory(key,homes,onPin,open=false){
    const panel=document.createElement('details'),title=document.createElement('summary');
    panel.className='lr-stock-directory';panel.dataset.directory=key;panel.open=open;
    title.textContent='各安全屋库存（'+homes.length+'）';panel.append(title);
    for(const h of homes){
      const section=document.createElement('div'),name=document.createElement('b'),stock=document.createElement('small'),button=document.createElement('button');
      section.className='lr-property-stock';section.dataset.home=h.index;
      name.textContent=h.name+' · '+h.distance+' m';
      stock.textContent=h.items.length?h.items.join('\n'):'库存为空';
      button.textContent=h.pinned?'取消标记':'标记取货点';button.dataset.pin=h.index;
      button.setAttribute('aria-label',button.textContent+' '+h.name);
      button.setAttribute('aria-pressed',String(h.pinned));button.onclick=()=>onPin(key,h.index);
      const hint=document.createElement('span');hint.textContent='本次可装 '+h.take+' 件'+(h.take?' · '+h.pickList:'');
      section.append(name,button,stock,hint);panel.append(section);
    }
    return panel;
  }
  function shop(data,items,onBuy,onClose,onAccept,onPin) {
    const opening=ui.shop.hidden;
    ui.shop.hidden=false;ui.pause.hidden=true;dismissShop=onClose;
    const scroll=ui.shopscroll.scrollTop;
    const restoreFocus=ui.shoplist.contains(document.activeElement);
    text(ui['shop-bank'],dollars(data.bank));
    text(ui['market-head'],data.board.date+'　'+data.board.title);
    text(ui['market-rates'],'收购指数　'+data.board.rates);
    ui.tickets.replaceChildren();
    for(const t of data.tickets){
      const row=document.createElement('article'),name=document.createElement('b'),terms=document.createElement('span'),
        progress=document.createElement('small'),action=document.createElement('button');
      row.className='lr-ticket';name.textContent=t.name+'　+'+t.premium+'%';
      terms.textContent=t.client+' · 最迟 '+t.date+' 交货';
      const details=t.lines.map(l=>l.name+'　已交 '+l.received+'/'+l.count+' · 背包 '+l.carried+' · 可用库存 '+l.stored+' · 本单预留 '+l.reserved+' · '+l.source);
      if(t.history.length)details.push('买手签收',...t.history);
      if(t.status==='paid')details.push('整单已结清 '+dollars(t.paid));
      else if(t.status==='expired')details.push('到期普通结算 '+dollars(t.paid));
      else if(t.locked)details.push('已签收待结 '+dollars(t.locked));
      progress.textContent=details.join('\n');
      action.dataset.order=t.issued+'-'+t.desk;action.disabled=t.status!=='open';
      action.textContent={open:'接单',active:'待交货',paid:'已交付',expired:'已过期'}[t.status];
      action.setAttribute('aria-label',action.textContent+' '+t.name);
      action.onclick=()=>onAccept(t.issued,t.desk);row.append(name,terms,progress,action);
      if(t.properties)row.append(stockDirectory(t.issued+'-'+t.desk,t.properties,onPin,data.tickets.filter(x=>x.properties).length===1));
      ui.tickets.append(row);
    }
    ui.shoplist.replaceChildren();
    items.forEach(item=>{
      const row=document.createElement('div');row.className='lr-item';
      const content=document.createElement('div'),name=document.createElement('b'),desc=document.createElement('p');
      name.textContent=item.name;desc.textContent=item.description || '';content.append(name,desc);
      const btn=document.createElement('button');
      const isWeapon=/pistol|smg|crowbar/i.test(item.id);
      const canEquip=!!item.owned && !item.equipped && isWeapon;
      btn.disabled=item.available===false || !!item.equipped || (!!item.owned && !canEquip) || (!item.owned && item.price>data.bank);
      btn.textContent=item.equipped ? '已装备' : canEquip ? '装备' : item.owned ? '已拥有' : dollars(item.price);
      btn.setAttribute('aria-label',item.name+' · '+btn.textContent);
      btn.dataset.lrItem=String(item.id);
      btn.addEventListener('click',()=>{lastBuyId=String(item.id);onBuy(item.id);});
      row.append(icon(itemIcon(item.id)),content,btn);
      ui.shoplist.appendChild(row);
      if(restoreFocus && lastBuyId===String(item.id) && !btn.disabled)btn.focus({preventScroll:true});
    });
    ui.shopscroll.scrollTop=opening?0:scroll;
    if(opening)ui['shop-close'].focus({preventScroll:true});
  }
  function closeShop(){ui.shop.hidden=true;dismissShop=null;lastBuyId=null;}
  function pause(onResume){ui.shop.hidden=true;ui.pause.hidden=false;resume=onResume;ui.resume.focus({preventScroll:true});}
  function closePause(){ui.pause.hidden=true;resume=null;}
  function dismiss(){if(dismissShop)dismissShop();else window.gameAction?.('shop');}
  function continueGame(){if(resume)resume();else window.gameAction?.('resume');}
  ui['shop-close'].onclick=dismiss;ui['pause-close'].onclick=continueGame;ui.resume.onclick=continueGame;
  function fail(type,caption){
    const busted=String(type).toUpperCase()==='BUSTED';
    ui.fail.hidden=false;ui.fail.classList.toggle('busted',busted);
    document.body.classList.add('lr-defeated');
    text(ui['fail-label'],busted?'BUSTED':'WASTED');
    text(ui['fail-caption'],caption||'');
  }
  function clearFail(){ui.fail.hidden=true;document.body.classList.remove('lr-defeated');}
  let pendingQuote=null;
  function appraise(name,kg,index,total,paid,quote,tickets,onDeliver){
    pendingQuote=quote;root.classList.add('examining');ui.bid.hidden=false;
    text(ui['bid-no'],index+' / '+total);text(ui['bid-name'],name);text(ui['bid-meta'],'净重 '+kg.toFixed(2)+' kg'+(quote.reserved?' · 预留给'+quote.reserved:''));
    text(ui['bid-order'],quote.date+' · '+quote.order);
    text(ui['bid-value'],'验货中');text(ui['bid-basis'],'买手正在检查品相');text(ui['bid-total'],'已放柜台 '+dollars(paid));
    ui.deliveries.replaceChildren();ui.deliveries.hidden=!tickets.length;
    for(const t of tickets){
      const description=document.createElement('small'),button=document.createElement('button');
      const progress=t.lines.map(l=>l.name+'　已交 '+l.received+'/'+l.count+' · 随身 '+l.carried).join('\n');
      const price=t.complete?'各批货款 '+dollars(t.spot)+' + 加价 '+dollars(t.bonus):
        '已记 '+dollars(t.locked)+' · 本批 '+dollars(t.batchPrice)+' · 凑齐加价 '+t.premium+'%';
      description.textContent=t.client+' · '+t.date+' 截止\n'+progress+'\n'+price;
      button.textContent=t.complete?'整单交货　'+dollars(t.total):t.batch.length?'签收本批 '+t.batch.length+' 件':'没有可交货物';
      button.disabled=true;button.dataset.ready=String(t.batch.length>0);button.dataset.deliver=t.issued+'-'+t.desk;
      button.onclick=()=>onDeliver(t.issued,t.desk);ui.deliveries.append(description,button);
      if(t.canChooseOne){
        const single=document.createElement('button');single.textContent='只交秤上这件';single.disabled=true;
        single.dataset.ready='true';single.dataset.single=t.issued+'-'+t.desk;
        single.onclick=()=>onDeliver(t.issued,t.desk,true);ui.deliveries.append(single);
      }
    }
    ui.sell.disabled=true;ui.keep.disabled=true;
    ui.bid.querySelector('footer button').focus({preventScroll:true});
  }
  function quoteReady(){
    text(ui['bid-value'],dollars(pendingQuote.price));
    text(ui['bid-basis'],'基价 '+dollars(pendingQuote.base)+' × 品相 '+pendingQuote.rate+'%（'+pendingQuote.note+'） × 需求 '+pendingQuote.demand+'%');
    for(const button of ui.deliveries.querySelectorAll('[data-ready="true"]'))button.disabled=false;
    ui.sell.disabled=!!pendingQuote.reserved;ui.keep.disabled=false;
  }
  function closeCounter(){ui.bid.hidden=true;root.classList.remove('examining');pendingQuote=null;document.getElementById('street-view').focus({preventScroll:true});}
  function storage(data,move,reserve,selectOrder,pack,onPin){
    const opening=ui.stash.hidden;root.classList.add('examining');ui.stash.hidden=false;
    text(ui['stash-home'],data.home+' · 储物');text(ui['stash-type'],data.label);
    text(ui['stash-date'],data.board.date+' · '+data.board.title);
    text(ui['stash-next'],'明日订单 · '+data.nextTitle);
    const directory=ui['stash-directory'],previous=directory.firstElementChild;
    const expanded=!opening&&previous?.dataset.directory===data.selected&&previous.open;
    directory.replaceChildren();if(data.selected)directory.append(stockDirectory(data.selected,data.properties,onPin,expanded));
    ui.picklist.hidden=!data.options.length;
    const select=ui['pick-order'];select.replaceChildren();
    for(const o of data.options)select.add(new Option(o.label,o.key,false,o.key===data.selected));
    select.onchange=()=>selectOrder(select.value);
    ui['pack-order'].onclick=pack;ui['pack-order'].disabled=!data.packReady;text(ui['pack-order'],data.packLabel);
    ui['stash-orders'].hidden=!data.tickets.length;text(ui['stash-orders'],data.tickets.join('\n'));
    ui.rest.disabled=!!data.restStatus;
    text(ui.rest,data.restStatus||'在安全屋过夜');
    text(ui['stash-count'],data.stored.length+' / '+data.capacity);text(ui['stash-load'],data.load);
    text(ui['stash-notice'],data.notice||(data.kind==='safe'?'保险柜保管金条':'货架保管商店货物'));
    ui['rack-tab'].setAttribute('aria-pressed',data.kind==='rack');ui['safe-tab'].setAttribute('aria-pressed',data.kind==='safe');
    function fill(node,rows,input){
      node.replaceChildren();
      if(!rows.length){text(node,input?(data.kind==='safe'?'背包中没有金条':'背包中没有商品'):'空');return;}
      for(const row of rows){
        const line=document.createElement('div'),info=document.createElement('span'),detail=document.createElement('small'),button=document.createElement('button');
        line.className='lr-stockline';info.textContent=row.name;detail.textContent=(row.slot?row.slot+' 格 · ':'')+row.detail;info.append(detail);
        button.disabled=input?data.stored.length>=data.capacity:!row.fits;
        button.textContent=button.disabled?(input?'已放满':'背包已满'):(input?'存入':'取回');
        button.setAttribute('aria-label',button.textContent+' '+row.name+' '+row.detail);
        button.onclick=()=>move(input?'in':'out',row.index);
        if(row.owner){const owner=document.createElement('small');owner.className='lr-owner';owner.textContent='已留给 '+row.owner;info.append(owner);}
        const actions=document.createElement('span');actions.className='lr-stock-actions';actions.append(button);
        if(row.own||(!input&&row.reservable)){
          const tag=document.createElement('button');tag.dataset.reserve=row.index;tag.textContent=row.own?'解除预留':'预留';
          tag.setAttribute('aria-label',tag.textContent+' '+row.name);tag.onclick=()=>reserve(input?'in':'out',row.index);
          actions.append(tag);
        }
        line.append(info,actions);node.append(line);
      }
    }
    fill(ui['stash-bag'],data.bag,true);fill(ui['stash-stock'],data.stored,false);
    if(opening)ui['stash-exit'].focus({preventScroll:true});
  }
  function closeStorage(){ui.stash.hidden=true;root.classList.remove('examining');document.getElementById('street-view').focus({preventScroll:true});}
  window.hud={showReceipt,ticketError:msg=>text(ui['bid-total'],msg),storage,closeStorage,appraise,quoteReady,closeCounter,update,toast,receipt,drawMap,shop,closeShop,pause,closePause,fail,clearFail};
})();
