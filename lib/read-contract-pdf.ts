import {pdfLines} from "./pdf-lines";
// The worker and PDF stay on this origin. Only the confirmed schedule is saved.
export async function readContractPdf(file:File) {
  if (file.size>20*1024*1024) throw Error("Escolha um PDF de até 20 MB.");
  const {getDocument,GlobalWorkerOptions}=await import("pdfjs-dist");
  GlobalWorkerOptions.workerSrc=(await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  const bytes=new Uint8Array(await file.arrayBuffer());
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  const task=getDocument({data:bytes,isEvalSupported:false,useSystemFonts:false,useWorkerFetch:false});
  try {
    const doc=await task.promise;
    if(doc.numPages>150) throw Error("Escolha um contrato com até 150 páginas.");
    const lines=await pdfLines(doc);
    if(!lines.length) throw Error("O PDF contém apenas imagens. Use a versão com texto selecionável emitida pelo banco.");
    return {text:lines.join("\n"),digest};
  } finally {await task.destroy();}
}
