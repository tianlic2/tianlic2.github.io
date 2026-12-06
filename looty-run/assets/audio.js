/* Local Web Audio mix. The first player gesture unlocks the output. */
class StreetAudio {
  constructor() { this.ctx=null; this.muted=false; this.motor=null; this.patrolTone=null; this.voiceBuffers=new Map(); }
  unlock() {
    try {
      if(!this.ctx) {
        this.ctx=new (window.AudioContext||window.webkitAudioContext)();
        this.master=this.ctx.createGain(); this.master.gain.value=this.muted?0:.3;
        this.master.connect(this.ctx.destination);
        const n=this.ctx.sampleRate*.32|0;
        this.noise=this.ctx.createBuffer(1,n,this.ctx.sampleRate);
        const samples=this.noise.getChannelData(0);
        for(let i=0;i<n;i++) samples[i]=Math.random()*2-1;
      }
      if(this.ctx.state==='suspended') this.ctx.resume().catch(()=>{});
    } catch(_) {}
  }
  mute(on) { this.muted=on;if(on)this.quiet(); if(this.ctx)this.master.gain.setTargetAtTime(on?0:.30,this.ctx.currentTime,.035); }
  tone(f,g,d,vol,type='sine',delay=0) {
    if(!this.ctx||this.muted||this.ctx.state!=='running')return;
    const t=this.ctx.currentTime+delay,o=this.ctx.createOscillator(),a=this.ctx.createGain();
    o.type=type; o.frequency.setValueAtTime(f,t); o.frequency.exponentialRampToValueAtTime(Math.max(g,1),t+d);
    a.gain.setValueAtTime(.0002,t); a.gain.exponentialRampToValueAtTime(vol,t+.009); a.gain.exponentialRampToValueAtTime(.0002,t+d);
    o.connect(a);a.connect(this.master);o.start(t);o.stop(t+d+.015);o.onended=()=>{o.disconnect();a.disconnect()};
  }
  hiss(d,vol,freq,delay=0) {
    if(!this.ctx||this.muted||this.ctx.state!=='running')return;
    const t=this.ctx.currentTime+delay,b=this.ctx.createBufferSource(),f=this.ctx.createBiquadFilter(),a=this.ctx.createGain();
    b.buffer=this.noise;f.type='lowpass';f.frequency.value=freq;a.gain.setValueAtTime(vol,t);a.gain.exponentialRampToValueAtTime(.0002,t+d);
    b.connect(f);f.connect(a);a.connect(this.master);b.start(t,Math.random()*Math.max(0,this.noise.duration-d));b.stop(t+d);b.onended=()=>{b.disconnect();a.disconnect();f.disconnect()};
  }
  setTraffic(engine,siren) {
    if(!this.ctx||this.ctx.state!=='running'||this.muted)return;
    const t=this.ctx.currentTime;
    if(engine){
      if(!this.motor){
        const bus=this.ctx.createGain(),filter=this.ctx.createBiquadFilter();
        filter.type='lowpass';filter.Q.value=.8;bus.gain.value=.0001;
        const low=this.ctx.createOscillator(),upper=this.ctx.createOscillator();
        low.type='sawtooth';upper.type='triangle';low.connect(filter);upper.connect(filter);filter.connect(bus);bus.connect(this.master);
        const skid=this.ctx.createBufferSource(),band=this.ctx.createBiquadFilter(),tire=this.ctx.createGain();
        skid.buffer=this.noise;skid.loop=true;band.type='bandpass';band.Q.value=2.4;tire.gain.value=.0001;
        skid.connect(band);band.connect(tire);tire.connect(this.master);low.start();upper.start();skid.start();
        this.motor={low,upper,skid,band,filter,bus,tire,nodes:[low,upper,skid,band,filter,bus,tire]};
      }
      const v=this.motor,km=engine.speed*3.6;
      let gear=km<21?0:km<44?1:km<72?2:3;
      if(engine.collector&&v.gear!==undefined){
        // Hysteresis prevents a chatter of shifts while balancing throttle at a gear boundary.
        if(gear<v.gear&&km>[0,17,39,66][v.gear])gear=v.gear;
        if(gear!==v.gear){
          v.shiftEnd=t+.14;
          if(gear>v.gear){
            this.tone(162,67,.095,.24,'triangle');this.hiss(.052,.28,1300,.019);
          }
        }
      }
      v.gear=gear;
      const base=engine.sport?45:34;
      const revs=base+(km-[0,16,37,63][gear])*(engine.collector?2.35:.96)+engine.load*(engine.collector?15:8);
      const shifting=engine.collector&&v.shiftEnd>t;
      if(engine.collector&&engine.condition<85&&km>20&&t>=(v.rattleAt||0)){
        const wear=(100-engine.condition)/100;
        this.tone(245,164,.048,.12*wear,'triangle');this.hiss(.045,.26*wear,1530,.055);
        v.rattleAt=t+.55+Math.random()*.65;
      }
      v.low.frequency.setTargetAtTime(revs,t,.085);v.upper.frequency.setTargetAtTime(revs*2.006,t,.085);
      v.filter.frequency.setTargetAtTime(210+revs*(engine.collector?5.4:3.2)+engine.load*230,t,.1);
      const cranking=engine.collector&&t<this.motorCatchAt;
      const motorLevel=cranking?0:engine.collector?.12+.13*engine.load:.042+.025*engine.load;
      v.bus.gain.setTargetAtTime(motorLevel*(shifting?.28:1),t,shifting?.027:.09);
      v.band.frequency.setTargetAtTime(900+engine.slide*220,t,.055);
      v.tire.gain.setTargetAtTime(Math.min(.24,Math.max(0,engine.slide-.70)*.063),t,.075);
    }else this.dropVoices('motor');
    this.siren(siren);
  }
  siren(s){
    const c=this.ctx,t=c.currentTime;
    if(!s){
      const v=this.patrolTone;
      if(!v)return;
      if(v.fadingAt===null){
        v.fadingAt=t;v.bus.gain.setTargetAtTime(0,t,.48);
        v.filter.frequency.setTargetAtTime(550,t,.62);
      }
      if(t-v.fadingAt>3.0)this.dropVoices('patrolTone');
      return;
    }
    if(!this.patrolTone){
      const horn=c.createOscillator(),sweep=c.createOscillator(),width=c.createGain(),filter=c.createBiquadFilter();
      const bus=c.createGain(),pan=c.createStereoPanner?c.createStereoPanner():c.createGain();
      horn.type='sawtooth';sweep.type='sine';width.gain.value=210;filter.type='lowpass';filter.Q.value=.58;
      filter.frequency.value=s.cutoff;bus.gain.value=0;
      sweep.connect(width);width.connect(horn.frequency);horn.connect(filter);filter.connect(pan);pan.connect(bus);bus.connect(this.master);
      horn.start();sweep.start();this.patrolTone={horn,sweep,width,filter,pan,bus,fadingAt:null,nodes:[horn,sweep,width,filter,pan,bus]};
    }
    const v=this.patrolTone;v.fadingAt=null;v.distance=s.distance;
    v.bus.gain.setTargetAtTime(s.level,t,s.level>v.bus.gain.value?.28:.58);
    v.filter.frequency.setTargetAtTime(s.cutoff,t,.32);
    v.horn.frequency.setTargetAtTime(745*s.pitch,t,.23);
    v.width.gain.setTargetAtTime(220*s.pitch,t,.23);
    v.sweep.frequency.setTargetAtTime(s.search?.46:.66,t,.4);
    if(v.pan.pan)v.pan.pan.setTargetAtTime(s.pan*.91,t,.18);
  }
  voiceBuffer(id){
    let sample=this.voiceBuffers.get(id);
    if(sample)return sample;
    const clip=residentVoices[id];
    if(!clip)return null;
    const raw=atob(clip[1]);sample=this.ctx.createBuffer(1,raw.length/2,clip[0]);
    const a=sample.getChannelData(0);
    for(let i=0;i<a.length;i++){
      const word=raw.charCodeAt(2*i)|(raw.charCodeAt(2*i+1)<<8);a[i]=((word<<16)>>16)/32768;
    }
    this.voiceBuffers.set(id,sample);return sample;
  }
  speak(id,actor,urgent=false){
    const c=this.ctx;
    if(!c||c.state!=='running'||this.muted)return false;
    const sample=this.voiceBuffer(id);if(!sample)return false;
    this.stopSpeech();
    const source=c.createBufferSource(),filter=c.createBiquadFilter(),gain=c.createGain();
    const pan=c.createStereoPanner?c.createStereoPanner():c.createGain();
    source.buffer=sample;filter.type='lowpass';filter.Q.value=.65;gain.gain.value=0;
    source.connect(filter);filter.connect(pan);pan.connect(gain);gain.connect(this.master);
    const line={id,actor,urgent,source,filter,pan,gain};this.line=line;
    source.onended=()=>{[source,filter,pan,gain].forEach(n=>n.disconnect());if(this.line===line)this.line=null;};
    source.start();return true;
  }
  placeSpeech(distance,pan,occluded){
    const v=this.line;if(!v)return;
    const t=this.ctx.currentTime,reach=v.id==='callOut'?12:7;
    const level=(v.urgent?1.48:1.12)/(1+(distance/reach)**1.7);
    v.gain.gain.setTargetAtTime(level*(occluded?.45:1),t,.055);
    v.filter.frequency.setTargetAtTime(occluded?1150:Math.max(2200,7900-distance*180),t,.13);
    if(v.pan.pan)v.pan.pan.setTargetAtTime(pan*.82,t,.1);
  }
  stopSpeech(){
    if(!this.line)return;
    const v=this.line,t=this.ctx.currentTime;this.line=null;
    v.gain.gain.setTargetAtTime(0,t,.012);v.source.stop(t+.05);
  }
  dropVoices(key){
    const v=this[key];if(!v)return;this[key]=null;const t=this.ctx.currentTime;
    v.bus.gain.setTargetAtTime(.0001,t,.014);if(v.tire)v.tire.gain.setTargetAtTime(.0001,t,.014);
    const sources=v.nodes.filter(n=>typeof n.stop==='function');
    sources[0].onended=()=>{for(const node of v.nodes)node.disconnect();};
    sources.forEach(n=>n.stop(t+.08));
  }
  carAlarm(level,pan,cutoff,elapsed){
    if(!level){this.dropVoices('carHorn');return;}
    const c=this.ctx,t=c.currentTime;
    if(!this.carHorn){
      if(!this.hornSample){
        const rate=22050,buf=c.createBuffer(1,Math.round(.72*rate),rate),a=buf.getChannelData(0);
        let low=0,high=0;
        for(let i=0;i<rate*.31;i++){
          const sec=i/rate,rise=1-.045*Math.exp(-sec*50);
          low+=2*Math.PI*386*rise/rate;high+=2*Math.PI*488*rise/rate;
          const env=Math.max(0,Math.min(1,sec/.016,(.31-sec)/.038));
          a[i]=env*(.39*Math.sin(low)+.32*Math.sin(high)+.15*Math.sin(2*low)+.12*Math.sin(3*high));
        }
        this.hornSample=buf;
      }
      const source=c.createBufferSource(),bus=c.createGain(),filter=c.createBiquadFilter();
      const spatial=c.createStereoPanner?c.createStereoPanner():c.createGain();
      source.buffer=this.hornSample;source.loop=true;filter.type='lowpass';filter.frequency.value=cutoff;
      bus.gain.value=0;source.connect(filter);filter.connect(spatial);spatial.connect(bus);bus.connect(this.master);
      source.start(t,elapsed%source.buffer.duration);this.carHorn={bus,filter,spatial,nodes:[source,filter,spatial,bus]};
    }
    const h=this.carHorn;
    h.bus.gain.setTargetAtTime(level,t,.09);h.filter.frequency.setTargetAtTime(cutoff,t,.15);
    if(h.spatial.pan)h.spatial.pan.setTargetAtTime(pan*.9,t,.10);
  }
  bodyImpact(damage,scrape){
    const weight=.35+.65*Math.min(1,damage/19);
    this.tone(115,37,.24,.66*weight,'triangle');this.hiss(scrape?.29:.15,.84*weight,scrape?3400:2200);
    this.tone(367,198,.12,.35*weight,'triangle',.021);
    if(damage>=7){
      this.hiss(.10,.36*weight,4200,.12);this.tone(192,102,.09,.24*weight,'triangle',.19);
    }
  }
  bankAlarm(level,cutoff,pan){
    const c=this.ctx;
    if(!c||this.muted||c.state!=='running')return;
    if(!level){this.dropVoices('bellVoice');return;}
    if(!this.bellVoice){
      if(!this.bellSample){
        // A mechanical clapper striking a metal bowl in two trains, with a gap between them.
        const rate=22050,buf=c.createBuffer(1,Math.round(rate*1.76),rate),a=buf.getChannelData(0);
        for(const hit of [0,.095,.19,.285,.38,.475,.78,.875,.97,1.065,1.16]){
          const offset=Math.floor(hit*rate);
          for(let j=0;j<rate*.39;j++){
            const t=j/rate,phase=2*Math.PI*t;
            a[offset+j]+=(.40*Math.sin(483*phase)*Math.exp(-t*18)+.36*Math.sin(1473*phase)*Math.exp(-t*23)
              +.22*Math.sin(2418*phase)*Math.exp(-t*36))*Math.min(1,t*440);
          }
        }
        this.bellSample=buf;
      }
      const source=c.createBufferSource(),filter=c.createBiquadFilter(),bus=c.createGain();
      const spatial=c.createStereoPanner?c.createStereoPanner():c.createGain();
      source.buffer=this.bellSample;source.loop=true;filter.type='lowpass';filter.Q.value=.63;
      filter.frequency.value=cutoff;bus.gain.value=0;
      source.connect(filter);filter.connect(spatial);spatial.connect(bus);bus.connect(this.master);
      source.start();this.bellVoice={bus,filter,spatial,nodes:[source,filter,spatial,bus]};
    }
    const v=this.bellVoice,t=c.currentTime;
    v.filter.frequency.setTargetAtTime(cutoff,t,.16);v.bus.gain.setTargetAtTime(level,t,.18);
    if(v.spatial.pan)v.spatial.pan.setTargetAtTime(pan*.8,t,.12);
  }
  setRotor(level){
    if(!this.ctx||this.muted||level<=0){this.dropVoices('rotorVoice');return;}
    if(!this.rotorVoice){
      const c=this.ctx,noise=c.createBufferSource(),filter=c.createBiquadFilter(),chop=c.createOscillator(),depth=c.createGain(),pulses=c.createGain(),bus=c.createGain();
      noise.buffer=this.noise;noise.loop=true;filter.type='lowpass';filter.frequency.value=520;
      chop.frequency.value=13;pulses.gain.value=.55;depth.gain.value=.45;bus.gain.value=.0001;
      noise.connect(filter);filter.connect(pulses);chop.connect(depth);depth.connect(pulses.gain);
      pulses.connect(bus);bus.connect(this.master);noise.start();chop.start();
      this.rotorVoice={bus,nodes:[noise,chop,depth,filter,pulses,bus]};
    }
    this.rotorVoice.bus.gain.setTargetAtTime(.42*level,this.ctx.currentTime,.14);
  }
  ambience(state){
    if(!this.ctx||this.muted||this.ctx.state!=='running')return;
    if(!this.cityMix)this.cityMix=new CityMix(this);
    this.cityMix.update(state,!!this.line);
  }
  footstep(tile,run){
    if(!this.ctx||this.muted||this.ctx.state!=='running')return;
    this.leftFoot=!this.leftFoot;
    const weight=(this.leftFoot?1:.91)*(.94+Math.random()*.12)*(1+.27*run);
    this.tone(tile?173:133,55,.092,.22*weight,'triangle');
    this.hiss(tile?.047:.083,(tile?.33:.47)*weight,tile?3400:2200);
    this.tone(tile?710:275,tile?380:120,.031,.059*weight,'triangle',.028);
    if(tile)this.tone(335,153,.045,.043*weight,'triangle',.054);
  }
  quiet(){this.stopSpeech();this.dropVoices('carHorn');this.dropVoices('bellVoice');if(this.cityMix){this.cityMix.stop();this.cityMix=null;}this.dropVoices('rotorVoice');this.dropVoices('motor');this.dropVoices('patrolTone');}
  cue(s) {
    switch(s) {
      case 'till':this.hiss(.12,.19,1050);this.tone(1560,1490,.16,.12,'sine',.05);break;
      case 'notes':
        // Three unequal paper flicks, followed by the muted tap of the wrapped stack.
        this.hiss(.064,.56,5700);this.hiss(.09,.38,4200,.058);this.hiss(.047,.31,6300,.139);
        this.tone(164,74,.071,.16,'triangle',.174);break;
      case 'bullion':
        this.tone(145,57,.145,.53,'triangle');this.hiss(.032,.38,2850);
        for(const [hz,vol,decay] of [[574,.36,.32],[1197,.20,.23],[2481,.105,.14]]){
          this.tone(hz,hz*.993,decay,vol,'sine');
          this.tone(hz*.965,hz*.962,decay*.69,vol*.36,'sine',.078);
        }break;
      case 'can':this.tone(810,712,.065,.10,'triangle');this.hiss(.03,.065,1900);break;
      case 'paper':this.hiss(.055,.14,2200);break;
      case 'vaultOpen':
        this.hiss(.16,.22,1100);this.tone(118,56,.31,.32,'triangle');
        this.tone(71,49,.78,.18,'sawtooth',.16);this.tone(188,103,.12,.10,'triangle',.34);break;
      case 'vaultStop':this.hiss(.095,.16,600);this.tone(92,42,.21,.25,'triangle');break;
      case 'seal':this.tone(1240,980,.16,.18,'square');this.tone(980,770,.20,.12,'triangle',.17);break;
      case 'scanner':this.tone(1250,1260,.055,.065,'sine');break;
      case 'dispatch':this.tone(720,740,.10,.11);this.tone(960,960,.12,.10,'sine',.14);break;
      case 'mask':this.hiss(.13,.42,2100);this.tone(260,92,.16,.28,'triangle');break;
      case 'unmask':this.hiss(.12,.3,1400);this.tone(160,340,.15,.2);break;
      case 'drill':this.tone(120,220,.13,.09,'sawtooth');this.hiss(.09,.14,1400);break;
      case 'empty':this.tone(410,220,.025,.16,'triangle');break;
      case 'magOut':this.hiss(.065,.20,1500);break;
      case 'magIn':this.tone(580,210,.046,.3,'triangle');break;
      case 'smgShot':this.hiss(.065,.50,3100);this.tone(145,45,.085,.55,'triangle');break;
      case 'shot':this.hiss(.13,.66,4000);this.tone(180,38,.12,.65,'triangle');break;
      case 'swing':this.hiss(.12,.28,1900);break;
      case 'cash': [523,659,784,1047].forEach((f,i)=>this.tone(f,f*1.02,.19,.28,'sine',i*.07));break;
      case 'loot':this.hiss(.15,.25,1550);this.tone(523,784,.18,.26,'triangle');break;
      case 'crash':this.hiss(.30,.66,2300);this.tone(126,29,.28,.65,'triangle');break;
      case 'whistle':this.tone(1550,2070,.28,.2);break;
      case 'siren':this.tone(550,920,.52,.12,'triangle');this.tone(920,550,.52,.12,'triangle',.49);break;
      case 'jam':this.tone(950,140,.35,.3,'sawtooth');break;
      case 'heart':this.tone(86,41,.17,.55);this.tone(69,38,.14,.4,'sine',.2);break;
      case 'latch':this.hiss(.045,.14,2600);this.tone(335,172,.06,.19,'triangle');break;
      case 'coupeDoor':
        this.hiss(.040,.29,2800);this.tone(142,48,.18,.67,'triangle',.023);
        this.tone(360,178,.055,.17,'triangle',.063);break;
      case 'ignition':
        if(!this.ctx||this.muted||this.ctx.state!=='running')break;
        this.motorCatchAt=this.ctx.currentTime+.35;
        for(const d of [.13,.205,.28]){this.hiss(.057,.36,1400,d);this.tone(116,72,.064,.24,'sawtooth',d);}
        this.tone(58,148,.22,.36,'sawtooth',.34);this.tone(148,60,.32,.26,'triangle',.53);break;
      case 'door':this.hiss(.09,.25,890);this.tone(99,42,.12,.42,'triangle');break;
      case 'step':this.hiss(.055,.075,750);break;
      case 'fail':this.tone(141,44,.65,.28,'triangle');break;
    }
  }
}

/* A small stereo street bed, two moving vehicles, a conversational pair, and the market cases.
   Exterior sounds share one acoustic boundary. The refrigeration and player engine sit inside it. */
class CityMix {
  constructor(owner){
    const c=this.ctx=owner.ctx;
    this.nodes=[];this.sources=[];this.lines=new Set();this.turn=0;this.nextLine=c.currentTime+.35;
    const output=this.output=this.gain(owner.master,0);
    output.gain.setTargetAtTime(1,c.currentTime,.13);
    this.street=this.gain(output,1);
    this.window=this.filter(this.street,'lowpass',8500,.68);
    this.roadBed=this.gain(this.window,1);
    if(!owner.cityNoise){
      const rate=24000,n=rate*6,buf=c.createBuffer(1,n,rate),data=buf.getChannelData(0);
      for(let i=0;i<n;i++)data[i]=Math.random()*2-1;
      owner.cityNoise=buf;
    }
    this.noiseBuffer=owner.cityNoise;
    for(const side of [-1,1]){
      const spread=this.pan(this.roadBed,side*.72);
      const bed=this.gain(spread,.47);
      this.noise(this.filter(bed,'lowpass',390+side*64,.59));
      const band=this.filter(bed,'bandpass',810+side*60,.68);
      const wash=this.gain(band,.34);
      this.noise(wash);this.lfo(wash.gain,.068+side*.012,.17);
    }
    this.passes=[0,1].map((_,i)=>{
      const pan=this.pan(this.roadBed,0),level=this.gain(pan,0);
      const tire=this.filter(level,'bandpass',1250,.7);this.noise(tire);
      const engine=this.osc(this.filter(this.gain(level,.20),'lowpass',490,.65),'sawtooth',66+i*8);
      return {pan,level,tire,engine};
    });
    this.people=this.gain(this.window,0);
    this.peoplePan=this.pan(this.people,0);
    this.owner=owner;
    this.exchanges=[['gameAsk','gameReply'],['busAsk','busReply'],['coffeeAsk','coffeeReply'],['lunchAsk','lunchReply']];
    this.exchange=Math.floor(Math.random()*this.exchanges.length);
    this.fridge=this.gain(output,0);this.fridgePan=this.pan(this.fridge,0);
    const comp=this.gain(this.fridgePan,.43);
    this.osc(comp,'sine',59.4);this.osc(this.gain(comp,.73),'sine',118.8);
    this.osc(this.gain(comp,.24),'sine',178.2);this.lfo(comp.gain,.72,.025);
    const fan=this.filter(this.gain(this.fridgePan,1.05),'bandpass',520,.79);
    this.noise(fan);
  }
  node(n,dest){this.nodes.push(n);n.connect(dest);return n;}
  gain(dest,value){const n=this.node(this.ctx.createGain(),dest);n.gain.value=value;return n;}
  pan(dest,value){
    if(!this.ctx.createStereoPanner)return this.gain(dest,1);
    const n=this.node(this.ctx.createStereoPanner(),dest);n.pan.value=value;return n;
  }
  filter(dest,type,hz,q){const n=this.node(this.ctx.createBiquadFilter(),dest);n.type=type;n.frequency.value=hz;n.Q.value=q;return n;}
  osc(dest,type,hz){
    const n=this.node(this.ctx.createOscillator(),dest);n.type=type;n.frequency.value=hz;
    this.sources.push(n);n.start();return n;
  }
  lfo(param,hz,depth){this.osc(this.gain(param,depth),'sine',hz);}
  noise(dest){
    const n=this.node(this.ctx.createBufferSource(),dest);n.buffer=this.noiseBuffer;n.loop=true;
    this.sources.push(n);n.start(0,Math.random()*n.buffer.duration);return n;
  }
  update(s,speaking){
    const t=this.ctx.currentTime;
    this.output.gain.setTargetAtTime(speaking?.75:1,t,speaking?.09:.36);
    const smooth=(p,v,tau=.18)=>{if(p)p.setTargetAtTime(v,t,tau);};
    const inside=Math.max(s.enclosure,s.cabin?.79:0);
    smooth(this.window.frequency,8500*Math.pow(410/8500,inside),.23);
    smooth(this.street.gain,1-.74*inside,.23);
    for(let i=0;i<this.passes.length;i++){
      const v=this.passes[i],car=s.traffic[i];
      smooth(v.level.gain,car ? .96*Math.min(1,car.speed/4)/(1+(car.distance/9)**1.8):0);
      if(!car)continue;
      smooth(v.pan.pan,car.pan*.94);smooth(v.tire.frequency,850+Math.min(26,car.speed)*54+car.radial*18);
      smooth(v.engine.frequency,(49+i*8+car.speed*2.7)*(1+Math.max(-.12,Math.min(.12,car.radial/95))));
    }
    smooth(this.fridge.gain,s.fridge*.22);smooth(this.fridgePan.pan,s.fridgePan*.6);
    // Keep nearby consonants above the tire wash. Distant voices retain their distance fade.
    const talking=this.lines.size>0&&!speaking;
    smooth(this.roadBed.gain,talking?1-.49*s.talk:1,talking?.10:.36);
    smooth(this.people.gain,(speaking?.34:1.60)*s.talk);smooth(this.peoplePan.pan,s.talkPan*.78);
    if(!speaking&&s.talk>.025&&t>=this.nextLine){
      const n=this.ctx.createBufferSource(),reply=this.turn%2;
      this.streetLine=this.exchanges[this.exchange][reply];
      n.buffer=this.owner.voiceBuffer(this.streetLine);
      n.connect(this.peoplePan);n.start();
      this.lines.add(n);n.onended=()=>{n.disconnect();this.lines.delete(n);};
      this.nextLine=t+n.buffer.duration+(reply?2.1+Math.random()*2:.28+Math.random()*.28);
      if(reply)this.exchange=(this.exchange+1+Math.floor(Math.random()*(this.exchanges.length-1)))%this.exchanges.length;
      this.turn++;
    }
  }
  stop(){
    const t=this.ctx.currentTime;this.output.gain.setTargetAtTime(0,t,.014);
    for(const n of this.lines)n.stop(t+.09);
    this.sources[0].onended=()=>{for(const n of this.nodes)n.disconnect();};
    for(const n of this.sources)n.stop(t+.09);
  }
}
