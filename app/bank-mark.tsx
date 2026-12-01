import {useState} from "react";
import {banks, type Bank} from "../lib/finance";

export function BankMark({bank}:{bank:Bank}) {
  const [failed,setFailed]=useState(false);
  const brand=banks[bank];
  return <span className={"bank-mark "+bank} aria-hidden="true" style={{color:brand.color,background:brand.bg}}>
    {failed ? brand.mark : <img src={"/banks/"+bank+".png"} alt="" width={36} height={36} onError={()=>setFailed(true)}/>}
  </span>;
}
