(() => {
  'use strict';
  const drills={
    'flick-single':{name:'One Tap',group:'FLICK',type:'single'},
    'flick-five':{name:'Five Pack',group:'FLICK',type:'five'},
    'grid-shot':{name:'Grid Shot',group:'FLICK',type:'grid'},
    'flick-3x3':{name:'3×3',group:'FLICK',type:'sequence'},
    'track-strafe':{name:'Strafe / Vector',group:'TRACKING',type:'strafe'},
    'track-wave':{name:'Freeform / Wave',group:'TRACKING',type:'wave'}
  };
  const sizeMap={small:22,medium:36,large:52};
  const worldSizeMap={small:.23,medium:.38,large:.56};
  const $=(selector,root=document)=>root.querySelector(selector);
  const $$=(selector,root=document)=>[...root.querySelectorAll(selector)];
  const canvas=$('#arena'),ctx=canvas.getContext('2d',{alpha:false});
  const state={
    drill:'flick-single',mode:'2d',running:false,duration:60,remaining:60,score:0,
    hits:0,misses:0,onTime:0,streak:0,bestStreak:0,startedAt:0,lastFrame:0,
    lastTrail:0,nextTurn:0,targetSize:36,targets:[],trail:[],sequence:[],
    mouse:{x:-1000,y:-1000},pointerInside:false,lookDrag:false,pointerLocked:false,unlockedAt:0,
    yaw:0,pitch:0,fov:70,sensitivity:.5,
    settings:loadSettings(),bests:loadBests(),audio:null,trackSound:null,
    musicEnabled:readJSON('eclipseAim.homeMusic',true)!==false
  };
  let width=0,height=0,dpr=1,frameId=0;
  let musicFadeFrame=0,musicStarting=false;
  const roomFaces=[
    {shade:'#050505',points:[[-6,0,-8],[6,0,-8],[6,0,8],[-6,0,8]]},
    {shade:'#020202',points:[[-6,4,-8],[-6,4,8],[6,4,8],[6,4,-8]]},
    {shade:'#050505',points:[[-6,0,-8],[-6,4,-8],[6,4,-8],[6,0,-8]]},
    {shade:'#040404',points:[[6,0,8],[6,4,8],[-6,4,8],[-6,0,8]]},
    {shade:'#040404',points:[[-6,0,8],[-6,4,8],[-6,4,-8],[-6,0,-8]]},
    {shade:'#040404',points:[[6,0,-8],[6,4,-8],[6,4,8],[6,0,8]]}
  ];

  function readJSON(key,fallback){try{const value=JSON.parse(localStorage.getItem(key));return value==null?fallback:value}catch(_){return fallback}}
  function loadSettings(){
    const saved=readJSON('eclipseAim.simpleSettings',null);
    const old=readJSON('eclipseAim.settings',{});
    const oldSize=Number(old.size)||30;
    return {
      size:saved&&sizeMap[saved.size]?saved.size:(oldSize<25?'small':oldSize>40?'large':'medium'),
      speed:saved&&saved.speed==='slow'?'slow':'fast',
      sensitivity:Number(saved&&saved.sensitivity)||.5,
      fov:Number(saved&&saved.fov)||70
    };
  }
  function loadBests(){
    const stored=readJSON('eclipseAim.bests',null);
    if(stored&&typeof stored==='object')return stored;
    const records=readJSON('eclipseAim.records',[]),bests={};
    records.forEach(record=>{if(record&&record.drill)bests[record.drill]=Math.max(Number(bests[record.drill])||0,Number(record.score)||0)});
    return bests;
  }
  function persist(){
    localStorage.setItem('eclipseAim.bests',JSON.stringify(state.bests));
    localStorage.setItem('eclipseAim.simpleSettings',JSON.stringify(state.settings));
  }
  function totalBestScore(){return Object.values(state.bests).reduce((sum,score)=>sum+(Number(score)||0),0)}
  function renderHomeScore(animate){
    const node=$('#homeScore'),score=totalBestScore();
    node.textContent=score.toLocaleString('es-ES');
    if(animate){
      node.classList.remove('bump');void node.offsetWidth;node.classList.add('bump');
      $('#recordToast').classList.add('show');window.setTimeout(()=>$('#recordToast').classList.remove('show'),1900);
    }
  }
  function renderMusicToggle(){
    const button=$('#musicToggle');
    button.textContent=state.musicEnabled?'♫ MÚSICA · ON':'♫ MÚSICA · OFF';
    button.setAttribute('aria-pressed',String(state.musicEnabled));
    button.setAttribute('aria-label',state.musicEnabled?'Apagar música de fondo':'Encender música de fondo');
  }
  function fadeHomeMusic(target,duration,pauseWhenQuiet=false){
    const audio=$('#homeMusic');cancelAnimationFrame(musicFadeFrame);
    const from=audio.volume,start=performance.now();
    function step(now){
      const progress=Math.min(1,(now-start)/duration),eased=target>from?progress*progress:progress;
      audio.volume=Math.max(0,Math.min(1,from+(target-from)*eased));
      if(progress<1)musicFadeFrame=requestAnimationFrame(step);
      else{musicFadeFrame=0;if(pauseWhenQuiet&&target===0){audio.pause();audio.currentTime=0}}
    }
    musicFadeFrame=requestAnimationFrame(step);
  }
  function beginHomeMusic(){
    if(!state.musicEnabled)return;
    const audio=$('#homeMusic');if(!audio.paused||musicStarting)return;
    musicStarting=true;audio.volume=0;
    try{
      const playing=audio.play();
      if(playing&&playing.then){playing.then(()=>{if(state.musicEnabled)fadeHomeMusic(.28,5200);else{audio.pause();audio.volume=0}}).catch(()=>{}).finally(()=>{musicStarting=false})}
      else{musicStarting=false;fadeHomeMusic(.28,5200)}
    }catch(_){musicStarting=false}
  }
  function toggleHomeMusic(){
    state.musicEnabled=!state.musicEnabled;localStorage.setItem('eclipseAim.homeMusic',JSON.stringify(state.musicEnabled));renderMusicToggle();
    const audio=$('#homeMusic');
    if(state.musicEnabled){if(audio.paused)beginHomeMusic();else fadeHomeMusic(.28,800)}
    else fadeHomeMusic(0,450,true);
  }
  function applySelectedButtons(){
    $$('[data-size]').forEach(button=>button.classList.toggle('selected',button.dataset.size===state.settings.size));
    $$('[data-speed]').forEach(button=>button.classList.toggle('selected',button.dataset.speed===state.settings.speed));
    $$('[data-mode]').forEach(button=>button.classList.toggle('selected',button.dataset.mode===state.mode));
  }
  function speedFactor(){return state.settings.speed==='fast'?1.3:.82}
  function resizeCanvas(){
    const rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return;
    dpr=Math.min(window.devicePixelRatio||1,1.35);width=rect.width;height=rect.height;
    canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);draw();
  }
  function randomPoint(margin){
    return {x:margin+Math.random()*Math.max(1,width-margin*2),y:margin+Math.random()*Math.max(1,height-margin*2)};
  }
  function worldRadius(){return worldSizeMap[state.settings.size]}
  function makeWorldTarget(moving,wall){
    const selectedWall=wall==null?Math.floor(Math.random()*4):wall;
    let x=0,y=.7+Math.random()*2.6,z=0;
    if(selectedWall===0){x=-4.7+Math.random()*9.4;z=-7.72}
    if(selectedWall===1){x=-4.7+Math.random()*9.4;z=7.72}
    if(selectedWall===2){x=5.72;z=-6.3+Math.random()*12.6}
    if(selectedWall===3){x=-5.72;z=-6.3+Math.random()*12.6}
    const velocity=moving?3.2*speedFactor():0,angle=Math.random()*Math.PI*2;
    return {world:true,x:x,y:y,z:z,vx:Math.cos(angle)*velocity,vy:Math.sin(angle)*velocity,r:worldRadius(),wall:selectedWall};
  }
  function makeTarget(moving){
    if(state.mode==='3d')return makeWorldTarget(moving,moving?0:null);
    const point=randomPoint(sizeMap[state.settings.size]+14),angle=Math.random()*Math.PI*2;
    const velocity=moving?245*speedFactor()*(.88+Math.random()*.25):0;
    return {x:point.x,y:point.y,vx:Math.cos(angle)*velocity,vy:Math.sin(angle)*velocity,r:sizeMap[state.settings.size]};
  }
  function cellTarget(index,compact=false){
    const col=index%3,row=Math.floor(index/3);
    if(state.mode==='3d')return {world:true,cell:index,x:(col-1)*(compact?1.25:3),y:3.1-row*(compact?.95:1.05),z:-7.72,vx:0,vy:0,r:Math.min(worldRadius(),.47),wall:0};
    const radius=Math.min(sizeMap[state.settings.size],Math.max(12,Math.min(width*.12,height*.12)));
    if(compact){const gap=radius*2.4;return {cell:index,x:width/2+(col-1)*gap,y:height/2+(row-1)*gap,r:radius}}
    return {cell:index,x:width*(.2+col*.3),y:height*(.2+row*.3),r:radius};
  }
  function shuffledCells(){const cells=[0,1,2,3,4,5,6,7,8];for(let i=cells.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[cells[i],cells[j]]=[cells[j],cells[i]]}return cells}
  function createTargets(){
    const type=drills[state.drill].type;state.targets=[];state.sequence=[];
    if(type==='five'){
      for(let i=0;i<5;i++)state.targets.push(makeTarget(false));
    }else if(type==='grid'){
      for(let i=0;i<9;i++)state.targets.push(cellTarget(i));
    }else if(type==='sequence'){
      state.sequence=shuffledCells();
      state.targets=state.sequence.splice(0,3).map(index=>cellTarget(index,true));
    }else if(type==='strafe'||type==='wave')state.targets=[makeTarget(true)];
    else state.targets=[makeTarget(false)];
  }
  function cameraPoint(point){
    const dx=point.x,dy=point.y-1.65,dz=point.z;
    const sy=Math.sin(state.yaw),cy=Math.cos(state.yaw),sp=Math.sin(state.pitch),cp=Math.cos(state.pitch);
    const horizontal=dx*cy+dz*sy,forward=dx*sy-dz*cy;
    return {x:horizontal,y:dy*cp-forward*sp,z:dy*sp+forward*cp};
  }
  function projection(point){
    const focal=height/(2*Math.tan(state.fov*Math.PI/360));
    return {x:width/2+point.x*focal/point.z,y:height/2-point.y*focal/point.z,scale:focal/point.z};
  }
  function clipNear(points){
    const output=[],near=.14;
    for(let i=0;i<points.length;i++){
      const a=points[i],b=points[(i+1)%points.length],ain=a.z>near,bin=b.z>near;
      if(ain)output.push(a);
      if(ain!==bin){
        const t=(near-a.z)/(b.z-a.z);
        output.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:near});
      }
    }
    return output;
  }
  function drawRoom(){
    const faces=roomFaces.map(face=>{
      const cameraPoints=face.points.map(point=>cameraPoint({x:point[0],y:point[1],z:point[2]}));
      return {shade:face.shade,points:cameraPoints,depth:cameraPoints.reduce((sum,p)=>sum+p.z,0)/cameraPoints.length};
    }).sort((a,b)=>b.depth-a.depth);
    faces.forEach(face=>{
      const clipped=clipNear(face.points);if(clipped.length<3)return;
      const points=clipped.map(projection);ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);
      for(let i=1;i<points.length;i++)ctx.lineTo(points[i].x,points[i].y);
      ctx.closePath();ctx.fillStyle=face.shade;ctx.fill();ctx.strokeStyle='#292929';ctx.lineWidth=1;ctx.stroke();
    });
  }
  function projectTarget(target){
    if(state.mode==='3d'){
      const point=projection(cameraPoint(target));
      return {x:point.x,y:point.y,r:Math.max(2,target.r*point.scale),depth:cameraPoint(target).z};
    }
    return {x:target.x,y:target.y,r:target.r,depth:1};
  }
  function drawTarget(target){
    const point=projectTarget(target);
    if(point.depth<=.14||point.x+point.r<0||point.x-point.r>width||point.y+point.r<0||point.y-point.r>height)return;
    ctx.beginPath();ctx.arc(point.x,point.y,point.r,0,Math.PI*2);ctx.fillStyle='#000';ctx.fill();
    ctx.lineWidth=2;ctx.strokeStyle='#fff';ctx.stroke();
  }
  function drawCrosshair(){
    const x=width/2,y=height/2;
    ctx.beginPath();ctx.arc(x,y,2.6,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();
  }
  function draw(){
    if(!width||!height)return;
    ctx.fillStyle='#000';ctx.fillRect(0,0,width,height);
    if(state.mode==='3d')drawRoom();
    if(state.mode!=='3d'&&state.trail.length>1){
      ctx.beginPath();state.trail.forEach((point,index)=>index?ctx.lineTo(point.x,point.y):ctx.moveTo(point.x,point.y));
      ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#000';ctx.lineWidth=4;ctx.stroke();
      ctx.strokeStyle='#ffffffb0';ctx.lineWidth=1.5;ctx.stroke();
    }
    state.targets.forEach(drawTarget);
    if(state.mode==='3d')drawCrosshair();
  }
  function bounce2d(target){
    const edge=target.r+5;
    if(target.x<edge||target.x>width-edge){target.vx*=-1;target.x=Math.max(edge,Math.min(width-edge,target.x))}
    if(target.y<edge||target.y>height-edge){target.vy*=-1;target.y=Math.max(edge,Math.min(height-edge,target.y))}
  }
  function bounceWorld(target){
    if(target.x<-5.15||target.x>5.15){target.vx*=-1;target.x=Math.max(-5.15,Math.min(5.15,target.x))}
    if(target.y<.45||target.y>3.55){target.vy*=-1;target.y=Math.max(.45,Math.min(3.55,target.y))}
  }
  function turn(target){
    const velocity=(state.mode==='3d'?3.2:245)*speedFactor(),angle=Math.random()*Math.PI*2;
    target.vx=Math.cos(angle)*velocity;target.vy=Math.sin(angle)*velocity;
    state.nextTurn=performance.now()+850+Math.random()*950;
  }
  function update(dt,now){
    if(!state.running)return;
    const type=drills[state.drill].type,elapsed=(now-state.startedAt)/1000;
    state.remaining=Math.max(0,state.duration-elapsed);$('#timeValue').textContent=state.remaining.toFixed(1);
    if(type==='strafe'){
      const target=state.targets[0];
      if(state.mode==='3d'){target.x+=target.vx*dt;target.y+=target.vy*dt;bounceWorld(target)}
      else{target.x+=target.vx*dt;target.y+=target.vy*dt;bounce2d(target)}
      if(now>=state.nextTurn)turn(target);
    }else if(type==='wave'){
      const target=state.targets[0],t=elapsed*speedFactor();
      if(state.mode==='3d'){
        target.x=4.8*Math.sin(t*1.35)+.25*Math.sin(t*2.3);
        target.y=2.05+1.25*Math.sin(t*1.9+1.2);
      }else{
        target.x=Math.max(target.r+5,Math.min(width-target.r-5,width*(.5+.38*Math.sin(t*1.15)+.08*Math.sin(t*2.15))));
        target.y=Math.max(target.r+5,Math.min(height-target.r-5,height*(.5+.37*Math.sin(t*1.6+1.2)+.06*Math.cos(t*2.45))));
      }
    }
    const target=state.targets[0],point=target?projectTarget(target):null;
    const aim=state.mode==='3d'?{x:width/2,y:height/2}:state.mouse;
    if((type==='strafe'||type==='wave')&&target&&state.pointerInside&&point.depth>.14&&Math.hypot(aim.x-point.x,aim.y-point.y)<=point.r){
      state.onTime+=dt;state.score=Math.floor(state.onTime*100);startTrackSound();
    }else stopTrackSound();
    if(state.mode!=='3d'&&(type==='strafe'||type==='wave')&&target&&now-state.lastTrail>45){
      state.trail.push({x:point.x,y:point.y});if(state.trail.length>110)state.trail.shift();state.lastTrail=now;
    }
    updateHUD();draw();if(state.remaining<=0)finishSession();
  }
  function animate(now){
    if(!state.running){frameId=0;return}
    const dt=Math.min(.04,Math.max(0,(now-state.lastFrame)/1000));state.lastFrame=now;update(dt,now);
    if(state.running)frameId=requestAnimationFrame(animate);
  }
  function updateHUD(){
    const tries=state.hits+state.misses;$('#scoreValue').textContent=state.score.toLocaleString('es-ES');
    const accuracy=drills[state.drill].group==='TRACKING'
      ?(state.startedAt?Math.round(state.onTime/Math.max(.1,(performance.now()-state.startedAt)/1000)*100):0)
      :(tries?Math.round(state.hits/tries*100):0);
    $('#accuracyValue').textContent=accuracy+'%';
  }
  function audioContext(){
    if(!state.audio)state.audio=new(window.AudioContext||window.webkitAudioContext)();
    if(state.audio.state==='suspended')state.audio.resume();return state.audio;
  }
  function synthHit(){
    try{
      const ac=audioContext(),osc=ac.createOscillator(),gain=ac.createGain();
      osc.type='sine';osc.frequency.setValueAtTime(760,ac.currentTime);osc.frequency.exponentialRampToValueAtTime(310,ac.currentTime+.07);
      gain.gain.setValueAtTime(.12,ac.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ac.currentTime+.1);
      osc.connect(gain).connect(ac.destination);osc.start();osc.stop(ac.currentTime+.11);
    }catch(_){}
  }
  function playHit(){
    const audio=$('#hitAudio');
    try{audio.currentTime=0;audio.volume=.47;const playing=audio.play();if(playing&&playing.catch)playing.catch(synthHit)}
    catch(_){synthHit()}
  }
  function playMiss(){
    try{
      const ac=audioContext(),osc=ac.createOscillator(),gain=ac.createGain();
      osc.type='triangle';osc.frequency.setValueAtTime(180,ac.currentTime);osc.frequency.exponentialRampToValueAtTime(90,ac.currentTime+.12);
      gain.gain.setValueAtTime(.045,ac.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ac.currentTime+.14);
      osc.connect(gain).connect(ac.destination);osc.start();osc.stop(ac.currentTime+.15);
    }catch(_){}
  }
  function startTrackSound(){
    if(state.trackSound)return;
    try{
      const ac=audioContext(),tones=[
        {frequency:220,type:'triangle',volume:.18},
        {frequency:329.63,type:'sine',volume:.09}
      ].map(tone=>{
        const osc=ac.createOscillator(),gain=ac.createGain();
        osc.type=tone.type;osc.frequency.value=tone.frequency;gain.gain.value=tone.volume;
        osc.connect(gain).connect(ac.destination);osc.start();return {osc:osc,gain:gain};
      });
      state.trackSound=tones;
    }catch(_){}
  }
  function stopTrackSound(){
    if(!state.trackSound)return;
    try{state.trackSound.forEach(tone=>{tone.gain.gain.setTargetAtTime(.0001,state.audio.currentTime,.04);tone.osc.stop(state.audio.currentTime+.16)})}catch(_){}
    state.trackSound=null;
  }
  function hitAtCursor(event){
    const isFlick=drills[state.drill].group==='FLICK';
    if(!state.running||!isFlick)return;
    if(state.mode!=='3d'&&event){
      const rect=canvas.getBoundingClientRect();
      state.mouse.x=event.clientX-rect.left;state.mouse.y=event.clientY-rect.top;
    }
    const aim=state.mode==='3d'?{x:width/2,y:height/2}:state.mouse;
    // Select the nearest overlapping target so dense grids never feel stuck.
    let index=-1,bestDistance=Infinity;
    state.targets.forEach((target,targetIndex)=>{
      const point=projectTarget(target);
      const distance=Math.hypot(aim.x-point.x,aim.y-point.y);
      if(point.depth>.14&&distance<=point.r&&distance<bestDistance){index=targetIndex;bestDistance=distance}
    });
    if(index<0){state.misses++;playMiss();updateHUD();return}
    const type=drills[state.drill].type;
    state.hits++;state.score+=100;state.streak++;state.bestStreak=Math.max(state.bestStreak,state.streak);playHit();
    if(type==='single'){
      state.targets[index]=makeTarget(false);
    }else if(type==='five'||type==='grid'){
      state.targets.splice(index,1);
      if(!state.targets.length)createTargets();
    }else if(type==='sequence'){
      state.targets.splice(index,1);
      if(!state.sequence.length)state.sequence=shuffledCells().filter(cell=>!state.targets.some(target=>target.cell===cell));
      state.targets.push(cellTarget(state.sequence.shift(),true));
    }else state.targets[index]=makeTarget(false);
    updateHUD();draw();
  }
  function startSession(){
    if(state.running)return;
    canvas.focus({preventScroll:true});
    state.duration=Number($('#durationSelect').value);state.remaining=state.duration;
    state.targetSize=sizeMap[state.settings.size];state.score=state.hits=state.misses=state.onTime=state.streak=state.bestStreak=0;
    state.trail=[];state.startedAt=performance.now();state.lastFrame=state.startedAt;state.lastTrail=state.startedAt;
    state.nextTurn=state.startedAt+850+Math.random()*950;state.running=true;createTargets();
    $('#arenaWrap').classList.add('started');$('#arenaPrompt').textContent='SIGUE EL OBJETIVO';
    updateHUD();cancelAnimationFrame(frameId);frameId=requestAnimationFrame(animate);
  }
  function requestCameraLock(){
    if(state.mode!=='3d'||!canvas.requestPointerLock)return;
    try{const request=canvas.requestPointerLock();if(request&&request.catch)request.catch(()=>{})}catch(_){}
  }
  function setPointerPosition(event){
    const rect=canvas.getBoundingClientRect();
    state.mouse.x=event.clientX-rect.left;state.mouse.y=event.clientY-rect.top;
    state.pointerInside=state.mouse.x>=0&&state.mouse.y>=0&&state.mouse.x<=rect.width&&state.mouse.y<=rect.height;
  }
  function onPointerMove(event){
    if(state.mode==='3d'&&(state.pointerLocked||state.lookDrag)){
      state.yaw+=event.movementX*state.sensitivity*.0022;
      state.pitch=Math.max(-1.25,Math.min(1.25,state.pitch-event.movementY*state.sensitivity*.0022));
      draw();return;
    }
    if(state.mode==='3d'&&state.pointerLocked){state.mouse.x=width/2;state.mouse.y=height/2;state.pointerInside=true;return}
    setPointerPosition(event);
  }
  function onPointerDown(event){
    if(state.mode==='3d'&&event.button===2){event.preventDefault();state.lookDrag=true;canvas.setPointerCapture(event.pointerId);return}
    if(event.button!==0)return;
    if(state.mode==='3d'&&document.pointerLockElement===canvas){state.mouse.x=width/2;state.mouse.y=height/2;state.pointerInside=true}
    else setPointerPosition(event);
    if(!state.running){
      if(state.mode==='3d')requestCameraLock();
      startSession();return;
    }
    if(state.mode==='3d'&&!state.pointerLocked){requestCameraLock();return}
    if(drills[state.drill].group==='FLICK'){hitAtCursor(event);return}
  }
  function changeSpeed(speed){
    if(speed===state.settings.speed)return;
    const oldFactor=speedFactor();state.settings.speed=speed;const newFactor=speedFactor();
    state.targets.forEach(target=>{target.vx*=newFactor/oldFactor;target.vy*=newFactor/oldFactor});
    persist();applySelectedButtons();
  }
  function changeSize(size){
    state.settings.size=size;state.targetSize=sizeMap[size];
    state.targets.forEach(target=>{target.r=state.mode==='3d'?worldRadius():state.targetSize});
    persist();applySelectedButtons();draw();
  }
  function saveSensitivity(value){
    state.sensitivity=Number(value);state.settings.sensitivity=state.sensitivity;
    $('#cameraSensitivityValue').textContent=state.sensitivity.toFixed(1);persist();
  }
  function zoomCamera(direction){
    state.fov=Math.max(35,Math.min(85,state.fov+(direction==='in'?-5:5)));
    state.settings.fov=state.fov;persist();draw();
  }
  function switchMode(mode){
    if(mode===state.mode)return;
    state.running=false;stopTrackSound();cancelAnimationFrame(frameId);state.trail=[];state.targets=[];
    if(document.pointerLockElement)document.exitPointerLock();
    state.mode=mode;state.yaw=0;state.pitch=0;state.fov=state.settings.fov;
    document.body.classList.toggle('mode-3d',mode==='3d');applySelectedButtons();
    $('#resultModal').classList.add('hidden');$('#arenaWrap').classList.remove('started');
    $('#arenaPrompt').textContent=mode==='3d'?'MIRA ALREDEDOR PARA ENCONTRAR EL OBJETIVO':'LISTO CUANDO TÚ';
    $('#modeHint').textContent=mode==='3d'?'MOUSE PARA MIRAR · RUEDA O ± PARA ZOOM · SENSIBILIDAD AJUSTABLE':'APUNTA Y HAZ CLIC';
    resizeCanvas();
    if(mode==='3d'){startSession();requestCameraLock()}
  }
  function onWheel(event){
    if(state.mode!=='3d')return;
    event.preventDefault();zoomCamera(event.deltaY<0?'in':'out');
  }
  function openDrill(id){
    if(!drills[id])return;
    state.running=false;stopTrackSound();cancelAnimationFrame(frameId);
    if(document.pointerLockElement)document.exitPointerLock();
    state.mode='2d';state.targets=[];state.trail=[];state.yaw=0;state.pitch=0;
    document.body.classList.remove('mode-3d');
    state.drill=id;
    $('#gameName').textContent=drills[id].name.toUpperCase();$('#gameCategory').textContent=drills[id].group;
    $('#durationSelect').value='60';$('#arenaPrompt').textContent='LISTO CUANDO TÚ';
    $('#modeHint').textContent='APUNTA Y HAZ CLIC';
    $('#arenaWrap').classList.remove('started');$('#gameLayer').classList.remove('hidden');$('#resultModal').classList.add('hidden');
    document.body.style.overflow='hidden';
    document.body.classList.toggle('mode-3d',state.mode==='3d');applySelectedButtons();requestAnimationFrame(resizeCanvas);
  }
  function closeDrill(){
    state.running=false;stopTrackSound();cancelAnimationFrame(frameId);
    if(document.pointerLockElement)document.exitPointerLock();
    $('#resultModal').classList.add('hidden');$('#gameLayer').classList.add('hidden');$('#arenaWrap').classList.remove('started');
    document.body.style.overflow='';state.trail=[];draw();
  }
  function finishSession(){
    if(!state.running)return;
    const drill=drills[state.drill],elapsed=Math.max(.1,Math.min(state.duration,(performance.now()-state.startedAt)/1000));
    const accuracy=drill.group==='TRACKING'?Math.min(100,Math.round(state.onTime/elapsed*100)):(state.hits+state.misses?Math.round(state.hits/(state.hits+state.misses)*100):0);
    state.running=false;stopTrackSound();cancelAnimationFrame(frameId);
    if(document.pointerLockElement)document.exitPointerLock();
    const oldBest=Number(state.bests[state.drill])||0,newBest=state.score>oldBest;
    if(newBest){state.bests[state.drill]=state.score;persist();renderHomeScore(true)}
    $('#resultRecord').textContent=newBest?'NUEVA MARCA PERSONAL':'SESIÓN COMPLETADA';
    $('#resultTitle').textContent=newBest?'Nuevo récord.':'Buen trabajo.';
    $('#resultScore').textContent=state.score.toLocaleString('es-ES');
    $('#resultAccuracy').textContent=accuracy+'%';
    $('#resultHits').textContent=drill.group==='TRACKING'?state.onTime.toFixed(1)+' S':String(state.hits);
    $('#resultModal').classList.remove('hidden');
  }
  function resetSession(){
    state.running=false;stopTrackSound();cancelAnimationFrame(frameId);state.trail=[];
    $('#resultModal').classList.add('hidden');$('#arenaWrap').classList.remove('started');
    $('#arenaPrompt').textContent=state.mode==='3d'?'MIRA ALREDEDOR PARA ENCONTRAR EL OBJETIVO':'LISTO CUANDO TÚ';
    state.score=state.hits=state.misses=state.onTime=state.streak=state.bestStreak=0;
    $('#scoreValue').textContent='0';$('#accuracyValue').textContent='—';$('#timeValue').textContent=String($('#durationSelect').value);
    draw();
  }
  function startFromButton(){
    if(state.mode==='3d')requestCameraLock();
    startSession();
  }
  function startIntro(){
    beginHomeMusic();
    window.setTimeout(()=>{
      $('#intro').classList.add('out');$('#appShell').setAttribute('aria-hidden','false');
      $('#appShell').classList.add('ready');renderHomeScore(false);
    },window.matchMedia('(prefers-reduced-motion: reduce)').matches?900:5200);
  }
  function wire(){
    document.addEventListener('pointerdown',beginHomeMusic,{capture:true});
    document.addEventListener('keydown',beginHomeMusic,{capture:true});
    document.addEventListener('click',event=>{
      const drill=event.target.closest('[data-drill]');
      if(drill){openDrill(drill.dataset.drill);return}
      const mode=event.target.closest('[data-mode]');
      if(mode){switchMode(mode.dataset.mode);return}
      const speed=event.target.closest('[data-speed]');
      if(speed){changeSpeed(speed.dataset.speed);return}
      const size=event.target.closest('[data-size]');
      if(size){changeSize(size.dataset.size);return}
      const zoom=event.target.closest('[data-zoom]');
      if(zoom){zoomCamera(zoom.dataset.zoom);return}
    });
    $('#arenaStart').addEventListener('click',startFromButton);
    $('#musicToggle').addEventListener('click',toggleHomeMusic);
    $('#closeGame').addEventListener('click',closeDrill);
    $('#resetSession').addEventListener('click',resetSession);
    $('#playAgain').addEventListener('click',()=>{resetSession();startSession()});
    $('#resultHome').addEventListener('click',closeDrill);
    $('#cameraSensitivity').value=String(state.sensitivity);
    $('#cameraSensitivityValue').textContent=state.sensitivity.toFixed(1);
    $('#cameraSensitivity').addEventListener('input',event=>saveSensitivity(event.target.value));
    canvas.addEventListener('pointerdown',onPointerDown);
    canvas.addEventListener('pointermove',onPointerMove);
    canvas.addEventListener('pointerup',()=>{state.lookDrag=false});
    canvas.addEventListener('pointercancel',()=>{state.lookDrag=false});
    canvas.addEventListener('pointerleave',()=>{if(!state.pointerLocked){state.pointerInside=false;stopTrackSound()}});
    canvas.addEventListener('contextmenu',event=>event.preventDefault());
    canvas.addEventListener('wheel',onWheel,{passive:false});
    document.addEventListener('pointerlockchange',()=>{
      const locked=document.pointerLockElement===canvas;
      if(state.pointerLocked&&!locked)state.unlockedAt=performance.now();
      state.pointerLocked=locked;
      if(locked){state.mouse.x=width/2;state.mouse.y=height/2;state.pointerInside=true}
    });
    document.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&state.mode==='3d'&&performance.now()-state.unlockedAt<260)return;
      if(event.key==='Escape'&&!$('#gameLayer').classList.contains('hidden')){closeDrill();return}
      const active=document.activeElement;
      if(active&&['INPUT','SELECT','TEXTAREA'].includes(active.tagName))return;
      if(event.code==='Space'&&!$('#gameLayer').classList.contains('hidden')&&!state.running){event.preventDefault();startFromButton();return}
    });
    window.addEventListener('resize',resizeCanvas);
  }
  state.sensitivity=state.settings.sensitivity;state.fov=state.settings.fov;
  applySelectedButtons();wire();renderHomeScore(false);renderMusicToggle();startIntro();
})();

