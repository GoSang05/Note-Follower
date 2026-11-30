import { MicrophoneProcessor, type MicrophoneState } from './microphone';
import type { PitchOptions } from './pitch';

export type MicrophoneRequest = { type:'reset' } | {
  type:'frame'; generation:number; wave:Float32Array<ArrayBuffer>;
  sampleRate:number; at:number; sensitivity:number; options:PitchOptions;
};
export interface MicrophoneResult {
  wave:Float32Array<ArrayBuffer>; generation:number; notes:number[];
  level:number; state:MicrophoneState;
}
const processor = new MicrophoneProcessor();
const port = self as unknown as {
  onmessage: (event: MessageEvent<MicrophoneRequest>) => void;
  postMessage(data:MicrophoneResult, transfer:Transferable[]):void;
};
port.onmessage = ({data}) => {
  if(data.type === 'reset') { processor.reset(); return; }
  const result = processor.process(data.wave, data.sampleRate, data.at, data.sensitivity, data.options);
  port.postMessage({ wave:data.wave, generation:data.generation, notes:result.notes, level:result.analysis.rms, state:result.state }, [data.wave.buffer]);
};
