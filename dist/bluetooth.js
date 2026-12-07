// Protocol: https://sdk.sabera.glass/bluetooth-commands.html
// Advertisement UUID also used by the existing iOS app's AccessorySetupKit filter.
export const SABERA_ADVERTISEMENT = '00005536-0000-1000-8000-00805f9b34fb';
export const SABERA_SERVICE = 'f48a23c0-f69a-11e8-8eb2-f2801f1b9fd1';
const TX = 'f48a24c1-f69a-11e8-8eb2-f2801f1b9fd1';
const RX = 'f48a25c2-f69a-11e8-8eb2-f2801f1b9fd1';
export const deviceOptions = () => ({filters:[{services:[SABERA_ADVERTISEMENT]}],optionalServices:[SABERA_SERVICE]});
const le = n => [n&255,(n>>8)&255];
const tlv = (type,value) => [type,...le(value.length),...value];
export const packet = (command,payload) => new Uint8Array([1,command,128,...le(payload.length),...payload]);
export const clearCanvas = () => packet(0x1b,tlv(1,[1,0]));
// SDK 1.1.5 public BrightnessMuteConstants.RULER_COUNT = 5.
export function brightnessPackets(level) {
  if(!Number.isInteger(level)||level<1||level>5)throw new Error('明るさは1〜5で設定してください。');
  const key=name=>tlv(1,Array.from(new TextEncoder().encode(name)));
  return [packet(6,[...key('BRIGHTNESS_AUTO'),...tlv(3,[0,0])]),packet(6,[...key('BRIGHTNESS_LEVEL'),...tlv(2,le(level))])];
}
export function encodeRLE(gray) {
  const result=[];
  for(let i=0;i<gray.length;){let count=1;const value=gray[i]>>5;while(count<32&&i+count<gray.length&&(gray[i+count]>>5)===value)count++;result.push((value<<5)|(count-1));i+=count;}
  return new Uint8Array(result);
}
export function imagePackets(gray,width,height,{id=0,x=32,y=24}={}){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||x<0||y<0||x+width>576||y+height>360||id<0||id>7||gray.length!==width*height)throw new Error('表示画像の寸法が不正です。');
  const compressed=encodeRLE(gray);
  if(width*height*2+compressed.length>380000)throw new Error('グラスの画像容量を超えています。');
  const result=[];let at=0;
  const first=Array.from(compressed.subarray(0,191));at=first.length;
  result.push(packet(0x1b,tlv(3,[0x5a,at===compressed.length?0x6b:0x5a,id,...le(x),...le(y),...le(width),...le(height),...first])));
  while(at<compressed.length){const chunk=Array.from(compressed.subarray(at,at+200));at+=chunk.length;result.push(packet(0x1b,tlv(3,[at===compressed.length?0x6b:0x7c,at===compressed.length?0x6b:0x7c,...chunk])));}
  return result;
}
export function gestureFromPacket(value){
  const bytes=value instanceof DataView?new Uint8Array(value.buffer,value.byteOffset,value.byteLength):value;
  if(bytes.length<5||bytes[0]!==1||bytes[1]!==0x82||bytes[2]!==0x80)return null;
  const end=5+bytes[3]+(bytes[4]<<8);if(bytes.length<end)return null;
  for(let at=5;at+3<=end;){const type=bytes[at],length=bytes[at+1]+(bytes[at+2]<<8);at+=3;if(at+length>end)return null;if(type===1&&length===1)return bytes[at];at+=length;}
  return null;
}
export class SaberaBluetooth {
  constructor({bluetooth=globalThis.navigator?.bluetooth,onState=()=>{},onGesture=()=>{}}={}){this.bluetooth=bluetooth;this.onState=onState;this.onGesture=onGesture;this.version=0;this.pending=null;this.pendingBrightness=null;this.running=false;}
  get connected(){return !!this.device?.gatt?.connected&&!!this.tx;}
  async connect(){
    if(!this.bluetooth)throw new Error('Bluetooth接続はPC版Chrome / Edgeでお試しください。HTTPSまたはlocalhostが必要です。');
    if(this.connecting)return;
    this.connecting=true;this.onState('connecting','SABERAを選択してください');
    let device;
    try{
      device=await this.bluetooth.requestDevice(deviceOptions());
      this.device=device;this.version++;
      device.addEventListener('gattserverdisconnected',()=>{if(this.device===device)this.reset('接続が切れました');});
      const server=await device.gatt.connect();
      const service=await server.getPrimaryService(SABERA_SERVICE);
      this.tx=await service.getCharacteristic(TX);
      if(!this.tx.properties.write&&!this.tx.properties.writeWithoutResponse)throw new Error('SABERAの送信チャンネルを利用できません。');
      this.rx=await service.getCharacteristic(RX);
      await this.rx.startNotifications();
      this.rx.addEventListener('characteristicvaluechanged',event=>{if(this.device!==device)return;const key=gestureFromPacket(event.target.value);if(key!==null)this.onGesture(key);});
      await this.write(clearCanvas());
      this.onState('connected','接続済み · TAB送信の準備ができました');
    }catch(error){device?.gatt?.disconnect();this.reset('未接続');throw error;}
    finally{this.connecting=false;}
  }
  reset(message){this.version++;this.device=null;this.tx=null;this.rx=null;this.pending=null;this.pendingBrightness=null;this.onState('disconnected',message);}
  disconnect(){const device=this.device;this.reset('未接続');device?.gatt?.disconnect();}
  async write(bytes){
    if(!this.connected)throw new Error('SABERAとの接続が切れました。');
    if(this.tx.properties.write)await this.tx.writeValueWithResponse(bytes);
    else{await this.tx.writeValueWithoutResponse(bytes);await new Promise(resolve=>setTimeout(resolve,12));}
  }
  queue(gray,width,height){
    if(!this.connected)return;
    this.pending={gray,width,height};
    if(!this.running)this.drain();
  }
  setBrightness(level){
    brightnessPackets(level);
    if(!this.connected)return;
    this.pendingBrightness=level;
    if(!this.running)this.drain();
  }
  async drain(){
    this.running=true;const version=this.version;
    try{
      while((this.pending||this.pendingBrightness!==null)&&this.connected&&version===this.version){
        if(this.pendingBrightness!==null){
          const level=this.pendingBrightness;this.pendingBrightness=null;
          this.onState('setting','明るさを設定しています…');
          for(const bytes of brightnessPackets(level)){
            if(version!==this.version||!this.connected)return;
            await this.write(bytes);
          }
          if(version===this.version)this.onState('connected',`明るさ ${level} / 5 を送信しました`);
          continue;
        }
        const frame=this.pending;this.pending=null;this.onState('sending','4小節のTABを送信中…');
        for(const bytes of imagePackets(frame.gray,frame.width,frame.height)){
          if(version!==this.version||!this.connected)return;
          await this.write(bytes);
        }
        if(version===this.version)this.onState('connected','TAB送信済み · 表示はグラスで確認してください');
      }
    }catch(error){if(version===this.version){this.pending=null;this.pendingBrightness=null;this.onState('error','グラスへの送信に失敗しました。再送または再接続してください。');}}
    finally{this.running=false;if((this.pending||this.pendingBrightness!==null)&&this.connected)this.drain();}
  }
}
