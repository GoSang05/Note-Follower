// Public domain melody; this short practice arrangement is part of this project.
export function demoXml(): string {
  const bars = [
    [64,64,65,67], [67,65,64,62], [60,60,62,64], [64,62,62],
    [64,64,65,67], [67,65,64,62], [60,60,62,64], [62,60,60],
    [62,62,64,60], [62,64,65,64,60], [62,64,65,64,62], [60,62,55],
    [64,64,65,67], [67,65,64,62], [60,60,62,64], [62,60,60],
  ];
  const pitch = (midi: number) => `<pitch><step>${['C','C','D','D','E','F','F','G','G','A','A','B'][midi % 12]}</step><octave>${Math.floor(midi / 12)-1}</octave></pitch>`;
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>Ode to Joy</work-title></work><identification><creator type="composer">Ludwig van Beethoven</creator></identification><defaults><scaling><millimeters>7</millimeters><tenths>40</tenths></scaling></defaults><part-list><score-part id="P1"><part-name>Piano</part-name><part-abbreviation>Pno.</part-abbreviation><score-instrument id="I1"><instrument-name>Piano</instrument-name></score-instrument><midi-instrument id="I1"><midi-channel>1</midi-channel><midi-program>1</midi-program></midi-instrument></score-part></part-list><part id="P1">${bars.map((bar, i) => {
    const durations = bar.length === 3 ? [2,1,1] : bar.length === 5 ? [1,0.5,0.5,1,1] : [1,1,1,1];
    return `<measure number="${i+1}">${i === 0 ? '<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>' : ''}${bar.map((midi,j) => `<note>${pitch(midi)}<duration>${durations[j]*2}</duration><voice>1</voice><type>${durations[j] === 2 ? 'half' : durations[j] === .5 ? 'eighth' : 'quarter'}</type><stem>up</stem><staff>1</staff></note>`).join('')}<backup><duration>8</duration></backup><note>${pitch(i % 4 === 1 || i % 4 === 3 ? 43 : 48)}<duration>8</duration><voice>2</voice><type>whole</type><staff>2</staff></note>${i === 15 ? '<barline location="right"><bar-style>light-heavy</bar-style></barline>' : ''}</measure>`;
  }).join('')}</part></score-partwise>`;
}
