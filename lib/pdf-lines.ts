import type {PDFDocumentProxy} from "pdfjs-dist";

export async function pdfLines(doc:PDFDocumentProxy) {
  const lines:string[]=[];
  for(let n=1;n<=doc.numPages;n++) {
    const page=await doc.getPage(n);
    const content=await page.getTextContent();
    const items=content.items.filter(item=>"str" in item && item.str.trim());
    const groups:{y:number;parts:{x:number;text:string}[]}[]=[];
    for(const item of items) {
      if(!("str" in item)) continue;
      const [x,y]=item.transform.slice(4);
      let group=groups.find(g=>Math.abs(g.y-y)<2);
      if(!group) groups.push(group={y,parts:[]});
      group.parts.push({x,text:item.str});
    }
    lines.push(...groups.sort((a,b)=>b.y-a.y).map(g=>g.parts.sort((a,b)=>a.x-b.x).map(p=>p.text).join(" ")));
    page.cleanup();
  }
  return lines;
}
