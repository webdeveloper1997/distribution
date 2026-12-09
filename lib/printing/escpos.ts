import {wrap,type PrintDocument} from './formatter';
export function escpos(doc:PrintDocument,width=30,textScale:1|2=1){
 if(!Number.isInteger(width)||width<24||width>30)throw Error('Choose 24 to 30 characters per line.');
 // Standard mode, explicit Font A/spacing and a small safe margin on 384-dot paper.
 // No model-specific heat/density commands: those remain in printer/RawBT settings.
 const bytes:number[]=[0x1b,0x40,0x1b,0x4d,0,0x1b,0x21,0,0x1c,0x2e,0x1b,0x20,0,0x1d,0x4c,8,0,0x1d,0x57,112,1];
 for(const line of doc.lines){const size=line.large?0x11:textScale===2?0x01:0,spacing=line.large||textScale===2?60:30;bytes.push(0x1b,0x61,line.align==='center'?1:line.align==='right'?2:0,0x1b,0x45,line.bold?1:0,0x1d,0x21,size,0x1b,0x33,spacing);for(const row of wrap(line.text,line.large?Math.floor(width/2):width)){for(const char of row)bytes.push(char.charCodeAt(0));bytes.push(0x0a);}}
 bytes.push(0x1b,0x61,0,0x1b,0x45,0,0x1d,0x21,0,0x1b,0x32,0x1b,0x64,3);return new Uint8Array(bytes);
}
