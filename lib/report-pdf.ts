// Local image-backed A4 PDF. Browser-shaped text remains identical to PNG output.
// No uploads, remote services, fonts, or database storage are required.
export function imagePagesPdf(pages:{jpeg:Uint8Array;width:number;height:number}[]):Uint8Array<ArrayBuffer>{
 if(!pages.length)throw Error('The report has no pages.');
 const encode=(s:string)=>new TextEncoder().encode(s),chunks:Uint8Array[]=[encode('%PDF-1.4\n')],offsets=[0];let length=chunks[0].length;
 function append(data:Uint8Array){chunks.push(data);length+=data.length;}
 function object(id:number,body:string,stream?:Uint8Array){offsets[id]=length;append(encode(id+' 0 obj\n'+body+(stream?'\nstream\n':'\n')));if(stream){append(stream);append(encode('\nendstream\n'));}append(encode('endobj\n'));}
 object(1,'<< /Type /Catalog /Pages 2 0 R >>');object(2,`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')}] >>`);
 pages.forEach((p,i)=>{const id=3+i*3;object(id,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Report ${id+1} 0 R >> >> /Contents ${id+2} 0 R >>`);object(id+1,`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`,p.jpeg);const content=encode('q 595.28 0 0 841.89 0 0 cm /Report Do Q');object(id+2,`<< /Length ${content.length} >>`,content);});
 const xref=length;append(encode(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
 const bytes=new Uint8Array(length);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}return bytes;
}
