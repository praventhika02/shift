export async function monoWav(blob: Blob) {
  const decoded = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer());
  const frames = decoded.length;
  const data = new ArrayBuffer(44 + frames * 2);
  const view = new DataView(data);
  const tag = (offset: number, name: string) => {
    Array.from(name).forEach((value, index) => view.setUint8(offset + index, value.charCodeAt(0)));
  };
  tag(0,"RIFF"); view.setUint32(4,36+frames*2,true); tag(8,"WAVE"); tag(12,"fmt ");
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
  view.setUint32(24,16000,true); view.setUint32(28,32000,true);
  view.setUint16(32,2,true); view.setUint16(34,16,true); tag(36,"data"); view.setUint32(40,frames*2,true);
  const channels = Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i));
  for (let i=0;i<frames;i++) {
    const sample=channels.reduce((sum,channel)=>sum+channel[i],0)/channels.length;
    view.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,sample))*32767),true);
  }
  return new Blob([data],{type:"audio/wav"});
}
