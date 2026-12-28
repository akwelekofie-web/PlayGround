import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const canvas = document.querySelector('#game');
const renderer = new THREE.WebGLRenderer({canvas, antialias:false, powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020202);
scene.fog = new THREE.Fog(0x020202, 18, 95);
const camera = new THREE.PerspectiveCamera(76, innerWidth/innerHeight, .08, 260);
const clock = new THREE.Clock();

const player = {x:0,y:1.75,z:10,vx:0,vy:0,vz:-12,yaw:0,pitch:0,ground:false,sliding:false,wallChain:0,wallTimer:0,airCharges:4,airCooldown:0,meters:0,checkpoint:0};
const keys = new Set();
let running=false, paused=false, shake=0, eyeZ=24, eyeX=0, parryCooldown=0, audioCtx=null, humGain=null;

const wallUniforms={uPlayer:{value:new THREE.Vector3()},uTime:{value:0}};
const floorUniforms={uPlayer:{value:new THREE.Vector3()},uTime:{value:0}};
const wallMaterial=new THREE.ShaderMaterial({uniforms:wallUniforms,side:THREE.DoubleSide,vertexShader:`varying vec3 vWorld;void main(){vec4 w=modelMatrix*vec4(position,1.);vWorld=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,fragmentShader:`uniform vec3 uPlayer;uniform float uTime;varying vec3 vWorld;void main(){float d=length(vec2(vWorld.x-uPlayer.x,vWorld.z-uPlayer.z));float glow=1.-smoothstep(2.,17.,d);float gx=abs(fract(vWorld.z*.5)-.5),gy=abs(fract(vWorld.y*.5)-.5);float line=1.-step(.025,min(gx,gy));float seam=1.-step(.012,min(abs(fract(vWorld.z*.125)-.5),abs(fract(vWorld.y*.125)-.5)));float base=mix(.006,.96,glow);float ink=mix(.86,.035,smoothstep(3.4,9.,d));ink=mix(ink,.98,1.-smoothstep(1.,3.,d));float c=max(base,line*ink*.82);c=max(c,seam*glow*.16);gl_FragColor=vec4(vec3(c),1.);}`});
const floorMaterial=new THREE.ShaderMaterial({uniforms:floorUniforms,side:THREE.DoubleSide,vertexShader:`varying vec3 vWorld;void main(){vec4 w=modelMatrix*vec4(position,1.);vWorld=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,fragmentShader:`uniform vec3 uPlayer;varying vec3 vWorld;void main(){float d=length(vWorld.xz-uPlayer.xz);float glow=1.-smoothstep(3.,24.,d);vec2 g=abs(fract(vWorld.xz*vec2(1.,.5))-.5);float line=1.-step(.012,min(g.x,g.y));float c=max(mix(.008,.63,glow),line*mix(.42,.02,smoothstep(4.,12.,d)));gl_FragColor=vec4(vec3(c),1.);}`});
const whiteMat=new THREE.MeshBasicMaterial({color:0xe8e8e6});
const world=new THREE.Group(); scene.add(world);

function box(w,h,d,x,y,z,mat=wallMaterial){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);world.add(m);return m}
function buildCourse(){
  box(20,.15,180,0,-.08,-80,floorMaterial);
  box(.3,12,180,-10,6,-80); box(.3,12,180,10,6,-80);
  for(let z=-10;z>-170;z-=14){
    const gap= z%28===-10 ? -3 : 3;
    box(.35,12,1.2,-10+(gap*.15),6,z,wallMaterial);
    box(.35,12,1.2,10-(gap*.15),6,z,wallMaterial);
  }
}
buildCourse();

// Floating chase eye
const eye=new THREE.Group();
const aura=new THREE.Mesh(new THREE.SphereGeometry(1.8,12,8),new THREE.MeshBasicMaterial({color:0x000000,side:THREE.BackSide}));eye.add(aura);
const sclera=new THREE.Mesh(new THREE.SphereGeometry(.72,16,10),whiteMat);eye.add(sclera);
const pupil=new THREE.Mesh(new THREE.SphereGeometry(.28,12,8),new THREE.MeshBasicMaterial({color:0x050505}));pupil.position.z=-.70;eye.add(pupil);
scene.add(eye);

function initAudio(){
  if(audioCtx) return;
  audioCtx=new (window.AudioContext||window.webkitAudioContext)();
  const osc=audioCtx.createOscillator(), gain=audioCtx.createGain(), filter=audioCtx.createBiquadFilter();
  osc.type='sawtooth'; osc.frequency.value=42; filter.type='lowpass'; filter.frequency.value=180; gain.gain.value=.025;
  osc.connect(filter).connect(gain).connect(audioCtx.destination); osc.start(); humGain=gain;
}
function tone(freq,duration=.08,volume=.05){if(!audioCtx)return;const o=audioCtx.createOscillator(),g=audioCtx.createGain();o.type='square';o.frequency.value=freq;g.gain.setValueAtTime(volume,audioCtx.currentTime);g.gain.exponentialRampToValueAtTime(.001,audioCtx.currentTime+duration);o.connect(g).connect(audioCtx.destination);o.start();o.stop(audioCtx.currentTime+duration)}

function toast(text){const el=document.querySelector('#toast');el.innerHTML=text;el.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove('show'),900)}

function resetPlayer(){Object.assign(player,{x:0,y:1.75,z:10,vx:0,vy:0,vz:-12,yaw:0,pitch:0,ground:false,sliding:false,wallChain:0,wallTimer:0,airCharges:4,airCooldown:0,meters:0,checkpoint:0});eyeZ=24;eyeX=0;document.querySelector('#caught').classList.add('hidden')}

function start(){initAudio();audioCtx?.resume();resetPlayer();running=true;paused=false;document.querySelector('#intro').classList.add('hidden');document.querySelector('#pause-tag').classList.remove('show');canvas.requestPointerLock?.()}

document.querySelector('#start-button').addEventListener('click',start);
document.querySelector('#retry-button').addEventListener('click',start);
window.addEventListener('keydown',e=>{keys.add(e.code);if(e.code==='KeyR'&&running){resetPlayer();return}if(e.code==='KeyE')parry()});
window.addEventListener('keyup',e=>keys.delete(e.code));
document.addEventListener('pointerlockchange',()=>{if(running){paused=document.pointerLockElement!==canvas;document.querySelector('#pause-tag').classList.toggle('show',paused)}});
canvas.addEventListener('click',()=>{if(running&&!paused)canvas.requestPointerLock?.()});
window.addEventListener('mousemove',e=>{if(document.pointerLockElement===canvas&&running&&!paused){player.yaw-=e.movementX*.0022;player.pitch-=e.movementY*.0022;player.pitch=Math.max(-1.25,Math.min(1.25,player.pitch))}});

// Touch controls and look
for(const b of document.querySelectorAll('[data-key]')){const code=b.dataset.key;b.addEventListener('pointerdown',e=>{e.prevent();keys.add(code);b.classList.add('active')});b.addEventListener('pointerup',()=>{keys.delete(code);b.classList.remove('active')});b.addEventListener('pointercancel',()=>{keys.delete(code);b.classList.remove('active')})}
let touchLook=null;canvas.addEventListener('touchstart',e=>{const t=e.changedTouches[0];touchLook={x:t.clientX,y:t.clientY}}, {passive:true});canvas.addEventListener('touchmove',e=>{if(!touchLook||!running)return;const t=e.changedTouches[0];player.yaw-=((t.clientX-touchLook.x)*.004);player.pitch-=((t.clientY-touchLook.y)*.004);player.pitch=Math.max(-1.25,Math.min(1.25,player.pitch));touchLook.x=t.clientX;touchLook.y=t.clientY},{passive:true});

function parry(){
  if(!running||parryCooldown>0)return;
  const distance=Math.abs(player.z-eyeZ); parryCooldown=1.1;
  if(distance<8){player.vz+=18;eyeZ+=12;shake=.8;toast('PROXIMITY PARRY');tone(90,.18,.11);document.querySelector('#parry-flash').classList.add('show');setTimeout(()=>document.querySelector('#parry-flash').classList.remove('show'),140)}
  else toast('PARRY MISSED');
}

function endGame(){running=false;document.exitPointerLock?.();document.querySelector('#final-distance').textContent=Math.floor(player.meters);const best=Math.max(Number(localStorage.afterimageBest||0),Math.floor(player.meters));localStorage.afterimageBest=best;document.querySelector('#best').textContent=String(best).padStart(3,'0')+' M';document.querySelector('#caught').classList.remove('hidden');tone(38,1,.14)}

function update(dt){
  if(!running||paused)return;
  dt=Math.min(dt,.035); parryCooldown=Math.max(0,parryCooldown-dt); player.airCooldown=Math.max(0,player.airCooldown-dt);
  if(player.airCooldown===0)player.airCharges=Math.min(4,4);

  const forward=(keys.has('KeyW')?1:0)-(keys.has('KeyS')?.45:0);
  const strafe=(keys.has('KeyD')?1:0)-(keys.has('KeyA')?1:0);
  const sin=Math.sin(player.yaw),cos=Math.cos(player.yaw);
  const speedTarget=forward*10;
  player.vx+=(cos*strafe*9-sin*forward*2-player.vx)*Math.min(1,dt*7);
  player.vz+=(forward? -cos*speedTarget-player.vz : -12-player.vz)*Math.min(1,dt*.8);
  const slide=keys.has('ShiftLeft')&&!player.ground;
  if(slide&&!player.sliding){player.sliding=true;player.vz-=4;tone(55,.06,.025)}
  if(!slide)player.sliding=false;
  player.vy-=20*dt;

  player.x+=player.vx*dt; player.z+=player.vz*dt; player.y+=player.vy*dt;
  if(player.y<=1.75){player.y=1.75;player.vy=0;player.ground=true}else player.ground=false;

  // wall kicks and wall bounce
  let wallSide=0;
  if(player.x>8.7){player.x=8.7;wallSide=1}else if(player.x<-8.7){player.x=-8.7;wallSide=-1}
  if(wallSide&&(keys.has('Space')||player.sliding)&&!player.ground){player.wallChain++;player.wallTimer=1.2;player.vx=-wallSide*(13+player.wallChain*1.5);player.vy=7.8+Math.min(player.wallChain,4)*.7;player.vz-=Math.abs(player.vz)*.15+1.5;player.ground=false;keys.delete('Space');toast(`WALL KICK <b>×${player.wallChain}</b>`);shake=.18;tone(110+player.wallChain*15,.09,.07)}
  if(player.wallTimer>0)player.wallTimer-=dt;else player.wallChain=0;

  // hold jump / air burst
  if(keys.has('Space')&&player.ground){player.vy=8.2;player.ground=false;keys.delete('Space');tone(150,.07,.06)}
  if(keys.has('KeyE')&&parryCooldown<=0)keys.delete('KeyE');

  // eye is always moving toward the runner
  const distanceToEye=Math.abs(player.z-eyeZ);
  const threat=THREE.MathUtils.clamp(1-distanceToEye/28,0,1);
  eyeZ+=(player.z-eyeZ)*dt*.18-eyeZ*0; eyeZ=Math.max(player.z+4,eyeZ- (1.8+threat*2.2)*dt);
  eyeX+=(player.x-eyeX)*dt*1.2;

  player.meters=Math.max(player.meters,-player.z+10);
  if(distanceToEye<2.2)endGame();
  if(player.z<-155){player.z=10;player.checkpoint++;toast('SECTOR LOOP');}

  wallUniforms.uPlayer.value.set(player.x,player.y,player.z);floorUniforms.uPlayer.value.copy(wallUniforms.uPlayer.value);wallUniforms.uTime.value+=dt;floorUniforms.uTime.value+=dt;
}

function render(){
  const dt=clock.getDelta();update(dt);
  eye.position.set(eyeX,player.y+1.2+(Math.sin(performance.now*.003)*.12),eyeZ);
  eye.lookAt(camera.position);
  const fov=76+Math.min(18,Math.hypot(player.vx,player.vz)*.55)+shake*8;camera.fov+=(fov-camera.fov)*.08;camera.updateProjectionMatrix();
  shake*=.86;
  camera.position.set(player.x+(Math.random()-.5)*shake,player.y+(Math.random()-.5)*shake,player.z);
  camera.rotation.set(player.pitch,player.yaw,player.sliding?Math.sin(performance.now*.02)*.035:0,'YXZ');
  renderer.render(scene,camera);

  const speed=Math.round(Math.hypot(player.vx,player.vz)*3.2);
  document.querySelector('#speed').textContent=String(speed).padStart(3,'0');document.querySelector('#speed-bar').style.width=Math.min(100,speed/3)+'%';
  document.querySelector('#distance').textContent=String(Math.floor(player.meters)).padStart(3,'0');
  const eyeDist=Math.abs(player.z-eyeZ), threat=THREE.MathUtils.clamp(1-eyeDist/28,0,1);
  document.querySelector('#echo-bar').style.width=(20+threat*80)+'%';document.querySelector('#echo-state').textContent=eyeDist<8?'CLOSE / RUN':'FAR / LISTEN';
  document.querySelector('#charges').querySelectorAll('i').forEach((el,i)=>el.classList.toggle('empty',i>=player.airCharges));document.querySelector('#cooldown').textContent=player.airCooldown>0?player.airCooldown.toFixed(1)+' SEC':player.airCharges+' READY';
  if(humGain&&audioCtx)humGain.gain.setTargetAtTime(.018+threat*.055,audioCtx.currentTime,.08);
  requestAnimationFrame(render);
}

window.addEventListener('resize',()=>{renderer.setSize(innerWidth,innerHeight,false);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix()});
document.querySelector('#best').textContent=String(localStorage.afterimageBest||0).padStart(3,'0')+' M';
render();