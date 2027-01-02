"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch, downloadApiFile } from "@/lib/api-client";

type Evidence = { id:string; reference:string; filename:string; bytes:number; createdAt:string };
type Invoice = { id:string; invoiceNo:string; taxBasisReference?:string|null };

export function DocumentPicker({file, onChange, disabled, onInvalid}: {
  file: File|null; onChange:(file:File|null)=>void; disabled:boolean; onInvalid?:(invalid:boolean)=>void;
}) {
  const [error,setError] = useState("");
  return <div className="field" style={{minWidth:0}}>
    <label>Supporting file
      <input key={file ? "selected" : "empty"} type="file" disabled={disabled}
        style={{width:"100%", display:file ? "none" : "block"}}
        accept="application/pdf,image/png,image/jpeg" onChange={event=>{
          const next=event.target.files?.[0];
          if(!next) return;
          if(!["application/pdf","image/png","image/jpeg"].includes(next.type) || !next.size || next.size>8388608){
            onInvalid?.(true);
            setError("Choose a non-empty PDF, PNG or JPEG up to 8 MB.");
            event.target.value="";
            return;
          }
          onInvalid?.(false);
          setError("");
          onChange(next);
        }}/>
    </label>
    {file && <div className="actions" style={{overflowWrap:"anywhere"}}>
      {file.name} · {Math.ceil(file.size/1024)} KB
      <button type="button" className="btn btn-small" disabled={disabled} onClick={()=>onChange(null)}>Remove</button>
    </div>}
    {error && <div role="alert">{error} <button type="button" className="btn btn-small" onClick={()=>{
      setError(""); onInvalid?.(false);
    }}>{onInvalid ? "Continue without file" : "Dismiss"}</button></div>}
    <small>PDF, PNG or JPEG up to 8 MB. Files are scanned and permanently archived for internal use only.</small>
  </div>;
}

export default function InvoiceDocuments({invoice,close}:{invoice:Invoice;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [items,setItems]=useState<Evidence[]>();
  const [file,setFile]=useState<File|null>(null);
  const [reference,setReference]=useState(invoice.taxBasisReference || "");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [reload,setReload]=useState(0);
  const path=`/api/billing/invoices/${invoice.id}/documents`;
  useEffect(()=>{
    dialog.current?.showModal();
    let active=true;
    apiFetch<Evidence[]>(path,{cache:"no-store"}).then(rows=>{if(active)setItems(rows)})
      .catch(()=>{if(active)setMessage("Could not load documents. Close and reopen to retry.")});
    return ()=>{active=false};
  },[path,reload]);
  async function run(action:()=>Promise<void>){
    setBusy(true);setMessage("");
    try{await action()}catch(e){setMessage(e instanceof Error ? e.message : "Document request failed.")}
    finally{setBusy(false)}
  }
  async function save(){
    if(!file || !reference.trim())return;
    const body=new FormData();
    body.append("file",file);
    body.append("reference",reference.trim());
    await apiFetch<void>(path,{method:"POST",body});
    setFile(null);setReference("");setMessage("Document saved. The issued invoice is unchanged.");
    setReload(n=>n+1);
  }
  return <dialog ref={dialog} aria-labelledby="document-title" className="card"
    style={{width:"min(92vw,560px)",maxHeight:"85vh",margin:"auto",overflow:"auto",borderRadius:16}}
    onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <div className="actions" style={{justifyContent:"space-between"}}>
      <h2 id="document-title">Documents · {invoice.invoiceNo}</h2>
      <button className="btn" disabled={busy} onClick={close}>Close</button>
    </div>
    <p>Issued reference · {invoice.taxBasisReference || "None"}</p>
    {items?.map(item=><div key={item.id} className="card-muted" style={{overflowWrap:"anywhere",marginBottom:8}}>
      <strong>{item.reference}</strong> · {new Date(item.createdAt).toLocaleDateString()}
      <div>{item.filename} · {Math.ceil(item.bytes/1024)} KB</div>
      <button className="btn btn-small" disabled={busy}
        onClick={()=>void run(()=>downloadApiFile(path+"/"+item.id,item.filename))}>Download document</button>
    </div>)}
    {!items && !message && <p>Loading documents…</p>}
    {items?.length===0 && <p>No supporting files yet.</p>}
    <hr/>
    <h3>Add internal evidence</h3>
    <p>Additional documents do not change the invoice PDF or its VAT treatment.</p>
    <label className="field">Document reference
      <input maxLength={255} disabled={busy} placeholder="AWB, purchase order or customs number"
        value={reference} onChange={e=>setReference(e.target.value)}/>
    </label>
    <DocumentPicker file={file} onChange={setFile} disabled={busy}/>
    <p role="status">{message}</p>
    <button className="btn btn-primary" disabled={!file||!reference.trim()||busy||!items}
      onClick={()=>void run(save)}>{busy?"Processing…":"Save document"}</button>
  </dialog>;
}
