class NoteFollowerCapture extends AudioWorkletProcessor {
  constructor(){super();this.buffer=new Float32Array(2048);this.cursor=0;}
  process(inputs){
    const channels=inputs[0];if(!channels?.length)return true;
    for(let i=0;i<channels[0].length;i++){
      let value=0;for(const channel of channels)value+=channel[i]/channels.length;
      this.buffer[this.cursor++]=value;
      if(this.cursor===this.buffer.length){this.port.postMessage({samples:this.buffer,endTime:(currentFrame+i+1)/sampleRate},[this.buffer.buffer]);this.buffer=new Float32Array(2048);this.cursor=0;}
    }
    return true;
  }
}
registerProcessor('note-follower-capture',NoteFollowerCapture);
